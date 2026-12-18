import { selection } from '../shared/workbench';
import { workshopOpen } from '../shared/location';
import { destination } from './destination';
import { recipeDefinitions } from '../shared/recipe';
import { Recipes, type RecipeCall } from './recipes';
import { deliveryDefinitions } from '../shared/delivery';
import { Delivery, type DeliveryCall } from './delivery';
import { Families, batchDefinitions, type BatchCall } from './families';
import { Designs, type DesignCall } from './designs';
import { designDefinitions } from '../shared/design';
import { Processing, type ProcessCall } from './processing';
import { processDefinitions } from '../shared/processing';
import { Offline } from './offline';
import { Sampling, samplingDefinitions, type SamplingCall } from './sampling';
import { Workshop } from './workshop';
import { Recordings } from './recordings';
import { exportSource, ingest, safeUrl } from './sources';
import { workshopDefinitions } from '../shared/workshop';
import { acquisitionDefinitions, fileImportSchema, type SourceJob, type RecordingBrief } from '../shared/acquisition';
import { annotate, compare, listen } from './listening';
import { compareSchema, annotationSchema } from '../shared/listening';
import { isAbsolute } from 'node:path';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { WorkbenchService } from './service';
import { analysisSchema, assetKindSchema, clipSchema, loopSearchSchema, generationSchema, idSchema, midiToolSchema, musicToolSchema, voiceToolSchema, voiceListSchema, voiceModelListSchema, audioModelListSchema, patchSchema, projectNameSchema, spectrogramSchema, titleSchema, trimSchema } from './validation';
import { boardInputSchema, WorkbenchError, type UiCommand, type PlaybackState, type ReviewBoard, type ReviewEvent, type ReviewWait } from '../shared/workbench';
import { guidanceDocuments, selectGuidance } from '../shared/guidance';
import type { Exporter } from './exporter';
import { arrangementOperationDefinitions } from '../shared/arrangement-operations';
import { Arrangements } from './arrangements';
import type { SoundfontInfo } from './soundfont';
import type { Asset } from '../shared/types';

const project = { projectId: idSchema };
const session = { ...project, sessionId: idSchema };
const production = { ...project, sessionId: idSchema.optional() };
const board = { ...project, reviewId: idSchema };
const wait = { timeoutMs: z.number().int().min(0).max(30000).default(10000) };
const generation = { ...production, requestId: z.string().uuid().describe('Keep this ID to recover the same request without purchasing another batch.') };
const obj = <T extends z.ZodRawShape>(shape: T) => z.object(shape).strict();
const assetId = idSchema.describe('Asset ID. A unique ID prefix of at least 8 characters or an exact asset name also resolves.');
const importEntry = z.union([z.string().min(1), fileImportSchema]);
/** Operations whose `id` names an asset; their asset arguments accept ID prefixes and exact names. */
const ASSET_ID_OPERATIONS = new Set(['source_scan', 'source_explore', 'audio_reel', 'sample_chop', 'source_attribution', 'export_source', 'inspect_asset', 'update_asset', 'analyze_audio', 'find_loop_points', 'trim_asset', 'spectrogram_view', 'audio_listen', 'export_asset']);
/** Appended to validation errors on these top-level fields, which callers most often get wrong. */
const FIELD_HINTS: Record<string, string> = {
  requestId: 'generate a new random UUID (for example crypto.randomUUID()) for each new request; reuse an earlier requestId only to recover that same request',
  sessionId: 'omit for production or pass a session ID from sessions_list',
  projectId: 'pass a project ID from projects_list'
};
const exportFields = { destination: z.string().min(1), format: z.enum(['original', 'wav', 'ogg']).default('original'), oggQuality: z.number().finite().min(0).max(10).default(5).describe('Ogg Vorbis VBR quality on the usual 0-10 scale (oggenc -q); default 5, higher is larger and more transparent. Ignored for other formats.') };
export const operationDefinitions = {
  ...arrangementOperationDefinitions,
  ...workshopDefinitions,
  ...samplingDefinitions,
  ...processDefinitions,
  ...recipeDefinitions,
  ...deliveryDefinitions,
  ...designDefinitions,
  ...batchDefinitions,
  ...acquisitionDefinitions,
  status: { schema: obj({}), description: 'App readiness and provider status, without secrets.' },
  guidance: { schema: obj({ topics: z.array(z.string().min(1)).min(1).max(24).optional() }), description: 'Read shared guidance by topic filename (workshop, generative, music-craft, arranging, synthesis, mixing, local-workflow, editing, or provider references). Omit topics for the compatible complete response. Hash always covers the complete guidance manifest.' },
  workshop_open: {
    schema: workshopOpen,
    description: 'Navigate without playback. Choose one page, document {id,revision?} with optional top-level part ID for designs, or source {assetId,startFrame?,endFrame?} or {sampleId,revision?}. Match the returned requestId to workspace_selection.workshop.requestId and check pending. An unsaved draft requires the user to keep or replace it.'
  },
  workspace_selection: {
    schema: obj({ ...project, after: idSchema.optional(), wait: z.number().int().min(0).max(1800).default(0) }),
    description: 'Read the visible project’s current view, asset, review, comparison tray and Workshop page, revision, part, exact sample range, draft and pending state. Optionally wait in seconds for a new cursor after the previous one. A hidden project returns no selection.'
  },
  projects_list: { schema: obj({}), description: 'List workbench projects.' },
  project_create: { schema: obj({ name: projectNameSchema }), description: 'Create a project without changing the visible project.' },
  project_delete: { schema: obj(project), description: 'Permanently delete a project and its sessions, reviews and library records. Original media files remain on disk. Requires explicit user intent.' },
  session_delete: { schema: obj(session), description: 'Permanently delete a session and its job history. Project audio, reviews and Playground remain. Requires explicit user intent.' },
  project_get: { schema: obj(project), description: 'Inspect a project.' },
  project_rename: { schema: obj({ ...project, name: projectNameSchema }), description: 'Rename a project.' },
  sessions_list: { schema: obj(project), description: 'List sessions in an explicit project.' },
  session_create: { schema: obj({ ...project, title: titleSchema }), description: 'Create and label a session in a project.' },
  session_get: { schema: obj(session), description: 'Inspect a session, its Playground and jobs.' },
  rename_session: { schema: obj({ ...session, title: titleSchema }), description: 'Keep a session label specific to the current work.' },
  generate_sounds: { schema: obj({ ...generation, input: generationSchema }), description: 'Queue paid provider sound-effect candidates when provider generation is intended. Editable local effects use arrangement operations. Omitted model uses the newest available ElevenLabs sound model. Respect requested count; never retry uncertain work with a new request ID.' },
  generate_music: { schema: obj({ ...generation, input: musicToolSchema }), description: 'Queue paid music candidates on a configured provider when that route is intended. Local editable instrumental music uses arrangement operations without a provider. Read the selected provider guidance. Omitted model uses the saved provider model, which follows the newest ElevenLabs model by default.' },
  generate_voice: { schema: obj({ ...generation, input: voiceToolSchema }), description: 'Queue single-speaker speech from an exact script. Query list_voice_models, choose a selectable model ID in input.model, follow its guidance and supported controls, and discover voice IDs with list_voices. Omitted model uses the saved default, which follows the newest ElevenLabs model unless pinned. Returns durable job IDs; never retry uncertain work.' },
  compose_midi: { schema: obj({ ...generation, input: midiToolSchema }), description: 'Compose a MIDI clip from note data into a Standard MIDI File that plays through the bundled General MIDI bank. No provider, key, or spend. Returns durable job IDs immediately.' },
  list_voices: { schema: voiceListSchema, description: 'Discover provider voice IDs, descriptions and language/accent labels. Read successive pages with the same filters. Uses the shared saved key, without synthesis.' },
  list_voice_models: { schema: voiceModelListSchema, description: 'Query available TTS models before choosing input.model in generate_voice. ElevenLabs uses its saved key and live /v1/models (five-minute cache; refresh:true bypasses it); Gemini returns a labeled built-in catalog. Returns exact IDs, selectable status, model-specific prompting notes, controls, limits, languages, access flags and saved defaults. Generic guidance means plain text only. Realtime-only models are unavailable in this workbench. latestModel is what "latest" resolves to; defaultFollowsLatest reports whether the saved default tracks it. Discovery makes no purchase and does not change defaults.' },
  list_audio_models: { schema: audioModelListSchema, description: 'List ElevenLabs sound-effect (kind "effect") or music (kind "music") model IDs from the official public API schema (six-hour cache; refresh:true bypasses it), with reviewed notes, deprecation and availability for the saved key. latestModel is the newest eligible ID, or null when none is available. Pin an older ID only when the user deliberately chooses it. source "built-in" means discovery failed and reviewed IDs are shown. No purchase.' },
  inspect_jobs: { schema: obj(production), description: 'Inspect project jobs (optionally filter by session) and resulting asset IDs.' },
  jobs_wait: { schema: obj({ ...production, jobIds: z.array(idSchema).min(1), ...wait }), description: 'Bounded wait for specified jobs; timeout does not cancel generation.' },
  cancel_job: { schema: obj({ ...production, id: idSchema }), description: 'Cancel queued work or stop a running request with uncertain provider outcome.' },
  search_assets: { schema: obj({ ...project, query: z.string().max(1000).default(''), kind: assetKindSchema.optional(),
    minSeconds:z.number().min(0).optional(), maxSeconds:z.number().min(0).optional(), parentId:idSchema.optional(),
    role:z.string().max(100).optional(), review:z.enum(['accepted','rejected','unreviewed']).optional(), tags:z.array(z.string()).max(50).optional(),
    compact:z.boolean().optional(), offset:z.number().int().min(0).optional(), limit:z.number().int().min(1).max(100).optional(),
    observationsOnly:z.boolean().optional(), origin:z.enum(['agent','user']).optional()
  }), description: 'Search assets and attributed listening notes. Use compact:true for a page of IDs, names, duration, render family and playable moments. Filter by origin, kind, duration, parent, role (mix, stem ID, track role or tag), review and tags. Full records remain available via inspect_asset.' },
  inspect_asset: { schema: obj({ ...project, id: assetId }), description: 'Read immutable provenance and current asset metadata, plus filePath: the stored playable file. For converted imports use export_source for the exact container. Read it, never modify, move or delete it; use export_asset for copies.' },
  update_asset: { schema: obj({ ...production, id: assetId, patch: patchSchema }), description: 'Name, tag, organize, and review an asset, or set its loopPoint (where it repeats when looped, e.g. the in-game loop offset of an imported track), without changing its bytes.' },
  import_audio: { schema: obj({ ...production, paths: z.array(importEntry).min(1).max(128), kind: assetKindSchema.default('effect') }), description: 'Import local audio, video soundtracks or MIDI files into this project/session. Each entry is an absolute path, or { path, name, tags, description } to name and tag the asset on import; without a name the file\'s own title tag is used, then the filename. A WAV smpl loop or Ogg LOOPSTART/LOOPLENGTH tags become the asset loopPoint.' },
  set_playground: { schema: obj({ ...project, assetIds: z.array(assetId) }), description: 'Arrange the project’s shared comparison board.' },
  analyze_audio: { schema: obj({ ...project, id: assetId, input: analysisSchema.default({}) }), description: 'Measure exact sample-frame amplitude, events and seam data; musical:true adds tempo, beat/bar grid, key and LUFS estimates. Not semantic listening.' },
  find_loop_points: { schema: obj({ ...project, id: assetId, input: loopSearchSchema.default({}) }), description: 'Rank loop-point candidates for music (whole bars on the beat grid, optional intro) or ambience/texture, refined to exact frames with seam metrics and a recommended crossfade. Heuristic ranking; audition with audio_listen loopSeam, save with trim_asset loop:true.' },
  trim_asset: { schema: obj({ ...production, id: assetId, input: trimSchema }), description: 'Save a trim or loop derivative with exact lineage; original unchanged.' },
  spectrogram_view: { schema: obj({ ...project, id: assetId, input: spectrogramSchema.default({}) }), description: 'Return a PNG spectrogram and exact mapping. Cut points must come from sample measurements.' },
  audio_compare: { schema: compareSchema, description: 'Compare two or three regions as one bounded 48 kHz mono WAV. Use mode scene for timed triggers (seconds) over the same optional background. Per-item loopStart/loopEnd in absolute source seconds insert two wraps. Pass items, or replay by comparisonId, or reviewId + cueKey + revision. Blind labels hide order until reveal:true. Save comparisonId on a cue with its question. Set metadataOnly:true to prepare a review without receiving audio. No playback.' },
  review_annotate: { schema: annotationSchema, description: 'Append a note on a saved cue comparison at a preview time or range in seconds. Use observation for your own listening evidence. Returns a new review revision.' },
  audio_listen: { schema: obj({ ...project, id: assetId, input: clipSchema.default({}) }), description: 'Return a bounded mono WAV. Use input.startSeconds/endSeconds with optional fades, input.reviewId and annotationId for a marked moment, input.loopSeam for a proposed wrap, or input.savedLoop:true for the saved wrap. Optional channel left or right. Hearing requires a capable model and host.' },
  review_list: { schema: obj({ ...project, status: z.enum(['active', 'completed', 'all']).default('active') }), description: 'List review boards. Defaults to active; completed finds archived reviews, all includes both.' },
  review_create: { schema: obj({ ...project, content: boardInputSchema, open: z.boolean().default(true) }), description: 'Create a cue sheet and open it in the UI without autoplay. Use open:false while preparing a draft, then review_open when ready. Returns the saved review plus ui.status (opened, skipped, or failed). If opening fails, retry review_open with the returned ID, never recreate the saved sheet.' },
  review_get: { schema: obj(board), description: 'Read a review revision, selections, rejected cues and notes.' },
  review_history: { schema: obj(board), description: 'Inspect saved review revisions and decision/feedback attribution.' },
  review_choose: {
    schema: obj({ ...board, expectedRevision:z.number().int().positive(),cueKey:z.string().min(1).max(80),
      assetIds:z.array(idSchema).max(128),rejectAll:z.boolean().default(false),multiple:z.boolean().optional() }),
    description: 'Atomically replace just the ordered picks for one cue, preserving notes. Empty clears the decision, or use rejectAll with an empty array. Agent decisions are attributed to the agent.'
  },
  review_update: { schema: obj({ ...board, expectedRevision: z.number().int().positive(), content: boardInputSchema }), description: 'Save review content only if its revision still matches. Reconcile conflicts with current feedback.' },
  review_complete: { schema: obj({ ...board, expectedRevision: z.number().int().positive(), content: boardInputSchema.optional() }), description: 'Save optional final content and mark the review completed/archived atomically. Locks edits until explicitly reopened. Unreviewed cues are allowed; completion does not imply acceptance. Records agent or user attribution.' },
  review_reopen: { schema: obj({ ...board, expectedRevision: z.number().int().positive() }), description: 'Explicitly restore a completed review to active and editable, preserving completion history.' },
  review_wait: { schema: obj({ ...board, afterRevision: z.number().int().min(0).optional(), until: z.enum(['change', 'completed']).default('change'), from: z.enum(['user', 'any']).default('user'), wait: z.number().int().min(0).max(1800).default(50) }), description: 'Block until the user acts on a review: a saved draft, a cue decision or note, Done (completion), or reopening (from any includes agents). until completed waits for the review to be completed. Returns the saved revisions after afterRevision (default: now) as events with origin, kind and changed cue keys, the review as it is now, a cursor to pass as afterRevision next time, and timedOut. wait is seconds (default 50, under common client tool timeouts; raise it only when your client allows longer calls). Completion does not imply all cues were accepted. For one streaming connection run sfxchat watch-review.' },
  review_open: { schema: obj(board), description: 'Show and focus this review in SfxChat without autoplay.' },
  playback_status: { schema: obj(production), description: 'Read actual renderer playback status. Does not imply listening approval.' },
  export_asset: { schema: obj({ ...project, id: assetId, ...exportFields, overwrite: z.boolean().default(false).describe('Replace an existing file and its .json manifest (never a directory). Default false refuses existing files.') }), description: 'Export an original, PCM WAV or Ogg Vorbis plus a .json provenance manifest, creating missing parent folders. WAV writes smpl and Vorbis writes LOOPSTART/LOOPLENGTH for saved loops. See delivery_export for more encodings and sprites. Refuses existing files unless overwrite is true. id may be a full ID, a unique 8+ character prefix, or an exact name.' },
  export_review: { schema: obj({ ...board, expectedRevision: z.number().int().positive(), ...exportFields }), description: 'Export single picks by cue key or multiple picks as numbered variations and a manifest of choices, unresolved cues, feedback and provenance into a new directory (missing parent folders are created).' }
};
export type OperationName = keyof typeof operationDefinitions;
export type OperationArgs<N extends OperationName> = z.infer<(typeof operationDefinitions)[N]['schema']>;
export interface UiPort { selection(projectId: string): (import('../shared/workbench').WorkspaceSelection & { cursor: string }) | null; send(command: Omit<UiCommand, 'id'>): Promise<unknown>; state(sessionId: string): PlaybackState }
export function operationCatalog(filter?:unknown) {
  return Object.entries(operationDefinitions).filter(([name])=>!filter || name===filter).map(([name, value]) => ({
    name, description: value.description,
    inputSchema: z.toJSONSchema(value.schema, { io: 'input', reused:'ref' }),
  }));
}
export class Operations {
  private pending = new Set<Promise<unknown>>();
  private stopped = false;
  readonly arrangements: Arrangements;
  readonly offline = new Offline();
  readonly recipes: Recipes;
  readonly delivery: Delivery;
  readonly families: Families;
  readonly designs: Designs;
  readonly processing: Processing;
  readonly sampling: Sampling;
  readonly workshop: Workshop;
  readonly recordings: Recordings;
  constructor(private service: WorkbenchService, private ui: UiPort, private exporter: Exporter, font: () => Promise<SoundfontInfo>) {
    this.arrangements = new Arrangements(service, font);
    this.workshop = new Workshop(service.store);
    this.recordings = new Recordings(service);
    this.sampling = new Sampling(service,this.workshop,this.arrangements);
    this.processing = new Processing(service,this.sampling.docs,this.workshop,this.offline);
    this.designs = new Designs(service,this.sampling.docs,this.processing,this.workshop,this.offline);
    this.delivery = new Delivery(service,this.sampling.docs,this.workshop,this.offline,{vorbis:exporter.encoder,media:service.media.codec});
    this.families = new Families(service,this.sampling.docs,this.designs,this.workshop,this.offline);
    this.recipes = new Recipes({ service,sampling:this.sampling,processing:this.processing,designs:this.designs,families:this.families },this.workshop);
  }
  async close() { this.stopped = true; await Promise.allSettled([this.offline.close(), this.recordings.discard(), this.workshop.close(), ...this.pending]); await this.arrangements.close(); }
  call(name: string, raw: unknown, origin: 'user' | 'agent' = 'agent'): Promise<unknown> {
    if (this.stopped) return Promise.reject(new WorkbenchError('CLOSING', 'SfxChat is closing.'));
    if (!Object.hasOwn(operationDefinitions, name)) return Promise.reject(new WorkbenchError('UNKNOWN_OPERATION', 'Unknown workbench operation.'));
    const promise = this.execute(name as OperationName, raw, origin);
    this.pending.add(promise); void promise.finally(() => this.pending.delete(promise)).catch(() => {}); return promise;
  }
  /** Project-scoped operations accept and ignore a sessionId from the same project, so callers need not track which tools take one. */
  private projectSession(schema: z.ZodType, raw: unknown): unknown {
    const shape = (schema as { shape?: Record<string, unknown> }).shape;
    if (!shape || 'sessionId' in shape || !raw || typeof raw !== 'object' || Array.isArray(raw) || !('sessionId' in raw)) return raw;
    const { sessionId, ...rest } = raw as Record<string, unknown>;
    if (sessionId === undefined || sessionId === null) return rest;
    if (!idSchema.safeParse(sessionId).success) throw new WorkbenchError('INVALID_ARGUMENTS', 'sessionId: this operation is project-scoped and needs no session; omit it or pass a session ID from this project.');
    if (idSchema.safeParse(rest.projectId).success && this.service.store.conversation(sessionId as string).projectId !== rest.projectId) throw new WorkbenchError('NOT_FOUND', 'Session not found in project.');
    return rest;
  }
  /** Resolves asset arguments given as a unique ID prefix (8+ characters) or an exact asset name to full IDs before validation. */
  private resolveAssetRefs(name: OperationName, raw: unknown): unknown {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
    const input = raw as Record<string, any>;
    if (!idSchema.safeParse(input.projectId).success) return raw;
    let assets: Asset[] | null = null;
    const resolve = (ref: unknown) => {
      if (typeof ref !== 'string' || !ref.trim() || idSchema.safeParse(ref).success) return ref;
      if (!assets) { this.service.store.project(input.projectId); assets = this.service.store.assets(input.projectId); }
      const text = ref.trim(), lower = text.toLowerCase();
      let matches = /^[0-9a-f-]{8,35}$/i.test(text) ? assets.filter(a => a.id.toLowerCase().startsWith(lower)) : [];
      if (!matches.length) matches = assets.filter(a => a.name.trim().toLowerCase() === lower);
      if (matches.length === 1) return matches[0].id;
      if (!matches.length) throw new WorkbenchError('NOT_FOUND', `No asset in this project matches “${text}”. Use a full asset ID, a unique ID prefix of at least 8 characters, or an exact asset name (search_assets lists them).`);
      throw new WorkbenchError('AMBIGUOUS_ASSET', `“${text}” matches ${matches.length} assets; use a full ID: ${matches.slice(0, 6).map(a => `${a.id} (${a.name})`).join(', ')}.`);
    };
    if ((name === 'delivery_plan' || name === 'delivery_export') && Array.isArray(input.source?.assetIds))
      return { ...input, source:{ ...input.source,assetIds:input.source.assetIds.map(resolve) } };
    if (name === 'workshop_open' && input.source?.assetId) return { ...input, source:{ ...input.source, assetId:resolve(input.source.assetId) } };
    if (name === 'audio_compare' && Array.isArray(input.items)) return { ...input, ...(input.background && {background:{ ...input.background, assetId:resolve(input.background.assetId) }}), items: input.items.map((i: any) => i && { ...i, assetId: resolve(i.assetId) }) };
    if (ASSET_ID_OPERATIONS.has(name)) return { ...input, id: resolve(input.id) };
    if ((name === 'recipe_plan' || name === 'recipe_export' || name === 'set_playground' || name === 'audio_check' || name === 'review_choose') && Array.isArray(input.assetIds)) return { ...input, assetIds: input.assetIds.map(resolve) };
    if ((name === 'review_create' || name === 'review_update' || name === 'review_complete') && input.content && typeof input.content === 'object' && Array.isArray(input.content.cues)) {
      const cue = (c: any) => !c || typeof c !== 'object' ? c : {
        ...c,
        ...(Array.isArray(c.candidates) ? { candidates: c.candidates.map((k: any) => k && typeof k === 'object' ? { ...k, assetId: resolve(k.assetId) } : k) } : {}),
        ...(c.referenceId != null ? { referenceId: resolve(c.referenceId) } : {}),
        ...(Array.isArray(c.selectedAssetIds) ? { selectedAssetIds: c.selectedAssetIds.map(resolve) } : {}),
        ...(c.selectedAssetId != null ? { selectedAssetId: resolve(c.selectedAssetId) } : {})
      };
      return { ...input, content: { ...input.content, cues: input.content.cues.map(cue) } };
    }
    return raw;
  }
  private async execute(name: OperationName, raw: unknown, origin: 'user' | 'agent'): Promise<unknown> {
    const definition = operationDefinitions[name];
    const parsed = definition.schema.safeParse(this.resolveAssetRefs(name, this.projectSession(definition.schema, raw)));
    if (!parsed.success) {
      const shape = (definition.schema as { shape?: Record<string, unknown> }).shape;
      throw new WorkbenchError('INVALID_ARGUMENTS', parsed.error.issues.map(i => {
        const path = i.path.join('.'), hint = i.path.length === 1 ? FIELD_HINTS[String(i.path[0])] : undefined;
        const accepted = i.code === 'unrecognized_keys' && !i.path.length && shape ? `; ${name} accepts ${Object.keys(shape).join(', ')}` : '';
        return `${path ? `${path}: ` : ''}${i.message}${hint ? ` (${hint})` : ''}${accepted}`;
      }).join('; '));
    }
    const a = parsed.data as Record<string, any>;
    const s = this.service, store = s.store;
    if (a.projectId) store.project(a.projectId);
    if (a.sessionId && store.conversation(a.sessionId).projectId !== a.projectId) throw new WorkbenchError('NOT_FOUND', 'Session not found in project.');
    if (Object.hasOwn(recipeDefinitions,name)) return this.recipes.call(origin,...[name,a] as RecipeCall);
    if (Object.hasOwn(deliveryDefinitions,name)) return this.delivery.call(origin,...[name,a] as DeliveryCall);
    if (Object.hasOwn(batchDefinitions,name)) return this.families.call(origin,...[name,a] as BatchCall);
    if (Object.hasOwn(designDefinitions,name)) return this.designs.call(origin,...[name,a] as DesignCall);
    if (Object.hasOwn(processDefinitions,name)) return this.processing.call(origin,...[name,a] as ProcessCall);
    if (Object.hasOwn(samplingDefinitions, name)) return this.sampling.call(origin,...[name,a] as SamplingCall);
    if (Object.hasOwn(arrangementOperationDefinitions, name)) return this.arrangements.call(name, a, origin);
    const review = () => store.review(a.reviewId, a.projectId);
    const sessionJobs = () => store.jobs(a.projectId).filter(j => !a.sessionId || j.conversationId === a.sessionId);
    const getJobs = () => a.jobIds.map((id: string) => { const job = sessionJobs().find(j => j.id === id); if (!job) throw new WorkbenchError('NOT_FOUND', 'Job not found in session.'); return job; });
    switch (name) {
      case 'workshop_jobs': return a.jobId ? this.workshop.get(a.projectId, a.jobId) : this.workshop.list(a.projectId, a.limit);
      case 'workshop_wait': return this.workshop.wait(a.projectId, a.jobId, a.wait);
      case 'workshop_cancel': return this.workshop.cancel(a.projectId, a.jobId);
      case 'ingest_media': {
        const input = a as SourceJob;
        return this.workshop.submit(name, 'Import media', input, job => ingest(s, input, job));
      }
      case 'source_attribution': {
        const asset = store.asset(a.id, a.projectId), info = asset.acquisition;
        if (!info) throw new Error('Select an imported source or recording.');
        const history = info.attributionHistory ?? [];
        if (a.expectedRevision !== history.length) throw new WorkbenchError('REVISION_CONFLICT', 'Source attribution has changed. Read the asset again.');
        if (a.attribution.url) a.attribution.url = safeUrl(a.attribution.url);
        return store.updateAsset(asset.id, { acquisition: { ...info, attribution: a.attribution, attributionHistory: [...history, { at: new Date().toISOString(), prior: info.attribution }] } }, a.projectId);
      }
      case 'export_source': return exportSource(s.media.root, store.asset(a.id, a.projectId), a.destination);
      case 'recording_request':
      case 'recording_open': {
        const request = name === 'recording_request' ? this.recordings.create(a as RecordingBrief) : this.recordings.get(a.projectId, a.recordingId);
        if (name === 'recording_request' && !a.open) return { ...request, ui: { status: 'skipped' } };
        try {
          await this.ui.send({ action: 'record', projectId: a.projectId, sessionId: store.ensureConversation(a.projectId), recordingId: request.id });
          return { ...request, ui: { status: 'opened' } };
        } catch (error) {
          return { ...request, ui: { status: 'failed', message: error instanceof Error ? error.message : 'Cannot open the recording panel.' } };
        }
      }
      case 'recording_list': return this.recordings.list(a.projectId, a.status);
      case 'recording_finish': return this.recordings.finish(a.projectId, a.recordingId, a.expectedRevision, a.status, a.notes);
      case 'recording_wait': {
        const current = () => this.recordings.get(a.projectId, a.recordingId);
        const ready = () => { const r = current(); return r.status !== 'pending' || (a.afterRevision !== undefined && r.revision > a.afterRevision); };
        await this.waitUntil(ready, a.wait * 1000);
        return { ...current(), timedOut: !ready() };
      }
      case 'status': { const settings = await s.settings(); return { version: 1, ready: true, elevenLabsReady: settings.elevenLabsReady, musicProviders: settings.musicProviders, activeMusicId: settings.activeMusicId, voiceProviders: settings.voiceProviders, activeVoiceId: settings.activeVoiceId, providerKeys: settings.providerKeys }; }
      case 'guidance': { const settings = await s.settings(); return { version: 1, hash: createHash('sha256').update(JSON.stringify(guidanceDocuments)).digest('hex'), topics: Object.keys(guidanceDocuments), documents: selectGuidance(a.topics), providers: { effects: { kind: 'elevenlabs', model: 'latest', latestModel: (await s.listAudioModels({ kind: 'effect' })).latestModel, ready: settings.elevenLabsReady }, music: settings.musicProviders, activeMusicId: settings.activeMusicId, voiceProviders: settings.voiceProviders, activeVoiceId: settings.activeVoiceId, providerKeys: settings.providerKeys }, controls: { effects: z.toJSONSchema(generationSchema), music: z.toJSONSchema(musicToolSchema), voice: z.toJSONSchema(voiceToolSchema), midi: z.toJSONSchema(midiToolSchema) } }; }
      case 'workshop_open': {
        const target=await destination(s,this.sampling.docs,a as z.infer<typeof workshopOpen>);
        await this.ui.send({ action:'workshop', projectId:a.projectId,
          sessionId:this.ui.selection(a.projectId)?.sessionId??store.ensureConversation(a.projectId), workshop:target });
        return {status:'requested',...target};
      }
      case 'workspace_selection': {
        const changed = () => { const current = this.ui.selection(a.projectId); return !!current && current.cursor !== a.after; };
        if (a.wait) await this.waitUntil(changed, a.wait * 1000);
        return { selection: this.ui.selection(a.projectId), changed: changed() };
      }
      case 'projects_list': return store.projects();
      case 'project_delete': this.recordings.checkIdle(); s.deleteWorkspace(a.projectId); return { deleted: true };
      case 'session_delete': s.deleteWorkspace(a.projectId, a.sessionId); return { deleted: true };
      case 'project_get': return store.project(a.projectId);
      case 'project_create': return store.createProject(a.name);
      case 'project_rename': return store.renameProject(a.projectId, a.name);
      case 'sessions_list': return store.conversations(a.projectId);
      case 'session_create': return store.renameConversation(store.createConversation(a.projectId), a.title, origin === 'user' ? 'user' : 'assistant');
      case 'session_get': return { session: store.conversation(a.sessionId), playground: store.playground(a.projectId)[a.projectId] ?? [], jobs: sessionJobs() };
      case 'rename_session': return store.renameConversation(a.sessionId, a.title, origin === 'user' ? 'user' : 'assistant');
      case 'list_voices': return s.listVoices(a as unknown as import('../shared/types').VoiceListInput);
      case 'list_voice_models': return s.listVoiceModels(a as unknown as import('../shared/types').VoiceModelListInput);
      case 'list_audio_models': return s.listAudioModels(a as unknown as import('../shared/types').AudioModelListInput);
      case 'generate_sounds': case 'generate_music': case 'generate_voice': case 'compose_midi': {
        const id = `external:${a.requestId}`;
        const sessionId = a.sessionId ?? store.requestSession(id, a.projectId) ?? store.ensureConversation(a.projectId);
        if (store.beginExternal(id, a.projectId, sessionId, name, canonical(a.input))) {
          try {
            if (name === 'generate_sounds') await s.generate(sessionId, a.input, id);
            else if (name === 'generate_music') await s.generateMusic(sessionId, { ...a.input, kind: 'music' }, id);
            else if (name === 'compose_midi') await s.generateMidi(sessionId, { ...a.input, kind: 'midi' }, id);
            else await s.generateVoice(sessionId, { ...a.input, kind: 'voice' }, id);
            store.finishExternal(id);
          } catch (e) { store.finishExternal(id, e instanceof Error ? e.message : 'Admission failed.'); }
        }
        const result = store.externalRequest(id);
        return { requestId: a.requestId, ...result, jobs: result.jobIds.map(id => store.job(id)) };
      }
      case 'inspect_jobs': return sessionJobs();
      case 'jobs_wait': { await this.waitUntil(() => getJobs().every((j: { status: string }) => !['queued', 'running'].includes(j.status)), a.timeoutMs); return { jobs: getJobs() }; }
      case 'cancel_job': { if (!sessionJobs().some(j => j.id === a.id)) throw new WorkbenchError('NOT_FOUND', 'Job not found in session.'); s.cancelJob(a.id); return store.job(a.id); }
      case 'search_assets': {
        const moments = a.query.trim() || a.origin || a.observationsOnly || a.compact || a.limit || a.offset!==undefined
          ? store.moments(a.query,a.projectId) : undefined;
        const found = store.search(a.query, a.projectId, moments?.keys() ?? []);
        const matches = (id: string) => (moments?.get(id) ?? []).filter(n=>(!a.origin || n.origin===a.origin) && (!a.observationsOnly || n.kind==='observation'));
        const filtered = found.filter(asset=>{
          const r=asset.arrangementRender, stem=r?.stem;
          return (!a.kind || a.kind===asset.kind) && (!a.parentId || asset.parentId===a.parentId) &&
            (a.minSeconds===undefined || (asset.duration!==null && asset.duration>=a.minSeconds)) &&
            (a.maxSeconds===undefined || (asset.duration!==null && asset.duration<=a.maxSeconds)) &&
            (!a.role || asset.tags.includes(a.role) || (r && ((stem ?? 'mix')===a.role || r.record.document.tracks.some(t=>t.id===stem && t.role===a.role)))) &&
            (!a.review || a.review===asset.review) && (!a.tags || a.tags.every((tag:string)=>asset.tags.includes(tag))) &&
            (!(a.origin || a.observationsOnly) || matches(asset.id).length>0);
        });
        if (!a.compact && a.limit===undefined && a.offset===undefined) return filtered;
        const start=a.offset ?? 0, end=start+(a.limit ?? 24);
        const items=filtered.slice(start,end).map(asset=>{
          const {id,name,kind,duration,tags,review,parentId,hash,arrangementRender:r}=asset;
          const notes=matches(id);
          return {id,name,kind,duration,tags,review,parentId,hash, ...(r && { arrangementId:r.record.id, revision:r.record.revision,seed:r.seed,role:r.stem ?? 'mix' }),
            momentCount:notes.length, moments:notes.slice(0,4).map(n=>({...n, sourceStartSeconds:n.sourceFrame/n.sampleRate, sourceEndSeconds:n.sourceEndFrame===undefined?undefined:n.sourceEndFrame/n.sampleRate}))};
        });
        return {items,total:filtered.length,nextOffset:end<filtered.length?end:null};
      }
      case 'inspect_asset': { const asset = store.asset(a.id, a.projectId); return { ...asset, filePath: s.media.path(asset) }; }
      case 'update_asset': s.updateAsset(a.id, a.patch, a.projectId); return store.asset(a.id, a.projectId);
      case 'import_audio': { if (a.paths.some((entry: string | { path: string }) => !isAbsolute(typeof entry === 'string' ? entry : entry.path))) throw new WorkbenchError('INVALID_PATH', 'Import paths must be absolute.'); return s.importFiles(a.sessionId ?? store.ensureConversation(a.projectId), a.paths, a.kind); }
      case 'set_playground': store.setProjectPlayground(a.projectId, a.assetIds); return { assetIds: store.playground(a.projectId)[a.projectId] };
      case 'analyze_audio': return s.analyzeAudio(a.id, a.input, a.projectId);
      case 'find_loop_points': return s.findLoopPoints(a.id, a.input, a.projectId);
      case 'trim_asset': return s.trimAsset(a.sessionId ?? store.ensureConversation(a.projectId), a.id, a.input);
      case 'spectrogram_view': { const { png, mapping } = await s.media.spectrogram(store.asset(a.id, a.projectId), a.input); return { mapping, media: { type: 'image', mimeType: 'image/png', data: png.toString('base64') } }; }
      case 'audio_listen': return listen(s, a.projectId, a.id, a.input);
      case 'audio_compare': return compare(s, parsed.data as z.infer<typeof compareSchema>);
      case 'review_annotate': return annotate(s, parsed.data as z.infer<typeof annotationSchema>, origin);
      case 'review_list': return store.reviews(a.projectId, a.status);
      case 'review_get': return review();
      case 'review_history': review(); return store.reviewHistory(a.reviewId, a.projectId);
      case 'review_create': {
        const created = store.saveReview(a.projectId, a.content, origin);
        if (!a.open) return { ...created, ui: { status: 'skipped' } };
        // Persistence succeeded even if the renderer cannot accept the navigation.
        // Return its identity so callers can retry opening without duplicating it.
        try {
          await this.ui.send({ action: 'open', projectId: a.projectId, sessionId: store.ensureConversation(a.projectId), reviewId: created.id });
          return { ...created, ui: { status: 'opened' } };
        } catch (error) {
          return { ...created, ui: { status: 'failed', code: error instanceof WorkbenchError ? error.code : 'UI_FAILED', message: error instanceof Error ? error.message : 'Could not open review.' } };
        }
      }
      case 'review_choose': {
        const current = review();
        const cue = current.cues.find(c=>c.key===a.cueKey);
        if (!cue) throw new WorkbenchError('NOT_FOUND','No such cue in this review.');
        if ((a.rejectAll && a.assetIds.length) || (a.multiple===false && a.assetIds.length>1))
          throw new WorkbenchError('INVALID_ARGUMENTS','Check the selection mode and candidate count.');
        const multiple = a.multiple ?? (cue.selectedAssetIds !== undefined || a.assetIds.length>1);
        const content = boardInputSchema.parse({title:current.title,cues:current.cues.map(c=>c===cue ?
          {...c,...selection(a.assetIds,multiple,a.rejectAll)} : c)});
        return store.saveReview(a.projectId,content,origin,a.reviewId,a.expectedRevision);
      }
      case 'review_update': review(); return store.saveReview(a.projectId, a.content, origin, a.reviewId, a.expectedRevision);
      case 'review_complete': review(); return store.saveReview(a.projectId, a.content, origin, a.reviewId, a.expectedRevision, 'completed');
      case 'review_reopen': review(); return store.saveReview(a.projectId, undefined, origin, a.reviewId, a.expectedRevision, 'active');
      case 'review_wait': {
        // Without a cursor, wait for what happens next. Filtering by origin skips the caller's own saves.
        const after = a.afterRevision ?? review().revision;
        const events = () => review().revision > after ? reviewEvents(store.reviewHistory(a.reviewId, a.projectId, after), after, a.from) : [];
        const ready = () => a.until === 'completed' ? review().status === 'completed' : events().length > 0;
        await this.waitUntil(ready, a.wait * 1000);
        const found = events();
        return { review: review(), events: found, cursor: found.at(-1)?.revision ?? after, timedOut: !ready() } satisfies ReviewWait;
      }
      case 'review_open': review(); return this.ui.send({ action: 'open', projectId: a.projectId, sessionId: store.ensureConversation(a.projectId), reviewId: a.reviewId });
      case 'playback_status': return this.ui.state(a.sessionId ?? this.ui.selection(a.projectId)?.sessionId ?? store.ensureConversation(a.projectId));
      case 'export_asset': return this.exporter.asset(store.asset(a.id, a.projectId), a.destination, a.format, a.overwrite, a.oggQuality);
      case 'export_review': { const r = review(); if (r.revision !== a.expectedRevision) throw new WorkbenchError('REVISION_CONFLICT', 'Read the current review before exporting.'); return this.exporter.review(r, a.destination, a.format, a.oggQuality); }
    }
  }
  private async waitUntil(done: () => boolean, timeout: number) {
    const until = Date.now() + timeout;
    while (!this.stopped && !done() && Date.now() < until) await new Promise(resolve => setTimeout(resolve, Math.min(250, until - Date.now())));
  }
}
/** Saved revisions after `after`, described as events. `history` starts at revision `after` so each event has its predecessor. */
function reviewEvents(history: ReviewBoard[], after: number, from: 'user' | 'any'): ReviewEvent[] {
  return history.flatMap((board, i) => {
    if (board.revision <= after || (from === 'user' && board.origin !== 'user')) return [];
    const previous = history[i - 1];
    const kind = !previous ? board.revision === 1 ? 'created' : 'saved' : previous.status === board.status ? 'saved' : board.status === 'completed' ? 'completed' : 'reopened';
    const prior = new Map(previous?.cues.map(cue => [cue.key, cue]));
    const changes = new Set<string>();
    for (const cue of board.cues) {
      if (JSON.stringify(cue) !== JSON.stringify(prior.get(cue.key))) changes.add(cue.key);
      prior.delete(cue.key);
    }
    for (const key of prior.keys()) changes.add(key);
    for (const note of board.annotations ?? []) if (note.revision === board.revision) changes.add(note.cueKey);
    return [{ revision: board.revision, origin: board.origin, at: board.updatedAt, kind, status: board.status, cues: [...changes] }];
  });
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  return JSON.stringify(value);
}
