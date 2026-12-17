import { z } from 'zod';
import { join } from 'node:path';
import { deliveryDefinitions, profiles, type Profile, type PlannedClip } from '../shared/delivery';
import type { Asset } from '../shared/types';
import type { Documents, Origin } from './documents';
import type { Offline } from './offline';
import type { WorkbenchService } from './service';
import type { JobContext, Workshop } from './workshop';
import { prepareDelivery, tokens, validateProfile } from './delivery-plan';
import { prepareSound, Sprite, timingKey, type Timing } from './delivery-render';
import { encodeSound, type Codecs } from './encode';
import { createPack, member, readJson, receipt, saveBytes, saveJson, sha, verifyMember, type Receipt } from './pack-files';
import { verifiedCopy } from './sources';

type Ops=typeof deliveryDefinitions;
export type DeliveryCall={ [K in keyof Ops]:[K,z.infer<Ops[K]['schema']>] }[keyof Ops];
type Request=z.infer<Ops['delivery_export']['schema']>;
type Prepared=ReturnType<typeof prepareDelivery>;
type FileEntry=Receipt & {key?:string;timing?:Timing};
type DeliveredClip=PlannedClip & {timing?:Timing};
const manifest=z.object({
  format:z.literal('sfxchat.delivery'),version:z.literal(1),complete:z.literal(true),
  files:z.array(receipt.extend({key:z.string().optional(),timing:z.unknown().optional()})).min(1).max(514)
});

/** A renamed or reordered clip can reuse bytes. Changing the loop or DSP invalidates them. */
function fingerprint(asset:Asset,p:Profile) {
  const {encoding,sampleRate,channels,dither,quality,bitrateKbps,level,peakDb,lufs,markers,waveEnd}=p;
  return sha(JSON.stringify([1,asset.hash,encoding,encoding==='original'?null:
    {timing:timingKey(asset),sampleRate,channels,dither,quality,bitrateKbps,level,peakDb,lufs,markers,waveEnd}]));
}

export class Delivery {
  constructor(private service:WorkbenchService,private docs:Documents,private workshop:Workshop,
    private offline:Offline,private codecs:Codecs) {}

  async call(origin:Origin,...[name,a]:DeliveryCall) {
    switch(name) {
      case 'delivery_catalog':return {profiles,tokens};
      case 'delivery_save':return this.docs.save(a,'delivery',validateProfile(a.profile),origin);
      case 'delivery_plan':return prepareDelivery(this.service.store,this.docs,this.workshop,a.projectId,a.source,a.profile).plan;
      case 'delivery_export':{
        const prepared=prepareDelivery(this.service.store,this.docs,this.workshop,a.projectId,a.source,a.profile);
        return this.workshop.submit(name,'Export · '+prepared.plan.profile.name,a,job=>this.build(a,prepared,job));
      }
      case 'delivery_verify':{
        const {hash,files}=await this.load(a.projectId,a.directory,a.jobId);
        for(const item of files) await verifyMember(a.directory,item);
        return {verified:true,localReceipt:!!a.jobId,manifestHash:hash,files:files.length,bytes:files.reduce((n,f)=>n+f.bytes,0)};
      }
    }
  }

  private async load(projectId:string,root:string,jobId?:string) {
    let expected:string|undefined;
    if(jobId) {
      const job=this.workshop.get(projectId,jobId);
      if(job.operation!=='delivery_export'||job.status!=='completed'||typeof job.result?.manifestHash!=='string')
        throw new Error('Choose a completed delivery job from this project.');
      expected=job.result.manifestHash;
    }
    const {value,hash}=await readJson(root,'manifest.json',expected);
    const {files}=manifest.parse(value);
    if(new Set(files.map(f=>f.path.toLowerCase())).size!==files.length) throw new Error('Repeated delivery file.');
    return {hash,files};
  }

  private async build(a:Request,{assets,review,plan}:Prepared,job:JobContext) {
    const {profile:p,preset,warnings}=plan;
    const {signal}=job;
    const previous=new Map<string,FileEntry>();
    if(a.reuse) {
      if(p.layout==='sprite') throw new Error('Only individual files can be reused.');
      const prior=await this.load(a.projectId,a.reuse.directory,a.reuse.jobId);
      // The locally recorded hash authenticates the previous export, including its timing data.
      for(const file of prior.files) if(file.key) previous.set(file.key,file as FileEntry);
    }
    signal.throwIfAborted();
    const root=await createPack(a.destination);
    const files:FileEntry[]=[],clips:DeliveredClip[]=[];
    const sprite=plan.sprite?new Sprite(p):undefined;
    let reused=0;
    try {
      for(const clip of plan.clips) {
        signal.throwIfAborted();
        const asset=assets.get(clip.assetId)!;
        const key=fingerprint(asset,p),old=previous.get(key),path=clip.filename;
        const seed=parseInt(asset.hash.slice(0,8),16);
        let timing:Timing|undefined;
        if(old || p.encoding==='original') {
          const input=old?await member(a.reuse!.directory,old.path,old.bytes):this.service.media.path(asset);
          const copied=await verifiedCopy(input,join(root,path),old?.hash??asset.hash,signal);
          if(old) {
            reused++;
            if(old.timing) timing={...old.timing,sprite:undefined};
          }
          files.push({...copied,path,key,timing});
        }
        if(p.encoding!=='original' && (!old || sprite)) {
          timing=await this.offline.run(async stop=>{
            const {audio,timing}=await prepareSound(this.service,this.docs,asset,p,stop);
            if(!old && p.layout!=='sprite') {
              const data=await encodeSound(this.codecs,audio,p,seed,timing.markers,timing.loop,stop);
              files.push({...await saveBytes(root,path,data,stop),key,timing:{...timing}});
            }
            sprite?.add(clip.key,audio,timing,seed);
            return timing;
          },signal);
        }
        if(timing && timing.levels.peakDb>0 && p.encoding!=='float32') warnings.push('Above full scale · '+clip.name+' · choose a lower peak target.');
        clips.push({...clip,timing});
        job.progress(clips.length/(plan.clips.length+(sprite?2:1)));
      }
      if(sprite && plan.sprite) {
        const name=plan.sprite;
        await this.offline.run(async stop=>{
          const {audio,markers,spans}=sprite.finish();
          const data=await encodeSound(this.codecs,audio,p,1,markers,undefined,stop,spans);
          files.push(await saveBytes(root,name,data,stop));
          files.push(await saveJson(root,'sprite.json',{
            file:name,sampleRate:p.sampleRate,frames:audio.channels[0].length,endExclusive:true,
            clips:clips.map(c=>({key:c.key,...c.timing!.sprite,markers:c.timing!.markers,loop:c.timing!.loop}))
          }));
        },signal);
      }
      signal.throwIfAborted();
      for(const warning of warnings) job.note(warning);
      const saved=await saveJson(root,'manifest.json',{
        format:'sfxchat.delivery',version:1,complete:true,profile:p,preset,source:a.source,review,
        files,clips,sprite:plan.sprite,endExclusive:true,sources:[...assets.values()],warnings
      });
      return {manifestHash:saved.hash,clips:clips.length,files:files.length,reused,bytes:files.reduce((n,f)=>n+f.bytes,0)};
    } catch(e) {
      await saveJson(root,'incomplete.json',{complete:false,files}).catch(()=>{});
      throw e;
    }
  }
}
