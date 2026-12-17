import type { Step } from '../shared/processing';
import { allocate, automation, frames, seconds, tau, type Random } from './processing-utils';
import { clamp, fades, gain, interpolate, type Sound } from './wave';
import { idle, type Modulate } from './movement';

type Settings=Step<'granular'>;
function window(p:Settings,x:number) {
  switch(p.window) {
    case 'hann':return .5-.5*Math.cos(tau*x);
    case 'triangle':return 1-2*Math.abs(.5-x);
    case 'gaussian':return Math.exp(-32*(x-.5)**2);
    case 'trapezoid':return Math.min(1,p.attack?x/p.attack:1,p.release?(1-x)/p.release:1);
    case 'sine':return Math.sin(Math.PI*x);
  }
}
/** Source position, event density and transposition are independent output-time curves. */
export function granular(s:Sound,p:Settings,random:Random,mod:Modulate=idle):Sound {
  const rate=s.sampleRate,input=frames(s),duration=p.duration??seconds(s),n=Math.round(duration*rate);
  const output=allocate(n,2,rate),weights=new Float32Array(n);
  const density=automation(p.densityEnvelope,p.syncBeats?p.tempo/60/p.syncBeats:p.density);
  const pitch=automation(p.pitchEnvelope,p.pitch),position=automation(p.positionEnvelope,p.position);
  const jitter=(range:number)=>range*(2*random()-1);
  let work=0,count=0,drift=0;
  for(let cursor=0;cursor<n;) {
    const t=cursor/n,hop=rate/clamp(mod('grainDensity',t,density(t)),.1,1000);
    const center=Math.round(p.distribution==='random'?random()*n:cursor+jitter(p.jitter*hop*.5));
    const length=Math.max(4,Math.round(rate*p.sizeMs*(1+jitter(p.sizeJitter))/1000)),start=center-Math.floor(length/2);
    work+=length;
    if(++count>150000 || work>180000000) throw new Error('Reduce grain duration or density.');
    drift=clamp(drift+jitter(p.drift*.03125),-1,1);
    const fraction=mod('grainPosition',t,position(t)+(p.positionEnvelope.length?0:t*p.travel))+drift;
    const anchor=clamp(fraction,-100,100)*input+jitter(rate*p.scatterMs/1000);
    let semitones=clamp(mod('grainPitch',t,pitch(t))+jitter(p.pitchJitter),-60,60);
    if(p.quantize.length) semitones=p.quantize.reduce((a,b)=>Math.abs(b-semitones)<Math.abs(a-semitones)?b:a);
    const speed=2**(semitones/12)*(random()<p.reverse?-1:1);
    const pan=clamp(p.pan+jitter(p.spread),-1,1),level=gain(jitter(p.gainJitter))*(s.channels.length===1?Math.SQRT1_2:1);
    const left=level*Math.sqrt(1-pan),right=level*Math.sqrt(1+pan);
    for(let i=Math.max(0,start);i<Math.min(n,start+length);i++) {
      let read=anchor+(i-center)*speed;
      if(p.wrap) read=((read%input)+input)%input;
      if(read<0 || read>=input) continue;
      const w=window(p,(i-start)/(length-1));
      output.channels[0][i]+=interpolate(s.channels[0],read)*w*left;
      output.channels[1][i]+=interpolate(s.channels[1]??s.channels[0],read)*w*right;
      weights[i]+=w*w;
    }
    cursor+=p.distribution==='poisson'?Math.max(1,-Math.log(Math.max(1e-8,1-random()))*hop):hop;
  }
  if(p.normalize) for(const c of output.channels) for(let i=0;i<n;i++) c[i]/=Math.sqrt(Math.max(1,weights[i]));
  for(const c of output.channels) fades(c,Math.round(rate*p.fadeInMs/1000),Math.round(rate*p.fadeOutMs/1000));
  return output;
}
