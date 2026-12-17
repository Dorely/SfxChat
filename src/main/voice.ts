import type { LayerSource } from '../shared/design';
import { oscillator } from '../shared/sound-engine';
import { allocate, frames, type Random } from './processing-utils';
import { clamp, gain } from './wave';

export type Synth=Exclude<LayerSource,{type:'pool'|'design'|'sample'}>;
export function generator(source:Synth,rate:number,random:Random) {
  const audio=allocate(Math.max(1,Math.round(source.durationMs*rate/1000)),1,rate),n=frames(audio);
  const level=gain(source.levelDb),attack=source.attackMs*rate/1000,decay=source.decayMs*rate/1000;
  const release=Math.min(n,source.releaseMs*rate/1000);
  let phase=source.type==='oscillator'?source.phase:0,low=0;
  const rows=new Float32Array(12);
  for(let row=0;row<rows.length;row++) rows[row]=random()*2-1;
  let sum=rows.reduce((a,b)=>a+b,0);
  for(let i=0;i<n;i++) {
    const t=i/Math.max(1,n-1);
    const env=(i<attack ? i/attack : source.sustain+(1-source.sustain)*Math.max(0,1-(i-attack)/Math.max(1,decay)))*
      (i>=n-release?(n-i-1)/Math.max(1,release-1):1);
    let x=0;
    if(source.type==='oscillator') {
      const hz=source.hz*((source.endHz??source.hz)/source.hz)**(t**source.sweep);
      const step=clamp(hz/rate,1e-7,.48);
      x=oscillator(phase,step,source.shape==='pulse'?'square':source.shape,source.shape==='pulse'?source.pulseWidth:.5);
      phase=(phase+step)%1;
    } else {
      const white=random()*2-1;
      if(source.color==='brown') x=low=low*.995+white*.093;
      else if(source.color==='pink') {
        const index=Math.min(rows.length-1,31-Math.clz32((i+1)&-(i+1)));
        sum-=rows[index]; rows[index]=random()*2-1; sum+=rows[index];
        x=(sum+white)/5;
      } else x=white;
    }
    audio.channels[0][i]=x*level*env;
  }
  return audio;
}
