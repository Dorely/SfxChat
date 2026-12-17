import { fft, hann, type FrameSource, yieldWork } from './dsp';
import type { SourceMap, WindowStats, RangeInput } from '../shared/discovery';
import type { JobContext } from './workshop';
import { bounds, clamp, db, mono } from './wave';

const size = 1024, window = hann(size);
const rounded = (value: number) => Math.round(value * 10000) / 10000;

/** Compare a short downsampled block against delayed copies. A weak match carries no pitch. */
export function estimatePitch(samples: Float32Array, rate: number, center = samples.length / 2) {
  const stride = Math.max(1, Math.floor(rate / 9600));
  const fs = rate / stride, count = Math.min(Math.round(fs * 0.055), Math.floor(samples.length / stride));
  const empty = { pitchHz: 0, pitchConfidence: 0 };
  if (count < 24) return empty;
  const start = Math.floor(clamp(center - count * stride / 2, 0, samples.length - count * stride));
  const data = new Float32Array(count);
  let mean = 0;
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < stride; j++) data[i] += samples[start + i * stride + j] / stride;
    mean += data[i] / count;
  }
  let energy = 0;
  for (let i = 0; i < count; i++) { data[i] -= mean; energy += data[i] ** 2; }
  if (energy / count < 1e-10) return empty;
  const maxLag = Math.min(Math.floor(count / 2), Math.floor(fs / 40));
  const corr = new Float32Array(maxLag + 1);
  for (let lag = 1; lag <= maxLag; lag++) {
    let dot = 0, power = 0;
    for (let i = 0; i < count - lag; i++) {
      dot += data[i] * data[i + lag];
      power += data[i] ** 2 + data[i + lag] ** 2;
    }
    corr[lag] = 2 * dot / Math.max(1e-20, power);
  }
  let best = 0;
  for (let i = Math.max(2, Math.ceil(fs / 2000)); i < maxLag; i++)
    if (corr[i] > corr[i-1] && corr[i] >= corr[i+1] && corr[i] > corr[best] + 0.04) best = i;
  const confidence = corr[best];
  if (confidence < 0.55) return empty;
  const a = corr[best-1], b = corr[best+1];
  const offset = clamp(0.5 * (a-b) / (a + b - 2 * confidence || 1), -0.5, 0.5);
  return { pitchHz: rounded(fs / (best + offset)), pitchConfidence: rounded(confidence) };
}

function spectrum(data: Float32Array, rate: number, previous: Float32Array) {
  const count = Math.min(10, Math.max(1, Math.ceil(data.length / size)));
  let power = 0, weighted = 0, flatness = 0, flux = 0;
  const bands = [0,0,0], re = new Float32Array(size), im = new Float32Array(size);
  for (let t = 0; t < count; t++) {
    const first = Math.floor((t + 0.5) * data.length / count - size / 2);
    for (let i = 0; i < size; i++) re[i] = (data[first+i] ?? 0) * window[i];
    im.fill(0); fft(re, im);
    let log = 0, sum = 0, delta = 0;
    for (let k = 1; k < size / 2; k++) {
      const hz = k * rate / size, p = re[k] ** 2 + im[k] ** 2;
      power += p;
      weighted += hz * p;
      bands[hz < 250 ? 0 : hz < 4000 ? 1 : 2] += p;
      log += Math.log(p + 1e-20);
      const magnitude = Math.sqrt(p);
      delta += Math.max(0, magnitude - previous[k]);
      previous[k] = magnitude;
      sum += p;
    }
    const bins = size / 2 - 1;
    if (sum > 1e-15) {
      flatness += Math.exp(log / bins) * bins / sum;
      flux += delta / Math.sqrt(sum * bins);
    }
  }
  const [lowDb,midDb,highDb] = bands.map(p => rounded(db(Math.sqrt(p / (count * size * size * 0.1875)))));
  return { lowDb, midDb, highDb, centroidHz: Math.round(weighted / (power || 1)),
    flatness: rounded(flatness / count), flux: rounded(flux / count) };
}

/** Full-window levels plus sampled spectra. Absolute endpoints are always in source frames. */
export function measure(channels: Float32Array[], rate: number, offset: number, previous = new Float32Array(size/2)): WindowStats {
  const n = channels[0].length, count = channels.length;
  const left = channels[0], right = channels[1] ?? left;
  let sum = 0, silent = 0, peak = 0, strongest = 0, attack = 0, maxRise = -Infinity;
  let ll = 0, rr = 0, lr = 0, hits = 0, prior = -120, lastHit = -Infinity;
  const step = Math.max(1, Math.round(rate * 0.005)), levels: number[] = [];
  for (let base = 0; base < n; base += step) {
    const end = Math.min(base + step, n);
    let power = 0;
    for (let i = base; i < end; i++) {
      const l = left[i], r = right[i];
      ll += l*l; rr += r*r; lr += l*r;
      let max = 0;
      for (let c = 0; c < count; c++) {
        const x = channels[c][i];
        power += x*x;
        max = Math.max(max, Math.abs(x));
      }
      if (max < 0.001) silent++;
      if (max > peak) { peak = max; strongest = i; }
    }
    const level = db(Math.sqrt(power / (count * (end - base))));
    const rise = base ? level - Math.max(-65, prior) : 0;
    if (rise > maxRise) { maxRise = rise; attack = base; }
    if (base && rise > 8 && level > -55 && base - lastHit > rate * .025) { hits++; lastHit = base; }
    prior = Math.max(level, prior - 3);
    levels.push(level);
    sum += power;
  }
  levels.sort((a,b) => a - b);
  const floorDb = levels[Math.floor(levels.length * .1)];
  const rmsDb = db(Math.sqrt(sum / (n * count))), peakDb = db(peak);
  const samples = mono(channels);
  return {
    startFrame: offset, endFrame: offset+n, startSeconds: offset/rate, endSeconds: (offset+n)/rate,
    peakDb: rounded(peakDb), rmsDb: rounded(rmsDb), crestDb: rounded(peakDb-rmsDb),
    strongestFrame: offset+strongest, attackFrame: offset+attack, floorDb: rounded(floorDb),
    dynamicDb: rounded(levels[Math.floor(levels.length * .95)] - floorDb),
    transientsPerSecond: rounded(hits * rate / n), silence: rounded(silent / n),
    width: rounded(Math.sqrt(Math.max(0, (ll + rr - 2 * lr) / (2 * (ll + rr) || 1)))),
    correlation: rounded(lr / (Math.sqrt(ll * rr) || 1)), ...spectrum(samples, rate, previous),
    ...estimatePitch(samples, rate, strongest)
  };
}

export async function measureMap(assetId: string, hash: string, source: FrameSource, interval: RangeInput, windowMs: number, job?: JobContext): Promise<SourceMap> {
  const { start, end } = bounds(source, interval), rate = source.sampleRate;
  const windowFrames = Math.max(1, Math.ceil((end - start) / 16384), Math.round(rate * windowMs / 1000));
  const maxChunk = Math.floor(6 * 1024 ** 2 / source.channels);
  if (windowFrames > maxChunk) throw new Error('Choose a shorter analysis window at this rate and channel count.');
  const chunk = Math.max(1, Math.floor(Math.min(maxChunk, rate * 4) / windowFrames)) * windowFrames;
  const windows: WindowStats[] = [], previous = new Float32Array(size/2);
  let lastYield = Date.now();
  for (let at = start; at < end; at += chunk) {
    job?.signal.throwIfAborted();
    const blockEnd = Math.min(at + chunk, end), block = await source.read(at, blockEnd);
    for (let i = 0; i < blockEnd - at; i += windowFrames) {
      windows.push(measure(block.map(c => c.subarray(i,i + windowFrames)), rate, at+i, previous));
      if (Date.now() - lastYield > 25) {
        await yieldWork();
        lastYield = Date.now();
        job?.signal.throwIfAborted();
        job?.progress((at+i-start) / (end-start));
      }
    }
  }
  return { assetId, hash, startFrame: start, endFrame: end, sampleRate: rate, channels: source.channels, frames: source.frames, windowFrames, windows };
}
