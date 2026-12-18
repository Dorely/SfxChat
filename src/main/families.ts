import type { z } from 'zod';
import { familyDefinitions, type Family, type FamilyPlan, type Rules } from '../shared/families';
import { contextDefinitions, type Context, type ContextRender } from '../shared/context';
import type { Design, DocRef } from '../shared/design';
import type { Designs } from './designs';
import { asPin } from './design-plan';
import { type Documents, type Identity, type Origin } from './documents';
import { floatWav } from './audio';
import { loopRegion } from './media';
import { Offline, RenderSources, renderOffline } from './offline';
import { listeningCopy } from './preview';
import { frames } from './processing-utils';
import { summarize } from './quality';
import { pinSource } from './regions';
import type { WorkbenchService } from './service';
import type { Loops } from './simulate';
import { takesFor } from './takes';
import type { JobContext, Workshop } from './workshop';

export const batchDefinitions={...familyDefinitions,...contextDefinitions};
type Ops=typeof batchDefinitions;
export type BatchCall={ [K in keyof Ops]:[K,z.infer<Ops[K]['schema']>] }[keyof Ops];

export class Families {
  constructor(private service:WorkbenchService,private docs:Documents,private designs:Designs,private workshop:Workshop,private offline:Offline) {}

  private plan(projectId:string,input:Family|DocRef,generation:number,indices?:number[]) {
    const saved='id' in input?this.docs.get<Family>(projectId,input.id,input.revision,'family'):undefined;
    const family='id' in input?saved!.content:input;
    const ref=family.design;
    const design=this.docs.get<Design>(projectId,ref.id,ref.revision,'design');
    const plan:FamilyPlan={family:saved && asPin(saved),design:asPin(design),...takesFor(design.content,family,generation,indices)};
    return {family,plan};
  }

  private scenario(projectId:string,input:DocRef|Context) {
    const saved='id' in input?this.docs.get<Context>(projectId,input.id,input.revision,'context'):undefined;
    const context=structuredClone('id' in input?saved!.content:input);
    if(new Set(context.assetIds).size!==context.assetIds.length) throw new Error('Choose each input once. Use sequence events to repeat it.');
    if(context.mode==='sequence' && (!context.events.length || context.events.some(t=>Math.round(t.atMs*48)>=Math.round(context.duration*48000) || (t.pick??1)>context.assetIds.length)))
      throw new Error('Set at least one trigger and keep its time and pick within this scenario.');
    const loops:Context['loops']={};
    const ids=new Set(context.assetIds);
    if(context.bed && 'assetId' in context.bed && Object.keys(context.bed).length===1) ids.add(context.bed.assetId);
    for(const assetId of ids) {
      const asset=this.service.store.asset(assetId,projectId);
      if(asset.format==='mid') throw new Error('Render the MIDI file first.');
      const region=loopRegion(asset);
      const loop=context.loops?context.loops[assetId]:asset.loopPoint??(region && {
        startSeconds:region.startFrame/region.sampleRate,endSeconds:region.endFrame/region.sampleRate
      });
      if(loop) {
        if(loop.endSeconds!==null && loop.startSeconds>=loop.endSeconds) throw new Error('Loop end must follow its start.');
        loops[assetId]={startSeconds:loop.startSeconds,endSeconds:loop.endSeconds};
      }
    }
    context.loops=loops;
    if(context.bed) context.bed=pinSource(this.docs,this.service,projectId,context.bed);
    return {context,preset:saved && asPin(saved)};
  }

  saveFamily(scope:Identity,input:Family,origin:Origin) {
    const {family,plan}=this.plan(scope.projectId,input,0);
    return this.docs.save(scope,'family',{...family,design:plan.design},origin);
  }
  saveContext(scope:Identity,input:Context,origin:Origin) {
    return this.docs.save(scope,'context',this.scenario(scope.projectId,input).context,origin);
  }

  async call(origin:Origin,...[name,a]:BatchCall) {
    const {projectId}=a;
    switch(name) {
      case 'family_plan':return this.plan(projectId,a.family,a.generation,a.indices).plan;
      case 'family_save':return this.saveFamily(a,a.family,origin);
      case 'family_render':{
        const {family,plan}=this.plan(projectId,a.family,a.generation,a.indices);
        return this.workshop.submit(name,'Variations · '+family.name,a,async job=>{
          const takes=[];
          for(const take of plan.takes) {
            job.signal.throwIfAborted();
            const resolved=this.designs.planner(projectId).prepare(plan.design,take.performance);
            const member={family:plan.family!,index:take.index,generation:a.generation,parameters:take.parameters};
            const result=await this.designs.render({projectId,record:resolved.record!,plan:resolved.plan,options:take.performance,part:'mix',
              name:take.name,collection:a.collection??family.name,tags:family.tags,stems:a.stems,member},job);
            takes.push({...member,assetId:result.parts[0].assetId,parts:result.parts,seed:result.seed,levels:result.levels});
            job.progress(takes.length/plan.takes.length);
          }
          return {family:plan.family,design:plan.design,total:plan.total,takes};
        });
      }
      case 'audio_check':return this.check(projectId,a.assetIds,a.rules);
      case 'context_save':return this.saveContext(a,a.context,origin);
      case 'context_preview':return this.listen(projectId,this.scenario(projectId,a.context),a.stereo);
      case 'context_render':{
        const scene=this.scenario(projectId,a.context);
        return this.workshop.submit(name,'In context · '+scene.context.name,a,job=>this.listen(projectId,scene,true,job));
      }
    }
  }

  async check(projectId:string,assetIds:string[],rules:Rules) {
    if(new Set(assetIds).size!==assetIds.length) throw new Error('Choose each asset once.');
    const entries=[];
    for(const assetId of assetIds) {
      const entry=await this.offline.run(async signal=>{
        const source={assetId},media=new RenderSources(this.service,this.docs,projectId,signal);
        const s=await media.add(source);
        const loop=loopRegion(s.asset,{sampleRate:s.sampleRate,frames:frames(s)});
        const result=await renderOffline(media,{kind:'check',source,rules,loop});
        return {assetId,hash:s.asset.hash,name:s.asset.name,...result.measurement!};
      });
      entries.push(entry);
    }
    return summarize(entries,rules);
  }

  private listen(projectId:string,scene:Pick<ContextRender,'context'|'preset'>,stereo:boolean,job?:JobContext) {
    return this.offline.run(async signal=>{
      const {context}=scene,loops:Loops={};
      const media=new RenderSources(this.service,this.docs,projectId,signal);
      for(const assetId of new Set(context.assetIds)) {
        const s=await media.add({assetId}),point=context.loops?.[assetId];
        if(point) {
          const startFrame=Math.round(point.startSeconds*s.sampleRate);
          const endFrame=point.endSeconds===null?frames(s):Math.round(point.endSeconds*s.sampleRate);
          if(startFrame>=endFrame || endFrame>frames(s)) throw new Error('Loop outside '+s.asset.name);
          loops[assetId]={startFrame,endFrame,sampleRate:s.sampleRate};
        }
      }
      if(context.bed) {
        const bed=await media.add(context.bed);
        let region=bed.loop;
        const point='assetId' in context.bed && Object.keys(context.bed).length===1?context.loops?.[bed.asset.id]:undefined;
        if(point) region={startFrame:Math.round(point.startSeconds*bed.sampleRate),
          endFrame:point.endSeconds===null?frames(bed):Math.round(point.endSeconds*bed.sampleRate)};
        if(region) {
          if(region.startFrame>=region.endFrame || region.endFrame>frames(bed)) throw new Error('Invalid background loop.');
          loops.bed={...region,sampleRate:bed.sampleRate};
        }
      }
      const result=await renderOffline(media,{kind:'context',context,loops});
      const simulation=result.simulation!;
      if(!job) return {...await listeningCopy(result.audio,0,30,stereo),...scene,simulation,levels:result.levels};
      signal.throwIfAborted();
      const contextRender:ContextRender={version:1,...scene,simulation,hashes:media.hashes};
      const asset=await this.service.media.save(floatWav(result.audio.channels,result.audio.sampleRate),'wav',{
        projectId,name:context.name,tags:[...new Set(['simulation',...context.tags])],source:'authored',kind:'effect',contextRender
      });
      this.service.store.insertAsset(asset);
      job.output(asset.id);
      if(simulation.peakDb>0) job.note('Overlaps exceed full scale. Reduce gain before integer export.');
      return {assetId:asset.id,simulation,levels:result.levels};
    },job?.signal);
  }
}
