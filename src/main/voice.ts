import type { Synth as Generated } from '../shared/procedural';
import { allocate, atRate, frames, type Random } from './processing-utils';
import { clamp, gain, mono } from './wave';
import { additive, fm, motor, oscillatorBank, table } from './synth';
import { resonator } from './physical';
import { lookup, type MediaBank } from './process-sound';
import type { Modulate } from './movement';

type Synth=Exclude<Generated,{type:'granular'}>;
function noise(source:Extract<Synth,{type:'noise'}>,rate:number,random:Random) {
  const rows=new Float32Array(12);
  for(let row=0;row<rows.length;row++) rows[row]=random()*2-1;
  let sum=rows.reduce((a,b)=>a+b,0),low=0,last=0,previousPink=0,tick=0,next=0;
  const probability=source.density/rate;
  return (i:number)=>{
    const white=random()*2-1,prev=last;
    last=white;
    switch(source.color) {
      case 'white':return white;
      case 'impulse':return i===0?1:0;
      case 'dust':return random()<probability?white:0;
      case 'crackle':
        if(random()<probability) tick=white;
        else tick*=.68+source.roughness*.317;
        return tick*(1+white*.2);
      case 'walk':return low=clamp(low+white*source.roughness*.09,-1,1)*.999;
      case 'velvet':{
        if(i<next) return 0;
        const width=Math.max(1,1/probability);
        next=(Math.floor(i/width)+1+random())*width;
        return white<0?-1:1;
      }
      case 'brown':return low=low*.995+white*.093;
      case 'violet':return (white-prev)*.7;
      case 'scooped':low+=.08*(white-low);return low+(white-prev)*.37;
      case 'blue':case 'pink':{
        const index=Math.min(rows.length-1,31-Math.clz32((i+1)&-(i+1)));
        sum-=rows[index];rows[index]=random()*2-1;sum+=rows[index];
        const pink=(sum+white)/5,blue=(pink-previousPink)*2;
        previousPink=pink;
        return source.color==='blue'?blue:pink;
      }
    }
  };
}
function synth(s:Synth,rate:number,rng:Random,mod:Modulate,bank:MediaBank) {
  const ref='reference' in s && s.reference?lookup(bank,s.reference):undefined;
  switch(s.type) {
    case 'noise':return noise(s,rate,rng);
    case 'oscillator':return oscillatorBank(s,rate,rng,mod);
    case 'fm':return fm(s,rate,mod);
    case 'additive':return additive(s,rate,mod);
    case 'wavetable':return table(s,rate,mod,ref);
    case 'material':case 'string':case 'tube':return resonator(s,rate,rng,mod,ref?mono(atRate(ref,rate).channels):undefined);
    case 'engine':return motor(s,rate,rng,mod);
  }
}
export function generator(source:Synth,rate:number,random:Random,mod:Modulate,bank:MediaBank) {
  const audio=allocate(Math.max(1,Math.round(source.durationMs*rate/1000)),1,rate),n=frames(audio);
  const level=gain(source.levelDb),attack=source.attackMs*rate/1000,decay=source.decayMs*rate/1000;
  const release=Math.min(n,source.releaseMs*rate/1000);
  const next=synth(source,rate,random,mod,bank);
  for(let i=0;i<n;i++) {
    const t=i/Math.max(1,n-1);
    const env=(i<attack ? i/attack : source.sustain+(1-source.sustain)*Math.max(0,1-(i-attack)/Math.max(1,decay)))*
      (i>=n-release?(n-i-1)/Math.max(1,release-1):1);
    const hz='hz' in source?source.hz*((source.endHz??source.hz)/source.hz)**(t**source.sweep):0;
    audio.channels[0][i]=next(i,t,hz)*level*env;
  }
  return audio;
}
