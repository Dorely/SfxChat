import type { Step } from '../shared/processing';
import { allocate, channelAt, frames, guard, peakAt, shape, type Curve } from './processing-utils';
import { gain, mono, type Sound } from './wave';

export function routeChannels(s:Sound,p:Step<'channels'>) {
  const left=s.channels[0],right=s.channels[1] ?? left;
  const as=(...channels:Float32Array[])=>({channels,sampleRate:s.sampleRate});
  const mid=()=>left.map((x,i)=>(x+right[i])/2),side=()=>left.map((x,i)=>(x-right[i])/2);
  if(['stereo','swap','encodeMS','decodeMS'].includes(p.mode)) guard(frames(s),2);
  switch(p.mode) {
    case 'mono':return as(mono(s.channels));
    case 'stereo':return as(left,right===left?right.slice():right);
    case 'left':return as(left);
    case 'right':return as(right);
    case 'swap':return as(right,right===left?left.slice():left);
    case 'mid':return as(mid());
    case 'side':return as(side());
    case 'encodeMS':return as(mid(),side());
    case 'decodeMS':return as(left.map((x,i)=>x+right[i]),left.map((x,i)=>x-right[i]));
    case 'invert':case 'invertLeft':case 'invertRight':
      for(const [index,channel] of s.channels.entries()) {
        if(p.mode==='invert' || index===(p.mode==='invertLeft'?0:1))
          for(let i=0;i<channel.length;i++) channel[i]*=-1;
      }
      return s;
  }
}

export function fades(s:Sound,attack:number,release:number,curve:Curve) {
  const n=frames(s);
  for(const c of s.channels) {
    for(let i=0;i<Math.min(n,attack);i++) c[i]*=shape(i/Math.max(1,attack-1),curve);
    for(let i=0;i<Math.min(n,release);i++) c[n-1-i]*=shape(i/Math.max(1,release-1),curve);
  }
  return s;
}

/** Replace [start,end) with another segment. Fades overlap the neighboring material. */
function join(s:Sound,start:number,end:number,insert?:Sound,fade=0,curve:Curve='cosine') {
  const tail=frames(s)-end,length=insert?frames(insert):0;
  const left=Math.min(start,length,fade),right=Math.min(tail,length-left,fade);
  const out=allocate(start+length+tail-left-right,Math.max(s.channels.length,insert?.channels.length??0),s.sampleRate);
  for(const [c,dest] of out.channels.entries()) {
    const original=channelAt(s,c);
    dest.set(original.subarray(0,start));
    dest.set(original.subarray(end),dest.length-tail);
    if(insert) {
      const ref=channelAt(insert,c);
      for(let i=0;i<length;i++) {
        const into=start-left+i;
        const t=i<left?(i+.5)/left:i>=length-right?(length-i-.5)/right:1;
        dest[into]=t===1?ref[i]:shape(t,curve)*ref[i]+shape(1-t,curve)*dest[into];
      }
    }
  }
  return out;
}
export function splice(s:Sound,p:Step<'splice'>,insert:Sound) {
  const start=p.at===undefined?frames(s):Math.round(p.at*s.sampleRate);
  if(start>frames(s)) throw new Error('Splice point is outside the input.');
  const end=Math.min(frames(s),start+Math.round(p.replaceMs*s.sampleRate/1000));
  return join(s,start,end,insert,Math.round(p.crossfadeMs*s.sampleRate/1000),p.curve);
}
export function silence(s:Sound,p:Step<'silence'>) {
  const rate=s.sampleRate,n=frames(s),ms=(v:number)=>Math.round(rate*v/1000);
  if(p.mode==='remove'||p.mode==='insert') {
    const start=Math.round(p.at*rate),length=ms(p.durationMs);
    if(start>n || !length) throw new Error('Choose a positive silence length and an offset inside the sound.');
    return p.mode==='remove'?join(s,start,Math.min(n,start+length)):join(s,start,start,allocate(length,1,rate));
  }
  const threshold=gain(p.thresholdDb),minimum=ms(p.minimumMs),pad=ms(p.keepMs);
  let write=0,last=0;
  for(let i=0;i<n;) {
    if(peakAt(s,i)>=threshold) { i++; continue; }
    const a=i;
    while(i<n && peakAt(s,i)<threshold) i++;
    if(i-a<minimum || (a && i<n && p.mode==='edges')) continue;
    const from=a+(a?pad:0),until=i-(i<n?pad:0);
    if(until<=from) continue;
    for(const c of s.channels) c.copyWithin(write,last,from);
    write+=from-last; last=until;
  }
  if(!write && last===n) throw new Error('The whole input is below the silence threshold.');
  for(const c of s.channels) c.copyWithin(write,last);
  return {sampleRate:rate,channels:s.channels.map(c=>c.slice(0,write+n-last))};
}
export function trim(s:Sound,p:Step<'trim'>) {
  const start=Math.round(p.start*s.sampleRate),end=p.end===undefined?frames(s):Math.round(p.end*s.sampleRate);
  if(start>=end || end>frames(s)) throw new Error('Choose an increasing trim interval inside the sound.');
  return { sampleRate:s.sampleRate,channels:s.channels.map(c=>c.slice(start,end)) };
}
export function comb(s:Sound,p:Step<'comb'>) {
  const delay=Math.max(1,Math.round(p.delayMs*s.sampleRate/1000));
  const output=allocate(frames(s)+Math.round(p.tailMs*s.sampleRate/1000),s.channels.length,s.sampleRate);
  for(const [c,data] of output.channels.entries()) {
    const input=s.channels[c];
    for(let i=0;i<data.length;i++) data[i]=(input[i]??0)+(i>=delay?(input[i-delay]??0)*p.feedforward+data[i-delay]*p.feedback:0);
  }
  return output;
}
export function blend(dry:Sound,wet:Sound,mix:number,alignEnd=false) {
  const count=Math.max(dry.channels.length,wet.channels.length),n=Math.max(frames(wet),frames(dry));
  const result=allocate(n,count,wet.sampleRate);
  for(const [index,c] of result.channels.entries()) {
    const a=channelAt(dry,index),b=channelAt(wet,index);
    const offset=alignEnd?n-a.length:0;
    for(let i=0;i<n;i++) c[i]=(a[i-offset]??0)*(1-mix)+(b[i]??0)*mix;
  }
  return result;
}
