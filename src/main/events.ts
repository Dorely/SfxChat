import type { EventPattern, EventPoint } from '../shared/procedural';
import { automation } from './processing-utils';
import { clamp, seeded } from './wave';

/** Interpret one finite gesture. All times are relative to the layer's sync point. */
export function schedule(p:EventPattern,seed:number,bpm:number):EventPoint[] {
  if(p.type==='sequence') {
    if(!p.sequence.length) throw new Error('A sequence requires explicit events.');
    return p.sequence.slice().sort((a,b)=>a.atMs-b.atMs);
  }
  const random=seeded(seed),noise=()=>2*random()-1;
  const duration=p.durationMs,rate=automation(p.rateEnvelope,p.rate),pressure=automation(p.pressure,1,'smooth');
  const frequency=(ms:number)=>clamp(rate(clamp(ms/duration))*(p.clock==='beats'?bpm/60:1),.001,1000);
  const times:number[]=[];
  const push=(t:number)=>{ if(t>=0 && t<duration) times.push(t); };
  switch(p.type) {
    case 'scatter':case 'burst':case 'swarm':
      for(let i=0;i<p.count;i++) {
        const fraction=p.type==='burst'?i/p.count:p.type==='swarm'?(i+random())/p.count:random();
        const t=duration*fraction**(p.shape*(p.type==='burst'?2:1));
        push(clamp(t+noise()*p.jitter*duration/p.count,0,duration-.0001));
      }
      break;
    case 'bounce':case 'collision':{
      const flight=2000*Math.sqrt(2*p.height/p.gravity);
      let t=0;
      for(let i=0;i<p.count && t<duration;i++) {
        push(t);
        if(p.type==='collision') {
          const fragments=Math.min(8,Math.floor(p.rate*p.restitution**i));
          for(let j=0;j<fragments && times.length<p.count;j++) push(t+random()**2*flight*.17*p.restitution**i);
          if(times.length>=p.count) break;
        }
        const interval=flight*p.restitution**(i+1);
        if(interval<Math.max(.4,p.minimumMs)) break;
        t+=interval*(1+noise()*p.jitter*.35);
      }
      break;
    }
    case 'cascade':
      for(let i=0;i<p.count;i++) push(duration*((i+random()*p.jitter)/p.count)**p.shape);
      break;
    case 'stream':case 'friction':case 'ratchet':case 'pulse':case 'footsteps': {
      let t=0;
      for(let i=0;i<p.count && t<duration;i++) {
        let interval=1000/frequency(t);
        if(p.type==='stream') interval*=-Math.log(Math.max(1e-6,1-random()));
        if(p.type==='friction') interval*=(.15+random()**2*2)/Math.max(.05,pressure(t/duration));
        if(p.type==='ratchet') interval*=Math.max(.03,1-t/duration)**(p.shape*.72);
        if(i%2) push(t+interval*p.swing);
        else push(t);
        t+=Math.max(.1,interval*(1+noise()*p.jitter));
      }
      break;
    }
  }
  const out:EventPoint[]=[];
  let previous=-Infinity;
  for(const [index,atMs] of times.sort((a,b)=>a-b).entries()) {
    if(atMs-previous<p.minimumMs || random()>=p.density) continue;
    const progress=atMs/duration;
    const velocity=clamp(p.velocity*pressure(progress)*(1+noise()*p.velocityJitter));
    if(velocity<.0001) continue;
    const pan=p.type==='footsteps'?(index%2?1:-1):p.type==='swarm'?Math.sin(progress*Math.PI*4+random()*.6):noise();
    const bounce=p.type==='bounce' ? 20*index*Math.log10(p.restitution) : 0;
    const gainDb=20*Math.log10(velocity)+bounce-p.decayDb*progress+(index%p.accentEvery?0:p.accentDb);
    const pitch=index*p.pitchStep+(p.type==='swarm'?noise()*3:p.type==='friction'?12*(velocity-.5):0);
    out.push({atMs,velocity,pan:pan*p.spread,gainDb:clamp(gainDb,-120,48),pitch:clamp(pitch,-60,60)});
    previous=atMs;
  }
  return out;
}
