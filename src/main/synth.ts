import type { Synth } from '../shared/procedural';
import { oscillator } from '../shared/sound-engine';
import type { Modulate } from './movement';
import { clamp, interpolate, mono, peakOf, type Sound } from './wave';
import { frames, tau, type Random } from './processing-utils';

type Tone=(i:number,t:number,hz:number)=>number;
const cycle=(phase:number)=>phase-Math.floor(phase);
export function oscillatorBank(s:Extract<Synth,{type:'oscillator'}>,rate:number,random:Random,mod:Modulate):Tone {
  const phases=Array.from({length:s.unison},(_,i)=>i?random():s.phase);
  const ratios=phases.map((_,i)=>s.unison===1?1:2**((i/(s.unison-1)-.5)*s.detuneCents/600));
  let reset=0,sub=0,drift=0;
  const level=1/Math.sqrt(s.unison);
  return (i,t,hz)=>{
    if(s.drift) drift+=.001*(random()-.5-drift);
    const inc=clamp(hz/rate*(1+s.drift*drift*2),1e-7,.48);
    const width=s.shape==='pulse'?clamp(mod('pulseWidth',t,s.pulseWidth),.01,.99):.5;
    if(s.syncRatio && (reset+=inc*s.syncRatio)>=1) {reset=cycle(reset);phases.fill(s.phase);}
    let x=0;
    for(let k=0;k<phases.length;k++) {
      const step=Math.min(.48,inc*ratios[k]);
      x+=oscillator(phases[k],step,s.shape==='pulse'?'square':s.shape,width);
      phases[k]=(phases[k]+step)%1;
    }
    const body=x*level;
    if(!s.sub) return body;
    sub=cycle(sub+inc*.5);
    return body*(1-s.sub)+s.sub*Math.sin(sub*tau);
  };
}
export function additive(s:Extract<Synth,{type:'additive'}>,rate:number,mod:Modulate):Tone {
  const phases=s.partials.map(p=>p.phase+s.phase);
  const levels=s.partials.map(()=>1),decays=s.partials.map(p=>p.decay?Math.exp(-1/(rate*p.decay)):1);
  if(rate*s.durationMs*s.partials.length>180e9) throw new Error('Shorten this voice or use fewer partials.');
  return (i,t,hz)=>{
    const m=clamp(mod('morph',t,s.morph));
    let x=0;
    for(let k=0;k<phases.length;k++) {
      const p=s.partials[k],step=hz*p.ratio/rate;
      if(step<.49) x+=levels[k]*(p.gain+m*((p.endGain??p.gain)-p.gain))*Math.sin(phases[k]*tau);
      phases[k]=cycle(phases[k]+step);levels[k]*=decays[k];
    }
    return x;
  };
}
export function fm(s:Extract<Synth,{type:'fm'}>,rate:number,mod:Modulate):Tone {
  const phases=s.operators.map(o=>o.phase+s.phase),values=s.operators.map(()=>0);
  return (i,t,hz)=>{
    const amount=clamp(mod('fmIndex',t,s.index),0,50);
    let out=0;
    for(let k=0;k<phases.length;k++) {
      const o=s.operators[k],step=clamp((o.ratio*hz+o.offsetHz)/rate,-.49,.49);
      let phase=o.feedback*values[k];
      for(const source of o.inputs) phase+=values[source]*amount*o.index;
      const time=1000*i/rate;
      const env=(o.decayMs?Math.exp(-time/o.decayMs):1)*(o.attackMs?clamp(time/o.attackMs):1);
      values[k]=env*o.amplitude*oscillator(cycle(phases[k]+phase/tau),Math.max(.000001,Math.abs(step)),o.shape==='pulse'?'square':o.shape,.5);
      phases[k]=cycle(phases[k]+step);
      out+=values[k]*o.output;
    }
    return out;
  };
}
function readTable(row:Float32Array,x:number) {
  const pos=x*row.length;
  return pos>=row.length-1?row[row.length-1]+(row[0]-row[row.length-1])*(pos+1-row.length):interpolate(row,pos);
}
export function table(s:Extract<Synth,{type:'wavetable'}>,rate:number,mod:Modulate,ref?:Sound):Tone {
  let tables:Float32Array[]=s.tables.map(t=>Float32Array.from(t));
  if(ref) {
    if(frames(ref)/s.cycles<2) throw new Error('Choose a longer range or fewer wavetable cycles.');
    const signal=mono(ref.channels);
    tables=Array.from({length:s.cycles},(_,k)=>signal.subarray(Math.floor(k*signal.length/s.cycles),Math.floor((k+1)*signal.length/s.cycles)));
  }
  if(!tables.length) tables=[Float32Array.of(0,1,0,-1),Float32Array.of(1,1,-1,-1)];
  for(const samples of tables) {
    const dc=s.removeDC?samples.reduce((a,b)=>a+b,0)/samples.length:0;
    for(let i=0;i<samples.length;i++) samples[i]-=dc;
    const peak=peakOf({channels:[samples],sampleRate:rate})||1;
    for(let i=0;i<samples.length;i++) samples[i]/=peak;
  }
  let phase=cycle(s.phase);
  return (i,t,hz)=>{
    const position=clamp(mod('morph',t,s.morph))*(tables.length-1),a=Math.floor(position),b=Math.ceil(position);
    const x=readTable(tables[a],phase);
    const value=x+(readTable(tables[b],phase)-x)*(position-a);
    phase=cycle(phase+Math.min(.48,hz/rate));
    return value;
  };
}
export function motor(s:Extract<Synth,{type:'engine'}>,rate:number,rng:Random,mod:Modulate):Tone {
  let shaft=0,pulse=0,gear=0,jitter=0,low=0;
  return (_,t)=>{
    const rpm=clamp(mod('rpm',t,s.rpm+((s.endRpm??s.rpm)-s.rpm)*t),1,100000);
    jitter+=.012*((rng()-.5)-jitter);
    const frequency=rpm/60*(1+s.roughness*jitter*.7);
    const increment=frequency/rate;
    const firing=clamp(increment*s.cylinders/(s.stroke==='four'?2:1),.000001,.48);
    shaft=cycle(shaft+increment);gear=cycle(gear+Math.min(.48,increment*s.gearRatio));
    pulse=cycle(pulse+firing);
    const power=s.stroke==='electric'?Math.sin(tau*pulse):oscillator(pulse,firing,'square',.08+.24*s.load);
    const body=.48*power+.26*Math.sin(shaft*tau)+.14*Math.sin(tau*shaft*2)+s.roughness*(rng()-.5);
    low+=(body-low)*clamp((110+frequency*(5+s.load*12))*tau/rate,.001,1);
    return low*(.7+s.load)+s.whine*.32*Math.sin(gear*tau);
  };
}
