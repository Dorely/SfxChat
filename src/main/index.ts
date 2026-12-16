import { Operations } from './operations';
import { startBrowserHost } from './browser-host';
import { Exporter } from './exporter';
import { startBridge, operationError } from './bridge';
import { RendererPort } from './ui-port';
import { installIntegration } from '../shared/install';
import { helperName, runtimeName, windows } from '../shared/platform';
import { WorkbenchError } from '../shared/workbench';
import { createHash, randomUUID } from 'node:crypto';
import { app, BrowserWindow, dialog, ipcMain, protocol, safeStorage, shell } from 'electron';
import { join } from 'node:path';
import { mkdir, readFile } from 'node:fs/promises';
import { Store } from './store';
import { AUDIO_MIME, MediaLibrary } from './media';
import { decodeAudio, renderClip, setOggDecoder } from './audio';
import { MidiRenderer } from './midi-render';
import { loadSoundfont } from './soundfont';
import { midiDurationSeconds } from '../shared/midi';
import { WorkbenchService, type ServicePorts } from './service';
import { SecureStore } from './providers/secrets';
import { CodexAuth } from './providers/auth';
import { CodexClient, DEFAULT_MODEL } from './providers/codex';
import { resolveChatModel } from '../shared/chat-models';
import { ElevenLabsClient } from './providers/elevenlabs';
import { ElevenLabsModels, isModelAccessRejection } from './providers/elevenlabs-models';
import { LATEST_MODEL } from '../shared/elevenlabs-models';
import { ElevenLabsMusicClient } from './providers/elevenlabs-music';
import { GeminiMusicClient } from './providers/gemini-music';
import { ChatRegistry, type ResolvedChatTarget } from './chat-registry';
import { MusicRegistry } from './music-registry';
import { ProviderKeys } from './provider-keys';
import { VoiceRegistry } from './voice-registry';
import { VoiceClient } from './providers/voice';
import { VOICE_MODELS } from '../shared/voice-models';
import { AnthropicClient } from './providers/generic/anthropic';
import { ChatCompletionsClient, toChatMessages, toResponsesOutput } from './providers/generic/chat';
import { GenericResponsesClient } from './providers/generic/responses';
import { capabilityNote, toolsForModel } from './providers/generic/capabilities';
import { tools } from './assistant';
import { commandSchemas, idSchema } from './validation';
import { DiagnosticLog, redactText } from './diagnostics';
import { diagnosticError } from './providers/errors';

protocol.registerSchemesAsPrivileged([{ scheme: 'sfx-media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);
app.setName('SfxChat');
app.setPath('userData', join(app.getPath('appData'), 'SfxChat'));
const browserMode = !app.isPackaged && process.env.SFXCHAT_BROWSER === '1';
let browserHost: Awaited<ReturnType<typeof startBrowserHost>> | null = null;
let window: BrowserWindow | null = null;
let service: WorkbenchService | null = null;
let auth: CodexAuth | null = null;
let quitting = false;
let operations: Operations | null = null;
let bridge: Awaited<ReturnType<typeof startBridge>> | null = null;
let rendererPort: RendererPort | null = null;
let eventTimer: ReturnType<typeof setTimeout> | null = null;
const diagnostics = new DiagnosticLog(app.getPath('userData'));
const changed = () => {
  if (eventTimer) return;
  eventTimer = setTimeout(() => { eventTimer = null; if (window && !window.isDestroyed()) window.webContents.send('sfx:changed'); browserHost?.changed(); }, 40);
};
function safeError(error: unknown) {
  // Never surface upstream payloads, headers or arbitrary diagnostic objects.
  const text = error instanceof Error ? error.message : 'Operation failed.';
  return redactText(text);
}
function bytesResponse(bytes: Buffer, contentType: string, request: Request): Response {
  const headers: Record<string, string> = { 'content-type': contentType, 'accept-ranges': 'bytes', 'access-control-allow-origin': '*', 'cache-control': 'private, max-age=31536000, immutable' };
  const range = request.headers.get('range');
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) return new Response(null, { status: 416 });
    const start = match[1] ? Number(match[1]) : Math.max(0, bytes.length - Number(match[2]));
    const end = match[1] && match[2] ? Math.min(Number(match[2]), bytes.length - 1) : bytes.length - 1;
    if (start > end || start >= bytes.length) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${bytes.length}` } });
    return new Response(new Uint8Array(bytes.subarray(start, end + 1)), { status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${bytes.length}`, 'content-length': String(end - start + 1) } });
  }
  return new Response(new Uint8Array(bytes), { headers: { ...headers, 'content-length': String(bytes.length) } });
}
// Unpackaged launches (F5 debugging, `npm run dev`) share the library folder, and so the instance lock, with an
// installed or CLI-started owner. Quitting silently there leaves the debugger attached to a vanished process, so
// offer to close the running owner through its normal shutdown and take its place.
async function acquireInstanceLock(): Promise<boolean> {
  if (app.requestSingleInstanceLock()) return true;
  if (browserMode) { process.stderr.write('Close the existing SfxChat owner before starting browser development.\n'); app.exit(1); return false; }
  if (app.isPackaged) { app.quit(); return false; }
  await app.whenReady();
  const { response } = await dialog.showMessageBox({ type: 'question', title: 'SfxChat is already running', message: 'Another SfxChat instance owns the library.', detail: 'Close it and start this development build? The running instance shuts down the same way as quitting it.', buttons: ['Close it and continue', 'Cancel'], defaultId: 0, cancelId: 1, noLink: true });
  if (response === 0) {
    const until = Date.now() + 30_000;
    while (Date.now() < until) {
      if (app.requestSingleInstanceLock({ takeover: true })) return true;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    dialog.showErrorBox('SfxChat could not start', 'The running SfxChat instance did not close. Close it and start again.');
  }
  app.quit(); return false;
}
void acquireInstanceLock().then(acquired => {
  if (!acquired) return;
  app.on('second-instance', (_event, _argv, _directory, data) => {
    if (quitting) return;
    if ((data as { takeover?: unknown } | null)?.takeover === true) { diagnostics.record('app.taken_over', {}); app.quit(); return; }
    if (window && !window.isDestroyed()) { window.show(); window.focus(); }
  });
  void app.whenReady().then(async () => {
    const root = app.getPath('userData'); await mkdir(root, { recursive: true });
    diagnostics.record('app.started', { version: app.getVersion(), packaged: app.isPackaged });
    const store = new Store(join(root, 'library.sqlite'), changed);
    const media = new MediaLibrary(join(root, 'originals'), join(root, 'chat-media'));
    const secrets = new SecureStore({ directory: join(root, 'secrets'), encrypt: value => safeStorage.encryptString(value), decrypt: value => safeStorage.decryptString(value), isAvailable: () => safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text') });
    auth = new CodexAuth({ store: secrets, openExternal: url => shell.openExternal(url), onChange: status => { if (status.error) diagnostics.record('auth.failed', { message: status.error }); changed(); } });
    let credentialError: string | null = null;
    try { await auth.initialize(); } catch (error) { credentialError = safeError(error); }
    const codex = new CodexClient(); const eleven = new ElevenLabsClient();
    const elevenMusic = new ElevenLabsMusicClient(); const geminiMusic = new GeminiMusicClient();
    const providerKeys = new ProviderKeys(store, secrets);
    const registry = new ChatRegistry(store, secrets, providerKeys);
    const elevenModels = new ElevenLabsModels();
    const music = new MusicRegistry(store, providerKeys, elevenModels);
    const voiceClient = new VoiceClient();
    const voice = new VoiceRegistry(store, providerKeys, id => voiceClient.latest(id));
    /**
     * Runs an ElevenLabs request on a pinned model, or on the newest model when none is
     * pinned. A definite refusal of the model itself (nothing generated or billed) moves an
     * automatic request to the next newest model; the result records the model used.
     */
    const onLatest = async <T>(kind: 'effect' | 'music', requested: string | undefined, key: string, run: (model: string) => Promise<T>): Promise<T> => {
      if (requested && requested !== LATEST_MODEL) return run(requested);
      const order = await elevenModels.automatic(kind, key);
      for (let index = 0; ; index++) {
        try { return await run(order[index]!); }
        catch (error) {
          if (index + 1 >= order.length || !isModelAccessRejection(error)) throw error;
          elevenModels.markRefused(kind, order[index]!, key);
          diagnostics.record('provider.model_refused', { kind, model: order[index], next: order[index + 1] });
        }
      }
    };
    const model = () => resolveChatModel(store.setting('chat-model', DEFAULT_MODEL));
    const listeningTarget = (target: ResolvedChatTarget) => {
      const audio = target.kind === 'anthropic' ? false : target.record?.audio ?? 'unknown';
      const identity = [target.selectionId, target.kind, target.provider?.id, target.provider?.baseUrl, target.slug, audio];
      return { key: createHash('sha256').update(JSON.stringify(identity)).digest('hex'), label: target.modelLabel, audio };
    };
    const livePorts: ServicePorts = {
      listeningTarget: async () => listeningTarget(await registry.resolveActive()),
      settings: async () => {
        let keys: import('../shared/types').ProviderKeyStatus[] = [];
        try { keys = await providerKeys.status(); } catch (error) { credentialError = safeError(error); }
        const elevenLabsReady = keys.find(k => k.id === 'elevenlabs')?.ready ?? false;
        const geminiReady = keys.find(k => k.id === 'gemini')?.ready ?? false;
        const active = registry.activeSelection();
        return { codexReady: auth!.status.ready, loginPending: auth!.status.pending, elevenLabsReady, geminiReady, providerKeys: keys, voiceProviders: await voice.entries(keys), activeVoiceId: voice.activeId(), secureStorageAvailable: await secrets.available(), model: model(), error: auth!.status.error ?? credentialError, chatModels: registry.options(), activeChat: active, providers: registry.providers(), musicProviders: await music.entries(keys), activeMusicId: music.activeId() };
      },
      chat: async options => {
        const target = await registry.resolveActive();
        if (listeningTarget(target).key !== options.target) throw new Error('Chat selection changed or is unavailable. Select the intended model again.');
        const timeout = AbortSignal.timeout(180_000);
        const signal = AbortSignal.any([options.signal, timeout]);
        if (target.kind === 'codex') {
          const filtered = toolsForModel({ vision: true, audio: 'unknown' }, tools) as unknown[];
          return codex.streamChat({ model: target.slug, input: options.input, instructions: options.instructions + '\nAudio input is unverified. Only report observations if you receive an audible attachment.', tools: filtered, effort: target.effort, token: await auth!.getAccessToken(), signal, onText: options.onText });
        }
        const key = target.provider ? await registry.providerKey(target.provider.id) : null;
        const capabilities = { vision: target.record?.vision ?? 'unknown', audio: listeningTarget(target).audio };
        const filtered = toolsForModel(capabilities, tools);
        const note = capabilityNote(capabilities);
        const instructions = note ? `${options.instructions}\n${note}` : options.instructions;
        if (target.kind === 'anthropic') {
          const maxTokens = target.record?.maxTokens ?? 8192;
          return new AnthropicClient({ baseUrl: target.provider!.baseUrl, apiKey: key }).streamChat({ model: target.slug, input: options.input, instructions, tools: filtered, maxTokens, signal, onText: options.onText });
        }
        if (target.kind === 'responses') {
          return new GenericResponsesClient({ baseUrl: target.provider!.baseUrl, apiKey: key }).streamChat({ model: target.slug, input: options.input, instructions, tools: filtered, effort: target.effort || undefined, signal, onText: options.onText });
        }
        const result = await new ChatCompletionsClient({ baseUrl: target.provider!.baseUrl, apiKey: key }).streamChat({ model: target.slug, messages: toChatMessages(options.input, instructions), tools: filtered, effort: target.effort || undefined, signal, onText: options.onText });
        return { output: toResponsesOutput(result.text, result.calls), calls: result.calls, usage: result.usage, requestId: result.requestId };
      },
      generateEffect: async (input, signal) => {
        const key = await providerKeys.get('elevenlabs');
        if (!key) throw new Error('Add your ElevenLabs API key in Settings first.');
        const timeout = AbortSignal.any([signal, AbortSignal.timeout(180_000)]);
        const result = await onLatest('effect', input.model, key, model => eleven.generateSound(input, model, key, timeout));
        return { ...result, format: 'mp3' as const, provider: 'ElevenLabs' };
      },
      generateMusic: async (input, signal) => {
        // The provider, model, and key resolve here rather than in tool arguments or the
        // renderer; every capability uses the one shared vendor key.
        const target = await music.resolve(input.providerId, input.model);
        const timeout = AbortSignal.any([signal, AbortSignal.timeout(600_000)]);
        if (target.provider.kind === 'elevenlabs-music') {
          const result = await onLatest('music', target.model, target.key, model => elevenMusic.compose(input, model, target.key, timeout));
          return { ...result, provider: target.provider.label };
        }
        const result = await geminiMusic.compose(input, target.model, target.key, timeout);
        return { ...result, provider: target.provider.label };
      },
      generateVoice: async (input, signal) => {
        if (!input.providerId) throw new Error('Queued voice request has no resolved provider.');
        const key = await providerKeys.get(input.providerId);
        if (!key) throw new Error('Save the shared provider API key in Settings first.');
        return voiceClient.generate(input, key, AbortSignal.any([signal, AbortSignal.timeout(600_000)]));
      },
      listVoices: async input => {
        const key = await providerKeys.get(input.providerId);
        if (!key) throw new Error('Save the shared provider API key in Settings first.');
        return voiceClient.list(input, key, AbortSignal.timeout(30_000));
      },
      listVoiceModels: async input => {
        const key = input.providerId === 'elevenlabs' ? await providerKeys.get(input.providerId) : '';
        const catalog = await voiceClient.models(input, key ?? '', AbortSignal.timeout(30_000));
        const defaults = voice.configuration(input.providerId);
        const followsLatest = defaults.model === LATEST_MODEL;
        return { ...catalog, defaultModel: followsLatest ? catalog.latestModel : defaults.model, defaultFollowsLatest: followsLatest, defaultVoiceId: defaults.voiceId };
      },
      listAudioModels: async input => {
        const key = await providerKeys.get('elevenlabs').catch(() => null);
        return elevenModels.catalog(input.kind, key, input.refresh);
      },
      validateVoiceTarget: async input => {
        if (!input.providerId) throw new Error('Choose a voice provider.');
        const key = await providerKeys.get(input.providerId);
        if (!key) throw new Error('Save the shared provider API key in Settings first.');
        await voiceClient.validateTarget(input, key, AbortSignal.timeout(30_000));
      },
      renderMidi: async (asset, input) => {
        const seconds = asset.midi?.durationSeconds ?? (asset.request?.kind === 'midi' ? midiDurationSeconds(asset.request.composition) : 0);
        if (!(seconds > 0)) throw new Error('This MIDI clip has no length to render.');
        const midi = await readFile(media.path(asset)), bank = await resolveSoundfont();
        if (createHash('sha256').update(midi).digest('hex') !== asset.hash) throw new Error('MIDI integrity check failed.');
        const wav = await midiRenderer.renderClip(midi, bank, { seconds });
        return { ...await renderClip(await decodeAudio(wav, 'wav'), input), bankHash: bank.hash };
      },
      renderMidiBytes: async (midi, seconds) => midiRenderer.renderClip(midi, await resolveSoundfont(), { seconds }),
      soundfont: async () => { const bank = await resolveSoundfont(); return { name: bank.name, hash: bank.hash, presets: bank.presets }; },
      safeError
    };
    service = new WorkbenchService(store, media, livePorts, changed, diagnostics);
    store.recover(); store.ensureConversation(store.activeProjectId());
    const agentRoot = app.isPackaged ? join(process.resourcesPath, 'agent') : join(__dirname, '../agent');
    rendererPort = new RendererPort(() => window, store, browserMode ? { available: () => browserHost?.available() ?? false, send: command => browserHost?.send(command) } : undefined);
    const helper = join(agentRoot, helperName);
    setOggDecoder(helper);
    const exporter = new Exporter(media, store, helper);
    const midiRenderer = new MidiRenderer(helper, join(root, 'midi-renders'));
    // The bundled General MIDI bank ships beside the app; a bank saved in Settings overrides it.
    const bundledSoundfont = app.isPackaged ? join(process.resourcesPath, 'soundfonts', 'GeneralUser-GS.sf2') : join(__dirname, '../../resources/soundfonts/GeneralUser-GS.sf2');
    const resolveSoundfont = async () => {
      const custom = store.setting('soundfont-path', '');
      if (custom) { try { return await loadSoundfont(custom); } catch (error) { diagnostics.record('soundfont.custom_failed', { error: diagnosticError(error) }); } }
      return await loadSoundfont(bundledSoundfont);
    };
    operations = new Operations(service, rendererPort, exporter, () => loadSoundfont(store.setting('soundfont-path', '') || bundledSoundfont));
    service.operation = (name, args) => operations!.call(name, args);
    bridge = await startBridge(root, helper, operations);
    const context = (id: string) => ({ projectId: store.conversation(id).projectId, sessionId: id });

    const serveMedia = async (request: Request): Promise<Response> => {
      try {
        const url = new URL(request.url);
        if (request.method !== 'GET') return new Response(null, { status: 404 });
        if (url.hostname === 'soundfont') return bytesResponse(await operations!.arrangements.bankBytes(store.activeProjectId(), url.pathname.slice(1)), 'application/octet-stream', request);
        if (url.hostname === 'sample') return bytesResponse(await media.samplePcm(store.asset(idSchema.parse(url.pathname.slice(1)), store.activeProjectId())), 'application/octet-stream', request);
        if (url.hostname === 'asset') {
          const id = idSchema.parse(url.pathname.slice(1)); const asset = store.asset(id, store.activeProjectId());
          // MIDI assets are symbolic; playback serves the synth render through the bundled bank.
          if (asset.format === 'mid') {
            const seconds = asset.midi?.durationSeconds ?? (asset.request?.kind === 'midi' ? midiDurationSeconds(asset.request.composition) : 0);
            if (!(seconds > 0)) return new Response(null, { status: 404 });
            const bytes = await midiRenderer.renderClip(await readFile(media.path(asset)), await resolveSoundfont(), { seconds });
            return bytesResponse(bytes, 'audio/wav', request);
          }
          const bytes = await readFile(media.path(asset));
          return bytesResponse(bytes, AUDIO_MIME[asset.format], request);
        }
        if (url.hostname === 'chat') {
          const [messageId, attachmentId] = url.pathname.slice(1).split('/');
          if (!messageId || !attachmentId) return new Response(null, { status: 404 });
          const message = store.message(idSchema.parse(messageId), store.activeProjectId());
          const attachment = (message.attachments ?? []).find(entry => entry.id === idSchema.parse(attachmentId));
          if (!attachment) return new Response(null, { status: 404 });
          const bytes = await readFile(media.chatAttachmentPath(attachment.id, attachment.kind === 'image' ? 'png' : 'wav'));
          return bytesResponse(bytes, attachment.mediaType, request);
        }
        return new Response(null, { status: 404 });
      } catch { return new Response(null, { status: 404 }); }
    };
    protocol.handle('sfx-media', serveMedia);

    const handlers: Record<string, (...args: any[]) => unknown> = {
      operation: async (name, args) => { try { return { ok: true, result: await operations!.call(name, args, 'user') }; } catch (e) { return operationError(e); } },
      installIntegration: async input => {
        try {
          // An AppImage mounts at a new temporary path on every launch, so agent configs would point nowhere.
          if (process.env.APPIMAGE) throw new WorkbenchError('UNSUPPORTED_INSTALL', 'Agent integration needs a stable install path. Install the .deb package to connect agents.');
          return { ok: true, result: await installIntegration(input, join(agentRoot, runtimeName), join(agentRoot, 'cli.cjs')) };
        } catch (e) { return operationError(e); }
      },
      chooseDirectory: async () => { const result = await dialog.showOpenDialog(window!, { properties: ['openDirectory'] }); return result.canceled ? null : result.filePaths[0]; },
      uiReady: () => rendererPort!.markReady(), uiAcknowledge: (id, error) => rendererPort!.acknowledge(id, error),
      playbackReport: (id, state) => { store.requireConversation(id); rendererPort!.report(id, state); },
      snapshot: () => service!.snapshot(), createConversation: () => store.createConversation(),
      renameConversation: (id, title) => { store.renameConversation(id, title, 'user'); },
      createProject: name => { const project = store.createProject(name); store.setActiveProject(project.id); store.ensureConversation(project.id); return project; },
      renameProject: (id, name) => store.renameProject(id, name),
      setActiveProject: id => { store.setActiveProject(id); store.ensureConversation(id); },
      chatContext: (id, draft) => service!.chatContext(id, draft),
      openLogs: async () => { const directory = join(root, 'logs'); await mkdir(directory, { recursive: true }); const error = await shell.openPath(directory); if (error) throw new Error(error); },
      sendMessage: (id, text) => service!.sendMessage(id, text), cancelTurn: id => service!.cancelTurn(id),
      generate: (id, input) => operations!.call('generate_sounds', { ...context(id), requestId: randomUUID(), input }, 'user').then(requireAdmission), cancelJob: id => operations!.call('cancel_job', { ...context(store.job(id).conversationId), id }, 'user'),
      generateMusic: (id, input) => { const { kind: _kind, ...fields } = input; return operations!.call('generate_music', { ...context(id), requestId: randomUUID(), input: fields }, 'user').then(requireAdmission); },
      generateVoice: (id, input) => { const { kind: _kind, ...fields } = input; return operations!.call('generate_voice', { ...context(id), requestId: randomUUID(), input: fields }, 'user').then(requireAdmission); },
      listVoices: input => operations!.call('list_voices', input, 'user'),
      listVoiceModels: input => operations!.call('list_voice_models', input, 'user'),
      listAudioModels: input => operations!.call('list_audio_models', input, 'user'),
      saveVoiceProvider: async input => {
        if (input.id === 'elevenlabs') {
          const key = await providerKeys.get(input.id);
          if (key) await voiceClient.validateTarget({ kind: 'voice', providerId: input.id, model: input.model, voiceId: input.voiceId, text: 'Configuration validation' }, key, AbortSignal.timeout(30_000));
          else if (!VOICE_MODELS.elevenlabs.some(m => m.id === input.model)) throw new Error('Save the shared key and discover this model before selecting it as a default.');
        }
        if (quitting) throw new Error('SfxChat is closing.');
        voice.save(input); changed();
      }, setActiveVoice: id => { voice.setActive(id); changed(); },
      saveProviderKey: async (id, key) => { await providerKeys.save(id, key); credentialError = null; changed(); },
      selectProviderKey: async (id, candidateId) => { await providerKeys.select(id, candidateId); credentialError = null; changed(); },
      updateAsset: (id, patch, conversationId) => operations!.call('update_asset', { ...context(conversationId ?? store.ensureConversation(store.activeProjectId())), id, patch }, 'user'),
      analyzeAudio: (id, input) => operations!.call('analyze_audio', { projectId: store.activeProjectId(), id, input }, 'user'), trimAsset: (conversationId, id, input) => operations!.call('trim_asset', { ...context(conversationId), id, input }, 'user'),
      previewTrim: (id, input) => service!.previewTrim(id, input, store.activeProjectId()),
      previewSeam: (id, input) => service!.previewSeam(id, input, store.activeProjectId()),
      spectrogram: (id, input) => service!.spectrogram(id, input, store.activeProjectId()),
      midiNotes: id => service!.midiNotes(id, store.activeProjectId()),
      previewMidi: composition => service!.previewMidi(composition),
      saveMidiEdit: (conversationId, id, composition, name) => service!.saveMidiEdit(conversationId, id, composition, name),
      soundfontInfo: () => service!.soundfont(),
      setPlayground: (id, ids) => operations!.call('set_playground', { projectId: context(id).projectId, assetIds: ids }, 'user'),
      searchAssets: query => operations!.call('search_assets', { projectId: store.activeProjectId(), query }, 'user'),
      importAudio: async (id, kind) => {
        const result = await dialog.showOpenDialog(window!, { title: 'Import audio', filters: [{ name: 'Audio or MIDI', extensions: ['wav', 'mp3', 'ogg', 'mid', 'midi'] }], properties: ['openFile', 'multiSelections'] });
        if (!result.canceled) await operations!.call('import_audio', { ...context(id), paths: result.filePaths, kind: kind ?? 'effect' }, 'user');
      },
      exportAsset: async (id, format = 'original', oggQuality = 5) => {
        const asset = store.asset(id, store.activeProjectId());
        const extension = format === 'original' ? asset.format : format;
        const result = await dialog.showSaveDialog(window!, { title: 'Export audio', defaultPath: `${asset.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')}.${extension}`, filters: [{ name: format === 'original' ? 'Original audio' : format === 'wav' ? 'PCM WAV' : 'Ogg Vorbis', extensions: [extension] }] });
        // The native save dialog already confirmed replacing an existing file.
        if (!result.canceled && result.filePath) await operations!.call('export_asset', { projectId: asset.projectId, id, destination: result.filePath, format, oggQuality, overwrite: true }, 'user');
      },
      startLogin: () => auth!.startLogin(), cancelLogin: () => auth!.cancelLogin(), logout: () => auth!.logout(),
      saveModel: value => { const resolved = resolveChatModel(value); store.setSetting('chat-model', resolved); registry.setActive(`codex:${resolved}`, registry.activeSelection().effort || 'medium'); },
      saveChatProvider: async input => { const provider = await registry.saveProvider(input); changed(); return provider; },
      deleteChatProvider: async id => { await registry.deleteProvider(id); changed(); },
      listChatModels: providerId => registry.listModels(providerId),
      testChatModel: input => registry.testModel(input),
      saveChatModel: async input => { const record = await registry.saveModel(input); changed(); return record; },
      deleteChatModel: async id => { await registry.deleteModel(id); changed(); },
      setActiveChat: input => { const selection = registry.setActive(input.modelId, input.effort); store.setSetting('chat-model', selection.modelId.startsWith('codex:') ? selection.modelId.slice(6) : selection.modelId); changed(); return selection; },
      saveMusicProvider: async input => { const provider = await music.saveProvider(input); changed(); return provider; },
      deleteMusicProvider: async id => { await music.deleteProvider(id); changed(); },
      setActiveMusic: id => { const active = music.setActive(id); changed(); return active; }
    };
    const invoke = async (method: unknown, rawArgs: unknown) => {
      if (quitting) throw new Error('SfxChat is closing.');
      if (typeof method !== 'string' || !Object.hasOwn(commandSchemas, method)) throw new Error('Unknown application operation.');
      const parsed = commandSchemas[method as keyof typeof commandSchemas].safeParse(rawArgs);
      if (!parsed.success) throw new Error('Invalid operation arguments.');
      try { return await handlers[method](...parsed.data); } catch (error) {
        const reference = diagnostics.record('operation.failed', { method, error: diagnosticError(error) });
        throw new Error(`${safeError(error)}${reference ? `\nDiagnostic reference: ${reference}. Open Settings → Open diagnostic logs for details.` : ''}`);
      }
    };
    ipcMain.handle('sfx:call', async (event, method: unknown, rawArgs: unknown) => {
      if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) throw new Error('Untrusted application request.');
      return invoke(method, rawArgs);
    });
    if (browserMode) {
      browserHost = await startBrowserHost({ directory: join(__dirname, '../renderer'), invoke, media: serveMedia, disconnected: () => rendererPort?.unavailable(), shutdown: () => app.quit() });
      process.stdout.write(`SfxChat browser: ${browserHost.url}\n`);
      service.pump(); return;
    }
    const iconName = windows ? 'icon.ico' : 'icon.png';
    const icon = app.isPackaged ? join(process.resourcesPath, iconName) : join(__dirname, '../../resources', iconName);
    window = new BrowserWindow({ width: 1440, height: 940, minWidth: 1000, minHeight: 650, title: 'SfxChat', icon, backgroundColor: '#191b19', show: false, webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
    window.removeMenu();
    window.on('hide', () => rendererPort?.stopForVisibility());
    window.on('minimize', () => rendererPort?.stopForVisibility());
    window.on('closed', () => rendererPort?.unavailable());
    window.webContents.on('render-process-gone', () => rendererPort?.unavailable());
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('render-process-gone', (_event, details) => diagnostics.record('renderer.stopped', { reason: details.reason, exitCode: details.exitCode }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    window.on('ready-to-show', () => window?.show());
    const devUrl = process.env.ELECTRON_RENDERER_URL;
    if (!app.isPackaged && devUrl) await window.loadURL(devUrl); else await window.loadFile(join(__dirname, '../renderer/index.html'));
    service.pump();
  }).catch(error => { diagnostics.record('app.start_failed', { error: diagnosticError(error) }); dialog.showErrorBox('SfxChat could not start', safeError(error)); app.exit(1); });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', event => {
    if (quitting) return; event.preventDefault(); quitting = true;
    rendererPort?.unavailable();
    void Promise.all([browserHost?.close(), bridge?.close(), operations?.close(), service?.shutdown(), auth?.cancelLogin()]).finally(() => { if (eventTimer) clearTimeout(eventTimer); service?.store.close(); app.quit(); });
  });
});

function requireAdmission(value: unknown) { const result = value as { status: string; error?: string }; if (result.status !== 'admitted') throw new Error(result.error || 'Generation admission incomplete; inspect jobs before retrying.'); }
