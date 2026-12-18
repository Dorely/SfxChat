import { useEffect, useState } from 'react';
import type { ZodType } from 'zod';
import type { DocumentHeading } from '../shared/documents';
import type { SourceRef } from '../shared/samples';
import type { Asset } from '../shared/types';
import { Choice, NumberField } from './WorkshopControls';
import { useBufferedEdit } from './WorkshopNavigation';
import { message } from './workbench';

export function JsonEditor<T>({value,apply,label='Advanced JSON',schema}:{
  value:T;apply(next:T):void;label?:string;schema:ZodType<T>
}) {
  const snapshot=JSON.stringify(value,null,2);
  const [text,edit]=useState(snapshot), [error,report]=useState('');
  const version=useBufferedEdit(text!==snapshot);
  useEffect(()=>{edit(snapshot);report('');},[snapshot,version]);
  return <details>
    <summary>{label}</summary>
    <label>{label}<textarea className="wk-json" spellCheck={false} rows={Math.min(22,Math.max(4,text.split('\n').length))} value={text} onChange={e=>edit(e.target.value)}/></label>
    <div className="wk-row">
      <button className="mini-button" onClick={()=>{
        try { const next=schema.parse(JSON.parse(text));apply(next);edit(JSON.stringify(next,null,2));report(''); }
        catch(e) { report(message(e).slice(0,1200)); }
      }}>Apply JSON</button>
      <button className="mini-button" onClick={()=>{edit(snapshot);report('');}}>Reset text</button>
      {error && <span role="alert">{error}</span>}
    </div>
  </details>;
}
export interface EditorMedia {
  assets:Asset[];
  samples:DocumentHeading[];
}
const refValue=(v?:SourceRef)=>v?'assetId' in v?v.assetId:'sample/'+v.sampleId+'/'+(v.revision??''):'';
export function MaterialChoice({assets,samples,value,change,label='Source',empty='Choose a source'}: EditorMedia & {
  value?:SourceRef; change(next?:SourceRef):void;label?:string;empty?:string
}) {
  const selected=refValue(value);
  const pinned=value && 'sampleId' in value && !samples.some(x=>x.id===value.sampleId && x.revision===value.revision);
  return <label>{label}<select value={selected} onChange={e=>{
    const raw=e.target.value;
    if(!raw) return change();
    const [,sampleId,rev]=raw.split('/');
    change(sampleId?{sampleId,revision:Number(rev)}:{assetId:raw});
  }}>
    <option value="">{empty}</option>
    {pinned && <option value={selected}>{value.sampleId.slice(0,8)} · {value.revision?'v'+value.revision:'latest'}</option>}
    <optgroup label="Samples">{samples.map(x=><option value={'sample/'+x.id+'/'+x.revision} key={x.id}>{x.name} · v{x.revision}</option>)}</optgroup>
    <optgroup label="Library">{assets.filter(x=>x.format!=='mid').map(x=><option key={x.id} value={x.id}>{x.name} · {x.id.slice(0,8)}</option>)}</optgroup>
  </select></label>;
}

export interface Field {
  type?:string; minimum?:number;maximum?:number;const?:unknown;enum?:string[];default?:unknown;
  required?:string[];anyOf?:Field[];properties?:Record<string,Field>;items?:Field;
}
function Values({label,values,apply}:{label:string;values:number[];apply(v:number[]):void}) {
  const snapshot=values.join(', ');
  const [list,set]=useState(snapshot),[error,report]=useState(false);
  const version=useBufferedEdit(list!==snapshot);
  useEffect(()=>{set(snapshot);report(false);},[snapshot,version]);
  return <label>{label}<input value={list} onChange={e=>set(e.target.value)} onBlur={()=>{
    const nums=list.trim()?list.split(',').map(Number):[];
    const bad=nums.some(x=>!Number.isFinite(x));
    report(bad);if(!bad) {set(nums.join(', '));apply(nums);}
  }}/>{error && <span role="alert">Use comma-separated numbers.</span>}</label>;
}
const labelOf=(key:string)=>key.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase()).replace(/Db\b/,'dB').replace(/Ms\b/,'ms').replace(/Hz\b/,'Hz');
export function Fields({spec,value,change,media,skip=[]}:{
  spec:Field;value:Record<string,unknown>;change(v:Record<string,unknown>):void;media?:EditorMedia;skip?:string[]
}) {
  const properties=Object.entries(spec.properties??{}).filter(([key,f])=>!skip.includes(key) && f.const===undefined);
  const controls=properties.map(([key,f])=>{
    const v=value[key],label=labelOf(key);
    const patch=(x:unknown)=>change({...value,[key]:x});
    if(key==='reference' && media) return <MaterialChoice key={key} label={label} value={v as SourceRef} change={patch} {...media} empty="None"/>;
    if(f.items && ['number','integer'].includes(f.items.type??'') && Array.isArray(v)) return <Values key={key} label={label} values={v} apply={patch}/>;
    if(f.type==='boolean') return <label key={key}><input type="checkbox" checked={Boolean(v)} onChange={e=>patch(e.target.checked)}/>{label}</label>;
    if(f.enum) return <Choice key={key} label={label} value={String(v??'')} options={f.enum} change={patch}/>;
    if(f.anyOf?.every(item=>typeof item.const==='number')) return <Choice key={key} label={label} value={String(v)} options={f.anyOf.map(item=>String(item.const))} change={x=>patch(Number(x))}/>;
    if(f.type==='string') return <label key={key}>{label}<input value={String(v??'')} onChange={e=>patch(e.target.value||undefined)}/></label>;
    if(f.type==='number'||f.type==='integer') {
      const input=<NumberField key={key} label={label} value={v as number|undefined} min={f.minimum} max={f.maximum} step={f.type==='integer'?1:'any'} change={patch}/>;
      return f.default===undefined && !spec.required?.includes(key) ? <div key={key} className="wk-optional">{input}
        {v!==undefined && <button title={'Clear '+label} className="mini-button" onClick={()=>patch(undefined)}>×</button>}
      </div> : input;
    }
    return null;
  });
  return <>
    <div className="wk-fields">{controls}</div>
    {properties.map(([key,f])=>{
      const v=value[key],patch=(x:unknown)=>change({...value,[key]:x});
      if(f.properties && v) return <details key={key}><summary>{labelOf(key)}</summary>
        <Fields spec={f} value={v as Record<string,unknown>} change={patch} media={media}/></details>;
      if(!f.items?.properties || !Array.isArray(v)) return null;
      const item=f.items;
      return <details key={key}><summary>{labelOf(key)} · {v.length}</summary>
        {v.map((entry,i)=><div key={i} className="wk-substep">
          <Fields spec={item} value={entry} change={x=>patch(v.map((a,j)=>j===i?x:a))} media={media}/>
          <button className="mini-button" onClick={()=>patch(v.filter((_,j)=>j!==i))}>Remove {i+1}</button>
        </div>)}
        <button className="mini-button" onClick={()=>patch([...v,Object.fromEntries(Object.entries(item.properties!).map(([k,o])=>[k,o.default??o.enum?.[0]??(!item.required?.includes(k)?undefined:o.type==='array'?[]:o.type==='string'?(item.required?.includes(k)?'item'+(v.length+1):undefined):o.type==='boolean'?false:k==='at' && v.length?1:0)]))])}>Add to {labelOf(key)}</button>
      </details>;
    })}
  </>;
}
