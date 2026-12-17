import type { Step } from '../shared/processing';
import { allocate, automation, channelAt, frames, tau } from './processing-utils';
import { clamp, gain, interpolate, mono, type Sound } from './wave';

export function stereo(s:Sound,p:Step<'stereo'>) {
  const n=frames(s),out=allocate(n,2,s.sampleRate),l=s.channels[0],r=channelAt(s,1);
  const width=automation(p.widthEnvelope,p.width),pan=automation(p.panEnvelope,p.pan);
  const midLevel=gain(p.midDb),sideLevel=gain(p.sideDb),delay=p.delayMs*s.sampleRate/1000;
  const pole=Math.exp(-tau*p.bassMonoHz/s.sampleRate);
  let bass=0;
  for(let i=0;i<n;i++) {
    const t=i/Math.max(1,n-1),a=interpolate(l,i+Math.min(0,delay)),b=interpolate(r,i-Math.max(0,delay));
    const mid=(a+b)*.5*midLevel,side=(a-b)*.5*sideLevel;
    bass=side+pole*(bass-side);
    const spread=(side-bass)*clamp(width(t),-3,4)*(p.swap?-1:1);
    const x=clamp(pan(t),-1,1);
    out.channels[0][i]=(mid+spread)*Math.sqrt(1-x)*Math.min(1,1-p.balance);
    out.channels[1][i]=(mid-spread)*Math.sqrt(1+x)*Math.min(1,1+p.balance);
  }
  return out;
}

/** Project emission time onto each ear's arrival clock, interpolating across successive arrivals. */
export function motion(s:Sound,p:Step<'motion'>) {
  const n=frames(s),rate=s.sampleRate,source=mono(s.channels);
  if(p.path.some((point,i)=>i>0 && point.at<=p.path[i-1].at)) throw new Error('Use strictly increasing positions for the motion path.');
  const axis=(key:'x'|'y'|'z')=>automation(p.path.map(v=>({at:v.at,value:v[key]})),0);
  const x=axis('x'),y=axis('y'),z=axis('z');
  const radius=p.earSpacing*.5,propagation=rate/p.speedOfSound,limit=p.maxDelayMs*rate/1000;
  let nearest=Infinity,farthest=0;
  for(const [index,a] of p.path.entries()) {
    const b=p.path[index+1]??a,dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
    const t=clamp(-(a.x*dx+a.y*dy+a.z*dz)/(dx*dx+dy*dy+dz*dz||1));
    nearest=Math.min(nearest,Math.hypot(a.x+t*dx,a.y+t*dy,a.z+t*dz));
    farthest=Math.max(farthest,Math.hypot(a.x,a.y,a.z));
  }
  const baseline=p.keepDelay?0:Math.max(0,nearest-radius);
  const length=n+Math.ceil(Math.min(limit,propagation*((farthest-nearest)*p.doppler+nearest+radius-baseline)));
  const out=allocate(length,2,rate);
  for(const [c,dest] of out.channels.entries()) {
    const sign=c?1:-1;
    let low=0,last=0,prior=-1;
    for(let i=0;i<n;i++) {
      const t=i/Math.max(1,n-1),dx=x(t),dy=y(t),dz=z(t);
      const distance=Math.hypot(dx,dy,dz),ear=Math.hypot(dx-sign*radius,dy,dz);
      const pan=dx/Math.max(.01,distance);
      const travel=(distance-nearest)*p.doppler+nearest+(ear-distance)-baseline;
      const at=i+clamp(propagation*travel,0,limit);
      if(at<=prior) throw new Error('The path overtakes the sound wave. Slow the motion or lower Doppler.');
      const attenuation=(p.referenceMeters/Math.max(p.referenceMeters,distance))**p.falloff;
      const cutoff=clamp(20000/(1+distance*p.air*.15+p.occlusion*20+Math.max(0,-sign*pan)*1.3),80,rate*.47);
      low+=(source[i]-low)*(1-Math.exp(-tau*cutoff/rate));
      const value=low*attenuation*Math.sqrt((1+sign*pan)*.5)*gain(-14*p.occlusion);
      const first=i===0?Math.max(0,Math.ceil(at)):Math.floor(prior)+1;
      for(let j=first;j<=Math.min(dest.length-1,at);j++) dest[j]=last+(value-last)*(j-prior)/(at-prior);
      last=value;prior=at;
    }
  }
  return out;
}

/** First-order rectangular image sources, relative to direct arrival. */
export function early(s:Sound,p:Step<'early'>) {
  const dims=[p.width,p.length,p.height];
  const source=[p.sourceX,p.sourceY,p.sourceZ].map((x,i)=>x*dims[i]);
  const listener=[p.listenerX,p.listenerY,p.listenerZ].map((x,i)=>x*dims[i]);
  const distance=(a:number[])=>Math.hypot(...a.map((x,i)=>x-listener[i]));
  const direct=distance(source),taps=[];
  for(let axis=0;axis<3;axis++) for(const wall of [0,dims[axis]]) {
    const image=source.slice();image[axis]=2*wall-source[axis];
    const d=distance(image);
    taps.push({delay:Math.max(0,Math.round((d-direct)/343*s.sampleRate)),pan:(image[0]-listener[0])/Math.max(.01,d),
      scale:(1-p.absorption)*(direct+1)/(1+d)});
  }
  const data=mono(s.channels),out=allocate(data.length+Math.max(...taps.map(t=>t.delay)),2,s.sampleRate);
  for(const tap of taps) for(const [c,dest] of out.channels.entries()) {
    const volume=tap.scale*Math.sqrt(.5*(1+(c?1:-1)*tap.pan));
    for(let i=0;i<data.length;i++) dest[i+tap.delay]+=data[i]*volume;
  }
  return out;
}

export function delay(s:Sound,p:Step<'delay'>) {
  const rate=s.sampleRate,n=frames(s),tail=Math.round(p.tailMs*rate*.001);
  const out=allocate(n+tail,2,rate),lo=Math.exp(-tau*p.lowpassHz/rate),hi=Math.exp(-tau*p.highpassHz/rate);
  const taps=p.taps.length?p.taps:[{timeMs:p.syncBeats?60000*p.syncBeats/p.tempo:p.timeMs,gainDb:0,pan:0,feedback:p.feedback}];
  const left=s.channels[0],right=channelAt(s,1);
  for(const tap of taps) {
    const lag=Math.round(tap.timeMs*.001*rate)||1;
    if(lag>=n+tail) continue;
    const line=allocate(lag,2,rate).channels,level=gain(tap.gainDb);
    const low=[0,0],high=[0,0];
    const volumes=[Math.sqrt(1-tap.pan),Math.sqrt(1+tap.pan)];
    for(let i=0;i<n+tail;i++) {
      const slot=i%lag,a=line[0][slot],b=line[1][slot],read=p.reverse?n-1-i:i;
      const l=left[read]??0,r=right[read]??0;
      const write=p.reverse?n+tail-1-i:i;
      for(let c=0;c<2;c++) {
        const delayed=c?b:a,feedback=p.pingPong?(c?a:b):delayed;
        const input=p.pingPong?(c?0:(l+r)*.5):c?r:l;
        const x=input+tap.feedback*feedback;
        low[c]=x+lo*(low[c]-x);
        high[c]=low[c]+hi*(high[c]-low[c]);
        line[c][slot]=low[c]-high[c];
        out.channels[c][write]+=delayed*level*volumes[c];
      }
    }
  }
  return out;
}
export function sweep(s:Sound,p:Step<'chorus'|'flanger'|'phaser'>) {
  const rate=s.sampleRate,n=frames(s),out=allocate(n,2,rate);
  const inc=tau*p.hz/rate;
  if(p.type==='phaser' && p.highHz<=p.lowHz) throw new Error('Phaser highHz must exceed lowHz.');
  for(const [c,dest] of out.channels.entries()) {
    const source=channelAt(s,c),phase=c*p.offset*tau/360;
    if(p.type==='phaser') {
      const stages=new Float64Array(p.stages);
      let last=0;
      for(let i=0;i<n;i++) {
        const hz=p.lowHz*(p.highHz/p.lowHz)**(.5+.5*Math.sin(i*inc+phase));
        const tan=Math.tan(Math.PI*clamp(hz/rate,.00001,.47)),a=(tan-1)/(tan+1);
        let x=source[i]+p.feedback*last;
        for(let k=0;k<p.stages;k++) {
          const next=a*x+stages[k];stages[k]=x-a*next;x=next;
        }
        dest[i]=last=x;
      }
    } else {
      const count=p.type==='chorus'?p.voices:1;
      const memory=new Float32Array(n);
      for(let i=0;i<n;i++) {
        let x=0;
        for(let k=0;k<count;k++) {
          const angle=i*inc*(1+.113*k)+phase+tau*k/count;
          const samples=Math.max(1,(p.delayMs+Math.sin(angle)*p.depthMs)*rate/1000);
          x+=interpolate(memory,i-samples)/count;
        }
        memory[i]=source[i]+p.feedback*x;
        dest[i]=x;
      }
    }
  }
  return out;
}
