import { designSpec, performance, type Design } from '../shared/design';
import { layerSeed, perform } from '../shared/design-edit';
import type { Family, Take } from '../shared/families';
import { seeded } from './wave';

type Axis=Family['axes'][number];
const keyOf=(axis:Axis)=>axis.link??axis.path;
const span=(axis:Axis)=>axis.values.length||axis.steps;

function parameter(axis:Axis,unit:number) {
  const {values,from,to,curve,round}=axis;
  if(values.length && axis.distribution==='grid') {
    const entry=values[Math.round(unit*(values.length-1))];
    return round?Math.round(entry):entry;
  }
  const x=unit**curve;
  const value=values.length?values[Math.min(values.length-1,Math.floor(x*values.length))]:from+x*(to-from);
  return round?Math.round(value):value;
}
function grid(family:Family) {
  const columns=new Map<string,{stride:number;steps:number;type:Axis['distribution']}>();
  const paths=new Set<string>();
  let total=family.count;
  for(const axis of family.axes) {
    if(paths.has(axis.path)) throw new Error('Duplicate variation path '+axis.path);
    paths.add(axis.path);
    const key=keyOf(axis),previous=columns.get(key);
    if(previous) {
      if(previous.type!==axis.distribution || (previous.type==='grid' && previous.steps!==span(axis)))
        throw new Error('Linked axes need the same distribution and grid size.');
      continue;
    }
    columns.set(key,{stride:total,steps:span(axis),type:axis.distribution});
    if(axis.distribution==='grid') total*=span(axis);
  }
  if(total>128) throw new Error('Choose up to 128 takes including count per grid cell.');
  return {total,columns};
}

/** Sampling is addressed by slot and axis. Reordering the request or drawing one take never advances another. */
export function takesFor(raw:Design,family:Family,generation:number,indices?:number[]) {
  const {total,columns}=grid(family);
  const chosen=indices??Array.from({length:total},(_,i)=>i+1);
  if(new Set(chosen).size!==chosen.length || chosen.some(i=>i>total)) throw new Error('Choose distinct indices between 1 and '+total+'.');
  const base=designSpec.parse(raw);
  const takes:Take[]=chosen.map(index=>{
    const slotSeed=layerSeed(family.seed,'take/'+index+'/'+generation);
    const p=performance.parse(family.base);
    if(family.varySeed) p.seed=slotSeed;
    const parameters:Record<string,number>=Object.create(null);
    for(const axis of family.axes) {
      const {path,distribution,mode}=axis,key=keyOf(axis),column=columns.get(key)!;
      const rng=seeded(layerSeed(slotSeed,key));
      let position=rng();
      if(distribution==='triangle') position=(position+rng())/2;
      if(distribution==='sweep') position=family.count===1 ? .5 : ((index-1)%family.count)/(family.count-1);
      if(distribution==='grid') position=column.steps===1 ? .5 : Math.floor((index-1)/column.stride)%column.steps/(column.steps-1);
      const value=parameter(axis,position);
      if(path.startsWith('macros.')) {
        const id=path.slice(7),macro=base.macros.find(m=>m.id===id);
        if(!macro) throw new Error('Unknown macro '+id);
        const initial=p.values[id]??macro.value;
        p.values[id]=mode==='add'?initial+value:mode==='scale'?initial*value:value;
      } else p.adjust.push({path,mode,value});
      parameters[path]=value;
    }
    let options;
    try {
      options=performance.parse(p);
      perform(base,options);
    } catch(e) {throw new Error('Take '+index+' · '+(e as Error).message);}
    const name=family.pattern.replaceAll('{index}',String(index).padStart(Math.max(2,String(total).length),'0'))
      .replaceAll('{generation}',String(generation)).replaceAll('{seed}',String(options.seed??base.seed))
      .replaceAll('{family}',()=>family.name).slice(0,240);
    return {index,name,generation,performance:options,parameters};
  });
  return {total,takes};
}
