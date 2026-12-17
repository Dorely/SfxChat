import type { Compressor, EqBand, Step } from '../shared/processing';
import { Biquad, biquadDesign, type BiquadCoefficients } from './dsp';
import { copy, follower, frames, peakAt, tau } from './processing-utils';
import { clamp, db, gain, type Sound } from './wave';

function design(band:EqBand,rate:number):BiquadCoefficients {
  const {shape,q}=band,frequency=Math.min(rate*.499,band.hz),amount=band.db*2/band.poles;
  if(shape==='highShelf' || shape==='highpass'||shape==='lowpass')
    return biquadDesign(shape==='highShelf'?'highshelf':shape,frequency,rate,q,amount);
  const w=tau*frequency/rate,c=Math.cos(w),alpha=Math.sin(w)/(2*q),a=10**(amount/40);
  let b0=1,b1=-2*c,b2=1,a0=1+alpha,a1=b1,a2=1-alpha;
  switch(shape) {
    case 'peak':
      b0=1+alpha*a; b2=1-alpha*a; a0=1+alpha/a; a2=1-alpha/a;
      break;
    case 'lowShelf': {
      const root=2*Math.sqrt(a)*alpha;
      b0=a*((a+1)-(a-1)*c+root); b1=2*a*((a-1)-(a+1)*c); b2=a*((a+1)-(a-1)*c-root);
      a0=(a+1)+(a-1)*c+root; a1=-2*((a-1)+(a+1)*c); a2=(a+1)+(a-1)*c-root;
      break;
    }
    case 'allpass': b0=a2; b2=a0; break;
    case 'bandpass': b0=alpha; b1=0; b2=-alpha; break;
    case 'notch': break;
  }
  return {b0:b0/a0,b1:b1/a0,b2:b2/a0,a1:a1/a0,a2:a2/a0};
}
export function filter(s:Sound,...bands:EqBand[]) {
  for(const band of bands) {
    const params=design(band,s.sampleRate);
    for(const c of s.channels) for(let j=0;j<band.poles/2;j++) {
      const node=new Biquad(params);
      for(let i=0;i<c.length;i++) c[i]=node.process(c[i]);
    }
  }
  return s;
}
export function dynamicEQ(s:Sound,p:Step<'dynamicEQ'>,ref:Sound) {
  const env=follower(s.sampleRate,p.attackMs,p.releaseMs);
  const detector=filter(copy(ref),{...p.band,shape:'bandpass',poles:2}),wet=filter(copy(s),p.band);
  for(let i=0;i<frames(s);i++) {
    const amount=clamp((db(env(peakAt(detector,i)))-p.thresholdDb)/12);
    for(let c=0;c<s.channels.length;c++) s.channels[c][i]+=(wet.channels[c][i]-s.channels[c][i])*amount;
  }
  return s;
}
export function matchEQ(s:Sound,p:Step<'matchEQ'>,ref:Sound) {
  const differences:EqBand[]=[];
  const energy=(x:Sound,params:BiquadCoefficients)=>{
    let sum=0;
    for(const ch of x.channels) {
      const node=new Biquad(params);
      for(let i=0;i<ch.length;i++) sum+=node.process(ch[i])**2;
    }
    return db(Math.sqrt(sum/(frames(x)*x.channels.length)));
  };
  for(let hz=63;hz<s.sampleRate*.45;hz*=2) {
    const band:EqBand={shape:'bandpass',hz,q:1.4,db:0,poles:2},params=design(band,s.sampleRate);
    differences.push({...band,shape:'peak',db:energy(ref,params)-energy(s,params)});
  }
  const mean=differences.reduce((sum,b)=>sum+b.db,0)/differences.length;
  return filter(s,...differences.map(b=>({...b,db:p.amount*clamp(b.db-mean,-p.maxDb,p.maxDb)})));
}
function over(amount:number,knee:number) {
  if(!knee || amount>=knee/2) return Math.max(0,amount);
  return amount<=-knee/2 ? 0 : (amount+knee/2)**2/(2*knee);
}
type Dynamics = Step<'compressor'|'duck'|'expander'|'gate'> | Compressor;
export function compress(s:Sound,p:Dynamics,reference:Sound=s) {
  const rate=s.sampleRate,lead=Math.round(rate*p.lookaheadMs/1000);
  const expand='type' in p && (p.type==='gate' || p.type==='expander');
  const gate='type' in p && p.type==='gate',hold=gate?Math.round(rate*p.holdMs/1000):0;
  const smooth=follower(rate,expand?p.releaseMs:p.attackMs,expand?p.attackMs:p.releaseMs,expand?p.rangeDb:0);
  const power=follower(rate,8,8);
  let remaining=0;
  // Warm the detector through the lookahead, including the first transient.
  for(let i=-lead;i<frames(s);i++) {
    let x=peakAt(reference,i+lead);
    if(p.detection==='rms') x=Math.sqrt(power(x*x));
    const amount=db(x)-p.thresholdDb;
    if(gate && amount>=0) remaining=hold+1;
    let dbReduction=over(amount,p.kneeDb)*(1-1/p.ratio);
    if(expand) dbReduction=gate?(remaining>0?0:p.rangeDb):Math.min(p.rangeDb,over(-amount,p.kneeDb)*(p.ratio-1));
    if(remaining) remaining--;
    const volume=gain(p.makeupDb-smooth(dbReduction));
    if(i>=0) for(const c of s.channels) c[i]*=volume;
  }
  return s;
}
export function multiband(s:Sound,p:Step<'multiband'>) {
  if(p.lowHz>=p.highHz || p.highHz>=s.sampleRate/2) throw new Error('Choose increasing crossover frequencies below Nyquist.');
  const band:EqBand={shape:'lowpass',hz:p.lowHz,q:Math.SQRT1_2,db:0,poles:2};
  const low=filter(copy(s),band),mid=filter(copy(s),{...band,hz:p.highHz});
  for(let c=0;c<s.channels.length;c++) for(let i=0;i<frames(s);i++) {
    s.channels[c][i]-=mid.channels[c][i];
    mid.channels[c][i]-=low.channels[c][i];
  }
  compress(low,p.low); compress(mid,p.mid); compress(s,p.high);
  for(let c=0;c<s.channels.length;c++) for(let i=0;i<frames(s);i++) s.channels[c][i]+=low.channels[c][i]+mid.channels[c][i];
  return s;
}
export function limit(s:Sound,p:Pick<Step<'limiter'>,'lookaheadMs'|'releaseMs'|'ceilingDb'>) {
  const ahead=Math.round(p.lookaheadMs*s.sampleRate/1000),ceiling=gain(p.ceilingDb);
  const release=follower(s.sampleRate,0,p.releaseMs);
  // A monotonic deque gives the exact linked peak across the lookahead interval.
  const capacity=ahead+2,queue=new Int32Array(capacity);
  let head=0,tail=0;
  for(let i=-ahead;i<frames(s);i++) {
    if(tail>head && queue[head%capacity]<i) head++;
    const x=peakAt(s,i+ahead);
    while(tail>head && peakAt(s,queue[(tail-1)%capacity])<=x) tail--;
    queue[tail++%capacity]=i+ahead;
    const amount=release(1-Math.min(1,ceiling/Math.max(1e-9,peakAt(s,queue[head%capacity]))));
    if(i>=0) for(const c of s.channels) c[i]*=1-amount;
  }
  return s;
}
export function shapeTransient(s:Sound,p:Step<'transient'>) {
  const quick=follower(s.sampleRate,p.attackMs,p.releaseMs),slow=follower(s.sampleRate,Math.max(p.attackMs*6,12),p.releaseMs);
  for(let i=0;i<frames(s);i++) {
    const x=peakAt(s,i),a=quick(x),b=slow(x);
    const transient=clamp((a-b)/Math.max(1e-6,a));
    const volume=gain(p.sustainDb+(p.attackDb-p.sustainDb)*transient);
    for (const c of s.channels) c[i]*=volume;
  }
  return s;
}
