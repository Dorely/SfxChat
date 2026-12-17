import { schedule } from './events';
import { designSpec, performance, type Audition, type Design, type DocRef, type Performance, type Pin, type VoiceInfo } from '../shared/design';
import { layerSeed, layerTime, perform } from '../shared/design-edit';
import type { DocumentRecord } from '../shared/documents';
import type { Pool, Region, SourceRef } from '../shared/samples';
import type { Documents } from './documents';
import type { RenderSources } from './offline';
import { PoolCursor } from './pools';
import type { Processing } from './processing';
import { pinSource } from './regions';
import type { WorkbenchService } from './service';
import { clamp, seeded } from './wave';

export interface Voice extends VoiceInfo {
  markerSeconds?:number;
  nested?:Plan;
}
export interface Plan {
  design:Design;
  voices:Voice[];
  onlyReturns:boolean;
}
export interface Dependency {
  kind:'sample'|'pool'|'chain'|'design'|'asset';
  id:string;name:string;revision?:number;hash?:string;
}
export const asPin=(r:{id:string;revision:number}):Pin=>({id:r.id,revision:r.revision});
const strips=(d:Design)=>[...d.layers,...d.groups,...d.returns,d.master];

export class Planner {
  private events=0;
  private layers=0;
  private bytes=0;
  private refs=new Map<string,Dependency>();
  get dependencies() { return [...this.refs.values()]; }
  constructor(private service:WorkbenchService,private docs:Documents,private processing:Processing,private projectId:string) {}

  private note(dep:Dependency) {
    const key=dep.id+'@'+dep.revision;
    if(!this.refs.has(key)) this.refs.set(key,dep);
    if(this.refs.size>4096) throw new Error('More than 4096 dependencies. Split this design.');
  }
  private resolve<T>(ref:DocRef,kind:'sample'|'pool'|'design'|'chain'):DocumentRecord<T> {
    const item=this.docs.get<T>(this.projectId,ref.id,ref.revision,kind);
    this.note({...asPin(item),name:item.name,kind});
    return item;
  }
  private sample(source:SourceRef) {
    const sample='sampleId' in source?this.resolve<Region>({id:source.sampleId,revision:source.revision},'sample'):undefined;
    const asset=this.service.store.asset('assetId' in source?source.assetId:sample!.content.assetId,this.projectId);
    this.note({id:asset.id,name:asset.name,hash:asset.hash,kind:'asset'});
    return sample?.content;
  }

  pin(input:Design):Design {
    const d=structuredClone(input);
    for(const s of strips(d)) {
      if(s.preset) s.preset=asPin(this.resolve(s.preset,'chain'));
      s.chain=this.processing.pin(this.projectId,s.chain).steps;
    }
    for(const layer of d.layers) {
      const x=layer.source;
      for(const stage of layer.motion) if(stage.reference) stage.reference=pinSource(this.docs,this.service,this.projectId,stage.reference);
      if('reference' in x && x.reference) x.reference=pinSource(this.docs,this.service,this.projectId,x.reference);
      if(x.type==='design') x.design=asPin(this.resolve(x.design,'design'));
      if(x.type==='pool') x.pool=asPin(this.resolve(x.pool,'pool'));
      if(x.type==='sample') x.sample=pinSource(this.docs,this.service,this.projectId,x.sample);
    }
    const encoded=JSON.stringify(d);
    if(encoded.length>768000) throw new Error('Split designs larger than 768,000 characters into nested parts.');
    return d;
  }
  prepare(ref:Audition['design'],controls:Performance) {
    const record='id' in ref?this.resolve<Design>(ref,'design'):undefined;
    const design=record?designSpec.parse(record.content):this.pin(ref as Design);
    const plan=this.build(design,controls,[]);
    return {record,plan};
  }
  private build(input:Design,controls:Performance,stack:string[]):Plan {
    if(stack.length>8) throw new Error('Nest designs no more than eight levels deep.');
    this.layers+=input.layers.length;
    this.bytes+=JSON.stringify(input).length;
    if(this.layers>1024 || this.bytes>4000000) throw new Error('This expanded design is too large. Freeze a group of layers.');
    const {design,onlyReturns}=perform(input,controls);
    for(const s of strips(design)) {
      if(s.preset) {
        this.resolve(s.preset,'chain');
        s.chain=[...this.processing.pin(this.projectId,s.preset).steps,...s.chain];
      }
      for(const p of s.chain) if('reference' in p && p.reference) this.sample(p.reference);
    }
    const voices:Voice[]=[];
    for(const layer of design.layers) {
      if(layer.mute) continue;
      const seed=layer.seed??layerSeed(design.seed,layer.id);
      const src=layer.source;
      for(const m of layer.motion) if(m.reference) this.sample(m.reference);
      if('reference' in src && src.reference) this.sample(src.reference);
      const cursor=src.type==='pool'?new PoolCursor(this.resolve<Pool>(src.pool,'pool').content,seed):null;
      if(cursor && src.type==='pool') for(let i=0;i<src.offset;i++) if(!cursor.draw(src.velocity)) break;
      const base=layerTime(design,layer);
      const pattern=layer.events;
      const gestures=pattern?schedule(pattern,pattern.group?layerSeed(controls.lockSeeds.includes(layer.id)?input.seed:design.seed,pattern.group):seed,design.bpm):undefined;
      const count=gestures?.length??layer.repeat.count;
      for(let index=0;index<count;index++) {
        if(++this.events>4096) throw new Error('Use up to 4096 events including nested layers.');
        const eventSeed=layerSeed(seed,String(index)),random=seeded(eventSeed);
        if(random()>=layer.probability) continue;
        const hit=gestures?.[index],velocity=(hit?.velocity??1)*(src.type==='pool'?src.velocity:1);
        const pick=src.type==='pool'?cursor!.draw(velocity):null;
        if(src.type==='pool' && !pick) break;
        const source=src.type==='sample'?src.sample:pick?.source;
        const jitter=(range:number)=>range*(random()*2-1);
        const delta=(hit?.atMs??index*layer.repeat.spacingMs)+jitter(layer.random.timingMs);
        const event:Voice={
          layer:layer.id,index,count,velocity,seed:eventSeed,source,poolIndex:pick?.index,
          at:base+Math.round(delta*design.sampleRate/1000),
          pan:clamp(layer.pan+(hit?.pan??0)+jitter(layer.random.pan),-1,1),
          gainDb:layer.gainDb+(hit?.gainDb??0)+jitter(layer.random.gainDb)+(pick?.gainDb??0),
          pitch:layer.pitch+(hit?.pitch??0)+jitter(layer.random.pitch)+(pick?.pitch??0)
        };
        if(source) {
          const sample=this.sample(source);
          if(sample && (layer.align==='marker'||layer.align==='sync')) {
            const marker=sample.markers.find(m=>layer.marker?m.name===layer.marker:m.role==='sync');
            if(!marker && layer.align==='marker') throw new Error('Missing sample marker '+layer.marker+' on '+layer.id);
            if(marker) event.markerSeconds=(sample.reverse?sample.endFrame-marker.frame-1:marker.frame-sample.startFrame)/sample.sampleRate;
          } else if(layer.align==='marker') throw new Error('A named source marker requires a saved sample or nested design.');
        }
        if(src.type==='design') {
          const nested=this.resolve<Design>(src.design,'design');
          const id=nested.id+'@'+nested.revision;
          if(stack.includes(id)) throw new Error('Circular design dependency '+id);
          event.nested=this.build(designSpec.parse(nested.content),performance.parse({seed:eventSeed,values:src.values}),[...stack,id]);
          const child=event.nested.design,marker=child.markers.find(m=>m.id===layer.marker);
          if(layer.align==='marker' && !marker) throw new Error('Missing nested marker on '+layer.id);
          event.markerSeconds=(child.leadMs+(marker?.atMs??0))/1000;
        }
        voices.push(event);
      }
    }
    return {design,voices,onlyReturns};
  }
}

export async function loadPlan(media:RenderSources,plan:Plan) {
  for(const strip of strips(plan.design)) if(!strip.bypass) await media.chain(strip.chain);
  for(const l of plan.design.layers) {
    if(l.mute) continue;
    if('reference' in l.source && l.source.reference) await media.add(l.source.reference);
    for(const m of l.motion) if(m.reference) await media.add(m.reference);
  }
  for(const event of plan.voices) {
    if(event.source) await media.add(event.source);
    if(event.nested) await loadPlan(media,event.nested);
  }
}
