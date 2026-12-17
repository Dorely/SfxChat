import { z } from 'zod';
import { processDefinitions, processStep, templates, type Chain, type ProcessPreview, type ProcessRecipe, type ProcessRender, type ProcessStep } from '../shared/processing';
import type { SourceRef } from '../shared/samples';
import type { Documents, Origin } from './documents';
import type { WorkbenchService } from './service';
import type { Workshop } from './workshop';
import { Offline, RenderSources, renderOffline } from './offline';
import { allocate, atRate, frames, scale } from './processing-utils';
import { pinSource } from './regions';
import { clamp, gain, mono, type Sound } from './wave';
import { listeningCopy } from './preview';
import { floatWav } from './audio';

export type ProcessCall={ [K in keyof typeof processDefinitions]:[K,z.infer<typeof processDefinitions[K]['schema']>] }[keyof typeof processDefinitions];
function excerpt(input:Sound,start:number,seconds:number) {
  const from=Math.round(start*input.sampleRate),to=from+Math.round(seconds*input.sampleRate);
  if (from>=frames(input)) throw new Error('Preview start is outside the sound.');
  return atRate({sampleRate:input.sampleRate,channels:[mono(input.channels.map(c=>c.subarray(from,to)))]},24000);
}
export class Processing {
  constructor(private service:WorkbenchService,private docs:Documents,private workshop:Workshop,private offline:Offline) {}
  pin(projectId:string,chain:ProcessRender['chain']) {
    const preset=Array.isArray(chain)?undefined:this.docs.get<Chain>(projectId,chain.id,chain.revision,'chain');
    const steps=structuredClone(Array.isArray(chain)?chain:preset!.content.steps);
    for(const p of steps) if('reference' in p && p.reference) p.reference=pinSource(this.docs,this.service,projectId,p.reference);
    return {steps,preset:preset?{id:preset.id,revision:preset.revision,name:preset.name}:undefined};
  }
  async call(origin:Origin,...[name,a]:ProcessCall) {
    switch(name) {
      case 'process_catalog': return {
        processors:processStep.options.map(s=>({type:s.shape.type.value,parameters:z.toJSONSchema(s,{io:'input'})})).filter(s=>!a.type || s.type===a.type),
        templates
      };
      case 'process_save':return this.docs.save(a,'chain',{...a.chain,steps:this.pin(a.projectId,a.chain.steps).steps},origin);
      case 'process_preview':return this.preview(a);
      case 'process_asset':{
        if(Boolean(a.id)===Boolean(a.sources)) throw new Error('Supply one asset id or a list of sources.');
        const {projectId,seed}=a;
        const sources=(a.sources ?? [{assetId:a.id!}]).map(s=>pinSource(this.docs,this.service,projectId,s));
        const chain=this.pin(projectId,a.chain);
        return this.workshop.submit(name,chain.preset?.name ?? 'Process audio',a,async job=>{
          const levels=[];
          for(const [i,source] of sources.entries()) {
            const metrics=await this.offline.run(async signal=>{
              const media=new RenderSources(this.service,this.docs,projectId,signal);
              const input=await media.add(source);
              await media.chain(chain.steps);
              const result=await renderOffline(media,{kind:'process',source,steps:chain.steps,seed});
              signal.throwIfAborted();
              const parent=input.asset,region=input.sample?.content;
              const pattern=a.name ?? '{name} · '+(chain.preset?.name ?? 'processed');
              const title=pattern.replaceAll('{index}',String(i+1).padStart(2,'0')).replaceAll('{name}',()=>region?.name ?? parent.name);
              const processRender:ProcessRecipe={version:1,source,seed,...chain,hashes:media.hashes};
              const asset=await this.service.media.save(floatWav(result.audio.channels,result.audio.sampleRate),'wav',{
                projectId,name:title.slice(0,240),description:region?.notes ?? parent.description,
                kind:region?'effect':parent.kind,source:'edited',parentId:parent.id,prompt:parent.prompt,processRender,
                tags:[...new Set([...a.tags,...parent.tags,...(region?.tags??[])])],collections:a.collection?[a.collection]:[]
              });
              this.service.store.insertAsset(asset);
              job.output(asset.id);
              if(result.levels.peakDb>.0001) job.note(title+' peaks above full scale. Apply a limiter before integer export.');
              return {assetId:asset.id,...result.levels};
            },job.signal);
            levels.push(metrics);
            job.progress((i+1)/sources.length);
          }
          return {levels};
        });
      }
    }
  }
  private preview(a:ProcessPreview) {
    const {projectId,mode,seed,startSeconds}=a;
    const source:SourceRef=pinSource(this.docs,this.service,projectId,a.source);
    const {steps,preset}=this.pin(projectId,a.chain);
    const duration=mode==='compare'?Math.min(14.8,a.seconds):a.seconds;
    return this.offline.run(async signal=>{
      const media=new RenderSources(this.service,this.docs,projectId,signal);
      const input=await media.add(source);
      if(mode==='before') return {...await listeningCopy(input,startSeconds,duration),mode,source};
      const before=mode==='compare'?excerpt(input,startSeconds,duration):undefined;
      await media.chain(steps);
      const result=await renderOffline(media,{kind:'process',source,steps,seed});
      const after=excerpt(result.audio,startSeconds,duration);
      const match=a.levelMatch?clamp(result.before!.levelDb-result.levels.levelDb,-48,48):0;
      const pad=Math.min(0,-.2-result.levels.peakDb-match,...(before?[-.2-result.before!.peakDb]:[]));
      scale(after,gain(match+pad));
      let output=after;
      const timeline=[];
      if(before) {
        const at=frames(before)+6000;
        output=allocate(at+frames(after),1,24000);
        output.channels[0].set(scale(before,gain(pad)).channels[0]);
        output.channels[0].set(after.channels[0],at);
        timeline.push({label:'before',startSeconds:0,gainDb:pad},{label:'after',startSeconds:at/24000,gainDb:match+pad});
      } else timeline.push({label:'after',startSeconds:0,gainDb:match+pad});
      return { ...await listeningCopy(output),mode,source,preset,seed,timeline,before:result.before,after:result.levels };
    });
  }
}
