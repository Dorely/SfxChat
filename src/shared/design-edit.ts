import { designSpec, type Change, type Design, type Layer, type Performance, type Send, type Strip } from './design';

/** Paths can only traverse existing own fields or array entries selected by ID or index. */
function address(value:unknown,path:string) {
  const parts=path.split('.');
  let parent=value;
  for(const [i,part] of parts.entries()) {
    if (!part || part==='__proto__' || part==='prototype' || part==='constructor' || !parent || typeof parent!=='object') throw new Error('Invalid path '+path);
    let field=part;
    if(Array.isArray(parent)) {
      if(!/^\d+$/.test(part)) field=String(parent.findIndex(entry=>entry?.id===part));
      if(!Object.hasOwn(parent,field) || field==='length') throw new Error('Unknown item in '+path);
    }
    const record=parent as Record<string,unknown>;
    const found=Object.hasOwn(record,field);
    if(i===parts.length-1) return {record,field,found};
    if(!found) throw new Error('Unknown field in '+path);
    parent=record[field];
  }
  throw new Error('Empty edit path.');
}
export function revise(input:Design,changes:Change[]) {
  const result=structuredClone(input);
  for(const {op,path,value} of changes) {
    const {record,field,found}=address(result,path);
    if(op!=='remove' && value===undefined) throw new Error('A value is required for '+path);
    if(op==='append') {
      const target=record[field];
      if(!found || !Array.isArray(target)) throw new Error('Append requires a list at '+path);
      target.push(value);
    } else if(op==='remove') {
      if(!found) throw new Error('Missing field at '+path);
      if(Array.isArray(record)) record.splice(Number(field),1);
      else delete record[field];
    } else record[field]=value;
  }
  return designSpec.parse(result);
}
export function mappedValue(input:Design,path:string,fn:(value:number)=>number) {
  const {record,field,found}=address(input,path);
  const value=record[field];
  if(!found || typeof value!=='number' || ['revision','startFrame','endFrame','sampleRate','channels','seed'].includes(field) ||
    !['layers','groups','returns','master','durationMs','leadMs','tailMs','bpm','markers'].includes(path.split('.')[0]))
    throw new Error('Choose an editable numeric control at '+path);
  record[field]=fn(value);
}
function unique(items:{id:string}[],title:string) {
  const keys=new Set<string>();
  for(const {id} of items) {
    if(keys.has(id)) throw new Error('Duplicate '+title+' ID '+id);
    keys.add(id);
  }
  return keys;
}
export function validateDesign(d:Design) {
  const buses=unique([...d.layers,...d.groups,...d.returns,{id:'master'},{id:'mix'}],'part');
  const markers=unique(d.markers,'marker');
  unique(d.macros,'macro');
  const validateStrip=(strip:Strip,sends:Send[]=[],voice=false)=>{
    const keys=unique(sends,'send');
    for(const s of sends) if(!d.returns.some(b=>b.id===s.id)) throw new Error('Missing return '+s.id);
    for(const a of strip.automation) {
      if(a.target==='sendDb' && (!a.send || !keys.has(a.send))) throw new Error('Choose an existing send to automate.');
      if(!voice && (a.target==='pitch'||a.target==='speed')) throw new Error('Pitch and speed automation belong on a layer.');
    }
  };
  for(const layer of d.layers) {
    if(layer.group && !d.groups.some(g=>g.id===layer.group)) throw new Error('Missing group '+layer.group);
    if(layer.sync && !markers.has(layer.sync)) throw new Error('Missing marker '+layer.sync);
    if(layer.align==='marker' && !layer.marker) throw new Error('Name the marker on '+layer.id);
    if(layer.atFrame!==undefined && layer.atMs!==0) throw new Error('Use atFrame or atMs on '+layer.id);
    validateStrip(layer,layer.sends,true);
    if(layer.events?.type==='sequence' && !layer.events.sequence.length) throw new Error('A sequence needs explicit atMs points.');
    const source=layer.source;
    if(source.type==='fm') {
      if(!source.operators.some(op=>op.output)) throw new Error('Route an FM operator to the output.');
      source.operators.forEach((op,i)=>{
        if(op.inputs.some(k=>k>=i)) throw new Error('FM inputs must select earlier operators by zero-based index.');
      });
    }
    const prior=new Set<string>();
    for(const stage of layer.motion) {
      if(prior.has(stage.id)) throw new Error('Duplicate modulator '+stage.id);
      if((stage.input && !prior.has(stage.input)) || (stage.rateControl && !prior.has(stage.rateControl))) throw new Error('Modulation inputs must reference an earlier stage.');
      if(['trigger','follower','pitchTrack'].includes(stage.type) && !stage.reference) throw new Error('Supply a reference on '+stage.id);
      if(stage.type==='macro' && !d.macros.some(m=>m.id===stage.macro)) throw new Error('Choose a macro for '+stage.id);
      for(const r of stage.routes) {
        const target=r.target,kind=source.type;
        if((target==='morph' && kind!=='additive' && kind!=='wavetable') || (target==='fmIndex' && kind!=='fm') ||
          (target==='rpm' && kind!=='engine') || (target==='pulseWidth' && !(source.type==='oscillator' && source.shape==='pulse')) ||
          (target.startsWith('grain') && kind!=='granular') || (target==='brightness' && kind!=='material') || (target==='excitation' && !['material','string','tube'].includes(kind)))
          throw new Error(target+' does not apply to '+kind+' on '+layer.id);
      }
      prior.add(stage.id);
    }
  }
  for(const group of d.groups) validateStrip(group,group.sends);
  for(const bus of d.returns) validateStrip(bus);
  validateStrip(d.master);
  return buses;
}

export function perform(base:Design,p:Performance) {
  const d=structuredClone(base);
  const ids=validateDesign(d);
  for(const id of [...p.solo,...p.mute,...p.bypass]) if(!ids.has(id) || id==='mix') throw new Error('Unknown part '+id);
  if(p.solo.includes('master')||p.mute.includes('master')) throw new Error('The master can be bypassed but cannot be soloed or muted.');
  for(const key of Object.keys(p.values)) if(!d.macros.some(m=>m.id===key)) throw new Error('Unknown macro '+key);
  d.seed=p.seed??d.seed;
  for(const m of d.macros) {
    m.value=p.values[m.id]??m.value;
    for(const t of m.targets) {
      const amount=t.from+(t.to-t.from)*m.value**t.curve;
      mappedValue(d,t.path,x=>{
        const v=t.mode==='add'?x+amount:t.mode==='scale'?x*amount:amount;
        return t.round?Math.round(v):v;
      });
    }
  }
  for(const {path,mode,value} of p.adjust) {
    mappedValue(d,path,old=>mode==='add'?old+value:mode==='scale'?old*value:value);
  }
  for(const id of p.lockSeeds) {
    const layer=d.layers.find(l=>l.id===id);
    if(!layer) throw new Error('Unknown seed lock '+id);
    layer.seed??=layerSeed(base.seed,id);
  }
  const solos=p.solo,onlyReturns=solos.length>0 && solos.every(id=>d.returns.some(r=>r.id===id));
  for(const strip of [...d.layers,...d.groups,...d.returns]) {
    if(p.mute.includes(strip.id)) strip.mute=true;
    if(p.bypass.includes(strip.id)) strip.bypass=true;
  }
  if(solos.length && !onlyReturns) {
    for(const l of d.layers) if(!solos.includes(l.id) && !(l.group && solos.includes(l.group))) l.mute=true;
  }
  if(solos.some(id=>d.returns.some(r=>r.id===id))) for(const r of d.returns) if(!solos.includes(r.id)) r.mute=true;
  if(p.bypass.includes('master')) d.master.bypass=true;
  const parsed=designSpec.parse(d);
  validateDesign(parsed);
  return {design:parsed,onlyReturns};
}

export function layerSeed(seed:number,tag:string) {
  let s=(seed^0x811c9dc5)>>>0;
  for(let i=0;i<tag.length;i++) s=Math.imul(s^tag.charCodeAt(i),16777619);
  return (s^(s>>>15)) & 0x7fffffff;
}
export function layerTime(d:Design,l:Layer) {
  const target=d.markers.find(m=>m.id===l.sync);
  return Math.round((d.leadMs+(target?.atMs??0))*d.sampleRate/1000)+(l.atFrame??Math.round(l.atMs*d.sampleRate/1000));
}
