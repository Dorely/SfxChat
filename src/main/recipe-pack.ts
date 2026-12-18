import { z } from 'zod';
import { docKind, nameField, revision, uuid, type DocKind } from '../shared/documents';
import { attributionSchema, recordingFinish, recordingFormat } from '../shared/acquisition';
import type { DocRef, Pin } from '../shared/design';
import type { Asset } from '../shared/types';
import type { Inventory, RecipeInput } from '../shared/recipe';
import { asPin } from './design-plan';
import { inputsOf, sourceWarnings } from './delivery-plan';
import { timingKey } from './delivery-render';
import { loopRegion } from './media';
import type { Documents } from './documents';
import type { Store } from './store';
import { metaLimit, receipt, type Receipt } from './pack-files';
import { relink } from './recipe-links';

const integer=z.number().int().nonnegative();
const pin=z.object({id:uuid,revision}).strict();
export const pinKey=(p:DocRef)=>p.id+'@'+p.revision;
const short=z.string().max(2048);
const take=recordingFormat.extend({
  ...recordingFinish.omit({id:true}).shape,peak:z.number(),clippedSamples:integer,frames:integer,rms:z.number()
}).strict();
const acquisition=z.object({
  name:short,relativePath:z.string().max(32768).optional(),downloadUrl:short.optional(),acquiredAt:short,
  sourceBytes:receipt.shape.bytes,sourceHash:receipt.shape.hash,origin:z.enum(['file','url','recording']),
  attribution:attributionSchema,attributionHistory:z.array(z.object({at:short,prior:attributionSchema})).optional(),
  audioStream:integer.optional(),decoder:short.optional(),frames:integer.optional(),
  channels:integer.optional(),sampleRate:integer.optional(),recording:take.optional()
}).strict();
const document=z.object({id:uuid,revision,kind:docKind,content:z.unknown()}).strict();
const asset=z.object({
  id:uuid,kind:z.enum(['effect','voice','music','midi']),format:z.enum(['wav','mp3','ogg','mid']),
  name:short,description:z.string().max(256000),tags:z.array(short).max(4096),collections:z.array(short).max(4096),
  loopPoint:z.object({startSeconds:z.number().nonnegative(),endSeconds:z.number().positive().nullable(),source:z.enum(['file','user'])}).nullable().optional(),
  acquisition:acquisition.optional(),prompt:z.string().max(256000),
  inputs:z.array(uuid).max(4096),documents:z.array(pin).max(4096),
  markers:z.array(z.object({name:short,frame:integer})).max(16384),
  audio:receipt,original:receipt.optional(),
  history:z.object({id:uuid,hash:receipt.shape.hash,source:z.enum(['imported','authored','generated','edited'])}).passthrough()
}).strict();

export const recipeSpec=z.object({
  format:z.literal('sfxchat.recipe'),version:z.literal(1),complete:z.literal(true),name:nameField,
  roots:z.object({documents:z.array(pin).max(128),assetIds:z.array(uuid).max(512)}).strict(),
  documents:z.array(document).max(4096),assets:z.array(asset).max(4096),
  warnings:z.array(z.string().max(4096)).max(16384)
}).strict();
export type Recipe=z.infer<typeof recipeSpec>;
export type MaterialRecord=z.infer<typeof asset>;

function records(a:Asset) {
  const refs:Pin[]=[...a.recipeSource?.documents??[]];
  if(a.sampleRender && !a.vaultSource) refs.push(asPin(a.sampleRender));
  if(a.designRender) refs.push(a.designRender.design);
  if(a.familyMember) refs.push(a.familyMember.family);
  if(a.contextRender?.preset) refs.push(a.contextRender.preset);
  if(a.processRender?.preset) refs.push(asPin(a.processRender.preset));
  for(const ref of [a.processRender?.source,...(a.processRender?.steps??[]).map(s=>'reference' in s?s.reference:undefined)])
    if(ref && 'sampleId' in ref && ref.revision) refs.push({id:ref.sampleId,revision:ref.revision});
  return [...new Map(refs.map(r=>[pinKey(r),r])).values()];
}
function describe(a:Asset):MaterialRecord {
  const {id,name,format,kind,description,prompt,tags,collections,acquisition:source}=a;
  const loop=loopRegion(a);
  const loopPoint=a.loopPoint??(loop?{
    startSeconds:loop.startFrame/loop.sampleRate,endSeconds:loop.endFrame/loop.sampleRate,source:'file' as const
  }:undefined);
  const audio={path:'audio/'+a.hash+'.'+format,hash:a.hash,bytes:a.bytes};
  const original=source?.decoder?{path:'originals/'+source.sourceHash+'.source',hash:source.sourceHash,bytes:source.sourceBytes}:undefined;
  return {
    id,name,format,kind,description,prompt,tags,collections,loopPoint,acquisition:source,
    inputs:[...inputsOf(a)],documents:records(a),markers:timingKey(a).markers,
    audio,original,history:a.recipeSource?JSON.parse(a.recipeSource.record):a
  };
}

/** Visit document dependencies depth-first. Audio lineage can also pull in design and family revisions. */
export function assemble(store:Store,docs:Documents,a:Pick<RecipeInput,'name'|'documents'|'assetIds'|'projectId'>):Recipe {
  const documents:Recipe['documents']=[],assets:MaterialRecord[]=[];
  const pending=new Set(a.assetIds),sources:Asset[]=[];
  const done=new Set<string>(),stack=new Set<string>();
  let size=0;
  const count=(data:unknown)=>{
    size+=Buffer.byteLength(JSON.stringify(data));
    if(size>metaLimit/2) throw new Error('Split this pack into smaller recipes.');
  };
  const visit=(ref:DocRef,kind?:DocKind):Pin=>{
    if(ref.revision && done.has(pinKey(ref))) return {id:ref.id,revision:ref.revision};
    const item=docs.get(a.projectId,ref.id,ref.revision,kind);
    const pin=asPin(item),key=pinKey(pin);
    if(done.has(key)) return pin;
    if(stack.has(key)||stack.size>16) throw new Error('Recursive recipe dependency.');
    stack.add(key);
    const linked=relink(item.kind,item.content,{asset:id=>{pending.add(id);return id;},doc:visit});
    count(linked);
    documents.push({...pin,...linked});
    if(documents.length>4096) throw new Error('Too many recipe revisions.');
    stack.delete(key);done.add(key);
    return pin;
  };
  const roots={documents:a.documents.map(ref=>visit(ref)),assetIds:a.assetIds};
  for(const id of pending) {
    const source=store.asset(id,a.projectId);
    const entry=describe(source);
    count(entry);
    sources.push(source);assets.push(entry);
    for(const dep of entry.inputs) pending.add(dep);
    for(const doc of entry.documents) visit(doc);
    if(pending.size>4096) throw new Error('Too many source files.');
  }
  return recipeSpec.parse({format:'sfxchat.recipe',version:1,complete:true,name:a.name,roots,documents,assets,warnings:sourceWarnings(sources)});
}

export function contents(recipe:Recipe) {
  const files=new Map<string,Receipt>();
  const assets=new Map(recipe.assets.map(a=>[a.id,a]));
  const docs=new Map<string,{kind:DocKind;name:string}>();
  const {roots}=recipe;
  if(!roots.assetIds.length && !roots.documents.length) throw new Error('Choose a sound or workshop revision for the recipe.');
  if(assets.size!==recipe.assets.length || new Set(roots.assetIds).size!==roots.assetIds.length ||
    new Set(roots.documents.map(pinKey)).size!==roots.documents.length) throw new Error('Repeated recipe entry.');
  function file(entry:Receipt,name:string) {
    if(entry.path!==name || (files.has(name) && files.get(name)!.bytes!==entry.bytes)) throw new Error('Invalid material entry.');
    files.set(name,entry);
  }
  const requireAsset=(id:string)=>{
    if(!assets.has(id)) throw new Error('Missing recipe audio '+id+'.');
    return id;
  };
  const requireDoc=(ref:DocRef,kind?:DocKind)=>{
    const info=docs.get(pinKey(ref));
    if(!info || (kind && kind!==info.kind)) throw new Error('Missing or incompatible recipe revision '+pinKey(ref)+'.');
    return {id:ref.id,revision:ref.revision!};
  };
  for(const item of recipe.documents) {
    const key=pinKey(item);
    if(docs.has(key)) throw new Error('Duplicate document revision.');
    const linked=relink(item.kind,item.content,{asset:requireAsset,doc:requireDoc});
    docs.set(key,{kind:item.kind,name:linked.content.name});
  }
  for(const item of recipe.assets) {
    file(item.audio,'audio/'+item.audio.hash+'.'+item.format);
    if((item.kind==='midi')!==(item.format==='mid')) throw new Error('Inconsistent material type.');
    const source=item.acquisition;
    if(!!source?.decoder!==!!item.original) throw new Error('Missing or unexpected original container.');
    if(item.original) file(item.original,'originals/'+item.original.hash+'.source');
    const raw=item.original??item.audio;
    if(source && (raw.hash!==source.sourceHash || raw.bytes!==source.sourceBytes)) throw new Error('Acquisition record differs from archived bytes.');
    if(item.history.hash!==item.audio.hash) throw new Error('Material history differs from the audio hash.');
    item.inputs.forEach(requireAsset);
    item.documents.forEach(ref=>requireDoc(ref));
  }
  roots.documents.forEach(ref=>requireDoc(ref));
  roots.assetIds.forEach(requireAsset);
  const inventory:Inventory={
    name:recipe.name,bytes:[...files.values()].reduce((n,f)=>n+f.bytes,0),
    importBytes:recipe.assets.reduce((n,a)=>n+a.audio.bytes+(a.original?.bytes??0),0),
    warnings:recipe.warnings,
    documents:recipe.documents.map(d=>({...asPin(d),...docs.get(pinKey(d))!,root:roots.documents.some(r=>pinKey(r)===pinKey(d))})),
    assets:recipe.assets.map(a=>{
      const info=a.acquisition?.attribution;
      return {id:a.id,name:a.name,root:roots.assetIds.includes(a.id),hash:a.audio.hash,bytes:a.audio.bytes,
        originalName:a.acquisition?.name,originalBytes:a.original?.bytes,creator:info?.creator,usage:info?.usage,license:info?.license,restrictions:info?.restrictions};
    })
  };
  return {inventory,files:[...files.values()]};
}
