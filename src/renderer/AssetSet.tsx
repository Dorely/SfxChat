import { useState } from 'react';
import type { Asset } from '../shared/types';
import type { WorkshopJob } from '../shared/workshop';
import { SourceChoice, type PanelProps } from './WorkshopControls';

export interface SetProps extends PanelProps { jobs:WorkshopJob[]; active:boolean }
export const assetName=(assets:Asset[],id:string)=>assets.find(x=>x.id===id)?.name??id.slice(0,8);

export function AssetSet({assets,jobs,inspect,ids,change,selected,limit=128,includeMidi=false}:Pick<SetProps,'assets'|'jobs'|'inspect'|'selected'> & {
  ids:string[];change(next:string[]):void;limit?:number;includeMidi?:boolean
}) {
  const [shortened,setShortened]=useState(false);
  const available=new Map(assets.filter(a=>includeMidi || a.format!=='mid').map(a=>[a.id,a]));
  const choices=jobs.filter(job=>job.assetIds.some(id=>available.has(id)));
  const collections=[...new Set(assets.flatMap(a=>a.collections))].sort();
  const move=(from:number,to:number)=>{
    const next=ids.slice();
    next.splice(to,0,next.splice(from,1)[0]);
    change(next);
  };
  const group=(items:string[])=>{
    const included=[...new Set(items)].filter(id=>available.has(id));
    setShortened(included.length>limit);
    change(included.slice(0,limit));
  };
  return <>
    <div className="wk-fields">
      <label>Use job outputs<select value="" onChange={e=>{
        const job=choices.find(j=>j.id===e.target.value);
        if(job) group(job.assetIds.filter(id=>job.operation!=='family_render' || available.get(id)?.designRender?.part==='mix'));
      }}>
        <option value="">Choose a batch…</option>
        {choices.map(j=><option key={j.id} value={j.id}>{j.label} · {j.id.slice(0,8)}</option>)}
      </select></label>
      <label>Use collection<select value="" onChange={e=>group(assets.filter(a=>a.collections.includes(e.target.value)).reverse().map(a=>a.id))}>
        <option value="">Choose a collection…</option>
        {collections.map(x=><option key={x}>{x}</option>)}
      </select></label>
    </div>
    <div className="wk-fields">
      <SourceChoice includeMidi={includeMidi} assets={assets.filter(a=>!ids.includes(a.id))} label="Add sound" empty="Choose a sound…" value="" change={id=>id && group([...ids,id])}/>
    </div>
    <div className="wk-row">
      <span className="wk-fill">{ids.length} / {limit} sounds · in order</span>
      {selected && available.has(selected) && !ids.includes(selected) && <button className="mini-button" disabled={ids.length>=limit} onClick={()=>group([...ids,selected])}>Add selected</button>}
      <button className="mini-button" disabled={!ids.length} onClick={()=>change([])}>Clear list</button>
    </div>
    {shortened && ids.length===limit && <p role="status">Only the first {limit} sounds fit in this set.</p>}
    <div className="wk-scroll">{ids.map((id,i)=><div className="wk-row" key={i+'-'+id}>
      <span className="wk-fill">{i+1} · {assetName(assets,id)}</span>
      <button className="mini-button" onClick={()=>inspect(id)}>Inspect</button>
      <button className="mini-button" disabled={!i} title="Earlier" onClick={()=>move(i,i-1)}>↑</button>
      <button className="mini-button" disabled={i===ids.length-1} title="Later" onClick={()=>move(i,i+1)}>↓</button>
      <button className="mini-button" title="Remove from set" onClick={()=>change(ids.filter((_,j)=>j!==i))}>×</button>
    </div>)}</div>
  </>;
}
