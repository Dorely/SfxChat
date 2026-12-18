import { useEditor } from './WorkshopNavigation';
import { useEffect, useState } from 'react';
import type { AudioPreview } from '../shared/discovery';
import type { DocumentRecord } from '../shared/documents';
import { type Chain, type ProcessStep, templates } from '../shared/processing';
import { sourceRef, type SourceRef } from '../shared/samples';
import type { WorkshopJob } from '../shared/workshop';
import { History, Listen, NumberField, useAction, useDocuments, type PanelProps } from './WorkshopControls';
import { JsonEditor, MaterialChoice } from './WorkshopEditor';
import { split, workbench } from './workbench';
import ChainEditor from './ChainEditor';

type Preview=AudioPreview & { mode:string;after?:{duration:number;peakDb:number;integratedLufs:number|null} };
const chainList=sourceRef.array().min(1).max(256);
export default function Process({assets,selected,projectId,queued,active}:PanelProps & {active:boolean}) {
  const first=assets.find(a=>a.id===selected && a.format!=='mid')??assets.find(a=>a.format!=='mid');
  const [sources,choose]=useState<SourceRef[]>(first?[{assetId:first.id}]:[]);
  const [steps,edit]=useState<ProcessStep[]>([]),[name,rename]=useState('New chain'),[tags,tag]=useState('');
  const [record,load]=useState<DocumentRecord<Chain>>(),[archived,archive]=useState(false);
  const [seed,reseed]=useState(1),[match,levelMatch]=useState(true),[start,seek]=useState(0),[seconds,duration]=useState(10);
  const [preview,setPreview]=useState<Preview>(),[title,setTitle]=useState('{name} · processed'),[collection,collect]=useState(''),[outTags,label]=useState('');
  const chains=useDocuments(projectId,'chain',archived),samples=useDocuments(projectId,'sample'),media={assets,samples:samples.list};
  const {busy,run,status,setNotice}=useAction();
  const reset=(doc?:DocumentRecord<Chain>,preset?:Chain)=>{
    const chain=doc?.content??preset;
    load(doc);rename(chain?.name??'New chain');tag(chain?.tags.join(', ')??'');edit(chain?.steps??[]);
  };
  const baseline=record?.content;
  const dirty=name!==(baseline?.name??'New chain') || tags!==(baseline?.tags.join(', ')??'') ||
    JSON.stringify(steps)!==JSON.stringify(baseline?.steps??[]);
  useEditor('Process',record,dirty,busy,r=>reset(r),{assetIds:sources.flatMap(s=>'assetId' in s?[s.assetId]:[])});
  const source=sources[0];
  const asset=source && 'assetId' in source?assets.find(a=>a.id===source.assetId):undefined;
  const recipe=asset?.processRender;
  useEffect(()=>setPreview(undefined),[sources,steps,seed,match,start,seconds,active]);
  const render=(mode:string)=>void run(async()=>{
    setPreview(await workbench('process_preview',{projectId,source,chain:steps,mode,seed,stereo:true,levelMatch:match,startSeconds:start,seconds}));
  });
  const save=(revise:boolean)=>void run(async()=>{
    const doc=await workbench<DocumentRecord<Chain>>('process_save',{projectId,...(revise?{id:record?.id,expectedRevision:record?.revision}:{}),chain:{name,tags:split(tags),steps}});
    reset(doc);setNotice('Saved '+doc.name+' · v'+doc.revision);
  });
  return <div className="wk-split">
    <div className="wk-stack">
      <section className="wk-panel">
        <div className="wk-row"><h2>Processing chain</h2><span className="wk-tag">{steps.length} steps</span></div>
        <div className="wk-fields">
          <label>Load preset<select value="" onChange={e=>{
            const id=e.target.value;
            if(id==='new') return reset();
            if(id.startsWith('/')) return reset(undefined,templates[Number(id.slice(1))]);
            void run(async()=>reset(await workbench('workshop_get',{projectId,id})));
          }}><option disabled value="">Choose a preset…</option><option value="new">Empty chain</option>
            <optgroup label="Starters">{templates.map((v,i)=><option key={i} value={'/'+i}>{v.name}</option>)}</optgroup>
            <optgroup label="Saved">{chains.list.map(v=><option key={v.id} value={v.id}>{v.name} · v{v.revision}</option>)}</optgroup>
          </select></label>
          <label><input type="checkbox" checked={archived} onChange={e=>archive(e.target.checked)}/>Show archived</label>
        </div>
        {chains.error && <p role="alert">{chains.error}</p>}
        {!steps.length && <p>Add a step below, or load a preset. Select any step to edit its settings. Wet controls the processed share from 0 to 1.</p>}
        <ChainEditor steps={steps} change={edit} media={media}/>
        <div className="wk-fields">
          <label>Preset name<input value={name} onChange={e=>rename(e.target.value)}/></label>
          <label>Preset tags<input value={tags} onChange={e=>tag(e.target.value)}/></label>
        </div>
        <div className="wk-row">
          {record && <button className="secondary-button" disabled={busy || record.archived} onClick={()=>save(true)}>Save revision</button>}
          <button className="secondary-button" disabled={busy} onClick={()=>save(false)}>Save new preset</button>
        </div>
        {record && <History record={record} refresh={doc=>reset(doc)}/>}
      </section>
    </div>
    <div className="wk-stack">
      <section className="wk-panel">
        <h2>Sources</h2>
        <p>Compare the first source, then render a separate copy of each. Originals stay in the library.</p>
        {sources.map((value,i)=><div className="wk-row" key={i}>
          <div className="wk-fill"><MaterialChoice {...media} value={value} label={i?'Source '+(i+1):'Preview source'} change={next=>choose(next?sources.map((s,j)=>j===i?next:s):sources.filter((_,j)=>j!==i))}/></div>
          <button className="mini-button" onClick={()=>choose(sources.filter((_,j)=>i!==j))}>Remove</button>
        </div>)}
        <MaterialChoice {...media} label="Add source" change={s=>s && sources.length<256 && choose([...sources,s])}/>
        {samples.error && <p role="alert">{samples.error}</p>}
        {recipe && <button className="secondary-button" onClick={()=>{
          reset(undefined,{name:recipe.preset?.name??'From '+asset!.name,tags:[],steps:recipe.steps});choose([recipe.source]);reseed(recipe.seed);
        }}>Reopen original and chain</button>}
        <JsonEditor schema={chainList} value={sources} label="Source ranges in frames or seconds" apply={choose}/>
        <div className="wk-fields">
          <NumberField label="Start (s)" value={start} change={seek} min={0}/>
          <NumberField label="Preview (s)" value={seconds} change={duration} min={.01} max={30}/>
          <NumberField label="Seed" value={seed} change={reseed} min={0} step={1}/>
        </div>
        <label><input type="checkbox" checked={match} onChange={e=>levelMatch(e.target.checked)}/>Match preview loudness</label>
        <div className="wk-row">{['before','after','compare'].map(mode=><button key={mode} className="secondary-button" disabled={!source || busy} onClick={()=>render(mode)}>{mode==='compare'?'Compare A/B':mode==='before'?'Before':'After'}</button>)}</div>
        {preview && active && <>
          <Listen preview={preview} title={preview.mode==='compare'?'comparison':preview.mode}/>
          {preview.after && <p>Output · {preview.after.duration.toFixed(3)} s · {preview.after.peakDb.toFixed(1)} dBFS peak · {preview.after.integratedLufs?.toFixed(1)??'—'} LUFS</p>}
        </>}
        {status}
      </section>
      <section className="wk-panel">
        <h2>Render to library</h2>
        <label>Output name<input value={title} onChange={e=>setTitle(e.target.value)}/></label>
        <p>Use {'{name}'} for the source and {'{index}'} for its number.</p>
        <div className="wk-fields">
          <label>Collection<input value={collection} onChange={e=>collect(e.target.value)}/></label>
          <label>Tags<input value={outTags} onChange={e=>label(e.target.value)}/></label>
        </div>
        <button className="primary-button" disabled={!source || busy} onClick={()=>void run(async()=>{
          const chain=record && JSON.stringify(record.content.steps)===JSON.stringify(steps)?{id:record.id,revision:record.revision}:steps;
          queued(await workbench<WorkshopJob>('process_asset',{projectId,requestId:crypto.randomUUID(),chain,seed,sources,name:title||undefined,collection:collection||undefined,tags:split(outTags)}));
        })}>Render {sources.length} {sources.length===1?'sound':'sounds'}</button>
      </section>
    </div>
  </div>;
}
