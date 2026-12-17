import { Biquad, gatedLoudness, kWeighting } from './dsp';
import { clamp, db, interpolate, peakOf, resample, type Sound } from './wave';
import type { Step } from '../shared/processing';

export const tau = 2*Math.PI;
export type Random = () => number;
export type Curve = Step<'fade'>['curve'];
export type Points = Step<'envelope'>['points'];
export const frames = (s:Sound) => s.channels[0].length;
export const seconds = (s:Sound) => frames(s)/s.sampleRate;
export const size = (s:Sound) => s.channels.length*frames(s);
export const maxSamples = 48_000_000;
export function guard(length:number,channels:number) {
  if (!Number.isSafeInteger(length) || length < 1 || length * channels > maxSamples)
    throw new Error('Choose a nonempty render within 48 million channel samples.');
  return length;
}
export function allocate(length:number,count:number,sampleRate:number):Sound {
  guard(length,count);
  return {sampleRate,channels:Array.from({length:count},()=>new Float32Array(length))};
}
export function scale(audio:Sound,amount:number):Sound {
  for (const channel of audio.channels) for (let i=0;i<channel.length;i++) channel[i] *= amount;
  return audio;
}
export function resize(audio:Sound,length:number,rate=audio.sampleRate):Sound {
  guard(length,audio.channels.length);
  return { sampleRate:rate,channels:audio.channels.map(c=>resample(c,length,rate===audio.sampleRate?undefined:audio.sampleRate/rate)) };
}
export const atRate = (s:Sound,rate:number) => s.sampleRate===rate ? s : resize(s,Math.max(1,Math.round(seconds(s)*rate)),rate);
export function channelAt(s:Sound,c:number) { return s.channels[c] ?? s.channels[0]; }
export function peakAt(s:Sound,i:number) {
  let v=0;
  for (let c=0;c<s.channels.length;c++) v=Math.max(v,Math.abs(s.channels[c][i] ?? 0));
  return v;
}
export const copy = (s:Sound):Sound => ({sampleRate:s.sampleRate,channels:s.channels.map(c=>c.slice())});
export const coefficient = (ms:number,rate:number) => ms<=0 ? 0 : Math.exp(-1000/(rate*ms));
export function follower(rate:number,attackMs:number,releaseMs:number,initial=0) {
  const up=coefficient(attackMs,rate),down=coefficient(releaseMs,rate);
  let state=initial;
  return (value:number) => state = value + (state>value?down:up)*(state-value);
}
export function shape(t:number,curve:Curve) {
  switch(curve) {
    case 'cosine':return (1-Math.cos(t*Math.PI))/2;
    case 'smooth':return t*t*(3-2*t);
    case 'equalPower':return Math.sin(t*Math.PI/2);
    case 'log':return Math.log1p(99*t)/Math.log(100);
    case 'exponential':return (100**t-1)/99;
    case 'linear':return t;
  }
}
export function automation(points:Points,fallback:number,curve:Curve='linear') {
  const p=points.slice().sort((a,b)=>a.at-b.at);
  if (!p.length) return () => fallback;
  let index=0;
  return (t:number) => {
    while(index && p[index].at>t) index--;
    while(index+1<p.length && p[index+1].at<=t) index++;
    const a=p[index],b=p[index+1];
    if (!b || t<=a.at) return a.value;
    return a.value+(b.value-a.value)*shape((t-a.at)/(b.at-a.at),curve);
  };
}
export function levels(audio:Sound) {
  const [high,low]=kWeighting(audio.sampleRate),block=Math.round(.1*audio.sampleRate);
  const energies=new Array<number>(Math.floor(frames(audio)/block)).fill(0);
  let squares=0,peak=0,weighted=0;
  for (const c of audio.channels) {
    const a=new Biquad(high),b=new Biquad(low);
    let sum=0;
    for(let i=0;i<c.length;i++) {
      const x=c[i],y=b.process(a.process(x));
      squares+=x*x; peak=Math.max(peak,Math.abs(x)); sum+=y*y;
      if ((i+1)%block===0) { energies[(i+1)/block-1]+=sum/block; weighted+=sum; sum=0; }
    }
    weighted+=sum;
  }
  const integratedLufs=gatedLoudness(energies);
  return {peakDb:db(peak),rmsDb:db(Math.sqrt(squares/size(audio))),integratedLufs,
    levelDb:integratedLufs ?? (-.691+db(Math.sqrt(weighted/frames(audio)))),
    duration:seconds(audio),frames:frames(audio),sampleRate:audio.sampleRate,channels:audio.channels.length};
}
export function finite(audio:Sound) {
  if (!Number.isFinite(peakOf(audio))) throw new Error('Audio overflow. Reduce gain, feedback or resonance.');
  return audio;
}

/** Piecewise linear transport speed in source coordinates, integrated exactly per segment. */
export function changeSpeed(audio:Sound,p:Step<'speed'>) {
  if (!p.points.length) return resize(audio,Math.max(1,Math.round(frames(audio)/p.rate)));
  const input=frames(audio), env=automation(p.points,p.rate);
  const points=[...new Set([0,...p.points.map(a=>a.at),1])].sort((a,b)=>a-b);
  let time=0;
  const segments=points.slice(1).map((end,i)=>{
    const start=points[i],a=clamp(env(start),.025,24),b=clamp(env(end),.025,24);
    const slope=(b-a)/((end-start)*input),offset=time;
    time+= Math.abs(slope)<1e-12 ? (end-start)*input/a : Math.log(b/a)/slope;
    return {a,start:start*input,offset,slope,end:time};
  });
  const out=allocate(Math.max(1,Math.round(time)),audio.channels.length,audio.sampleRate);
  let index=0;
  for (let i=0;i<frames(out);i++) {
    while (segments[index].end<i && index+1<segments.length) index++;
    const {a,start,slope,offset}=segments[index],dt=i-offset;
    const position=start+a*(Math.abs(slope)<1e-12 ? dt : Math.expm1(dt*slope)/slope);
    for(let c=0;c<out.channels.length;c++) out.channels[c][i]=interpolate(audio.channels[c],position);
  }
  return out;
}
