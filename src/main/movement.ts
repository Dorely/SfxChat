import type { Design, Layer, VoiceInfo } from '../shared/design';
import { layerSeed } from '../shared/design-edit';
import type { ModTarget, Motion } from '../shared/procedural';
import { lookup, type MediaBank } from './process-sound';
import { automation, coefficient, frames, peakAt, seconds, tau } from './processing-utils';
import { estimatePitch } from './measure';
import { clamp, gain, interpolate, mono, peakOf, seeded, type Sound } from './wave';

type Stage=Motion[number];
export type Modulate=(target:ModTarget,t:number,base:number)=>number;
export const idle:Modulate=(_target,_t,base)=>base;

function detector(s:Sound,type:Stage['type']) {
  if(type==='pitchTrack') {
    const signal=mono(s.channels),step=Math.max(s.sampleRate*.025,frames(s)/2048);
    const pitches=new Float32Array(Math.ceil(signal.length/step)+1);
    for(let i=0;i<pitches.length;i++) {
      const result=estimatePitch(signal,s.sampleRate,i*step);
      pitches[i]=result.pitchConfidence>.6 ? clamp((69+12*Math.log2(result.pitchHz/440))/127) : 0;
    }
    return (t:number)=>t>=seconds(s)?0:interpolate(pitches,t*s.sampleRate/step);
  }
  const peak=type==='follower'?(peakOf(s)||1):1;
  let next=0;
  return (time:number)=>{
    const to=Math.min(frames(s),Math.round(time*s.sampleRate)+1);
    let max=0;
    for(let i=next;i<to;i++) max=Math.max(max,peakAt(s,i));
    next=to;
    return max/peak;
  };
}

/** Rate controls and inputs may only reference earlier stages. One evaluation per event. */
export function movement(d:Design,l:Layer,event:VoiceInfo,bank:MediaBank,duration:number):Modulate {
  if(!l.motion.length) return idle;
  const count=Math.max(2,Math.min(120000,Math.ceil(1000*duration)+1));
  const hz=(count-1)/duration,stages=new Map<string,Float32Array>();
  const routes=new Map<ModTarget,{data:Float32Array;route:Stage['routes'][number]}[]>();
  for(const stage of l.motion) {
    const rng=seeded(layerSeed(event.seed,stage.id)),data=new Float32Array(count);
    const input=stage.input?stages.get(stage.input):undefined,mod=stage.rateControl?stages.get(stage.rateControl):undefined;
    const sensor=stage.reference?detector(lookup(bank,stage.reference),stage.type):undefined;
    const shape=automation(stage.points,1),delay=stage.delayMs/1000,threshold=gain(stage.thresholdDb);
    const smooth=coefficient(stage.smoothMs,hz),rise=coefficient(stage.attackMs,hz),fall=coefficient(stage.releaseMs,hz);
    const ratio=stage.clock==='voice'?1/duration:stage.clock==='beats'?d.bpm/60:1;
    const constant=d.macros.find(m=>m.id===stage.macro)?.value??0;
    const single=rng();
    let phase=stage.phase,prior=-1,held=rng(),next=rng(),walk=.5,envelope=0,state=0,armed=true,last=-Infinity;
    for(let i=0;i<count;i++) {
      const time=i/hz-delay;
      if(time<0) continue;
      const u=time/Math.max(.000001,duration-delay),cycle=Math.floor(phase),f=phase-cycle;
      if(cycle!==prior) { held=next;next=rng();prior=cycle;walk=clamp(walk+(next-.5)*.5); }
      let x=0;
      switch(stage.type) {
        case 'sine':x=.5+.5*Math.sin(tau*f);break;
        case 'triangle':x=1-Math.abs(2*f-1);break;
        case 'saw':x=f;break;
        case 'square':x=f<stage.width?1:0;break;
        case 'steps':x=stage.steps[Math.floor(phase*stage.steps.length)%stage.steps.length];break;
        case 'random':x=single;break;
        case 'hold':x=held;break;
        case 'walk':x=walk;break;
        case 'drift':x=held+(next-held)*(1-Math.cos(Math.PI*f))*.5;break;
        case 'curve':x=shape(u);break;
        case 'adsr':{
          const age=time*1000;
          const a=age<stage.attackMs?age/stage.attackMs:stage.sustain+(1-stage.sustain)*clamp(1-(age-stage.attackMs)/Math.max(.001,stage.decayMs));
          x=a*(stage.releaseMs?clamp(((duration-delay)*1000-age)/stage.releaseMs):1);
          break;
        }
        case 'follower':case 'trigger':case 'pitchTrack':{
          let raw=sensor!(time);
          if(stage.type==='trigger') {
            if(armed && raw>=threshold) { last=time; armed=false; }
            if(raw<threshold*.5) armed=true;
            raw=time-last<Math.max(.001,stage.attackMs/1000)?1:0;
          }
          envelope=raw+(envelope-raw)*(raw>envelope?rise:fall);x=envelope;break;
        }
        case 'velocity':x=event.velocity??1;break;
        case 'index':x=event.index/Math.max(1,(event.count??l.repeat.count)-1);break;
        case 'macro':x=constant;break;
        case 'constant':x=1;break;
      }
      phase+=clamp((stage.rate+(mod?.[i]??0)*stage.rateDepth)*ratio,0,hz*.49)/hz;
      if(stage.bipolar) x=x*2-1;
      if(input) {
        const y=input[i];
        switch(stage.combine) {
          case 'add':x+=y;break;
          case 'subtract':x-=y;break;
          case 'multiply':x*=y;break;
          case 'min':x=Math.min(x,y);break;
          case 'max':x=Math.max(x,y);break;
        }
      }
      const target=clamp(x*stage.scale+stage.offset,-1000,1000);
      data[i]=state=target+smooth*(state-target);
    }
    stages.set(stage.id,data);
    for(const route of stage.routes) {
      if(!routes.has(route.target)) routes.set(route.target,[]);
      routes.get(route.target)!.push({data,route});
    }
  }
  return (target,t,base)=>{
    const list=routes.get(target);
    if(!list) return base;
    let v=base;
    for(const {data,route} of list) {
      const x=interpolate(data,clamp(t)*(count-1));
      const amount=clamp(route.offset+route.depth*Math.sign(x)*Math.abs(x)**route.curve,-1e9,1e9);
      v=route.mode==='add'?v+amount:route.mode==='scale'?v*amount:amount;
    }
    return clamp(v,-1e9,1e9);
  };
}
