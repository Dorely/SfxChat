import type { SfxApi } from './types';
import type { UiCommand } from './workbench';

/** Fixed app capabilities; transports never expose arbitrary privileged methods. */
export function createApi({ call, onChanged, onUiCommand, mediaUrl, hostMode }: {
  call(method: string, ...args: unknown[]): Promise<any>;
  onChanged(callback: () => void): () => void;
  onUiCommand(callback: (command: UiCommand) => void): () => void;
  mediaUrl(path: string): string; hostMode: 'desktop' | 'browser';
}): SfxApi {
  const api: SfxApi = {
  hostMode, mediaUrl,
  chooseMedia: () => call('chooseMedia'),
  reserveInput: (projectId, recordingId) => call('reserveInput', projectId, recordingId),
  beginTake: format => call('beginTake', format),
  appendTake: (id, part, bytes) => call('appendTake', id, part, bytes),
  previewTake: (id, start) => call('previewTake', id, start),
  keepTake: input => call('keepTake', input),
  discardTake: () => call('discardTake'),
  operation: (name, args) => call('operation', name, args),
  installIntegration: input => call('installIntegration', input), chooseDirectory: () => call('chooseDirectory'),
  uiReady: () => call('uiReady'), uiAcknowledge: (id, error) => call('uiAcknowledge', id, error),
  selectionReport: selection => call('selectionReport', selection),
  playbackReport: (sessionId, state) => call('playbackReport', sessionId, state),
  onUiCommand,
  snapshot: () => call('snapshot'), createConversation: () => call('createConversation'),
  renameConversation: (id, title) => call('renameConversation', id, title),
  createProject: name => call('createProject', name), renameProject: (id, name) => call('renameProject', id, name),
  setActiveProject: id => call('setActiveProject', id),
  openLogs: () => call('openLogs'),
  generate: (id, input) => call('generate', id, input), generateMusic: (id, input) => call('generateMusic', id, input), cancelJob: id => call('cancelJob', id),
  generateVoice: (id, input) => call('generateVoice', id, input), listVoices: input => call('listVoices', input),
  listVoiceModels: input => call('listVoiceModels', input), listAudioModels: input => call('listAudioModels', input),
  saveVoiceProvider: input => call('saveVoiceProvider', input), setActiveVoice: id => call('setActiveVoice', id),
  saveProviderKey: (id, key) => call('saveProviderKey', id, key), selectProviderKey: (id, candidateId) => call('selectProviderKey', id, candidateId),
  updateAsset: (id, patch, conversationId) => call('updateAsset', id, patch, conversationId), setPlayground: (id, ids) => call('setPlayground', id, ids),
  analyzeAudio: (id, input) => call('analyzeAudio', id, input), trimAsset: (conversationId, id, input) => call('trimAsset', conversationId, id, input),
  previewTrim: (id, input) => call('previewTrim', id, input),
  previewSeam: (id, input) => call('previewSeam', id, input),
  spectrogram: (id, input) => call('spectrogram', id, input),
  midiNotes: id => call('midiNotes', id), previewMidi: composition => call('previewMidi', composition),
  saveMidiEdit: (conversationId, id, composition, name) => call('saveMidiEdit', conversationId, id, composition, name),
  soundfontInfo: () => call('soundfontInfo'),
  importAudio: (id, kind) => call('importAudio', id, kind), exportAsset: (id, format, oggQuality) => call('exportAsset', id, format, oggQuality), searchAssets: query => call('searchAssets', query),
  saveMusicProvider: input => call('saveMusicProvider', input), deleteMusicProvider: id => call('deleteMusicProvider', id),
  setActiveMusic: id => call('setActiveMusic', id),
  onChanged
};
  return api;
}
