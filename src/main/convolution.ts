import { fft } from './dsp';
import type { Step } from '../shared/processing';
import { allocate, channelAt, frames } from './processing-utils';
import { clamp, type Sound } from './wave';

type Complex={re:Float32Array;im:Float32Array};
const pair=(n:number):Complex=>({re:new Float32Array(n),im:new Float32Array(n)});
function read(x:Complex,c:Float32Array,at:number,size:number) {
  x.re.fill(0);x.im.fill(0);
  if(at<c.length) x.re.set(c.subarray(at,at+size));
  fft(x.re,x.im);
  return x;
}

/** Uniform partitioned convolution with a ring of input spectra, then overlap-add. */
function channel(input:Float32Array,ir:Float32Array,out:Float32Array,offset:number,level:number) {
  const block=ir.length<1024?512:ir.length<16384?2048:8192,n=block*2;
  const count=Math.ceil(ir.length/block),chunks=Math.ceil(input.length/block);
  if(count*chunks*block>420000000 || ir.length>4000000) throw new Error('Use a shorter impulse or source for convolution.');
  const kernels=Array.from({length:count},(_,i)=>read(pair(n),ir,i*block,block));
  const ring=Array.from({length:Math.min(count,chunks)},()=>pair(n));
  const {re,im}=pair(n);
  for(let base=offset,j=0;base<out.length && j<chunks+count-1;base+=block,j++) {
    if(j<chunks) read(ring[j%ring.length],input,j*block,block);
    re.fill(0);im.fill(0);
    for(let k=Math.max(0,j-chunks+1);k<Math.min(count,j+1);k++) {
      const a=ring[(j-k)%ring.length],b=kernels[k];
      for(let i=0;i<=block;i++) {
        re[i]+=a.re[i]*b.re[i]-a.im[i]*b.im[i];
        im[i]-=a.re[i]*b.im[i]+a.im[i]*b.re[i];
      }
    }
    for(let k=1;k<block;k++) {re[n-k]=re[k];im[n-k]=-im[k];}
    fft(re,im);
    for(let i=0;i<Math.min(n-1,out.length-base);i++) out[base+i]+=re[i]*level/n;
  }
}
export function convolve(s:Sound,p:Step<'convolve'>,ref:Sound) {
  const length=p.duration===undefined?frames(ref):Math.min(frames(ref),Math.round(p.duration*s.sampleRate));
  if(length<1 || length>4000000) throw new Error('Choose an impulse with 1 to 4,000,000 frames.');
  const impulse=ref.channels.map(c=>p.reverse?c.slice(0,length).reverse():c.subarray(0,length));
  let energy=0;
  for(const ir of impulse) energy=Math.max(energy,ir.reduce((sum,x)=>sum+x*x,0));
  if(!energy) throw new Error('The impulse response is silent.');
  const level=p.normalize?1/Math.sqrt(energy):1;
  const offset=Math.round(p.preMs*s.sampleRate/1000);
  const result=allocate(frames(s)+(p.trimTail?0:length-1+offset),Math.max(s.channels.length,impulse.length),s.sampleRate);
  for(const [index,target] of result.channels.entries()) channel(channelAt(s,index),impulse[index]??impulse[0],target,offset,level);
  return result;
}

/** Eight delay lines coupled through an orthogonal reflection. RT60 is approximate. */
export function reverb(s:Sound,p:Step<'reverb'>) {
  const rate=s.sampleRate,scale={room:1,hall:2.12,plate:.42,chamber:.84,spring:.6,outdoor:3.15}[p.space];
  const offset=Math.round(p.preMs*rate/1000);
  const tail=Math.round((p.gateMs?Math.min(p.decay,p.gateMs/1000):p.decay)*rate);
  const n=frames(s),out=allocate(n+offset+tail,2,rate);
  const lines=[23.3,29.7,31.1,37.3,41.1,43.7,49.7,53.3].map((delay,index)=>{
    const length=Math.max(3,Math.round(delay*scale*rate/1000)|1);
    return {memory:new Float32Array(length),length,level:0,attenuation:10**(-3*length/(rate*p.decay)),index};
  });
  const damp=clamp(p.damping*.86,.001,.96),spring=p.space==='spring';
  const gate=p.gateMs?Math.round(rate*p.gateMs/1000):Infinity;
  for(let i=0;i<n+tail;i++) {
    const read=p.reverse?n-i-1:i;
    const l=s.channels[0][read]??0,r=channelAt(s,1)[read]??0;
    let sum=0,left=0,right=0;
    for(const line of lines) {
      const sample=line.memory[i%line.length];
      line.level=sample+damp*(line.level-sample);
      sum+=line.level;
      left+=line.index%2?line.level:-line.level;
      right+=line.index%3?line.level:-line.level;
    }
    for(const line of lines) {
      const {index,length}=line;
      const scatter=line.level-sum*.25;
      const feedback=p.diffusion*scatter+(1-p.diffusion)*line.level;
      const drive=(index%2?l:r)*(index===2||index===5?-.34:.34);
      const y=drive+line.attenuation*feedback;
      line.memory[i%length]=spring?Math.tanh(1.2*y)/1.2:y;
    }
    const mid=(left+right)*.25,side=(left-right)*.25*p.width;
    const at=p.reverse?n+tail-1-i:i+offset;
    const edge=clamp((n+gate-i)/(rate*.004));
    out.channels[0][at]=(mid+side)*edge;
    out.channels[1][at]=(mid-side)*edge;
  }
  return out;
}
