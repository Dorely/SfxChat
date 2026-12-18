import type { Asset } from '../shared/types';
import type { DeliveryPlan, DeliverySource, PlannedClip, Profile } from '../shared/delivery';
import { cuePicks, WorkbenchError, type ReviewBoard } from '../shared/workbench';
import type { DocRef } from '../shared/design';
import { asPin } from './design-plan';
import type { Documents } from './documents';
import type { Store } from './store';
import type { Workshop } from './workshop';

export const tokens=['index','name','cue','variant','part','id','kind','collection','seed'];
export function validateProfile(p:Profile) {
  const name=p.pattern.replace(/\{([a-z]+)\}/g,(token,key)=>tokens.includes(key)?'':token);
  if(/[{}]/.test(name)) throw new Error('Use known substitutions in the output pattern. See delivery_catalog.');
  if(p.layout!=='files' && (p.channels==='source'||['original','ogg','m4a'].includes(p.encoding)))
    throw new Error('Choose mono or stereo WAV or FLAC for a sample-aligned sprite.');
  if(p.encoding==='m4a' && ![8000,11025,12000,16000,22050,24000,32000,44100,48000,64000,88200,96000].includes(p.sampleRate))
    throw new Error('Choose a supported AAC rate such as 44100 or 48000.');
  if(p.encoding==='original' && (p.level!=='keep'||p.channels!=='source'))
    throw new Error('Library copies require unchanged channels and levels.');
  return p;
}

const segment=(s:string)=>{
  let safe=s.normalize('NFC').replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g,'_').trim().replace(/[. ]+$/,'');
  if(!safe || /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(?:\s*\.|$)/i.test(safe)) safe='_'+safe;
  if(Buffer.byteLength(safe)>190) throw new Error('Choose a shorter filename or folder pattern (190 UTF-8 bytes per part).');
  return safe;
};
const number=(value:number)=>String(value).padStart(2,'0');
const extension=(p:Profile,asset?:Asset)=>p.encoding==='original'?asset!.format:
  p.encoding.startsWith('flac')?'flac':p.encoding==='ogg'||p.encoding==='m4a'?p.encoding:'wav';

export function inputsOf(asset:Asset) {
  const ids=new Set(Object.keys({
    ...asset.designRender?.hashes,...asset.processRender?.hashes,...asset.contextRender?.hashes,...asset.arrangementRender?.sourceHashes
  }));
  for(const id of asset.recipeSource?.inputs??[]) ids.add(id);
  if(asset.parentId) ids.add(asset.parentId);
  if(asset.sampleRender && !asset.vaultSource) ids.add(asset.sampleRender.content.assetId);
  return ids;
}
export function assetGraph(store:Store,projectId:string,rootIds:string[]) {
  const assets=new Map<string,Asset>();
  const todo=new Set(rootIds);
  let bytes=0;
  for(const id of todo) {
    const asset=store.asset(id,projectId);
    bytes+=Buffer.byteLength(JSON.stringify(asset));
    if(bytes>24*1024**2 || assets.size>=4096) throw new Error('Split this delivery into smaller sets.');
    assets.set(asset.id,asset);
    for(const source of inputsOf(asset)) todo.add(source);
  }
  return assets;
}
export function sourceWarnings(assets:Iterable<Asset>) {
  const warnings=new Set<string>();
  for(const item of assets) {
    for(const a of [item,...item.vaultSource?.lineage??[]]) {
      const usage=a.acquisition?.attribution.usage;
      const origin=a.recipeSource?.priorSource??a.source;
      if(usage==='reference') warnings.add('Reference only · '+a.name);
      if(usage==='unknown'||(!usage && origin==='imported' && !a.vaultSource)) warnings.add('Confirm usage · '+a.name);
      if(origin==='generated') warnings.add('Check provider terms · '+a.name);
    }
  }
  return [...warnings];
}

type Slot={id:string;variant:number;cue?:string};
export function prepareDelivery(store:Store,docs:Documents,workshop:Workshop,projectId:string,source:DeliverySource,profile:DocRef|Profile) {
  const record='id' in profile?docs.get<Profile>(projectId,profile.id,profile.revision,'delivery'):undefined;
  const p=validateProfile('id' in profile?record!.content:profile);
  let review:ReviewBoard|undefined;
  let slots:Slot[];
  if('reviewId' in source) {
    review=store.review(source.reviewId,projectId);
    if(source.expectedRevision!==review.revision) throw new WorkbenchError('REVISION_CONFLICT','Read the latest review before exporting.');
    if(source.cues?.some(key=>!review!.cues.some(cue=>cue.key===key))) throw new Error('Unknown review cue.');
    slots=review.cues.filter(cue=>!source.cues||source.cues.includes(cue.key))
      .flatMap(cue=>cuePicks(cue).map((id,i)=>({id,variant:i+1,cue:cue.key})));
  } else {
    let ids:string[];
    if('jobId' in source) {
      const job=workshop.get(projectId,source.jobId);
      if(job.status!=='completed') throw new Error('Wait for a completed job or supply individual IDs.');
      ids=job.assetIds.filter(id=>{
        const part=store.asset(id,projectId).designRender?.part;
        return source.includeStems||!part||part==='mix'||job.assetIds.length===1;
      });
    } else ids=source.assetIds;
    slots=ids.map((id,i)=>({id,variant:i+1}));
  }
  if(!slots.length||slots.length>512) throw new Error('Select 1 to 512 sounds. Only kept candidates count in a review.');
  const assets=assetGraph(store,projectId,slots.map(s=>s.id)),warnings=sourceWarnings(assets.values());
  const paths=new Set(['manifest.json','incomplete.json','sprite.json']),folders=new Set<string>(),keys=new Set<string>();
  const unique=(path:string)=>{
    const normalized=path.toLowerCase();
    if(normalized.includes('/')) {
      const folder=normalized.split('/')[0];
      if(paths.has(folder)) throw new Error('Folder conflicts with file '+folder+'. Choose different grouping.');
      folders.add(folder);
    }
    if(paths.has(normalized) || folders.has(normalized)) throw new Error('Duplicate output '+path+'. Add {index} to the pattern.');
    paths.add(normalized);
    return path;
  };
  const clips:PlannedClip[]=slots.map(({id,variant,cue},i)=>{
    const asset=assets.get(id)!;
    if(asset.format==='mid' && p.encoding!=='original') throw new Error('Render MIDI to audio or use original copies.');
    const part=asset.designRender?.part??asset.arrangementRender?.stem;
    const fields:Record<string,string>={index:number(i+1),name:asset.name,cue:cue??'set',variant:number(variant),part:part??'mix',
      kind:asset.kind,id:asset.id,collection:asset.collections[0]??'unfiled',
      seed:String(asset.designRender?.performance.seed??asset.processRender?.seed??asset.arrangementRender?.seed??'source')};
    const key=segment(p.pattern.replace(/\{([a-z]+)\}/g,(_,key:string)=>fields[key]));
    const folder=p.folders==='none'?'':segment(fields[p.folders])+'/';
    if(p.layout!=='files' && keys.has(key.toLowerCase())) throw new Error('Sprite keys need unique names. Include {index}.');
    keys.add(key.toLowerCase());
    const name=folder+key+'.'+extension(p,asset);
    const filename=p.layout==='sprite'?name:unique(name);
    return {index:i+1,assetId:id,name:asset.name,hash:asset.hash,filename,key,cue,variant,part,duration:asset.duration};
  });
  const sprite=p.layout==='files'?undefined:unique(segment(p.spriteName)+'.'+extension(p));
  if(p.level!=='keep' && clips.some(c=>c.part && c.part!=='mix')) warnings.push('Individual level changes may change the balance of stems.');
  const plan:DeliveryPlan={profile:p,preset:record && asPin(record),clips,sprite,warnings};
  return {assets,review,plan};
}
