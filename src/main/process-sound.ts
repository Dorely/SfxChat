import { convolve, reverb } from './convolution';
import { granular } from './grains';
import { declip, declick, dehum, wind } from './repair';
import { delay, early, motion, stereo, sweep } from './spatial';
import { spectralTransform } from './transform';
import type { ProcessStep } from '../shared/processing';
import type { SourceRef } from '../shared/samples';
import { crush, distort, follow, modulate, wow } from './color';
import { compress, dynamicEQ, filter, limit, matchEQ, multiband, shapeTransient } from './dynamics';
import { blend, comb, fades, routeChannels, silence, splice, trim } from './edits';
import { atRate, automation, changeSpeed, copy, finite, frames, levels, scale, type Random } from './processing-utils';
import { pitchTime } from './spectral';
import { clamp, gain, peakOf, type Sound } from './wave';

export type MediaBank = Record<string,Sound>;
export const sourceKey = (source:SourceRef) => JSON.stringify(source,Object.keys(source).sort());
export function lookup(bank:MediaBank,source:SourceRef) {
  const sound=bank[sourceKey(source)];
  if(!sound) throw new Error('Missing source in the render plan.');
  return sound;
}
function apply(s:Sound,p:ProcessStep,bank:MediaBank,rng:Random):Sound {
  const reference='reference' in p && p.reference ? atRate(lookup(bank,p.reference),s.sampleRate) : undefined;
  switch(p.type) {
    case 'gain':return scale(s,gain(p.db));
    case 'normalize':return scale(s,gain(p.peakDb)/(peakOf(s)||1));
    case 'loudness':{
      const target=reference?levels(reference).levelDb:p.lufs;
      const amount=gain(clamp(target-levels(s).levelDb,-120,72));
      return scale(s,Math.min(amount,gain(p.ceilingDb)/(peakOf(s)||1)));
    }
    case 'removeDC':
      for(const c of s.channels) {
        const mean=c.reduce((a,b)=>a+b,0)/c.length;
        for(let i=0;i<c.length;i++) c[i]-=mean;
      }
      return s;
    case 'reverse':for(const c of s.channels) c.reverse(); return s;
    case 'trim':return trim(s,p);
    case 'fade':return fades(s,Math.round(p.inMs*s.sampleRate/1000),Math.round(p.outMs*s.sampleRate/1000),p.curve);
    case 'envelope':{
      const env=automation(p.points,0,p.curve);
      for(let i=0;i<frames(s);i++) {
        const amount=gain(clamp(env(i/Math.max(1,frames(s)-1)),-120,48));
        for(const c of s.channels) c[i]*=amount;
      }
      return s;
    }
    case 'splice':return splice(s,p,reference!);
    case 'silence':return silence(s,p);
    case 'channels':return routeChannels(s,p);
    case 'sampleRate':return atRate(s,p.hz);
    case 'speed':return changeSpeed(s,p);
    case 'pitchTime':case 'warp':case 'freeze':return pitchTime(s,p,rng);
    case 'eq':return filter(s,...p.bands);
    case 'comb':return comb(s,p);
    case 'dynamicEQ':return dynamicEQ(s,p,reference??s);
    case 'matchEQ':return matchEQ(s,p,reference!);
    case 'compressor':case 'expander':case 'gate':case 'duck':return compress(s,p,reference);
    case 'multiband':return multiband(s,p);
    case 'limiter':return limit(s,p);
    case 'transient':return shapeTransient(s,p);
    case 'follow':return follow(s,p,reference!);
    case 'distort':return distort(s,p);
    case 'crush':return crush(s,p,rng);
    case 'modulate':return modulate(s,p,reference);
    case 'dehum':return dehum(s,p);
    case 'wind':return wind(s,p);
    case 'declick':return declick(s,p);
    case 'declip':return declip(s,p);
    case 'spectral':case 'spectralEdit':case 'denoise':case 'crossSynthesis':return spectralTransform(s,p,rng,reference);
    case 'granular':return granular(s,p,rng);
    case 'stereo':return stereo(s,p);
    case 'motion':return motion(s,p);
    case 'early':return early(s,p);
    case 'delay':return delay(s,p);
    case 'chorus':case 'flanger':case 'phaser':return sweep(s,p);
    case 'reverb':return reverb(s,p);
    case 'convolve':return convolve(s,p,reference!);
    case 'wow':return wow(s,p,rng);
  }
}
/** Owns the input buffers. The shared media bank stays immutable. */
export function processSound(input:Sound,steps:ProcessStep[],bank:MediaBank,random:Random) {
  let s=input;
  for(const p of steps) {
    if(p.bypass || !p.wet) continue;
    try {
      const dry=p.wet<1?copy(s):null;
      s=apply(s,p,bank,random);
      if(dry) s=blend(atRate(dry,s.sampleRate),s,p.wet,(p.type==='reverb'||p.type==='delay') && p.reverse);
      finite(s);
    } catch(error) { throw new Error(p.type+' · '+(error as Error).message); }
  }
  return s;
}
