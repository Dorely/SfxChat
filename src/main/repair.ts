import type { EqBand, Step } from '../shared/processing';
import { filter } from './dynamics';
import { copy, follower, frames, peakAt } from './processing-utils';
import { clamp, gain, type Sound } from './wave';

export function dehum(s:Sound,p:Step<'dehum'>) {
  const bands:EqBand[]=[];
  for(let k=1;k<=p.harmonics && k*p.hz<s.sampleRate*.49;k++)
    bands.push({shape:'notch',hz:k*p.hz,q:p.q,db:0,poles:2});
  return filter(s,...bands);
}
export function wind(s:Sound,p:Step<'wind'>) {
  const low=filter(copy(s),{shape:'lowpass',hz:p.hz,q:.6,db:0,poles:2});
  const high=filter(copy(s),{shape:'highpass',hz:p.hz,q:.7,db:0,poles:2});
  const env=follower(s.sampleRate,4,160),base=gain(p.thresholdDb);
  for(let i=0;i<frames(s);i++) {
    const amount=env(clamp((peakAt(low,i)-base)/(base*3+peakAt(high,i))))*(1-gain(-p.reductionDb));
    for(let c=0;c<s.channels.length;c++) s.channels[c][i]+=amount*(high.channels[c][i]-s.channels[c][i]);
  }
  return s;
}
function bridge(c:Float32Array,start:number,end:number,limit:number) {
  const a=c[start-1],b=c[end],width=end-start+1;
  const left=clamp((a-c[start-2])*width,-6*limit,6*limit);
  const right=clamp((c[end+1]-b)*width,-6*limit,6*limit);
  for(let i=start;i<end;i++) {
    const t=(i-start+1)/width,s=1-t;
    c[i]=clamp(a*s*s*(1+2*t)+b*t*t*(1+2*s)+t*s*(left*s-right*t),-limit,limit);
  }
}
export function declip(s:Sound,p:Step<'declip'>) {
  const edge=gain(p.thresholdDb),max=Math.max(1,Math.round(s.sampleRate*p.widthMs/1000));
  for(const c of s.channels) for(let i=2;i<c.length-2;i++) {
    if(Math.abs(c[i])<edge || Math.abs(c[i-1])>=edge) continue;
    const start=i,sign=Math.sign(c[i]);
    while(i<c.length-2 && c[i]*sign>=edge) i++;
    if(i-start<=max && i<c.length-2 && Math.sign(c[i])===sign) bridge(c,start,i,gain(p.extraDb));
  }
  return s;
}
/** Compare the two boundaries of an impulsive discontinuity against local first differences. */
export function declick(s:Sound,p:Step<'declick'>) {
  const max=Math.max(1,Math.round(s.sampleRate*p.widthMs/1000)),floor=gain(p.floorDb),ratio=gain(p.thresholdDb);
  for(const c of s.channels) {
    const baseline=follower(s.sampleRate,.45,1.5);
    for(let i=3;i<c.length-3;i++) {
      const jump=c[i]-c[i-1],threshold=Math.max(floor,ratio*baseline(Math.abs(c[i-1]-c[i-2])));
      if(Math.abs(jump)<=threshold) continue;
      for(let j=i+1;j<=Math.min(c.length-3,i+max);j++) {
        const back=c[j]-c[j-1];
        if(jump*back>=0 || Math.abs(back)<threshold*.65 || Math.abs(c[j]-c[i-1])>Math.abs(jump)*.65) continue;
        const cap=Math.max(Math.abs(c[i-1]),Math.abs(c[j]),Math.abs(c[i-2]),Math.abs(c[j+1]))*1.35;
        bridge(c,i,j,cap);
        i=j;break;
      }
    }
  }
  return s;
}
