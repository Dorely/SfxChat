import type { Step } from '../shared/processing';
import { channelAt, follower, frames, peakAt, tau, type Random } from './processing-utils';
import { clamp, gain, interpolate, peakOf, type Sound } from './wave';

export function distort(s:Sound,p:Step<'distort'>) {
  const input=gain(p.driveDb),output=gain(p.outputDb);
  const fn=(x:number)=>{
    switch(p.shape) {
      case 'hard':return clamp(x,-1,1);
      case 'soft':return Math.tanh(x);
      case 'tube':return Math.tanh(x+.27*Math.abs(x));
      case 'tape':return x/Math.sqrt(1+x*x);
      case 'fold':return 2/Math.PI*Math.asin(Math.sin(x*Math.PI/2));
      case 'rectify':return Math.abs(x);
      case 'asymmetric':return x>0?Math.tanh(2*x):.8*Math.tanh(.8*x);
      case 'cubic':x=clamp(x,-1,1); return 1.5*x-.5*x*x*x;
    }
  };
  const zero=fn(p.bias);
  for(const c of s.channels) for(let i=0;i<c.length;i++) c[i]=output*(fn(input*c[i]+p.bias)-zero);
  return s;
}
export function crush(s:Sound,p:Step<'crush'>,random:Random) {
  const step=2**(1-p.bits);
  for(const c of s.channels) {
    for(let i=0;i<c.length;i+=p.hold) {
      const x=c[i]/step+(p.dither?random()-random():0);
      const quantized=p.bits===1?Math.sign(x):clamp(Math.round(x)*step,-1,1-step);
      c.fill(quantized,i,i+p.hold);
    }
  }
  return s;
}
export function wow(s:Sound,p:Step<'wow'>,random:Random) {
  const rate=s.sampleRate,jitter=follower(rate,3,3),dest=s.channels.map(c=>new Float32Array(c.length));
  for(let i=0;i<frames(s);i++) {
    const phase=tau*i/rate;
    const pos=i+rate*.001*(p.wowMs*Math.sin(phase*p.wowHz)+p.flutterMs*Math.sin(phase*p.flutterHz)+p.jitter*jitter(random()-.5));
    for(let c=0;c<dest.length;c++) dest[c][i]=interpolate(s.channels[c],pos);
  }
  return {sampleRate:rate,channels:dest};
}
export function follow(s:Sound,p:Step<'follow'>,ref:Sound) {
  const peak=peakOf(ref)||1,smooth=follower(s.sampleRate,p.attackMs,p.releaseMs),floor=gain(p.floorDb);
  for(let i=0;i<frames(s);i++) {
    const x=smooth(peakAt(ref,i)/peak);
    const amount=1+p.depth*(Math.max(floor,p.invert?1-x:x)-1);
    for(const channel of s.channels) channel[i]*=amount;
  }
  return s;
}
/** Windowed odd Hilbert kernel for analytic single-sideband shifting. */
const hilbert=Array.from({length:48},(_,i)=>2*i+1).map(k=>2/(Math.PI*k)*(.5+.5*Math.cos(k*Math.PI/96)));
export function modulate(s:Sound,p:Step<'modulate'>,reference?:Sound) {
  if(reference && p.mode==='frequencyShift') throw new Error('Frequency shifting takes a frequency in Hz. Choose ring or AM for a carrier recording.');
  const phase=p.phase*tau/360,step=p.hz*tau/s.sampleRate,peak=reference?peakOf(reference)||1:1;
  for(const [index,channel] of s.channels.entries()) {
    const data=p.mode==='frequencyShift'?channel.slice():channel,carrier=reference?channelAt(reference,index):undefined;
    for(let i=0;i<channel.length;i++) {
      const a=phase+i*step,x=carrier?(carrier[i]??0)/peak:Math.cos(a);
      let y=x*data[i];
      if(p.mode==='frequencyShift') {
        let imag=0;
        for(let j=0;j<hilbert.length;j++) {
          const k=2*j+1;
          imag+=hilbert[j]*((data[i-k]??0)-(data[i+k]??0));
        }
        y-=imag*Math.sin(a);
      } else if(p.mode==='tremolo') y=(data[i]+y)*.5;
      else if(p.mode==='am') y+=data[i];
      channel[i]+=p.depth*(y-data[i]);
    }
  }
  return s;
}
