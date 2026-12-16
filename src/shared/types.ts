import type { ReviewBoard, UiCommand, PlaybackState, OperationResponse, InstallationInput } from './workbench';
import type { MidiComposition, MidiSummary } from './midi';
export type Review = 'unreviewed' | 'accepted' | 'rejected';
export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'uncertain';
export type AssetKind = 'effect' | 'music' | 'voice' | 'midi';
export type AudioProviderId = 'elevenlabs' | 'gemini';
/** Who set a session title last: the app from the first message, the user, or the assistant. */
export type TitleSource = 'default' | 'user' | 'assistant';
export interface Project { id: string; name: string; createdAt: string }
export interface Conversation {
  id: string; title: string; createdAt: string; projectId: string;
  titleSource?: TitleSource;
}
/** Media a tool attached for the model, kept as an inspectable transcript record. */
export interface ChatAttachment {
  comparisonId?: string; target?: string;
  id: string; kind: 'image' | 'audio'; label: string; mediaType: string; bytes: number;
  startSeconds?: number; endSeconds?: number; duration?: number; sampleRate?: number;
}
export interface Message { id: string; conversationId: string; role: 'user' | 'assistant' | 'tool'; text: string; status: 'running' | 'completed' | 'failed' | 'cancelled'; createdAt: string; attachments?: ChatAttachment[] }
export interface Asset {
  id: string; projectId: string; name: string; description: string; tags: string[]; collections: string[];
  review: Review; feedback: string; source: 'generated' | 'imported' | 'edited' | 'authored'; kind: AssetKind;
  format: 'mp3' | 'wav' | 'ogg' | 'mid'; hash: string; bytes: number; duration: number | null;
  prompt: string; provider: string | null; model: string | null; requestId: string | null;
  request: AnyGenerationInput | null; usage: string | null; parentId: string | null; createdAt: string;
  providerPrompt?: string | null; lyrics?: string; edit?: TrimEdit;
  /** Where the sound repeats when looped; wins over a loop render's recorded region. */
  loopPoint?: AssetLoopPoint | null;
  /** Set when a generation's returned length missed its requested length by more than 0.5 s. */
  lengthCheck?: { requestedSeconds: number; returnedSeconds: number; note: string };
  /** Present on MIDI assets: tempo, meter, per-track instrument summary, and musical length. */
  midi?: MidiSummary;
  /** Set on a MIDI clip derived from another clip by editing its notes. */
  midiEdit?: MidiEdit;
  arrangementRender?: { record: import('./arrangement').ArrangementRecord; input: import('./arrangement-operations').RenderInput; sourceHashes: Record<string, string>; seed: number; stem?: string; diagnostics: unknown };
}
/** One file for import_audio: its absolute path and optional library metadata. */
export interface ImportEntry { path: string; name?: string; tags?: string[]; description?: string }
/**
 * A loop region in seconds on an existing file: read at import from a WAV smpl chunk or
 * Ogg LOOPSTART/LOOPLENGTH tags ('file'), or set with update_asset ('user'). A null end
 * loops to the file end; the audio before the start plays once as an intro.
 */
export interface AssetLoopPoint { startSeconds: number; endSeconds: number | null; source: 'file' | 'user' }
export interface TrimInput {
  startSeconds: number; endSeconds: number; fadeInMs?: number; fadeOutMs?: number; name?: string;
  /** Render a wrap-crossfaded loop instead of a plain cut; fades are not allowed with it. */
  loop?: boolean; crossfadeMs?: number;
  /** Loop render only: keep the source from here up to startSeconds as an intro that plays once. */
  introStartSeconds?: number;
  /** Loop render only: crossfade curve (default linear). */
  crossfadeShape?: 'linear' | 'equal-power';
  /** Loop render only: dB the loop end is louder than its start; the loop ramps gain down by this much across its length. */
  levelMatchDb?: number;
  /** Loop render only: ramp the level match over just the loop's last this many seconds instead of its whole length. */
  levelMatchSeconds?: number;
}
export interface TrimEdit {
  /** 1: loop renders were shortened by the crossfade (superseded); 2: loops keep their exact length. */
  kind: 'trim'; version: 1 | 2; sourceHash: string; sampleRate: number;
  startFrame: number; endFrame: number; fadeInFrames: number; fadeOutFrames: number;
  requested: TrimInput; decoder: string; outputEncoding: 'float32-wav';
  /** Version 2 adds the crossfade source, the kept intro's source frame, and the loop region [loopStartFrame, loopEndFrame) within the output. */
  loop?: { crossfadeFrames: number; outputFrames: number; crossfadeSource?: 'before-start' | 'after-end' | null; crossfadeShape?: 'linear' | 'equal-power'; levelMatchDb?: number; levelMatchFrames?: number; introStartFrame?: number; loopStartFrame?: number; loopEndFrame?: number };
}
export interface AudioAnalysisInput { startSeconds?: number; endSeconds?: number; bins?: number; events?: boolean; seamProbe?: { startSeconds?: number; endSeconds?: number }; musical?: boolean; tempoHint?: number; keyHint?: string }
export interface EventInterval {
  startFrame: number; endFrame: number; startSeconds: number; endSeconds: number;
  peak: number; rms: number;
}
export interface SeamProbe {
  startSeconds: number; endSeconds: number; startFrame: number; endFrame: number;
  windowSamples: number; discontinuity: number; rmsHead: number; rmsTail: number;
  correlation: number; suggestedOffsetFrames: number; bestCorrelation: number;
  searchFrames: number; zeroCrossAfterStart: number | null; zeroCrossBeforeEnd: number | null;
  note: string;
}
export interface AudioAnalysis {
  summary?: { peak: number; rms: number; clippedSamples: number; nearSilentFrames: number; silenceThreshold: number };
  version: 1; assetId: string; sourceHash: string; sampleRate: number; channels: number;
  totalFrames: number; duration: number; startFrame: number; endFrame: number;
  startSeconds: number; endSeconds: number; decoder: string;
  bins: { startFrame: number; endFrame: number; startSeconds: number; endSeconds: number; min: number; max: number; peak: number; rms: number }[];
  /** Onset/decay landmarks relative to the loudest 5 ms RMS window of the interval. */
  envelope?: {
    windowMs: number; peakSeconds: number | null; peakRmsDbfs: number | null; samplePeakDbfs: number | null;
    onset: { minus60Seconds: number | null; minus40Seconds: number | null; minus20Seconds: number | null };
    decay: { minus20Seconds: number | null; minus40Seconds: number | null; minus60Seconds: number | null };
  };
  events?: EventInterval[];
  seam?: SeamProbe;
  musical?: MusicalAnalysis;
  note: string;
}
export interface MusicalAnalysis {
  version: 1;
  tempo: { bpm: number; confidence: number; steady: boolean; beatResidualMs: number; hint?: number; hintDeviationPercent?: number } | null;
  meter: { beatsPerBar: number; assumed: true; downbeatConfidence: number };
  key: {
    label: string; tonic: string; mode: 'major' | 'minor'; correlation: number; confidence: number; alternatives: { label: string; correlation: number }[];
    /** The estimate's seven notes, the modes that share exactly those notes, and each note's relative strength (loudest 1). */
    scale: string[]; sameNotes: string[]; pitchClasses: { note: string; strength: number }[];
    /** How a keyHint key or mode fits the note strengths; rank and correlation only for major/minor hints. */
    hint?: { label: string; scale: string[]; correlation: number | null; rank: number | null; ofKeys: number; matchesEstimate: boolean; sameNotesAsEstimate: boolean; inScaleShare: number; estimateInScaleShare: number; weakScaleNotes: string[]; strongOutsideNotes: string[] };
  } | null;
  loudness: { integratedLufs: number | null; samplePeakDbfs: number | null };
  beats: number[]; bars: { number: number; seconds: number }[]; truncated: boolean;
  note: string;
}
export interface LoopSearchInput {
  mode?: 'auto' | 'music' | 'texture';
  /** Optional search region; candidates lie entirely inside it. */
  startSeconds?: number; endSeconds?: number;
  minSeconds?: number; maxSeconds?: number;
  minBars?: number; maxBars?: number;
  /** Expected tempo (BPM); centers the tempo estimate's prior. */
  tempoHint?: number;
  /** Music mode: only lengths that are whole multiples of this many bars (e.g. 4 or 8). */
  barMultiple?: number;
  /** Target loop length; replaces the min/max limits. Fine-tuned to the measured repeat unless exactLength. */
  lengthSeconds?: number; exactLength?: boolean;
  /** late ranks loops that end latest in the region first (among non-weak, non-rough candidates). */
  prefer?: 'quality' | 'late';
  /** false requires the loop to start at the beginning of the search region. */
  allowIntro?: boolean;
  count?: number;
}
export interface LoopCandidate {
  rank: number;
  startSeconds: number; endSeconds: number; startFrame: number; endFrame: number; lengthSeconds: number;
  /** What set the length: the bar grid, the measured repeat spacing near it, the caller (exact, or fine-tuned to the repeat), or 100 ms texture units. */
  lengthSource: 'beat-grid' | 'repeat-spacing' | 'requested' | 'requested-tuned' | 'texture-units';
  /** The caller's lengthSeconds, when given. */
  requestedLengthSeconds: number | null;
  /** Music mode: the length the bar grid alone gave. */
  gridLengthSeconds: number | null;
  /** Music mode: onset-envelope correlation between the context around the start and the same context one loop length later. */
  rhythmCorrelation: number | null;
  /** Tempo implied by whole bars over the final length. */
  impliedBpm: number | null;
  /** Bars spanned on the beat grid (fractional only for a requested length). */
  bars: number | null; startBar: number | null; endBar: number | null;
  introSeconds: number; outroSeconds: number;
  score: number;
  /** How strongly the music (rhythm and harmony; texture and level for textures) repeats one loop length later. */
  match: 'close' | 'partial' | 'weak';
  /** How cleanly the waveform joins at the wrap, rated apart from the repeat; the crossfade can smooth a rough seam. */
  seamMatch: 'smooth' | 'fair' | 'rough';
  similarity: { harmony: number | null; timbre: number; level: number; contextUnits: number };
  /** Frames the start moved from its grid position and the end from the planned end (start + set length); already included in startFrame/endFrame. */
  seam: {
    correlation: number; step: number; naturalStep: number; levelDeltaDb: number; startShiftFrames: number; endShiftFrames: number;
    /** Where a level difference of 1 dB or more sits: a local step at the seam, a wind-down over the loop's last levelChangeSeconds, or a gradual drift across the loop. */
    levelTrend: 'step' | 'wind-down' | 'gradual' | null; levelChangeSeconds: number | null;
  };
  /** Level match to render with (trim_asset levelMatchDb/levelMatchSeconds), or null when the ends already match within 1 dB; seconds null ramps across the whole loop. */
  recommendedLevelMatchDb: number | null; recommendedLevelMatchSeconds: number | null;
  recommendedCrossfadeMs: number;
  /** linear for music (correlated across the blend), equal-power for texture. */
  recommendedCrossfadeShape: 'linear' | 'equal-power';
  summary: string;
}
export interface LoopSearchResult {
  version: 1; assetId: string; sourceHash: string; mode: 'music' | 'texture';
  sampleRate: number; duration: number;
  tempo: MusicalAnalysis['tempo']; key: string | null; beatsPerBar: number | null;
  candidates: LoopCandidate[];
  note: string;
}
export interface LoopSeamInput { startSeconds: number; endSeconds: number; crossfadeMs?: number; crossfadeShape?: 'linear' | 'equal-power'; levelMatchDb?: number; levelMatchSeconds?: number; contextSeconds?: number }
export interface SpectrogramInput { startSeconds?: number; endSeconds?: number; width?: number; height?: number; freqScale?: 'log' | 'linear' }
export interface GenerationInput {
  kind?: 'effect'; prompt: string; count?: number; duration?: number | null; loop?: boolean;
  influence?: number;
  /** Exact ElevenLabs sound model to pin; omitted or "latest" uses the newest available model. */
  model?: string; parentId?: string | null; name?: string;
}
export interface MusicGenerationInput {
  kind: 'music'; prompt: string; count?: number; durationMs?: number | null; instrumental?: boolean;
  /** Local provider override; null or omitted uses the active music provider. */
  providerId?: string | null;
  /** Exact model for this request; omitted uses the provider's saved model, "latest" the newest. */
  model?: string; parentId?: string | null; name?: string;
}
export interface VoiceGenerationInput {
  kind: 'voice'; text: string; providerId?: AudioProviderId; model?: string; voiceId?: string;
  /** Optional prepared script; original text remains independently preserved. */
  providerText?: string; style?: string; stability?: number; similarity?: number; speed?: number;
  count?: number; name?: string; parentId?: string | null;
}
export interface MidiComposeInput {
  kind: 'midi';
  /** Short brief this clip responds to; kept as the asset prompt for search and regeneration context. */
  prompt: string;
  /** The notes themselves. This is the exact reproduction record; the app writes them to an SMF. */
  composition: MidiComposition;
  name?: string; parentId?: string | null;
}
export type AudioGenerationInput = GenerationInput | MusicGenerationInput | VoiceGenerationInput;
export type AnyGenerationInput = AudioGenerationInput | MidiComposeInput;
/** Note-level edit lineage for a MIDI clip derived from another clip. */
export interface MidiEdit {
  kind: 'midi-edit'; version: 1; sourceHash: string; ticksPerQuarter: number;
  requested: MidiComposition; outputEncoding: 'smf-1';
}
/** Bank metadata the studio's instrument picker needs; the local path stays in main. */
export interface SoundfontSummary { name: string; hash: string; presets: { bank: number; program: number; name: string }[] }
export interface VoiceProviderEntry { id: AudioProviderId; label: string; model: string; voiceId: string; ready: boolean; /** Exact model "latest" currently resolves to. */ resolvedModel: string }
export interface VoiceListInput { providerId: AudioProviderId; search?: string; language?: string; pageToken?: string }
export interface VoiceOption { id: string; name: string; description: string; labels: Record<string, string> }
export interface VoicePage { voices: VoiceOption[]; nextPageToken: string | null }
export interface VoiceModelListInput { providerId: AudioProviderId; refresh?: boolean }
export interface VoiceModelOption {
  id: string; label: string; note: string; maxCharacters: number | null;
  controls: { stability: boolean; similarity: boolean; speed: boolean; stabilityValues?: number[] };
  guidanceStatus: 'reviewed' | 'generic' | 'unavailable'; selectable: boolean;
  languages: { id: string; name: string }[]; description: string;
  requiresAlphaAccess: boolean | null; deprecated?: boolean; replacementModelId?: string;
}
export interface VoiceModelCatalog {
  providerId: AudioProviderId; source: 'live' | 'built-in'; fetchedAt: string | null;
  models: VoiceModelOption[]; defaultModel: string; defaultVoiceId: string;
  /** Newest selectable, non-deprecated model; "latest" resolves to it. */
  latestModel: string;
  /** True when the saved default is "latest" rather than a pinned model. */
  defaultFollowsLatest: boolean;
}
export type AudioModelKind = 'effect' | 'music';
export interface AudioModelListInput { kind: AudioModelKind; refresh?: boolean }
export interface AudioModelOption {
  id: string; label: string; note: string; deprecated: boolean; reviewed: boolean;
  /** False after the provider rejected this model for the saved key during this run. */
  available: boolean;
}
export interface AudioModelCatalog {
  kind: AudioModelKind; source: 'live' | 'built-in'; fetchedAt: string | null; error: string | null;
  models: AudioModelOption[]; latestModel: string | null;
}
export interface ProviderKeyStatus { id: AudioProviderId; ready: boolean; candidates: { id: string; label: string }[] }
export interface Job { id: string; conversationId: string; kind: AssetKind; status: JobStatus; input: AnyGenerationInput; assetId: string | null; error: string | null; createdAt: string; /** A completed result's caveat, such as a missed requested length. */ note?: string | null }
export type GenericProviderKind = 'chat-completions' | 'responses' | 'anthropic';
export interface ChatProviderEntry { id: string; label: string; baseUrl: string; kind: GenericProviderKind }
export type CapabilityFlag = true | false | 'unknown';
export interface ChatModelEntry {
  id: string; providerId: string; slug: string; efforts: string[];
  maxTokens: number | null; vision: CapabilityFlag; audio: CapabilityFlag;
  effortResults: Record<string, 'pass' | 'fail'>; lastTestedAt: string; testError?: string;
}
export interface ActiveChatSelection { modelId: string; effort: string }
export interface ChatModelOption { id: string; label: string; providerLabel: string; slug: string; efforts: string[]; builtIn: boolean }
export type MusicProviderKind = 'elevenlabs-music' | 'gemini-lyria';
export interface MusicProviderEntry { id: string; label: string; kind: MusicProviderKind; model: string; ready: boolean; /** Exact model selected or resolved by "latest", if available. */ resolvedModel: string | null }
export interface SettingsStatus { codexReady: boolean; elevenLabsReady: boolean; geminiReady: boolean; providerKeys: ProviderKeyStatus[]; voiceProviders: VoiceProviderEntry[]; activeVoiceId: AudioProviderId; secureStorageAvailable: boolean; loginPending: boolean; model: string; error: string | null; chatModels: ChatModelOption[]; activeChat: ActiveChatSelection; providers: ChatProviderEntry[]; musicProviders: MusicProviderEntry[]; activeMusicId: string | null }
export interface ChatContext { model: string; tokens: number; limit: number | null; includesHiddenReasoning: boolean; includesEstimatedMedia: boolean }
/** Every list below is scoped to `activeProjectId`; other projects' rows never reach the renderer. */
export interface Snapshot { projects: Project[]; activeProjectId: string; conversations: Conversation[]; messages: Message[]; assets: Asset[]; jobs: Job[]; playground: Record<string, string[]>; settings: SettingsStatus; activeTurns: string[]; reviews: ReviewBoard[] }
export interface AssetPatch { name?: string; description?: string; tags?: string[]; collections?: string[]; review?: Review; feedback?: string; loopPoint?: { startSeconds: number; endSeconds?: number | null } | null }
/** A validated patch as stored; a loop point gains its source. */
export type AssetUpdate = Omit<AssetPatch, 'loopPoint'> & { loopPoint?: AssetLoopPoint | null }
export interface ModelCapabilityResult {
  perEffort: Record<string, 'pass' | 'fail'>; failedEfforts: string[];
  maxTokens: number | null; vision: CapabilityFlag; audio: CapabilityFlag; error?: string;
}
export interface SfxApi {
  readonly hostMode: 'desktop' | 'browser';
  mediaUrl(path: string): string;
  operation(name: string, args: unknown): Promise<OperationResponse>;
  installIntegration(input: InstallationInput): Promise<OperationResponse>;
  chooseDirectory(): Promise<string | null>;
  uiReady(): Promise<void>;
  uiAcknowledge(id: string, error?: string): Promise<void>;
  playbackReport(sessionId: string, state: PlaybackState): Promise<void>;
  onUiCommand(callback: (command: UiCommand) => void): () => void;
  snapshot(): Promise<Snapshot>;
  chatContext(conversationId: string, draft: string): Promise<ChatContext>;
  openLogs(): Promise<void>;
  createConversation(): Promise<string>;
  renameConversation(conversationId: string, title: string): Promise<void>;
  createProject(name: string): Promise<Project>;
  renameProject(projectId: string, name: string): Promise<Project>;
  setActiveProject(projectId: string): Promise<void>;
  sendMessage(conversationId: string, text: string): Promise<void>;
  cancelTurn(conversationId: string): Promise<void>;
  generate(conversationId: string, input: GenerationInput): Promise<void>;
  generateMusic(conversationId: string, input: MusicGenerationInput): Promise<void>;
  generateVoice(conversationId: string, input: VoiceGenerationInput): Promise<void>;
  listVoices(input: VoiceListInput): Promise<VoicePage>;
  listVoiceModels(input: VoiceModelListInput): Promise<VoiceModelCatalog>;
  listAudioModels(input: AudioModelListInput): Promise<AudioModelCatalog>;
  saveVoiceProvider(input: { id: AudioProviderId; model: string; voiceId: string }): Promise<void>;
  setActiveVoice(id: AudioProviderId): Promise<void>;
  saveProviderKey(id: AudioProviderId, key: string): Promise<void>;
  selectProviderKey(id: AudioProviderId, candidateId: string): Promise<void>;
  cancelJob(id: string): Promise<void>;
  updateAsset(id: string, patch: AssetPatch, conversationId?: string): Promise<void>;
  analyzeAudio(id: string, input: AudioAnalysisInput): Promise<AudioAnalysis>;
  trimAsset(conversationId: string, id: string, input: TrimInput): Promise<Asset>;
  previewTrim(id: string, input: TrimInput): Promise<Uint8Array>;
  previewSeam(id: string, input: LoopSeamInput): Promise<Uint8Array>;
  spectrogram(id: string, input: SpectrogramInput): Promise<Uint8Array>;
  midiNotes(id: string): Promise<MidiComposition>;
  previewMidi(composition: MidiComposition): Promise<Uint8Array>;
  saveMidiEdit(conversationId: string, id: string | null, composition: MidiComposition, name?: string): Promise<Asset>;
  soundfontInfo(): Promise<SoundfontSummary>;
  setPlayground(conversationId: string, assetIds: string[]): Promise<void>;
  importAudio(conversationId: string, kind?: AssetKind): Promise<void>;
  exportAsset(id: string, format?: 'original' | 'wav' | 'ogg', oggQuality?: number): Promise<void>;
  searchAssets(query: string): Promise<Asset[]>;
  startLogin(): Promise<void>;
  cancelLogin(): Promise<void>;
  logout(): Promise<void>;
  saveModel(model: string): Promise<void>;
  saveChatProvider(input: { id?: string; label: string; baseUrl: string; kind: GenericProviderKind; apiKey?: string }): Promise<ChatProviderEntry>;
  deleteChatProvider(id: string): Promise<void>;
  listChatModels(providerId: string): Promise<string[]>;
  testChatModel(input: { providerId: string; slug: string; efforts: string[] }): Promise<ModelCapabilityResult>;
  saveChatModel(input: { id?: string; providerId: string; slug: string; efforts: string[] }): Promise<ChatModelEntry>;
  deleteChatModel(id: string): Promise<void>;
  setActiveChat(input: { modelId: string; effort: string }): Promise<void>;
  saveMusicProvider(input: { id?: string; label: string; kind: MusicProviderKind; model: string }): Promise<MusicProviderEntry>;
  deleteMusicProvider(id: string): Promise<void>;
  setActiveMusic(providerId: string): Promise<void>;
  onChanged(callback: () => void): () => void;
}
declare global { interface Window { sfx: SfxApi } }
