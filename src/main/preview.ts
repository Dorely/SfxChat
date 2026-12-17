import { renderClip } from './audio';
import { convertRate, mono, type Sound } from './wave';

export async function listeningCopy(sound: Sound, startSeconds = 0, seconds = 30) {
  const start = Math.round(startSeconds * sound.sampleRate);
  const end = Math.min(sound.channels[0].length, start + Math.round(Math.min(30, seconds) * sound.sampleRate));
  if (start < 0 || end <= start) throw new Error('Choose an excerpt within the render.');
  const preview = convertRate({ channels: [mono(sound.channels.map(c => c.subarray(start, end)))], sampleRate: sound.sampleRate }, 24000);
  const rendered = await renderClip({ ...preview, decoder: 'local float' }, {});
  return { duration: preview.channels[0].length / preview.sampleRate, sampleRate: preview.sampleRate,
    media: { type: 'audio' as const, mimeType: 'audio/wav' as const, data: rendered.bytes.toString('base64') } };
}
