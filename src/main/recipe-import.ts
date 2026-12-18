import { randomUUID } from 'node:crypto';
import { readFile, unlink } from 'node:fs/promises';
import type { Pin } from '../shared/design';
import type { DocumentHeading } from '../shared/documents';
import type { ImportRecipe } from '../shared/recipe';
import type { Asset } from '../shared/types';
import type { WorkbenchService } from './service';
import type { Origin } from './documents';
import type { Processing } from './processing';
import type { Sampling } from './sampling';
import type { Designs } from './designs';
import type { Families } from './families';
import type { JobContext } from './workshop';
import { asPin } from './design-plan';
import { validateProfile } from './delivery-plan';
import { midiFileDurationSeconds } from './midi';
import { member, type Receipt } from './pack-files';
import { pinKey, type MaterialRecord, type Recipe } from './recipe-pack';
import { relink, type Linked } from './recipe-links';
import { validateRegion } from './regions';
import { originalPath, verifiedCopy } from './sources';
import { bounds } from './wave';

type Format={frames:number;channels:number;sampleRate:number};
interface Owners {
  service:WorkbenchService;sampling:Sampling;processing:Processing;designs:Designs;families:Families;
}

function register(owners:Owners,projectId:string,item:Linked,origin:Origin,formats:Map<string,Format>):DocumentHeading {
  const {sampling,designs,families,processing,service}=owners;
  const {docs}=sampling;
  const scope={projectId};
  switch(item.kind) {
    case 'sample': {
      const sample=item.content,format=formats.get(sample.assetId);
      const asset=service.store.asset(sample.assetId,projectId);
      if(!format || format.sampleRate!==sample.sampleRate || format.channels!==sample.channels || asset.hash!==sample.hash)
        throw new Error('Recipe sample does not match its audio.');
      const {start,end}=bounds(format,sample);
      validateRegion(format.channels,sample,start,end);
      return docs.save(scope,'sample',{...sample,observedBy:origin},origin);
    }
    case 'pool':return sampling.savePool(scope,item.content,origin);
    case 'chain':return docs.save(scope,'chain',{...item.content,steps:processing.pin(projectId,item.content.steps).steps},origin);
    case 'design':return designs.save(scope,item.content,origin);
    case 'family':return families.saveFamily(scope,item.content,origin);
    case 'context':return families.saveContext(scope,item.content,origin);
    case 'delivery':return docs.save(scope,'delivery',validateProfile(item.content),origin);
  }
}

function localAsset(a:ImportRecipe,item:MaterialRecord,hash:string,idFor:(key:string)=>string):Asset {
  const {name,description,kind,format,tags,prompt,loopPoint,acquisition}=item;
  const collections=a.collection?[...new Set([a.collection,...item.collections])]:item.collections;
  // Imported history remains inert text. Never install calls, approvals or unresolved project IDs.
  const recipeSource={
    manifestHash:hash,originalId:item.id,priorSource:item.history.source,record:JSON.stringify(item.history),inputs:item.inputs.map(idFor),
    documents:[],markers:item.markers
  };
  return {
    id:idFor(item.id),projectId:a.projectId,source:'imported',name,description,kind,format,tags,collections,
    acquisition,loopPoint,prompt,recipeSource,review:'unreviewed',feedback:'',parentId:null,
    hash:item.audio.hash,bytes:item.audio.bytes,duration:null,createdAt:new Date().toISOString(),
    provider:null,model:null,requestId:null,request:null,usage:null
  };
}

export async function importRecipe(owners:Owners,a:ImportRecipe,pack:Recipe,hash:string,origin:Origin,job:JobContext) {
  const {projectId,directory}=a,{service}=owners;
  const {store,media}=service;
  const ids=new Map(pack.assets.map(s=>[s.id,randomUUID()]));
  const idFor=(key:string)=>{
    const id=ids.get(key);
    if(!id) throw new Error('Recipe material is missing.');
    return id;
  };
  const formats=new Map<string,Format>();
  const assets:Asset[]=[];
  const copies:string[]=[];
  const stage=async (receipt:Receipt,target:string)=>{
    job.signal.throwIfAborted();
    const path=await member(directory,receipt.path,receipt.bytes);
    const file=await verifiedCopy(path,target,receipt.hash,job.signal);
    copies.push(target);
    if(file.bytes!==receipt.bytes) throw new Error('Incorrect recipe material length.');
  };
  const revisions=new Map<string,DocumentHeading>();
  const resolve=(ref:{id:string;revision?:number})=>{
    const doc=revisions.get(pinKey(ref));
    if(!doc) throw new Error('Missing linked revision.');
    return doc;
  };
  let committed=false;
  try {
    for(const item of pack.assets) {
      const asset=localAsset(a,item,hash,idFor);
      if(asset.format==='mid' && asset.bytes>16*1024**2) throw new Error('MIDI material exceeds 16 MiB.');
      await stage(item.audio,media.path(asset));
      if(item.original) await stage(item.original,originalPath(media.root,asset.id));
      if(asset.format==='mid') asset.duration=midiFileDurationSeconds(await readFile(media.path(asset)));
      else await media.withSource(asset,async ({frames,channels,sampleRate})=>{
        asset.duration=frames/sampleRate;
        formats.set(asset.id,{frames,channels,sampleRate});
        const loop=asset.loopPoint;
        if(loop) bounds({frames,sampleRate},{startSeconds:loop.startSeconds,endSeconds:loop.endSeconds??undefined});
      });
      assets.push(asset);
      job.progress(.9*assets.length/pack.assets.length);
    }
    job.signal.throwIfAborted();
    const result=store.db.transaction(()=>{
      store.project(projectId);
      for(const asset of assets) store.insertAsset(asset);
      for(const doc of pack.documents) {
        const linked=relink(doc.kind,doc.content,{
          asset:idFor,doc:(ref,kind)=>{
            const record=resolve(ref);
            if(record.kind!==kind) throw new Error('Wrong recipe dependency kind.');
            return asPin(record);
          }
        });
        revisions.set(pinKey(doc),register(owners,projectId,linked,origin,formats));
      }
      // Audio and document links are both project local. Resolve render provenance after all saves.
      for(const [index,asset] of assets.entries()) {
        const links=pack.assets[index].documents;
        if(links.length) {
          const documents:Pin[]=links.map(ref=>asPin(resolve(ref)));
          store.updateAsset(asset.id,{recipeSource:{...asset.recipeSource!,documents}},projectId);
        }
      }
      return {
        documents:pack.documents.map(doc=>({from:asPin(doc),...asPin(resolve(doc)),kind:doc.kind})),
        assets:Object.fromEntries(ids),
        roots:{documents:pack.roots.documents.map(ref=>{
          const doc=resolve(ref);
          return {...asPin(doc),name:doc.name,kind:doc.kind};
        }),assetIds:pack.roots.assetIds.map(idFor)}
      };
    })();
    committed=true;
    job.output(...ids.values());
    return {manifestHash:hash,...result};
  } finally {
    if(!committed) for(const file of copies) await unlink(file).catch(()=>{});
  }
}
