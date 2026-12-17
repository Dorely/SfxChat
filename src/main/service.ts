import { Store } from './store';
import { MediaLibrary, generatedFields } from './media';
import { analysisSchema, clipSchema, generationSchema, loopSearchSchema, loopSeamSchema, midiCompositionSchema, midiGenerationSchema, musicGenerationSchema, voiceGenerationSchema, patchSchema, spectrogramSchema, trimSchema } from './validation';
import { parseMidi, writeMidi } from './midi';
import { MIDI_TICKS_PER_QUARTER, midiCompositionProblem, midiDurationSeconds, midiSummary, type MidiComposition } from '../shared/midi';
import { floatWav, type ClipRender } from './audio';
import type { Asset, AssetKind, AssetPatch, AssetUpdate, AudioAnalysisInput, LoopSearchInput, LoopSeamInput, AnyGenerationInput, GenerationInput, MusicGenerationInput, ImportEntry, MidiComposeInput, SoundfontSummary, VoiceGenerationInput, VoiceListInput, VoicePage, VoiceModelListInput, VoiceModelCatalog, AudioModelListInput, AudioModelCatalog, SettingsStatus, Snapshot, SpectrogramInput, TrimInput } from '../shared/types';
import type { DiagnosticLog } from './diagnostics';
import { diagnosticError } from './providers/errors';
import { readFile, unlink } from 'node:fs/promises';
import { LATEST_MODEL } from '../shared/elevenlabs-models';
import { isMusicModel, musicModels } from '../shared/music-models';

export interface GenerationResult {
  bytes: Buffer;
  format: 'mp3' | 'wav' | 'ogg' | 'mid';
  provider: string;
  model: string;
  requestId: string | null;
  usage: string | null;
  /** Exact provider text when the app appended provider-specific guidance. */
  providerPrompt?: string | null;
  /** Lyrics or structure text returned by the provider, when it returns any. */
  lyrics?: string;
}
export interface ServicePorts {
  settings(): Promise<SettingsStatus>;
  generateEffect(input: GenerationInput, signal: AbortSignal): Promise<GenerationResult>;
  generateMusic(input: MusicGenerationInput, signal: AbortSignal): Promise<GenerationResult>;
  generateVoice(input: VoiceGenerationInput, signal: AbortSignal): Promise<GenerationResult>;
  listVoices(input: VoiceListInput): Promise<VoicePage>;
  listVoiceModels(input: VoiceModelListInput): Promise<VoiceModelCatalog>;
  listAudioModels(input: AudioModelListInput): Promise<AudioModelCatalog>;
  validateVoiceTarget(input: VoiceGenerationInput): Promise<void>;
  /** Renders a MIDI clip's interval through the SoundFont bank for listening. */
  renderMidi(asset: Asset, input: { startSeconds?: number; endSeconds?: number }): Promise<ClipRender>;
  /** Renders an in-editor composition to WAV bytes for the studio's preview playback. */
  renderMidiBytes(midi: Buffer, seconds: number): Promise<Buffer>;
  /** The active bank's metadata and preset list for the studio's instrument picker. */
  soundfont(): Promise<SoundfontSummary>;
  safeError(error: unknown): string;
}
export class WorkbenchService {
  private activeJob: { id: string; controller: AbortController } | null = null;
  private pumpPromise: Promise<void> | null = null;
  private importSignal = new AbortController();
  private editPromises = new Set<Promise<unknown>>();
  private stopped = false;
  constructor(readonly store: Store, readonly media: MediaLibrary, private ports: ServicePorts, private changed: () => void, private diagnostics?: Pick<DiagnosticLog, 'record'>) {}
  private requireOpen() { if (this.stopped) throw new Error('SfxChat is closing.'); }
  deleteWorkspace(projectId: string, sessionId?: string) {
    this.requireOpen();
    // In-flight edits can still publish records after asynchronous media work.
    if (this.store.db.prepare("SELECT 1 FROM workshop_jobs WHERE json_extract(json,'$.status') IN ('queued','running') LIMIT 1").get() || this.store.db.prepare("SELECT 1 FROM external_requests WHERE status='admitting' LIMIT 1").get() || this.store.db.prepare("SELECT 1 FROM arrangement_jobs WHERE json_extract(json,'$.status') IN ('queued','running') LIMIT 1").get() || this.editPromises.size || this.store.jobs().some(job => ['queued', 'running'].includes(job.status)))
      throw new Error('Wait for generation jobs and audio edits to finish before deleting.');
    if (sessionId) this.store.deleteConversation(sessionId); else this.store.deleteProject(projectId);
    this.store.ensureConversation(this.store.activeProjectId());
  }
  settings() { return this.ports.settings(); }
  async snapshot(): Promise<Snapshot> {
    const projectId = this.store.activeProjectId();
    return {
      projects: this.store.projects(), activeProjectId: projectId, conversations: this.store.conversations(projectId),
      assets: this.store.assets(projectId), jobs: this.store.jobs(projectId),
      playground: this.store.playground(projectId), settings: await this.ports.settings(),
      reviews: this.store.reviews(projectId)
    };
  }
  async generate(conversationId: string, raw: GenerationInput, requestKey: string) {
    this.requireOpen();
    const input = generationSchema.parse(raw);
    if (input.parentId) this.store.asset(input.parentId, this.store.conversation(conversationId).projectId);
    const settings = await this.ports.settings();
    this.requireOpen();
    if (!settings.elevenLabsReady) throw new Error('Add your ElevenLabs API key in Settings first.');
    if (input.model && input.model !== LATEST_MODEL) await this.requireListedModel('effect', input.model);
    this.requireOpen();
    const jobs = await this.queueCandidates(conversationId, input, 'effect', requestKey);
    this.pump(); return { jobIds: jobs.map(j => j.id) };
  }
  async generateMusic(conversationId: string, raw: MusicGenerationInput, requestKey: string) {
    this.requireOpen();
    const parsed = musicGenerationSchema.parse(raw);
    if (parsed.parentId) this.store.asset(parsed.parentId, this.store.conversation(conversationId).projectId);
    const settings = await this.ports.settings();
    this.requireOpen();
    if (!settings.musicProviders.length) throw new Error('Configure a music provider in Settings first.');
    const requested = parsed.providerId ? settings.musicProviders.find(entry => entry.id === parsed.providerId) : undefined;
    if (parsed.providerId && !requested) throw new Error(`No configured music provider has the ID "${parsed.providerId}". Configured providers: ${settings.musicProviders.map(entry => `${entry.label} (${entry.id})`).join(', ')}. Omit providerId to use the active provider, or pick another in Settings.`);
    const target = requested ?? settings.musicProviders.find(entry => entry.id === settings.activeMusicId) ?? settings.musicProviders.find(entry => entry.ready);
    if (!target) throw new Error('Configure a music provider in Settings first.');
    if (!target.ready) throw new Error(`Add the API key for ${target.label} in Settings first.`);
    if (parsed.model) {
      if (target.kind === 'elevenlabs-music') { if (parsed.model !== LATEST_MODEL) await this.requireListedModel('music', parsed.model); }
      else if (!isMusicModel(target.kind, parsed.model)) throw new Error(`"${parsed.model}" is not a ${target.label} model. Choose one of: ${musicModels(target.kind).map(entry => entry.id).join(', ')}.`);
      this.requireOpen();
    }
    const input: MusicGenerationInput = { ...parsed, kind: 'music', providerId: target.id };
    const jobs = await this.queueCandidates(conversationId, input, 'music', requestKey);
    this.pump(); return { jobIds: jobs.map(j => j.id) };
  }
  async generateVoice(conversationId: string, raw: VoiceGenerationInput, requestKey: string) {
    this.requireOpen();
    const parsed = voiceGenerationSchema.parse(raw);
    if (parsed.parentId) this.store.asset(parsed.parentId, this.store.conversation(conversationId).projectId);
    const settings = await this.ports.settings(); this.requireOpen();
    const target = settings.voiceProviders.find(p => p.id === (parsed.providerId ?? settings.activeVoiceId));
    if (!target?.ready) throw new Error('Save or resolve the shared provider key in Settings before generating voice.');
    // "latest" resolves at admission because controls and limits are model-specific.
    let model = parsed.model ?? target.model;
    if (model === LATEST_MODEL) { model = (await this.ports.listVoiceModels({ providerId: target.id })).latestModel; this.requireOpen(); }
    const input: VoiceGenerationInput = { ...parsed, kind: 'voice', providerId: target.id, model, voiceId: parsed.voiceId ?? target.voiceId };
    await this.ports.validateVoiceTarget(input); this.requireOpen();
    const jobs = await this.queueCandidates(conversationId, input, 'voice', requestKey);
    this.pump(); return { jobIds: jobs.map(j => j.id) };
  }
  listVoices(input: VoiceListInput) { this.requireOpen(); return this.ports.listVoices(input); }
  listVoiceModels(input: VoiceModelListInput) { this.requireOpen(); return this.ports.listVoiceModels(input); }
  listAudioModels(input: AudioModelListInput) { this.requireOpen(); return this.ports.listAudioModels(input); }
  private async requireListedModel(kind: AudioModelListInput['kind'], model: string) {
    const catalog = await this.ports.listAudioModels({ kind });
    if (!catalog.models.some(entry => entry.id === model)) throw new Error(`"${model}" is not a listed ElevenLabs ${kind === 'effect' ? 'sound-effect' : 'music'} model. Choose one of: ${catalog.models.map(entry => entry.id).join(', ')}, or omit model for the newest.`);
  }
  /** Composing MIDI is local: it writes a Standard MIDI File and needs no provider, key, or network call. */
  async generateMidi(conversationId: string, raw: MidiComposeInput, requestKey: string) {
    this.requireOpen();
    const input = midiGenerationSchema.parse(raw) as MidiComposeInput;
    if (input.parentId) this.store.asset(input.parentId, this.store.conversation(conversationId).projectId);
    const jobs = await this.queueCandidates(conversationId, input, 'midi', requestKey);
    this.pump(); return { jobIds: jobs.map(j => j.id) };
  }
  private composeMidi(input: MidiComposeInput): GenerationResult {
    return { bytes: writeMidi(input.composition), format: 'mid', provider: 'SfxChat', model: 'MIDI', requestId: null, usage: null };
  }
  /** Renders a MIDI clip interval for listening; audio assets stay on the decoded path. */
  midiClip(id: string, raw: { startSeconds?: number; endSeconds?: number }, projectId: string) {
    this.requireOpen();
    const { loopSeam, ...input } = clipSchema.parse(raw);
    if (loopSeam) throw new Error('Loop seams are measured on decoded audio. Render the MIDI clip or arrangement to audio first.');
    return this.ports.renderMidi(this.store.asset(id, projectId), input);
  }
  /** Parsed notes of a stored clip, loaded into the studio's roll. */
  async midiNotes(id: string, projectId: string): Promise<MidiComposition> {
    this.requireOpen();
    const asset = this.store.asset(id, projectId);
    if (asset.format !== 'mid') throw new Error('Only MIDI clips have notes to edit.');
    return parseMidi(await readFile(this.media.path(asset)));
  }
  /** Renders an unsaved composition so the studio can audition a draft before saving it. */
  async previewMidi(raw: MidiComposition) {
    this.requireOpen();
    const composition = midiCompositionSchema.parse(raw) as MidiComposition;
    const problem = midiCompositionProblem(composition);
    if (problem) throw new Error(problem);
    return new Uint8Array(await this.ports.renderMidiBytes(writeMidi(composition), midiDurationSeconds(composition)));
  }
  soundfont() { this.requireOpen(); return this.ports.soundfont(); }
  /**
   * Saves a composition from the studio. Editing an existing clip writes a derivative with its own
   * lineage, so the composed original is never modified; a new draft becomes an authored clip.
   */
  async saveMidiEdit(conversationId: string, id: string | null, raw: MidiComposition, name?: string) {
    this.requireOpen();
    const composition = midiCompositionSchema.parse(raw) as MidiComposition;
    const problem = midiCompositionProblem(composition);
    if (problem) throw new Error(problem);
    const conversation = this.store.conversation(conversationId);
    const parent = id ? this.store.asset(id, conversation.projectId) : null;
    const prompt = parent?.prompt ?? (name?.trim() || 'Authored MIDI clip');
    const asset = await this.media.save(writeMidi(composition), 'mid', {
      projectId: conversation.projectId, source: parent ? 'edited' : 'authored', kind: 'midi',
      name: name?.trim() || parent?.name || 'Untitled clip', description: parent?.description ?? '',
      tags: parent ? [...parent.tags] : [], collections: parent ? [...parent.collections] : [],
      prompt, request: { kind: 'midi', prompt, composition }, midi: midiSummary(composition),
      ...(parent ? {
        parentId: parent.id,
        midiEdit: { kind: 'midi-edit' as const, version: 1 as const, sourceHash: parent.hash, ticksPerQuarter: MIDI_TICKS_PER_QUARTER, requested: composition, outputEncoding: 'smf-1' as const }
      } : {})
    });
    this.store.requireConversation(conversationId);
    this.store.insertAsset(asset);
    this.store.addToPlayground(conversationId, [asset.id]);
    return asset;
  }
  /**
   * Admits candidates in transactions of up to 128 jobs, yielding between them so
   * large explicit requests keep the UI and shutdown responsive. This is an
   * admission chunk, not a count limit.
   */
  private async queueCandidates(conversationId: string, input: AnyGenerationInput, kind: AssetKind, requestKey: string) {
    const jobs: ReturnType<Store['createJobs']> = [];
    // MIDI composition carries no candidate count: one call composes one clip.
    const requested = 'count' in input ? input.count ?? 1 : 1;
    for (let remaining = requested; remaining > 0;) {
      this.requireOpen();
      const count = Math.min(128, remaining);
      jobs.push(...this.store.createJobs(conversationId, 'count' in input ? { ...input, count } : input, kind, requestKey));
      remaining -= count;
      if (remaining) await new Promise<void>(resolve => setImmediate(resolve));
    }
    return jobs;
  }
  pump() {
    if (this.stopped || this.pumpPromise) return;
    this.pumpPromise = this.runJobs().finally(() => { this.pumpPromise = null; this.changed(); });
  }
  private async runJobs() {
    while (!this.stopped) {
      const job = this.store.jobs().find(j => j.status === 'queued'); if (!job) break;
      const controller = new AbortController(); this.activeJob = { id: job.id, controller };
      job.status = 'running'; this.store.updateJob(job);
      this.diagnostics?.record('generation.started', { conversationId: job.conversationId, jobId: job.id, kind: job.kind });
      try {
        const result = job.input.kind === 'voice'
          ? await this.ports.generateVoice(job.input, controller.signal)
          : job.input.kind === 'music'
          ? await this.ports.generateMusic(job.input, controller.signal)
          : job.input.kind === 'midi'
          ? this.composeMidi(job.input)
          : await this.ports.generateEffect(job.input, controller.signal);
        const asset = await this.media.save(result.bytes, result.format, {
          ...generatedFields(job.input, job.kind, this.store.conversation(job.conversationId).projectId), provider: result.provider, model: result.model,
          requestId: result.requestId, usage: result.usage,
          providerPrompt: result.providerPrompt ?? null,
          ...(result.lyrics ? { lyrics: result.lyrics } : {}),
          ...(job.input.kind === 'midi' ? { midi: midiSummary(job.input.composition) } : {})
        });
        if (asset.duration === null || asset.duration <= 0) {
          this.store.insertAsset(asset);
          this.store.updateJob({ ...job, status: 'failed', assetId: asset.id, error: 'Returned audio could not be validated. Original bytes were retained; no retry was made.' });
          this.diagnostics?.record('generation.invalid_audio', { conversationId: job.conversationId, jobId: job.id, assetId: asset.id, requestId: result.requestId });
          continue;
        }
        // Providers treat a requested length as a target; record a clear miss on the job and the asset.
        const asked = requestedSeconds(job.input);
        const lengthCheck = asked !== null && Math.abs(asset.duration - asked) > 0.5 ? { requestedSeconds: asked, returnedSeconds: asset.duration, note: `Returned ${asset.duration.toFixed(2)} s; ${asked.toFixed(2)} s was requested. The provider treats length as a target; trim or loop the result, or regenerate deliberately.` } : null;
        if (lengthCheck) asset.lengthCheck = lengthCheck;
        // A complete response that races cancellation is retained as a completed
        // original. Cancellation cannot unspend or unreceive a provider result.
        this.store.completeJob(lengthCheck ? { ...job, note: lengthCheck.note } : job, asset);
        this.diagnostics?.record('generation.completed', { conversationId: job.conversationId, jobId: job.id, assetId: asset.id, provider: result.provider, requestId: result.requestId, bytes: asset.bytes, hash: asset.hash });
      } catch (error) {
        const knownFailure = !!error && typeof error === 'object' && ('status' in error || 'statusCode' in error);
        const stopped = controller.signal.aborted;
        const reference = this.diagnostics?.record('generation.failed', { conversationId: job.conversationId, jobId: job.id, cancelled: stopped, error: diagnosticError(error) });
        const detail = (stopped ? 'Stopped after dispatch; provider completion/billing is uncertain. No automatic retry.' : this.ports.safeError(error)) + logReference(reference);
        this.store.updateJob({ ...job, status: stopped ? 'uncertain' : knownFailure ? 'failed' : 'uncertain', error: detail });
      } finally { this.activeJob = null; }
    }
  }
  cancelJob(id: string) {
    const job = this.store.job(id);
    if (job.status === 'queued') this.store.updateJob({ ...job, status: 'cancelled' });
    if (this.activeJob?.id === id) this.activeJob.controller.abort();
  }
  updateAsset(id: string, raw: AssetPatch, projectId: string) {
    this.requireOpen();
    const { loopPoint, ...patch } = patchSchema.parse(raw);
    const update: AssetUpdate = patch;
    if (loopPoint !== undefined) {
      const asset = this.store.asset(id, projectId);
      if (loopPoint && asset.format === 'mid') throw new Error('MIDI clips loop in the MIDI studio and arrangements; set loop points on audio assets.');
      const end = loopPoint?.endSeconds ?? null, length = asset.duration ?? Infinity;
      if (loopPoint && (loopPoint.startSeconds >= (end ?? length) || (end !== null && end > length + 0.05)))
        throw new Error(`Loop point must start before it ends and end within the ${asset.duration?.toFixed(2) ?? 'file'} s file.`);
      update.loopPoint = loopPoint && { startSeconds: loopPoint.startSeconds, endSeconds: end === null ? null : Math.min(end, length), source: 'user' };
    }
    this.store.updateAsset(id, update, projectId);
  }
  importFiles(conversationId: string, entries: (string | ImportEntry)[], kind: AssetKind = 'effect') {
    const pending = (async () => {
      this.requireOpen();
      const projectId = this.store.conversation(conversationId).projectId;
      const imported: Asset[] = [];
      for (const entry of entries) {
        this.requireOpen();
        const source = typeof entry === 'string' ? { path: entry } : entry;
        const asset = await this.media.acquire(source, projectId, kind, { signal: this.importSignal.signal });
        this.store.db.transaction(() => {
          this.store.insertAsset(asset);
          this.store.addToPlayground(conversationId, [asset.id]);
        })();
        imported.push(asset);
      }
      return imported;
    })();
    this.editPromises.add(pending);
    void pending.finally(() => this.editPromises.delete(pending)).catch(() => undefined);
    return pending;
  }
  analyzeAudio(id: string, raw: AudioAnalysisInput, projectId: string) {
    this.requireOpen();
    return this.media.analyze(this.store.asset(id, projectId), analysisSchema.parse(raw));
  }
  findLoopPoints(id: string, raw: LoopSearchInput, projectId: string) {
    this.requireOpen();
    return this.media.findLoops(this.store.asset(id, projectId), loopSearchSchema.parse(raw));
  }
  async previewSeam(id: string, raw: LoopSeamInput, projectId: string) {
    this.requireOpen();
    const seam = await this.media.loopSeam(this.store.asset(id, projectId), loopSeamSchema.parse(raw));
    return new Uint8Array(floatWav(seam.channels, seam.sampleRate));
  }
  async spectrogram(id: string, raw: SpectrogramInput, projectId: string) {
    this.requireOpen();
    const rendered = await this.media.spectrogram(this.store.asset(id, projectId), spectrogramSchema.parse(raw));
    return new Uint8Array(rendered.png);
  }
  async previewTrim(id: string, raw: TrimInput, projectId: string) {
    this.requireOpen();
    return new Uint8Array((await this.media.renderTrim(this.store.asset(id, projectId), trimSchema.parse(raw))).bytes);
  }
  trimAsset(conversationId: string, id: string, raw: TrimInput) {
    this.requireOpen();
    const input = trimSchema.parse(raw);
    this.store.requireConversation(conversationId);
    const source = this.store.asset(id, this.store.conversation(conversationId).projectId);
    const pending = (async () => {
      const rendered = await this.media.renderTrim(source, input);
      this.requireOpen();
      const asset = await this.media.save(rendered.bytes, 'wav', {
        projectId: source.projectId, source: 'edited', kind: source.kind, name: input.name ?? `${source.name} (trim)`, description: source.description,
        tags: [...source.tags], collections: [...source.collections], parentId: source.id, edit: rendered.edit,
        // Generation provenance remains on the immutable parent; no new provider request occurred.
        prompt: source.prompt
      });
      try {
        this.requireOpen();
        this.store.db.transaction(() => {
          this.store.insertAsset(asset);
          this.store.addToPlayground(conversationId, [asset.id]);
        })();
      } catch (error) {
        // This UUID file was created by this operation and never registered. A deliberate
        // cancellation/transaction failure should not leave an orphaned derivative.
        await unlink(this.media.path(asset)).catch(() => this.diagnostics?.record('trim.cleanup_failed', { assetId: asset.id }));
        throw error;
      }
      return asset;
    })();
    this.editPromises.add(pending);
    void pending.finally(() => this.editPromises.delete(pending)).catch(() => undefined);
    return pending;
  }
  async idle() { await this.pumpPromise; await Promise.allSettled([...this.editPromises]); await this.media.idle(); }
  async shutdown() {
    this.stopped = true; this.importSignal.abort(); this.activeJob?.controller.abort();
    await this.idle();
  }
}

/** The whole-file length a generation asked for, in seconds, when it named one. */
function requestedSeconds(input: AnyGenerationInput): number | null {
  if (input.kind === 'music') return input.durationMs ? input.durationMs / 1000 : null;
  if (input.kind === undefined || input.kind === 'effect') return input.duration ?? null;
  return null;
}

function logReference(reference: string | null | undefined): string {
  return reference ? `\nDiagnostic reference: ${reference}. Open Settings → Open diagnostic logs for details.` : '';
}
