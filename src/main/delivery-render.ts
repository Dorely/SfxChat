import type { DitherSpan } from './pcm';
import type { Profile } from '../shared/delivery';
import type { Asset } from '../shared/types';
import type { ProcessStep } from '../shared/processing';
import type { Marker, LoopFrames } from './encode';
import type { Documents } from './documents';
import { loopRegion } from './media';
import { RenderSources, renderOffline, type Output } from './offline';
import { allocate, frames, guard } from './processing-utils';
import type { WorkbenchService } from './service';
import type { Sound } from './wave';

export interface Timing {
  frames:number;channels:number;sampleRate:number;
  loop?:LoopFrames;markers:Marker[];levels:Output['levels'];
  sprite?:{startFrame:number;endFrame:number;startSeconds:number;endSeconds:number};
}
function markers(asset:Asset) {
  if(asset.recipeSource) return asset.recipeSource.markers;
  const marks:Marker[]=[];
  const region=asset.sampleRender?.content;
  if(region) for(const m of region.markers) marks.push({name:m.name,frame:region.reverse?region.endFrame-1-m.frame:m.frame-region.startFrame});
  const design=asset.designRender;
  if(design) {
    marks.push({name:'Sync',frame:design.originFrame});
    for(const m of design.markers) marks.push({name:m.name??m.id,frame:m.frame});
  }
  const recording=asset.acquisition?.recording;
  if(recording) for(const m of recording.markers) marks.push({name:m.name,frame:m.frame});
  const scene=asset.contextRender;
  if(scene) for(const e of scene.simulation.events) if(!e.skipped)
    marks.push({name:'Hit '+e.index+' · '+e.pick,frame:Math.round(e.start*48000)});
  return marks;
}
export function timingKey(asset:Asset) {
  return {loop:asset.loopPoint??asset.edit?.loop,markers:markers(asset)};
}
function steps(p:Profile) {
  const chain:ProcessStep[]=[];
  const step={wet:1,bypass:false};
  if(p.channels!=='source') chain.push({type:'channels',mode:p.channels,...step});
  chain.push({type:'sampleRate',hz:p.sampleRate,...step});
  if(p.level==='peak') chain.push({type:'normalize',peakDb:p.peakDb,...step});
  if(p.level==='loudness') chain.push({type:'loudness',lufs:p.lufs,ceilingDb:p.peakDb,...step});
  return chain;
}

export async function prepareSound(service:WorkbenchService,docs:Documents,asset:Asset,p:Profile,signal:AbortSignal) {
  const source={assetId:asset.id};
  const media=new RenderSources(service,docs,asset.projectId,signal);
  const input=await media.add(source);
  const sourceFrames=frames(input),ratio=p.sampleRate/input.sampleRate;
  const region=loopRegion(asset,{sampleRate:input.sampleRate,frames:sourceFrames});
  const result=await renderOffline(media,{kind:'process',steps:steps(p),source,seed:1});
  const n=frames(result.audio);
  const scale=(frame:number)=>Math.round(frame*ratio);
  const loop=region?{startFrame:scale(region.startFrame),endFrame:scale(region.endFrame)}:undefined;
  if(loop && (loop.startFrame<0 || loop.endFrame>n || loop.startFrame>=loop.endFrame))
    throw new Error('Loop is outside the destination audio for '+asset.name);
  const points=markers(asset).filter(m=>m.frame>=0 && m.frame<sourceFrames)
    .map(m=>({...m,frame:Math.min(n-1,scale(m.frame))})).sort((a,b)=>a.frame-b.frame);
  const timing:Timing={frames:n,sampleRate:p.sampleRate,channels:result.audio.channels.length,markers:points,loop,levels:result.levels};
  return {audio:result.audio,timing};
}

export class Sprite {
  private spans:DitherSpan[]=[];
  private tracks:{name:string;s:Sound;at:number}[]=[];
  private total=0;
  private channels:number;
  constructor(private p:Profile) { this.channels=p.channels==='mono'?1:2; }
  add(key:string,s:Sound,timing:Timing,seed:number) {
    const startFrame=this.total+(this.total?Math.round(this.p.gapMs*this.p.sampleRate/1000):0);
    const endFrame=guard(startFrame+frames(s),this.channels);
    this.spans.push({start:startFrame,end:endFrame,seed});
    this.tracks.push({name:key,s,at:startFrame});
    timing.sprite={startFrame,endFrame,startSeconds:startFrame/s.sampleRate,endSeconds:endFrame/s.sampleRate};
    this.total=endFrame;
  }
  finish() {
    const audio=allocate(this.total,this.channels,this.p.sampleRate);
    const markers:Marker[]=[];
    for(const {s,at,name} of this.tracks) {
      markers.push({name,frame:at});
      for(const [i,c] of s.channels.entries()) audio.channels[i].set(c,at);
    }
    this.tracks=[];
    return {audio,markers,spans:this.spans};
  }
}
