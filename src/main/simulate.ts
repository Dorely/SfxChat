import type { Context, Simulation, Trigger } from '../shared/context';
import { layerSeed } from '../shared/design-edit';
import type { SourceRef } from '../shared/samples';
import { lookup, type MediaBank } from './process-sound';
import { allocate, atRate, channelAt, finite, frames, levels, peakAt, scale } from './processing-utils';
import { clamp, fades, gain, interpolate, seeded, type Sound } from './wave';

export type Loops=Record<string,{startFrame:number;endFrame:number;sampleRate:number}>;
const rate=48000;
const frame=(ms:number)=>Math.round(ms*rate/1000);
const ms=(n:number)=>n*1000/rate;

function schedule(a:Context) {
  const random=seeded(layerSeed(a.seed,'schedule'));
  const timeline:Context['events']=[];
  if(a.mode==='sequence') {
    return a.events.slice().sort((x,y)=>x.atMs-y.atMs);
  }
  let at=0;
  for(let i=0;i<a.count && at<a.duration*1000;i++) {
    const pan=a.mode==='walk'?a.alternatePan*(i%2?1:-1):a.mode==='scatter'?a.alternatePan*(random()*2-1):0;
    const atMs=a.mode==='scatter'?random()*1000*a.duration:Math.max(0,at+(i && a.mode!=='transition'?a.jitterMs*(random()*2-1):0));
    if(atMs<a.duration*1000) timeline.push({atMs,pan,gainDb:0,pitch:0});
    if(a.mode==='scatter') continue;
    let step=a.intervalMs;
    if(a.mode==='accelerate') step+=(a.endIntervalMs-step)*at/(a.duration*1000);
    if(a.mode==='walk') step*=1+a.swing*(i%2?1:-1);
    at+=step;
  }
  return timeline.sort((x,y)=>x.atMs-y.atMs);
}

function pickNext(a:Context) {
  const random=seeded(layerSeed(a.seed,'rotation')),n=a.assetIds.length;
  const bag:number[]=[];
  let last=-1;
  return (which?:number)=>{
    if(which) return last=which-1;
    if(a.order==='cycle') return last=(last+1)%n;
    if(a.order==='random') return last=Math.floor(n*random());
    if(!bag.length) {
      for(let i=0;i<n;i++) bag.push(i);
      for(let i=n-1;i>0;i--) {
        const j=Math.floor(random()*(i+1));
        [bag[i],bag[j]]=[bag[j],bag[i]];
      }
      if(n>1 && bag[n-1]===last) [bag[0],bag[n-1]]=[bag[n-1],bag[0]];
    }
    return last=bag.pop()!;
  };
}
interface Voice {
  audio:Sound;start:number;end:number;speed:number;volume:number;attack:number;release:number;
  loop?:{start:number;end:number}; event:Trigger;
}
function readAt(v:Voice,at:number) {
  const pos=(at-v.start)*v.speed;
  return v.loop && pos>=v.loop.end?v.loop.start+(pos-v.loop.start)%(v.loop.end-v.loop.start):pos;
}
function mix(dest:Sound,v:Voice) {
  const {pan}=v.event;
  const gains=[Math.sqrt(1-pan),Math.sqrt(1+pan)];
  if(v.audio.channels.length===1) for(let i=0;i<2;i++) gains[i]*=Math.SQRT1_2;
  for(let i=v.start;i<v.end;i++) {
    const a=v.attack?Math.min(1,(i-v.start)/v.attack):1;
    const b=v.release?Math.min(1,(v.end-i-1)/v.release):1;
    const volume=v.volume*Math.sin(Math.min(a,b)*Math.PI*.5);
    const pos=readAt(v,i);
    for(let c=0;c<2;c++) dest.channels[c][i]+=interpolate(channelAt(v.audio,c),pos)*volume*gains[c];
  }
}
function repeated(audio:Sound,source?:Loops[string]) {
  if(source) {
    const start=Math.round(source.startFrame*audio.sampleRate/source.sampleRate);
    const end=Math.round(source.endFrame*audio.sampleRate/source.sampleRate);
    if(start>=0 && end>start && end<=frames(audio)) return {start,end};
  }
  return {start:0,end:frames(audio)};
}
function source(bank:MediaBank,ref:SourceRef) { return atRate(lookup(bank,ref),rate); }

/** Resolve placement and voice stealing first, so a stolen voice can release before its replacement. */
export function simulate(a:Context,bank:MediaBank,loops:Loops) {
  const n=frame(a.duration*1000),audio=allocate(n,2,rate);
  const rotation=pickNext(a),random=seeded(layerSeed(a.seed,'variation'));
  const jitter=(amount:number)=>amount*(2*random()-1);
  const points=schedule(a);
  const fade=frame(a.fadeMs),transition=a.mode==='transition';
  const overlap=frame(Math.min(a.crossfadeMs,a.intervalMs));
  const sounds=new Map<string,{audio:Sound;match:number}>();
  let size=0;
  const voices:Voice[]=[],events:Trigger[]=[];
  let active:Voice[]=[],maxActive=0,skipped=0,stolen=0,adjacentRepeats=0;
  let previous='';
  for(const [i,t] of points.entries()) {
    const start=frame(t.atMs);
    if(start>=n) continue;
    const pick=rotation(t.pick),assetId=a.assetIds[pick];
    if(!sounds.has(assetId)) {
      const s=source(bank,{assetId});
      size+=s.channels.length*frames(s);
      if(size>48000000) throw new Error('Use a smaller set for this simulation.');
      sounds.set(assetId,{audio:s,match:a.match?clamp(a.levelDb-levels(s).levelDb,-48,36):0});
    }
    const s=sounds.get(assetId)!;
    const pitch=t.pitch+jitter(a.pitchJitter),speed=2**(pitch/12);
    const gainDb=a.gainDb+s.match+t.gainDb+jitter(a.gainJitter);
    const next=points[i+1];
    const length=Math.ceil(frames(s.audio)/speed);
    const finish=transition?(next?frame(next.atMs)+overlap:n):start+Math.min(length,t.lengthMs?frame(t.lengthMs):length);
    const end=Math.min(n,finish);
    const event:Trigger={index:i+1,assetId,pick:pick+1,start:ms(start)/1000,end:ms(end)/1000,pan:t.pan,gainDb,pitch,
      truncated:finish>n || (!transition && end-start<length)};
    events.push(event);
    active=active.filter(x=>x.end>start);
    if(active.length>=a.maxVoices) {
      if(a.steal==='skip') {event.skipped=true;event.end=event.start;skipped++;continue;}
      const power=(v:Voice)=>peakAt(v.audio,Math.floor(readAt(v,start)))*v.volume;
      const drop=a.steal==='quietest'?active.reduce((x,y)=>power(y)<power(x)?y:x):active[0];
      drop.event.stolenBy=event.index;
      drop.end=start;
      drop.release=fade;
      drop.event.end=event.start;
      active=active.filter(x=>x!==drop);
      stolen++;
    }
    const voice:Voice={audio:s.audio,start,end,event,speed,volume:gain(gainDb),
      attack:transition && i>0?overlap:0,release:transition && next?overlap:event.truncated||transition?fade:0,
      loop:transition?repeated(s.audio,loops[assetId]):undefined};
    if(assetId===previous) adjacentRepeats++;
    previous=assetId;
    voices.push(voice);active.push(voice);
    maxActive=Math.max(maxActive,active.length);
  }
  if(voices.reduce((sum,v)=>sum+v.end-v.start,0)>100000000) throw new Error('Reduce the duration or number of simultaneous voices.');
  for(const v of voices) mix(audio,v);
  const foregroundDb=levels(audio).levelDb;
  let bedDb:number|null=null;
  if(a.bed) {
    const bed=source(bank,a.bed),background=allocate(n,2,rate);
    const loop=repeated(bed,loops.bed);
    for(const [c,x] of background.channels.entries()) {
      const y=channelAt(bed,c);
      for(let i=0;i<n;i++) x[i]=y[i<loop.end?i:loop.start+(i-loop.start)%(loop.end-loop.start)];
      fades(x,fade,fade);
    }
    scale(background,gain(a.bedGainDb)*(bed.channels.length===1?Math.SQRT1_2:1));
    bedDb=levels(background).levelDb;
    for(const [c,x] of audio.channels.entries()) for(let i=0;i<n;i++) x[i]+=background.channels[c][i];
  }
  const metrics=levels(finite(audio));
  const simulation:Simulation={events,maxActive,skipped,stolen,adjacentRepeats,peakDb:metrics.peakDb,
    foregroundDb,bedDb,contrastDb:bedDb===null?null:foregroundDb-bedDb};
  return {audio,levels:metrics,simulation};
}
