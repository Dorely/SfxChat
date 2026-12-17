import { useEffect, useState } from 'react';
import { workbench } from './workbench';
import { z } from 'zod';
import { groupSpec, layerSource, layerSpec, returnSpec, stripSpec, type Design, type DocRef, type Group, type Layer, type LayerSource, type Strip } from '../shared/design';
import type { DocumentHeading } from '../shared/documents';
import type { Asset } from '../shared/types';
import ChainEditor from './ChainEditor';
import { Choice, NumberField } from './WorkshopControls';
import { Fields, JsonEditor, MaterialChoice, type Field } from './WorkshopEditor';

export interface SoundLibrary {
  samples:DocumentHeading[]; pools:DocumentHeading[]; presets:DocumentHeading[]; designs:DocumentHeading[]; assets:Asset[];
}
export function RecordChoice({label,value,options,change,empty='None'}:{
  label:string;value?:DocRef;options:DocumentHeading[];change(v?:DocRef):void;empty?:string
}) {
  const selected=value?value.id+'/'+(value.revision??''):'';
  const [heading,setHeading]=useState<DocumentHeading>();
  const projectId=options[0]?.projectId;
  const show=value && !options.some(o=>o.id===value.id && o.revision===value.revision);
  useEffect(()=>{
    let live=true;
    if(show && projectId && value) void workbench<DocumentHeading[]>('workshop_headings',{projectId,documents:[value]}).then(result=>{ if(live) setHeading(result[0]); }).catch(()=>{});
    return ()=>{live=false;};
  },[selected,show,projectId]);
  return <label>{label}<select value={selected} onChange={e=>{
    const [id,v]=e.target.value.split('/');change(id?{id,revision:Number(v)}:undefined);
  }}><option value="">{empty}</option>
    {show && <option value={selected}>{heading?.id===value.id && heading.revision===value.revision?heading.name:value.id.slice(0,8)} · {value.revision?'v'+value.revision:'latest'}</option>}
    {options.map(doc=><option key={doc.id} value={doc.id+'/'+doc.revision}>{doc.name} · v{doc.revision}</option>)}
  </select></label>;
}
const properties=(spec:z.ZodType)=>z.toJSONSchema(spec,{io:'input'}) as Field;
const sources=layerSource.options.map(option=>({type:option.shape.type.value,spec:properties(option)}));
const layerFields=properties(layerSpec.omit({source:true,chain:true,preset:true,automation:true,sends:true,random:true,repeat:true}));
const levels=properties(stripSpec.omit({chain:true,preset:true,automation:true}));
const repeats=properties(layerSpec.pick({repeat:true,random:true}));
const routing=properties(groupSpec.pick({sends:true}));
const automation=properties(stripSpec.pick({automation:true}));
function SourceSettings({source,change,library}:{source:LayerSource;change(v:LayerSource):void;library:SoundLibrary}) {
  return <>
    <label>Sound source<select value={source.type} onChange={e=>{
      const type=e.target.value;
      const sample=library.samples[0],pool=library.pools[0],design=library.designs[0];
      const ref=(x:DocumentHeading)=>({id:x.id,revision:x.revision});
      if(type==='sample') change({type,sample:sample?{sampleId:sample.id,revision:sample.revision}:{assetId:library.assets.find(a=>a.format!=='mid')!.id}});
      else if(type==='pool') change({type,pool:ref(pool),offset:0,velocity:1});
      else if(type==='design') change({type,design:ref(design),values:{}});
      else change(layerSource.parse({type}));
    }}>
      {sources.map(s=><option key={s.type} value={s.type} disabled={
        s.type==='sample'?!library.samples.length && !library.assets.some(a=>a.format!=='mid'):
        s.type==='pool'?!library.pools.length:s.type==='design'?!library.designs.length:false}>{s.type}</option>)}
    </select></label>
    {source.type==='sample' && <MaterialChoice {...library} value={source.sample} label="Recording or region" change={s=>s && change({...source,sample:s})}/>}
    {source.type==='pool' && <RecordChoice options={library.pools} value={source.pool} label="Pool" change={pool=>pool && change({...source,pool})}/>}
    {source.type==='design' && <RecordChoice options={library.designs} value={source.design} label="Nested design" change={design=>design && change({...source,design})}/>}
    <Fields spec={sources.find(s=>s.type===source.type)!.spec} value={source} media={library} change={next=>change(next as LayerSource)} skip={['type','sample','pool','design','values']}/>
    <JsonEditor value={source} apply={change} schema={layerSource} label="Source JSON"/>
  </>;
}
export type Part=Strip|Layer|Group|Design['returns'][number];
export function DesignStrip({strip,library,change,design,remove}:{
  strip:Part;library:SoundLibrary;change(next:Part):void;design:Design;remove():void
}) {
  const layer='source' in strip?strip:undefined;
  const spec=layer?layerSpec:'sends' in strip?groupSpec:'id' in strip?returnSpec:stripSpec;
  const patch=(value:Partial<Layer>)=>change({...strip,...value});
  return <section className="wk-panel">
    <div className="wk-row"><h2>{'id' in strip?strip.id:'Master'}</h2>
      {'id' in strip && <button className="mini-button" onClick={remove}>Remove part</button>}
    </div>
    {'id' in strip && <div className="wk-fields">
      <label>Name<input placeholder={strip.id} value={strip.name??''} onChange={e=>patch({name:e.target.value||undefined})}/></label>
      <label><input type="checkbox" checked={strip.mute} onChange={e=>patch({mute:e.target.checked})}/>Mute</label>
    </div>}
    {layer && <>
      <SourceSettings source={layer.source} library={library} change={source=>patch({source})}/>
      <div className="wk-fields">
        <NumberField label="Offset from cue (ms)" value={layer.atMs} change={atMs=>patch({atMs,atFrame:undefined})}/>
        <Choice label="Align" value={layer.align} change={align=>patch({align})} options={layerSpec.shape.align.unwrap().options}/>
        <label>Sync to<select value={layer.sync??''} onChange={e=>patch({sync:e.target.value||undefined})}>
          <option value="">Origin</option>{design.markers.map(m=><option key={m.id} value={m.id}>{m.name??m.id}</option>)}
        </select></label>
        <label>Route to<select value={layer.group??''} onChange={e=>patch({group:e.target.value||undefined})}>
          <option value="">Master</option>{design.groups.map(g=><option key={g.id} value={g.id}>{g.name??g.id}</option>)}
        </select></label>
      </div>
      <details><summary>Layer timing, fit and variation</summary>
        <Fields spec={layerFields} value={layer} skip={['id','name','mute','sync','atMs','align','group',...Object.keys(stripSpec.shape)]} change={v=>change(v as Layer)}/>
        <Fields spec={repeats} value={layer} change={v=>change(v as Layer)}/>
      </details>
    </>}
    <Fields spec={levels} value={strip} change={v=>change(v as Part)}/>
    {'sends' in strip && <>
      {design.returns.length>0 && <p>Return IDs · {design.returns.map(r=>r.id).join(', ')}</p>}
      <Fields spec={routing} value={strip} change={v=>change(v as Part)}/>
    </>}
    <Fields spec={automation} value={strip} change={v=>change(v as Part)}/>
    <details><summary>Processing · {strip.chain.length} inline steps</summary>
      <RecordChoice label="Preset applied first" options={library.presets} value={strip.preset} change={preset=>patch({preset})}/>
      <ChainEditor media={library} steps={strip.chain} change={chain=>patch({chain})}/>
    </details>
    <JsonEditor value={strip} apply={change} schema={spec} label="Part JSON"/>
  </section>;
}
