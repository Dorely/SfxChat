import { fft, hann } from './dsp';
import { automation, frames, guard, seconds, tau, type Random } from './processing-utils';
import { clamp, interpolate, type Sound } from './wave';
import type { Step } from '../shared/processing';

/** Centered, quarter-hop real STFT. Hann squared sums to 3/2 at this overlap. */
export class Spectrum {
  readonly re:Float32Array;
  readonly im:Float32Array;
  readonly window:Float32Array;
  readonly bins:number;
  readonly hop:number;
  constructor(readonly n:number) {
    this.re=new Float32Array(n); this.im=new Float32Array(n); this.window=hann(n);
    this.bins=n/2+1; this.hop=n/4;
  }
  read(channel:Float32Array,center:number) {
    this.im.fill(0);
    for(let i=0;i<this.n;i++) this.re[(i+this.n/2)%this.n]=(channel[center+i-this.n/2] ?? 0)*this.window[i];
    fft(this.re,this.im);
    return this;
  }
  magnitude(k:number) { return Math.hypot(this.re[k],this.im[k]); }
  phase(k:number) { return Math.atan2(this.im[k],this.re[k]); }
  add(out:Float32Array,center:number) {
    this.im[0]=this.im[this.n/2]=0;
    for(let k=1;k<this.n/2;k++) {
      this.re[this.n-k]=this.re[k]; this.im[this.n-k]=this.im[k]; this.im[k]*=-1;
    }
    fft(this.re,this.im);
    const offset=center-this.n/2;
    for(let i=Math.max(0,-offset);i<Math.min(this.n,out.length-offset);i++)
      out[offset+i]+=this.window[i]*this.re[(i+this.n/2)%this.n]/(1.5*this.n);
  }
}

type TimeChange = Step<'pitchTime'|'warp'|'freeze'>;
function transport(input:Sound,p:TimeChange) {
  const rate=input.sampleRate;
  if (p.type==='freeze') {
    if (p.at>=seconds(input)) throw new Error('Freeze point is outside the sound.');
    return {length:Math.round(p.duration*rate),position:()=>Math.floor(p.at*rate)};
  }
  if (p.type==='pitchTime') return {length:Math.round(frames(input)*p.stretch),position:(i:number)=>Math.round(i/p.stretch)};
  const anchors=p.anchors.slice();
  if (anchors[0].source || anchors[0].target) anchors.unshift({source:0,target:0});
  const last=anchors[anchors.length-1],rest=seconds(input)-last.source;
  if (rest>0.5/rate) anchors.push({source:seconds(input),target:last.target+rest});
  if (rest<-.5/rate || anchors.length<2 || anchors.some((a,i)=> i>0 && (a.source<=anchors[i-1].source || a.target<=anchors[i-1].target)))
    throw new Error('Warp anchors must increase in both time axes and stay within the input.');
  const duration=anchors[anchors.length-1].target;
  const map=automation(anchors.map(a=>({at:a.target/duration,value:a.source*rate})),0);
  const end=duration*rate;
  return { length:Math.round(end),position:(i:number)=>i<0?i:i>end?Math.round(frames(input)+i-end):Math.round(map(i/end)) };
}

/** Lock neighboring bins to spectral peaks and propagate phase using measured frequency. */
export function pitchTime(audio:Sound,p:TimeChange,random:Random):Sound {
  const mode=p.type==='pitchTime'?p.mode:'balanced',rate=audio.sampleRate;
  const {length,position}=transport(audio,p);
  guard(length,audio.channels.length);
  const n=2**Math.round(Math.log2(clamp(rate*(mode==='smooth'||mode==='diffuse'?.085:mode==='percussive'?.011:.043),256,8192)));
  const current=new Spectrum(n),earlier=new Spectrum(n),synthesis=new Spectrum(n);
  const {bins,hop}=current, pitch=automation(p.type==='pitchTime'?p.pitchEnvelope:[],0);
  const formant=p.type==='pitchTime'?2**(p.formant/12):1;
  const preserve=p.type==='pitchTime' && p.preserveFormants;
  const drift=p.type==='freeze'?p.drift:mode==='diffuse'?1:0;
  const semitones=p.type==='freeze'?0:p.semitones;
  if (p.type==='pitchTime' && p.stretch===1 && !p.pitchEnvelope.length && semitones===0 && formant===1 && !drift) return audio;
  // Share random phase offsets across channels to preserve stereo placement.
  const phaseSeed=random();
  const channels=audio.channels.map(channel=>{
    const out=new Float32Array(length),phase=new Float64Array(bins),acc=new Float64Array(bins);
    const mag=new Float32Array(bins),envelope=new Float32Array(bins),prefix=new Float64Array(bins+1);
    const peaks=new Int32Array(bins),radius=Math.max(2,Math.round(n*180/rate));
    let salt=Math.floor(phaseSeed*4294967296);
    for(let center=-hop;center<length+hop*2;center+=hop) {
      const inputCenter=position(center);
      current.read(channel,inputCenter);
      earlier.read(channel,inputCenter-hop);
      const ratio=2**(clamp(semitones+pitch(clamp(center/length)),-48,48)/12);
      let flux=0,sum=0;
      for(let k=0;k<bins;k++) {
        mag[k]=current.magnitude(k); phase[k]=current.phase(k);
        sum+=mag[k]; flux+=Math.max(0,mag[k]-earlier.magnitude(k));
        prefix[k+1]=sum;
      }
      let count=0;
      for(let k=0;k<bins;k++) {
        if (mag[k]>(mag[k-1]??-1) && mag[k]>=(mag[k+1]??-1)) peaks[count++]=k;
        if(preserve || formant!==1) {
          const a=Math.max(0,k-radius),b=Math.min(bins,k+radius+1);
          envelope[k]=(prefix[b]-prefix[a])/(b-a);
        }
      }
      const reset=center===-hop || (p.type!=='freeze' && mode!=='smooth' && flux>sum*(mode==='percussive'?.35:.68));
      synthesis.re.fill(0); synthesis.im.fill(0);
      for(let k=0;k<bins;k++) {
        const expected=tau*k*hop/n,delta=phase[k]-earlier.phase(k)-expected;
        const advance=expected+delta-tau*Math.round(delta/tau);
        salt=(Math.imul(1664525,salt)+1013904223)>>>0;
        acc[k]=reset?phase[k]:(acc[k]+advance*ratio+drift*tau*(salt/4294967296-.5))%tau;
      }
      let index=0;
      for(let k=0;k<bins;k++) {
        while(index+1<count && peaks[index]+peaks[index+1]<2*k) index++;
        const root=peaks[index],dest=k+Math.round(root*(ratio-1));
        if(dest<0 || dest>=bins) continue;
        const angle=acc[root]+phase[k]-phase[root];
        let level=mag[k];
        if (preserve || formant!==1) level*=clamp(interpolate(envelope,(preserve?dest:k)/formant)/Math.max(1e-9,envelope[k]),0,8);
        synthesis.re[dest]+=level*Math.cos(angle); synthesis.im[dest]+=level*Math.sin(angle);
      }
      synthesis.add(out,center);
    }
    return out;
  });
  return {channels,sampleRate:rate};
}
