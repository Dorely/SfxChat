import { renderClip, type DecodedAudio } from './audio';
import type { FrameSource } from './dsp';
import type { RangeInput } from '../shared/discovery';

export type Sound = Pick<DecodedAudio, 'channels' | 'sampleRate'>;
export const gain = (dB: number) => 10 ** (dB / 20);
export const db = (level: number) => Math.max(-120, 20 * Math.log10(Math.max(1e-6, level)));
export const clamp = (x: number, min = 0, max = 1) => Math.min(max, Math.max(min, x));
export function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ state >>> 15, state | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export function bounds(source: Pick<FrameSource, 'sampleRate' | 'frames'>, range: RangeInput) {
  if ((range.startFrame !== undefined && range.startSeconds !== undefined) || (range.endFrame !== undefined && range.endSeconds !== undefined)) throw new Error('Use either frames or seconds for each endpoint.');
  const start = range.startFrame ?? Math.round((range.startSeconds ?? 0) * source.sampleRate);
  const end = range.endFrame ?? (range.endSeconds === undefined ? source.frames : Math.round(range.endSeconds * source.sampleRate));
  if (start < 0 || start >= end || end > source.frames) throw new Error('Choose a nonempty interval within the decoded source (' + source.frames + ' frames).');
  return { start, end };
}
export function peakOf(audio: Sound) {
  let max = 0;
  for (const channel of audio.channels) for (let i = 0; i < channel.length; i++) max = Math.max(max, Math.abs(channel[i]));
  return max;
}
export function mono(channels: Float32Array[]) {
  if (channels.length === 1) return channels[0].slice();
  const out = new Float32Array(channels[0].length);
  for (const c of channels) for (let i = 0; i < out.length; i++) out[i] += c[i] / channels.length;
  return out;
}
export function interpolate(samples: Float32Array, pos: number) {
  if (!(pos >= 0 && pos < samples.length)) return 0;
  const index = Math.floor(pos);
  return samples[index] + ((samples[index + 1] ?? samples[index]) - samples[index]) * (pos - index);
}

/** Windowed sinc with a rate-dependent cutoff for downsampling. */
export function resample(channel: Float32Array, length: number) {
  if (!Number.isSafeInteger(length) || length <= 0 || length > 48_000_000) throw new Error('Invalid or oversized resample request.');
  if (length === channel.length) return channel.slice();
  const ratio = channel.length / length, cutoff = Math.min(1, 1 / ratio);
  const radius = Math.min(512, Math.ceil(12 / cutoff)), out = new Float32Array(length);
  const phases = 256, weights = new Map<number,Float64Array>();
  for (let i = 0; i < length; i++) {
    const position = i * ratio, center = Math.floor(position), phase = Math.round((position - center) * phases);
    let kernel = weights.get(phase);
    if (!kernel) {
      kernel = new Float64Array(2 * radius);
      for (let k = 0; k < kernel.length; k++) {
        const distance = k - radius + 1 - phase / phases, x = Math.PI * distance * cutoff;
        kernel[k] = (x ? Math.sin(x) / x : 1) * (0.5 + 0.5 * Math.cos(Math.PI * distance / radius));
      }
      weights.set(phase, kernel);
    }
    let sum = 0, norm = 0;
    const first = center - radius + 1;
    for (let k = Math.max(0,-first); k < kernel.length && first + k < channel.length; k++) {
      sum += channel[first+k] * kernel[k]; norm += kernel[k];
    }
    out[i] = norm ? sum / norm : 0;
  }
  return out;
}
export function convertRate(audio: Sound, sampleRate: number): Sound {
  if (sampleRate === audio.sampleRate) return audio;
  const length = Math.max(1, Math.round(audio.channels[0].length * sampleRate / audio.sampleRate));
  return { sampleRate, channels: audio.channels.map(c => resample(c, length)) };
}
export function fades(samples: Float32Array, rise: number, fall: number) {
  for (let i = 0; i < Math.min(samples.length, rise); i++) samples[i] *= rise <= 1 ? 0 : i / (rise - 1);
  for (let i = 0; i < Math.min(samples.length, fall); i++) samples[samples.length - 1 - i] *= fall <= 1 ? 0 : i / (fall - 1);
}
export async function listeningCopy(sound: Sound, startSeconds = 0, seconds = 30) {
  const start = Math.round(startSeconds * sound.sampleRate);
  const end = Math.min(sound.channels[0].length, start + Math.round(Math.min(30, seconds) * sound.sampleRate));
  if (start < 0 || end <= start) throw new Error('Choose an excerpt within the render.');
  const preview = convertRate({ channels: [mono(sound.channels.map(c => c.subarray(start, end)))], sampleRate: sound.sampleRate }, 24000);
  const rendered = await renderClip({ ...preview, decoder: 'local float' }, {});
  return { duration: preview.channels[0].length / preview.sampleRate, sampleRate: preview.sampleRate,
    media: { type: 'audio' as const, mimeType: 'audio/wav' as const, data: rendered.bytes.toString('base64') } };
}
