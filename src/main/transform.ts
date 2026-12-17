import type { Step } from '../shared/processing';
import { Spectrum } from './spectral';
import { channelAt, coefficient, frames, tau, type Random } from './processing-utils';
import { clamp, gain, interpolate, type Sound } from './wave';

type Fn=(center:number,frame:Spectrum,mag:Float32Array)=>void;
function magnitudes(frame:Spectrum,mag:Float32Array) {
  for(let k=0;k<frame.bins;k++) mag[k]=frame.magnitude(k);
  return mag;
}
/** Centered moving average in frequency, edge windows shortened. */
function smooth(data:Float32Array,out:Float32Array,radius:number) {
  if(!radius) {out.set(data);return;}
  let sum=0;
  for(let i=0;i<radius && i<data.length;i++) sum+=data[i];
  for(let i=0;i<data.length;i++) {
    if(i+radius<data.length) sum+=data[i+radius];
    if(i>radius) sum-=data[i-radius-1];
    out[i]=Math.max(0,sum/(Math.min(data.length,i+radius+1)-Math.max(0,i-radius)));
  }
}
function multiply(frame:Spectrum,k:number,amount:number) { frame.re[k]*=amount;frame.im[k]*=amount; }
function polar(frame:Spectrum,k:number,magnitude:number,phase:number) {
  frame.re[k]=magnitude*Math.cos(phase);frame.im[k]=magnitude*Math.sin(phase);
}
function norm(m:Float32Array) {
  let sum=0;
  for(let k=0;k<m.length;k++) sum+=m[k]*m[k];
  return Math.sqrt(sum/m.length);
}
function denoise(p:Step<'denoise'>,s:Sound,source:Float32Array):Fn {
  const profile=new Spectrum(p.fftSize),{hop,bins}=profile,rate=s.sampleRate;
  const start=Math.round(p.profileStart*rate),end=Math.min(source.length,start+Math.round(p.profileSeconds*rate));
  if(start>=end) throw new Error('Choose a noise profile inside the reference or input.');
  const floor=new Float32Array(bins),weight=new Float32Array(bins),smoothed=weight.slice(),prior=weight.slice();
  let count=0;
  const noise=source.subarray(start,end);
  for(let i=0;i<noise.length;i+=hop) {
    profile.read(noise,i);
    for(let k=0;k<bins;k++) floor[k]+=profile.magnitude(k)**2;
    count++;
  }
  const reduction=gain(-p.reductionDb),sensitivity=gain(p.sensitivityDb);
  for(let k=0;k<bins;k++) floor[k]=Math.sqrt(floor[k]/count);
  const adapt=coefficient(1400,rate/hop);
  return (_,frame,mag)=>{
    for(let k=0;k<bins;k++) {
      if(p.adaptive) {
        const decay=mag[k]<floor[k]?adapt**10:adapt;
        floor[k]=floor[k]*decay+(1-decay)*Math.min(mag[k],floor[k]*1.4+1e-5);
      }
      const ratio=floor[k]*sensitivity/(mag[k]+1e-10);
      weight[k]=Math.max(reduction,1-ratio*ratio);
    }
    smooth(weight,smoothed,p.smoothing);
    for(let k=0;k<bins;k++) {
      // A narrow strong tone should not inherit the attenuation of its quiet neighbors.
      const target=smoothed[k]+Math.max(0,weight[k]-smoothed[k])*clamp((weight[k]-.9)*10);
      const amount=target>=prior[k]?target:.48*target+.52*prior[k];
      prior[k]=amount;
      multiply(frame,k,p.residue?1-amount:amount);
    }
  };
}
function paint(p:Step<'spectralEdit'>,s:Sound,channel:Float32Array):Fn {
  const rate=s.sampleRate,analysis=new Spectrum(p.fftSize);
  const masks=p.masks.map(m=>{
    const start=Math.round(m.start*rate),end=m.end===undefined?channel.length:Math.round(m.end*rate);
    if(start>=end || end>channel.length || m.lowHz>=m.highHz || m.lowHz>=rate/2)
      throw new Error('Choose an increasing time/frequency box within this material.');
    const read=(center:number)=>magnitudes(analysis.read(channel,center),new Float32Array(analysis.bins));
    const a=m.mode==='repair'?read(Math.max(0,start-analysis.n/2)):null;
    const b=m.mode==='repair'?read(Math.min(channel.length-1,end+analysis.n/2)):null;
    return {m,start,end,a,b};
  });
  const edge=(x:number,feather:number)=>x>=0?1:feather?clamp(1+x/feather):0;
  return (at,frame,mag)=>{
    for(const {m,start,end,a,b} of masks) {
      const time=edge(Math.min(at-start,end-at)+frame.hop*.5,m.featherMs*rate/1000);
      if(!time) continue;
      for(let k=0;k<frame.bins;k++) {
        const hz=k*rate/frame.n;
        const freq=edge(Math.min(hz-m.lowHz,m.highHz-hz),m.featherHz);
        if(m.mode==='keep') {multiply(frame,k,1-time*(1-freq));continue;}
        if(!freq) continue;
        const mix=time*freq;
        if(a && b) {
          const t=clamp((at-start)/(end-start)),level=a[k]+(b[k]-a[k])*t;
          polar(frame,k,mag[k]+mix*(level-mag[k]),frame.phase(k));
        } else multiply(frame,k,1-mix+mix*(m.mode==='erase'?0:gain(m.gainDb)));
      }
    }
  };
}
function cross(p:Step<'crossSynthesis'>,length:number,side:Float32Array):Fn {
  const ref=new Spectrum(p.fftSize),other=new Float32Array(ref.bins),spectrum=other.slice(),carrier=other.slice();
  const ratio=2**(-p.shift/12);
  return (at,frame,mag)=>{
    const center=p.alignment==='fit'?Math.round(at*side.length/length):p.alignment==='loop'?((at%side.length)+side.length)%side.length:at;
    magnitudes(ref.read(side,center),other);
    smooth(other,spectrum,p.smoothBins);
    smooth(mag,carrier,p.smoothBins);
    const carrierRms=norm(mag),refRms=norm(other),normal=p.followLevel?1:clamp(carrierRms/(refRms+1e-9),0,32);
    for(let k=0;k<frame.bins;k++) {
      const bin=k*ratio;
      const b=interpolate(other,bin)*normal,env=interpolate(spectrum,bin)*normal;
      const phase=frame.phase(k),sidePhase=bin<ref.bins?ref.phase(Math.min(ref.bins-1,Math.round(bin))):0;
      let value=mag[k],angle=phase;
      switch(p.mode) {
        case 'phase': angle+=p.amount*Math.atan2(Math.sin(sidePhase-phase),Math.cos(sidePhase-phase));break;
        case 'morph':value=b;break;
        case 'subtract':value=Math.max(0,value-b);break;
        case 'multiply':value*=clamp(b/(refRms+1e-9),0,24);break;
        case 'vocode':value*=clamp(env/(carrier[k]+1e-9),0,32);break;
        case 'envelope':value*=clamp(env/(carrierRms+1e-9),0,16);break;
        case 'imprint':value=Math.sqrt(value*b);break;
      }
      polar(frame,k,mag[k]+(value-mag[k])*p.amount,angle);
    }
  };
}
function texture(p:Step<'spectral'>,rate:number,random:Random):Fn {
  const bins=p.fftSize/2+1,cache=new Float32Array(bins),blur=cache.slice(),past=cache.slice();
  const decay=coefficient(p.decayMs,rate*4/p.fftSize);
  const history=Array.from({length:7},()=>cache.slice()),tmp=new Float32Array(7);
  let position=0;
  return (_,frame,mag)=>{
    smooth(mag,blur,p.radius);
    const level=norm(mag);
    if(p.mode==='harmonic'||p.mode==='percussive') {
      history[position].set(mag);
      position=(position+1)%history.length;
    }
    for(let k=0;k<bins;k++) {
      const hz=k*rate/frame.n;
      let value=mag[k],phase=frame.phase(k);
      switch(p.mode) {
        case 'smear':cache[k]=value*(1-decay)+cache[k]*decay;value=cache[k];break;
        case 'blur':value=blur[k];break;
        case 'tilt':value*=gain(clamp(Math.log2(Math.max(20,hz)/p.pivotHz)*p.db,-96,36));break;
        case 'contrast':value*=clamp(value/(blur[k]+1e-9),0,6);break;
        case 'mirror':value=interpolate(mag,2*p.pivotHz*frame.n/rate-k);break;
        case 'scramble':value=mag[clamp(k+Math.round(p.radius*(random()*2-1)),0,bins-1)];break;
        case 'gate':value*=clamp(value/(level*gain(p.db)+1e-8)-.5);break;
        case 'whisper':phase+=p.amount*tau*(random()-.5);break;
        case 'tonal':case 'noisy':{
          const prominence=clamp((value/(blur[k]+1e-9)-1)/2),stable=clamp(past[k]/(value+1e-9));
          const mask=prominence*(.4+.6*stable);
          past[k]=value;
          value*=p.mode==='tonal'?mask:1-mask;
          break;
        }
        case 'harmonic':case 'percussive':{
          for(let j=0;j<7;j++) tmp[j]=history[j][k];
          const tone=tmp.sort()[3];
          for(let j=0;j<7;j++) tmp[j]=mag[clamp(k+Math.round((j-3)*p.radius/3),0,bins-1)];
          const hit=tmp.sort()[3];
          const mask=tone*tone/(tone*tone+hit*hit+1e-12);
          value*=p.mode==='harmonic'?mask:1-mask;
          break;
        }
      }
      polar(frame,k,mag[k]+p.amount*(value-mag[k]),phase);
    }
  };
}
type Transform=Step<'spectral'|'crossSynthesis'|'spectralEdit'|'denoise'>;
export function spectralTransform(s:Sound,p:Transform,random:Random,ref?:Sound) {
  const channels=s.channels.map((c,index)=>{
    const frame=new Spectrum(p.fftSize),mag=new Float32Array(frame.bins),out=new Float32Array(c.length);
    const apply=p.type==='denoise'?denoise(p,s,ref?channelAt(ref,index):c):
      p.type==='spectralEdit'?paint(p,s,c):p.type==='crossSynthesis'?cross(p,frames(s),channelAt(ref!,index)):texture(p,s.sampleRate,random);
    for(let at=-frame.hop;at<c.length+2*frame.hop;at+=frame.hop) {
      magnitudes(frame.read(c,at),mag);
      apply(at,frame,mag);
      frame.add(out,at);
    }
    return out;
  });
  return {sampleRate:s.sampleRate,channels};
}
