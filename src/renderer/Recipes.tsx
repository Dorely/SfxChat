import { useState } from 'react';
import type { DocumentHeading } from '../shared/documents';
import type { Inventory, RecipeSource } from '../shared/recipe';
import type { WorkshopJob } from '../shared/workshop';
import { AssetSet, type SetProps } from './AssetSet';
import { workbench } from './workbench';
import { useAction, useDocuments } from './WorkshopControls';

const bytes=(n:number)=>n<1048576?Math.ceil(n/1024)+' KiB':(n/1048576).toFixed(2)+' MiB';
const count=(n:number,unit:string)=>n+' '+unit+(n===1?'':'s');
const key=(doc:{id:string;revision:number})=>doc.id+'@'+doc.revision;

export function RecipeDetails({source}:{source:RecipeSource}) {
  return <details className="wk-panel source-detail">
    <summary>Imported recipe · original record</summary>
    <p>Manifest SHA-256 · {source.manifestHash}</p>
    <p>Local dependencies · {count(source.inputs.length,'sound')} and {count(source.documents.length,'workshop revision')}</p>
    <pre>{JSON.stringify({inputs:source.inputs,documents:source.documents},null,2)}</pre>
    <p>Historical record from the other project. Check credits and restrictions with the source.</p>
    <pre>{JSON.stringify(JSON.parse(source.record),null,2)}</pre>
  </details>;
}

function Listing({list}:{list:Inventory}) {
  return <section className="wk-panel">
    <h2>{list.name}</h2>
    <div className="wk-row">
      <span className="wk-tag">{count(list.documents.length,'revision')}</span>
      <span className="wk-tag">{count(list.assets.length,'sound')}</span>
      <span className="wk-tag">{bytes(list.bytes)} of media</span>
    </div>
    {list.importBytes!==list.bytes && <p>New material copies will use {bytes(list.importBytes)} in the library.</p>}
    {list.warnings.map((w,i)=><p key={i}>{w}</p>)}
    {list.verified && <strong>File hashes verified</strong>}
    {list.manifestHash && <p>Manifest SHA-256 · {list.manifestHash}</p>}
    <div className="wk-scroll">
      {list.documents.map(d=><div className="wk-row" key={key(d)}>
        <span className="wk-fill">{d.name} · v{d.revision}</span>
        {d.root && <span className="wk-tag">Selected</span>}
        <span>{d.kind}</span>
      </div>)}
      {list.assets.map(a=><div className="wk-step" key={a.id}>
        <div className="wk-row"><strong className="wk-fill">{a.name}</strong>
          {a.root && <span className="wk-tag">Selected</span>}{bytes(a.bytes)}</div>
        {a.originalName && <p>Original · {a.originalName} {a.originalBytes?' · '+bytes(a.originalBytes):''}</p>}
        {a.usage && <p>{[a.creator,a.license,a.usage,a.restrictions].filter(Boolean).join(' · ')}</p>}
      </div>)}
    </div>
  </section>;
}

function Share(props:SetProps) {
  const {projectId,queued}=props;
  const [name,title]=useState('Workshop recipe'),[destination,setDestination]=useState('');
  const [chosen,setChosen]=useState<DocumentHeading[]>([]),[assetIds,select]=useState<string[]>([]);
  const [archived,archive]=useState(false),[history,revise]=useState<DocumentHeading[]>([]);
  const {list,error}=useDocuments(projectId,undefined,archived);
  const [result,show]=useState<{id:string;inventory:Inventory}>();
  const {run,status,busy}=useAction();
  const input={projectId,name,documents:chosen.map(({id,revision})=>({id,revision})),assetIds};
  const id=JSON.stringify(input);
  const inventory=result?.id===id?result.inventory:undefined;
  const disabled=busy || !name.trim() || (!chosen.length && !assetIds.length);
  const include=(doc:DocumentHeading)=>{
    if(chosen.length<128 && !chosen.some(item=>key(item)===key(doc))) setChosen([...chosen,doc]);
  };
  const add=(doc:DocumentHeading)=>{
    include(doc);
    if(doc.revision===1) revise([]);
    else void run(async()=>revise(await workbench('workshop_history',{projectId,id:doc.id})));
  };
  return <div className="wk-stack">
    <section className="wk-panel">
      <h2>Share a recipe</h2>
      <p>Choose the sounds or revisions to bring along. Linked designs, samples, processor references and source files follow automatically.</p>
      <label>Recipe name<input value={name} onChange={e=>title(e.target.value)}/></label>
      <label>Add a workshop revision<select disabled={busy || chosen.length>=128} value="" onChange={e=>{
        const doc=list.find(d=>d.id===e.target.value);
        if(doc) add(doc);
      }}><option value="">Choose a saved item…</option>
        {list.map(d=><option key={d.id} value={d.id}>{d.kind} · {d.name} · v{d.revision} · {d.id.slice(0,8)}</option>)}
      </select></label>
      <label><input type="checkbox" checked={archived} onChange={e=>archive(e.target.checked)}/>Browse archived items</label>
      {history.length>1 && <label>Add another revision<select value="" onChange={e=>{
        const doc=history.find(d=>key(d)===e.target.value);
        if(doc) include(doc);
      }}><option value="">Choose a revision…</option>{history.map(d=><option value={key(d)} key={key(d)}>{d.name} · v{d.revision}</option>)}</select></label>}
      {error && <p role="alert">{error}</p>}
      <div className="wk-scroll">{chosen.map(d=><div className="wk-row" key={key(d)}>
        <span className="wk-fill">{d.kind} · {d.name} · v{d.revision}</span>
        <button className="mini-button" onClick={()=>setChosen(chosen.filter(c=>key(c)!==key(d)))}>Remove</button>
      </div>)}</div>
      <details><summary>Include library sounds · {assetIds.length}</summary>
        <AssetSet {...props} ids={assetIds} change={select} includeMidi limit={512}/>
      </details>
      <button className="secondary-button" disabled={disabled} onClick={()=>void run(async()=>show({id,inventory:await workbench('recipe_plan',input)}))}>List dependencies</button>
      <label>New recipe folder<input value={destination} placeholder="Absolute path including new folder name" onChange={e=>setDestination(e.target.value)}/></label>
      <p>Includes full recordings and original containers, even for short cuts. Confirm rights and check prompts, device names and notes before sharing.</p>
      <div className="wk-row">
        <button className="secondary-button" disabled={busy} onClick={()=>void run(async()=>{
          const parent=await window.sfx.chooseDirectory();
          if(parent) setDestination(parent+'/Recipe');
        })}>Choose parent</button>
        <button className="primary-button" disabled={disabled || !destination} onClick={()=>void run(async()=>queued(await workbench<WorkshopJob>('recipe_export',
          {...input,destination,requestId:crypto.randomUUID()})))}>Export recipe</button>
      </div>
      {status}
    </section>
    {inventory && <Listing list={inventory}/>}
  </div>;
}

function Receive({projectId,queued}:SetProps) {
  const [directory,path]=useState(''),[collection,group]=useState(''),[hash,pin]=useState('');
  const {run,status,busy}=useAction();
  const [result,show]=useState<{id:string;inventory:Inventory}>();
  const id=JSON.stringify([directory,hash]);
  const inventory=result?.id===id?result.inventory:undefined;
  const open=()=>void run(async()=>{
    const found=await workbench<Inventory>('recipe_inspect',{projectId,directory,manifestHash:hash||undefined,verify:true});
    show({id,inventory:found});
  });
  const load=()=>void run(async()=>{
    if(!inventory?.manifestHash) return;
    const job=await workbench<WorkshopJob>('recipe_import',{projectId,directory,collection:collection||undefined,
      manifestHash:inventory.manifestHash,requestId:crypto.randomUUID()});
    queued(job);
  });
  return <div className="wk-stack">
    <section className="wk-panel">
      <h2>Open a recipe</h2>
      <p>Inspect an unpacked folder containing recipe.json. Import creates new copies in this project. Earlier feedback stays in the source history.</p>
      <label>Recipe folder<input value={directory} placeholder="Absolute path to existing folder" onChange={e=>path(e.target.value)}/></label>
      <details><summary>Expected manifest hash</summary>
        <label>SHA-256<input value={hash} onChange={e=>pin(e.target.value.trim().toLowerCase())}/></label>
      </details>
      <div className="wk-row">
        <button className="secondary-button" disabled={busy} onClick={()=>void run(async()=>{
          const chosen=await window.sfx.chooseDirectory();
          if(chosen) path(chosen);
        })}>Choose folder</button>
        <button className="secondary-button" disabled={busy || !directory} onClick={open}>Inspect and verify</button>
      </div>
      {status}
    </section>
    {inventory && <>
      <Listing list={inventory}/>
      <section className="wk-panel">
        <p>Each linked revision becomes its own editable item. Source claims and credits come from the pack. Only open media from a trusted source.</p>
        <label>Add to collection<input value={collection} onChange={e=>group(e.target.value)} placeholder="Optional"/></label>
        <button className="primary-button" disabled={busy} onClick={load}>Import recipe</button>
      </section>
    </>}
  </div>;
}

export default function Recipes(props:SetProps) {
  return <div className="wk-split">
    <Share {...props}/>
    <Receive {...props}/>
  </div>;
}
