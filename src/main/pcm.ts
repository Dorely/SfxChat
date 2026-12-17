import { yieldWork } from './dsp';
import { clamp, seeded, type Sound } from './wave';

export interface DitherSpan {start:number;end:number;seed:number}
/** Interleaved linear PCM. Dither, if requested, uses an independent fixed seed. */
export async function pcmWav(audio:Sound,bits:16|24|32,dither=false,seed=1,signal?:AbortSignal,spans?:DitherSpan[]) {
  const channels=audio.channels.length,n=audio.channels[0].length,bytes=bits/8,block=bytes*channels;
  const out=Buffer.alloc(44+block*n+(block*n%2));
  let rng=seeded(seed),index=0;
  out.write('RIFF');out.writeUInt32LE(out.length-8,4);out.write('WAVEfmt ',8);out.writeUInt32LE(16,16);
  out.writeUInt16LE(1,20);out.writeUInt16LE(channels,22);
  out.writeUInt32LE(audio.sampleRate,24);out.writeUInt32LE(block*audio.sampleRate,28);
  out.writeUInt16LE(block,32);out.writeUInt16LE(bits,34);out.write('data',36);out.writeUInt32LE(block*n,40);
  const ceiling=2**(bits-1);
  let offset=44;
  for(let i=0;i<n;i++) {
    if(spans && index<spans.length && i>=spans[index].end) index++;
    const span=spans?.[index];
    if(span && i===span.start) rng=seeded(span.seed);
    const noise=dither && (!spans || (span && i>=span.start));
    for(const channel of audio.channels) {
      const x=channel[i]*(ceiling-1)+(noise?rng()-rng():0);
      out.writeIntLE(clamp(Math.round(x),-ceiling,ceiling-1),offset,bytes);
      offset+=bytes;
    }
    if(i%65536===65535) { signal?.throwIfAborted();await yieldWork(); }
  }
  return out;
}
