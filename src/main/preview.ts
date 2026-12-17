import { pcmWav } from './pcm';
import { convertRate, mono, peakOf, type Sound } from './wave';

export function excerpt(sound:Sound,startSeconds:number,seconds:number,stereo=false) {
  const start=Math.round(startSeconds*sound.sampleRate);
  const end=Math.min(sound.channels[0].length,start+Math.round(Math.min(30,seconds)*sound.sampleRate));
  if(start<0 || end<=start) throw new Error('Choose an excerpt within the render.');
  const cut=sound.channels.map(c=>c.subarray(start,end));
  const channels=stereo?[cut[0],cut[1]??cut[0]]:[mono(cut)];
  // The original buffers can be transferred to a worker before A/B assembly.
  if(stereo && sound.sampleRate===24000) return {channels:channels.map(c=>c.slice()),sampleRate:24000};
  return convertRate({channels,sampleRate:sound.sampleRate},24000);
}
/** A bounded listening copy. No gain changes to the saved source or render. */
export async function listeningCopy(sound:Sound,startSeconds=0,seconds=30,stereo=false) {
  const preview=excerpt(sound,startSeconds,seconds,stereo);
  const peak=peakOf(preview),trim=Math.min(1,1/(peak||1));
  if(trim<1) for(const c of preview.channels) for(let i=0;i<c.length;i++) c[i]*=trim;
  const bytes=await pcmWav(preview,16);
  return {duration:preview.channels[0].length/preview.sampleRate,sampleRate:preview.sampleRate,channels:preview.channels.length,
    previewGainDb:20*Math.log10(trim),media:{type:'audio' as const,mimeType:'audio/wav' as const,data:bytes.toString('base64')}};
}
