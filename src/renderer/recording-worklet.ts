export {};
declare class AudioWorkletProcessor { readonly port: MessagePort; }
declare function registerProcessor(name: string, ctor: typeof AudioWorkletProcessor): void;

/** Interleave without gain or encoding. The connected output is deliberately silent. */
class MicrophoneInput extends AudioWorkletProcessor {
  private buffer?: Float32Array;
  private length = 0;
  private stopped = false;
  constructor() {
    super();
    this.port.onmessage = () => {
      this.stopped = true;
      this.send();
      this.port.postMessage('stopped');
    };
  }
  private send() {
    const block = this.buffer;
    if (!block || !this.length) return;
    this.port.postMessage(block.subarray(0, this.length), [block.buffer]);
    this.buffer = undefined;
    this.length = 0;
  }
  process(inputs: Float32Array[][]) {
    if (this.stopped) return false;
    const channels = inputs[0];
    if (!channels.length) return true;
    for (let frame = 0; frame < channels[0].length; frame++) {
      this.buffer ??= new Float32Array(2048 * channels.length);
      for (const channel of channels) this.buffer[this.length++] = channel[frame];
      if (this.length === this.buffer.length) this.send();
    }
    return true;
  }
}
registerProcessor('sfx-microphone', MicrophoneInput);
