import { z } from 'zod';
import { eventKinds, modTypes, modTargets, synthOptions } from '../shared/procedural';
import { materials } from './physical';
import { schedule } from './events';
import {
  designDefinitions, designSpec, layerSpec, performance, type Design, type DesignRecord,
  type DesignRender, type Performance
} from '../shared/design';
import { revise } from '../shared/design-edit';
import { designs } from '../shared/design-templates';
import type { DocumentRecord } from '../shared/documents';
import { floatWav } from './audio';
import { asPin, loadPlan, Planner, type Plan } from './design-plan';
import type { Documents, Origin } from './documents';
import { Offline, RenderSources, renderOffline } from './offline';
import { listeningCopy } from './preview';
import type { Processing } from './processing';
import { peakOf } from './wave';
import type { WorkbenchService } from './service';
import type { JobContext, Workshop } from './workshop';

export type DesignCall={ [K in keyof typeof designDefinitions]:[K,z.infer<typeof designDefinitions[K]['schema']>] }[keyof typeof designDefinitions];
function controls({seed,solo,mute,bypass,values,adjust,lockSeeds}:Performance) { return {seed,solo,mute,bypass,values,adjust,lockSeeds}; }
function partOf(d:Design,part:string) {
  if(part!=='mix' && ![...d.layers,...d.groups,...d.returns].some(p=>p.id===part)) throw new Error('Unknown part '+part);
  return part;
}
function timing(d:Design) {
  const toFrame=(ms:number)=>Math.round(ms*d.sampleRate/1000);
  return { originFrame:toFrame(d.leadMs),markers:d.markers.map(({id,name,atMs})=>({id,name,frame:toFrame(d.leadMs+atMs)})) };
}
export interface RenderChoice {
  projectId:string;record:DocumentRecord<Design>;plan:Plan;options:Performance;part:string;stems:DesignRender['stems'];
  name?:string;tags:string[];collection?:string;member?:import('../shared/families').FamilyMember;
}

export class Designs {
  constructor(private service:WorkbenchService,private docs:Documents,private processing:Processing,private workshop:Workshop,private offline:Offline) {}
  planner(projectId:string) { return new Planner(this.service,this.docs,this.processing,projectId); }
  save(scope:{projectId:string;id?:string;expectedRevision?:number},design:Design,origin:Origin) {
    const planner=this.planner(scope.projectId);
    const pinned=planner.pin(design);
    planner.prepare(pinned,performance.parse({}));
    return this.docs.save(scope,'design',pinned,origin);
  }
  async call(origin:Origin,...[name,a]:DesignCall) {
    switch(name) {
      case 'event_schedule':return schedule(a.events,a.seed,a.bpm);
      case 'procedural_catalog':return {eventKinds,modTypes,modTargets,materials,
        sources:synthOptions.filter(o=>!a.type||o.shape.type.value===a.type).map(o=>({type:o.shape.type.value,schema:z.toJSONSchema(o,{io:'input'})}))};
      case 'design_catalog': return {
        starters:designs,paths:['layers.<id>.pitch','layers.<id>.source.hz','groups.<id>.gainDb','master.chain.0.ceilingDb','markers.<id>.atMs'],
        time:'Place layers in ms relative to the sync origin or marker. atFrame accepts exact offsets. Automation runs from 0 to 1.',
        macros:'0 to 1. Set, add or scale one or more existing numeric fields. Later mappings run last.'
      };
      case 'design_save':return this.save(a,a.design,origin);
      case 'design_patch':{
        const old=this.docs.get<Design>(a.projectId,a.id,undefined,'design');
        return this.save(a,revise(designSpec.parse(old.content),a.changes),origin);
      }
      case 'design_inspect':{
        const planner=this.planner(a.projectId),{record,plan}=planner.prepare(a.design,controls(a));
        return {revision:record?.revision,dependencies:planner.dependencies,design:plan.design,...timing(plan.design),
          events:plan.voices.map(({nested,...event})=>({...event,child:nested?.design.name}))};
      }
      case 'design_preview':{
        const {plan,record}=this.planner(a.projectId).prepare(a.design,controls(a));
        const part=partOf(plan.design,a.part);
        return this.offline.run(async signal=>{
          const media=new RenderSources(this.service,this.docs,a.projectId,signal);
          await loadPlan(media,plan);
          const output=await renderOffline(media,{kind:'design',plan,part,stems:'none'});
          return {...await listeningCopy(output.audio,a.startSeconds,a.seconds,a.stereo),revision:record?.revision,part,
            ...timing(plan.design),seed:plan.design.seed,levels:output.levels,events:output.events};
        });
      }
      case 'design_render':{
        const options=controls(a),{record,plan}=this.planner(a.projectId).prepare(a.design,options);
        const part=partOf(plan.design,a.part);
        return this.workshop.submit(name,'Render · '+plan.design.name,a,job=>this.render({projectId:a.projectId,record:record!,plan,part,
          options,stems:a.stems,name:a.name,tags:a.tags,collection:a.collection},job));
      }
      case 'design_freeze':{
        const options=controls(a),{plan,record}=this.planner(a.projectId).prepare({id:a.id},options);
        const layer=plan.design.layers.find(l=>l.id===a.layer);
        if(!layer || layer.mute || !plan.voices.some(v=>v.layer===a.layer)) throw new Error('Choose an active layer to freeze.');
        if(record?.revision!==a.expectedRevision) throw new Error('Reload the latest revision before freezing.');
        if(layer.sends.some(s=>s.pre)) throw new Error('Switch pre-fader sends to post-fader before freezing this layer.');
        return this.workshop.submit(name,'Freeze · '+layer.id,a,async job=>{
          const result=await this.render({projectId:a.projectId,record,plan,part:layer.id,options,stems:'none',tags:['frozen']},job);
          job.signal.throwIfAborted();
          const next=frozen(record.content,plan.design,result.parts[0].assetId,layer.id);
          const saved=this.save(a,next,origin);
          return {design:asPin(saved),assetId:result.parts[0].assetId};
        });
      }
    }
  }
  render(choice:RenderChoice,job:JobContext) {
    return this.offline.run(async signal=>{
      const {projectId,record,options,part,stems,plan}=choice;
      const d=plan.design,media=new RenderSources(this.service,this.docs,projectId,signal);
      await loadPlan(media,plan);
      const result=await renderOffline(media,{kind:'design',plan,part,stems});
      const parts=[];
      for(const item of [{id:part,audio:result.audio},...result.stems??[]]) {
        signal.throwIfAborted();
        const name=(choice.name??d.name).replaceAll('{seed}',String(d.seed));
        const designRender:DesignRecord={version:1,design:asPin(record),performance:{...options,seed:d.seed},part:item.id,hashes:media.hashes,...timing(d)};
        const asset=await this.service.media.save(floatWav(item.audio.channels,item.audio.sampleRate),'wav',{
          projectId,source:'authored',kind:'effect',name:(name+(item.id==='mix'?'':' · '+item.id)).slice(0,240),
          description:d.notes,tags:[...new Set([...d.tags,...choice.tags,...(item.id==='mix'?[]:['stem'])])],
          collections:choice.collection?[choice.collection]:[],designRender,familyMember:choice.member
        });
        this.service.store.insertAsset(asset);
        job.output(asset.id);
        if(peakOf(item.audio)>1.000001) job.note(asset.name+' exceeds full scale. Leave headroom for export.');
        parts.push({id:item.id,assetId:asset.id});
      }
      return {design:asPin(record),parts,seed:d.seed,levels:result.levels,events:result.events,...timing(d)};
    },job.signal);
  }
}

function frozen(original:Design,played:Design,assetId:string,id:string):Design {
  const next=designSpec.parse(original),index=next.layers.findIndex(layer=>layer.id===id);
  const {name,role,group,sends,automation}=played.layers[index];
  next.layers[index]=layerSpec.parse({
    id,name,role,group,sends,automation:automation.filter(a=>a.target==='sendDb'),
    atFrame:-Math.round(played.leadMs*played.sampleRate/1000),source:{type:'sample',sample:{assetId}}
  });
  for(const m of next.macros) m.targets=m.targets.filter(t=>{
    const [section,key]=t.path.split('.');
    return section!=='layers' || (key!==id && key!==String(index));
  });
  next.macros=next.macros.filter(m=>m.targets.length);
  return next;
}
