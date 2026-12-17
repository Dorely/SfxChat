import type { CaptureFormat, RecordingRequest } from '../shared/acquisition';

export type Phase = 'off' | 'opening' | 'armed' | 'recording' | 'paused' | 'stopping' | 'review';
export interface InputSettings {
  device: string;
  channels: 1 | 2;
  rate: number;
  raw: boolean;
  preRoll: number;
  threshold: number | null;
  limit: number;
}
export interface Meter {
  rms: number;
  peak: number;
  clips: number;
  frames: number;
  rate: number;
  history: number[];
}
export const emptyMeter: Meter = { rms: 0, peak: 0, clips: 0, frames: 0, rate: 1, history: [] };
export const dB = (value: number) => Math.max(-96, 20 * Math.log10(Math.max(value, 1e-6)));

export class Microphone {
  private stream?: MediaStream;
  private context?: AudioContext;
  private node?: AudioWorkletNode;
  private release?: () => void;
  private pending = Promise.resolve();
  private queued = 0;
  private part = 0;
  private written = 0;
  private failed = false;
  private closed = false;
  private preRoll: Float32Array[] = [];
  private preFrames = 0;
  private meter = { ...emptyMeter };
  private last = 0;
  phase: Phase = 'off';
  format?: CaptureFormat;
  id = '';
  constructor(private settings: InputSettings, private onPhase: (phase: Phase) => void, private onMeter: (meter: Meter) => void, private onError: (message: string) => void) {}
  private set(phase: Phase) { this.phase = phase; if (!this.closed) this.onPhase(phase); }
  async arm(brief: RecordingRequest) {
    this.set('opening');
    const { device, channels, rate, raw } = this.settings;
    let reserved = false;
    try {
      await window.sfx.reserveInput(brief.projectId, brief.id);
      reserved = true;
      if (this.closed) return;
      const context = this.context = new AudioContext(rate ? { sampleRate: rate } : {});
      await context.resume();
      if (this.closed) return;
      const stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: {
        ...(device ? { deviceId: { exact: device } } : {}), channelCount: { ideal: channels },
        ...(rate ? { sampleRate: { ideal: rate } } : {}),
        ...(raw ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : {})
      } });
      if (this.closed) { stream.getTracks().forEach(t => t.stop()); return; }
      this.stream = stream;
      const track = stream.getAudioTracks()[0], actual = track.getSettings();
      const count = channels === 2 && actual.channelCount !== 1 ? 2 : 1;
      const format: CaptureFormat = {
        recordingId: brief.id, projectId: brief.projectId, raw, channels: count, sampleRate: context.sampleRate,
        device: track.label.slice(0, 240), inputRate: actual.sampleRate,
        processing: { echoCancellation: actual.echoCancellation, noiseSuppression: actual.noiseSuppression, autoGainControl: actual.autoGainControl }
      };
      this.format = format;
      this.meter.rate = format.sampleRate;
      await context.audioWorklet.addModule(new URL('recording-worklet.js', window.location.href).href);
      if (this.closed) return;
      this.id = await window.sfx.beginTake(format);
      if (this.closed) return;
      const node = this.node = new AudioWorkletNode(context, 'sfx-microphone', {
        channelCount: count, channelCountMode: 'explicit', outputChannelCount: [1]
      });
      node.port.onmessage = ({ data }) => {
        if (data === 'stopped') this.release?.();
        else if (!this.closed && data instanceof Float32Array) this.samples(data);
      };
      node.onprocessorerror = () => this.interrupt('Audio capture stopped unexpectedly.');
      track.onended = () => this.interrupt('Input disconnected.');
      context.createMediaStreamSource(stream).connect(node).connect(context.destination);
      this.set('armed');
    } catch (error) {
      this.shutdown();
      if (reserved && !this.closed) await window.sfx.discardTake();
      if (!this.closed) this.onError(error instanceof Error ? error.message : 'Could not open microphone.');
      this.set('off');
    }
  }
  private interrupt(message: string) {
    if (this.closed) return;
    this.onError(message);
    void this.stop();
  }
  private draining = false;
  private samples(chunk: Float32Array) {
    if (this.failed || !this.format) return;
    const m = this.meter;
    let peak = 0, sum = 0, clips = 0;
    for (const value of chunk) {
      sum += value * value;
      peak = Math.max(peak, Math.abs(value));
      if (Math.abs(value) >= 1) clips++;
    }
    m.peak = peak;
    m.rms = Math.sqrt(sum / chunk.length);
    m.history = [...m.history.slice(-119), peak];
    const frames = chunk.length / this.format.channels;
    if (this.phase === 'armed') {
      if (this.settings.threshold !== null && dB(peak) >= this.settings.threshold) this.start();
      else {
        this.preRoll.push(chunk);
        this.preFrames += frames;
        const excess = this.preFrames - Math.round(this.settings.preRoll * m.rate);
        if (excess > 0) {
          const first = this.preRoll.shift()!;
          if (excess < first.length / this.format.channels) this.preRoll.unshift(first.subarray(excess * this.format.channels));
          this.preFrames -= excess;
        }
      }
    }
    if (this.phase === 'recording' || this.draining) {
      m.clips += clips;
      this.write(chunk);
      if (this.settings.limit && m.frames >= this.settings.limit * m.rate) void this.stop();
    }
    if (performance.now() - this.last > 45) { this.last = performance.now(); this.onMeter({ ...m }); }
  }
  private write(chunk: Float32Array) {
    if (this.failed || !this.format) return;
    const remaining = this.settings.limit ? Math.round(this.settings.limit * this.meter.rate) - this.meter.frames : Infinity;
    if (remaining <= 0) return;
    const samples = chunk.subarray(0, remaining * this.format.channels);
    this.meter.frames += samples.length / this.format.channels;
    if (++this.queued > 512) {
      this.failed = true;
      this.interrupt('Disk cannot keep up. Review the saved portion before continuing.');
      return;
    }
    const part = this.part++;
    this.pending = this.pending.then(async () => {
      if (this.failed || this.closed) return;
      const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
      const data = btoa(String.fromCharCode(...bytes));
      this.written = await window.sfx.appendTake(this.id, part, data);
      this.queued--;
    }).catch(error => { this.failed = true; this.interrupt(error instanceof Error ? error.message : 'Cannot write audio.'); });
  }
  start() {
    if (this.phase !== 'armed') return;
    this.set('recording');
    for (const block of this.preRoll) this.write(block);
    this.preRoll = [];
  }
  pause() {
    if (this.phase === 'recording') this.set('paused');
    else if (this.phase === 'paused') this.set('recording');
  }
  private shutdown() {
    this.node?.disconnect();
    this.node?.port.close();
    this.stream?.getTracks().forEach(track => track.stop());
    if (this.context?.state !== 'closed') void this.context?.close();
    this.node = undefined;
    this.stream = undefined;
    this.context = undefined;
  }
  async stop() {
    if (!['recording', 'paused', 'armed'].includes(this.phase)) return;
    this.draining = this.phase === 'recording';
    this.set('stopping');
    await new Promise<void>(resolve => {
      const timer = window.setTimeout(resolve, 400);
      this.release = () => { clearTimeout(timer); resolve(); };
      this.node?.port.postMessage('stop');
    });
    this.draining = false;
    this.shutdown();
    await this.pending;
    if (this.closed) return;
    this.onMeter({ ...this.meter, frames: this.written });
    this.set('review');
  }
  async discard() {
    if (this.closed) return;
    this.closed = true;
    this.release?.();
    this.shutdown();
    if (this.phase !== 'off') await window.sfx.discardTake();
  }
}
