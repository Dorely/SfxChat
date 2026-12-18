import { useEditor } from './WorkshopNavigation';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import type { Design, DocRef } from '../shared/design';
import type { AudioPreview } from '../shared/discovery';
import type { DocumentRecord } from '../shared/documents';
import { axisSpec, familySpec, type Family, type FamilyPlan } from '../shared/families';
import type { WorkshopJob } from '../shared/workshop';
import { RecordChoice } from './DesignStrip';
import { Fields, JsonEditor, type Field } from './WorkshopEditor';
import { Choice, History, Listen, NumberField, useAction, useDocuments, type PanelProps } from './WorkshopControls';
import { message, workbench } from './workbench';

const axisFields=z.toJSONSchema(axisSpec,{io:'input'}) as Field;
type Recipe=DocumentRecord<Family>;
function targets(design:Design) {
  const paths=design.macros.map(m=>'macros.'+m.id);
  for(const l of design.layers) {
    const base='layers.'+l.id+'.';
    paths.push(...['pitch','gainDb','pan','speed','lowpassHz','highpassHz',l.atFrame===undefined?'atMs':'atFrame'].map(key=>base+key));
    for(const [key,x] of Object.entries(l.source)) if(typeof x==='number') paths.push(base+'source.'+key);
  }
  return paths;
}

export default function Families({projectId,active,queued}:PanelProps & {active:boolean}) {
  const families=useDocuments(projectId,'family'),designs=useDocuments(projectId,'design');
  const past=useDocuments(projectId,'family',true);
  const [family,update]=useState<Family>(),[record,bind]=useState<Recipe>(),[design,setDesign]=useState<Design>();
  const [plan,setPlan]=useState<FamilyPlan>(),[selected,select]=useState<number[]>([]);
  const [generation,roll]=useState(0),[stems,parts]=useState('none'),[collection,collect]=useState('');
  const [preview,hear]=useState<AudioPreview>(),[index,pick]=useState(0),[error,warn]=useState('');
  const {run,status,busy,setNotice}=useAction();
  const patch=(part:Partial<Family>)=>family && update({...family,...part});
  const reset=(r:Recipe)=>{bind(r);update(r.content);roll(0);};
  const open=(ref:DocRef)=>void run(async()=>reset(await workbench<Recipe>('workshop_get',{projectId,...ref})));
  const choose=(ref?:DocRef)=>{
    if(!ref) return;
    const name=designs.list.find(x=>x.id===ref.id)?.name??'Sound';
    bind(undefined);roll(0);
    update(familySpec.parse({name:(name+' variations').slice(0,240),design:ref}));
  };
  useEffect(()=>{
    let live=true;
    warn('');setDesign(undefined);
    if(family) void workbench<DocumentRecord<Design>>('workshop_get',{projectId,...family.design}).then(r=>{
      if(live) setDesign(r.content);
    }).catch(e=>{if(live) warn(message(e));});
    return ()=>{live=false;};
  },[family?.design.id,family?.design.revision,projectId]);
  useEffect(()=>{setPlan(undefined);hear(undefined);select([]);},[family,generation]);
  useEffect(()=>{if(!active) hear(undefined);},[active]);
  async function save(revise:boolean) {
    const result=await workbench<Recipe>('family_save',{projectId,family,...(revise?{id:record!.id,expectedRevision:record!.revision}:{})});
    bind(result);update(result.content);setNotice('Saved '+result.name+' · v'+result.revision);
  }
  const saved=record && JSON.stringify(family)===JSON.stringify(record.content)?{id:record.id,revision:record.revision}:undefined;
  useEditor('Families',record,!!family && !saved,busy,reset);
  const inspect=()=>void run(async()=>{
    const result=await workbench<FamilyPlan>('family_plan',{projectId,family:saved??family,generation});
    select(result.takes.map(t=>t.index));setPlan(result);
  });
  const render=()=>void run(async()=>{
    const job=await workbench<WorkshopJob>('family_render',{projectId,requestId:crypto.randomUUID(),family:saved,
      indices:selected.slice().sort((a,b)=>a-b),generation,stems,collection:collection||undefined});
    queued(job);
  });
  const paths=design?targets(design):[];
  const toggle=(id:string)=>{
    if(!family) return;
    const {base}=family,locks=base.lockSeeds;
    patch({base:{...base,lockSeeds:locks.includes(id)?locks.filter(x=>x!==id):[...locks,id]}});
  };
  return <div className="wk-split">
    <div className="wk-stack">
      <section className="wk-panel">
        <h2>Create variations</h2>
        <div className="wk-fields">
          <RecordChoice options={designs.list} label="Start from a design" empty="Choose a saved design…" change={choose}/>
          <RecordChoice options={families.list} label="Load family" empty="Choose a family…" change={r=>r && open(r)}/>
        </div>
        {!family && <p>Choose a design and vary its layers, macros or random seed. Save an effect in Design to use it here.</p>}
        {family && <>
          <p>{design?.name} · v{family.design.revision??'latest'}</p>
          <label>Family name<input value={family.name} onChange={e=>patch({name:e.target.value})}/></label>
          <div className="wk-fields">
            <NumberField label="Takes per grid cell" value={family.count} min={1} max={128} step={1} change={count=>patch({count})}/>
            <NumberField label="Family seed" value={family.seed} min={0} step={1} change={seed=>patch({seed})}/>
          </div>
          <label><input type="checkbox" checked={family.varySeed} onChange={e=>patch({varySeed:e.target.checked})}/>Use a different design seed for each take</label>
          {design && <details><summary>Keep original random seeds · {family.base.lockSeeds.length} locked</summary>
            <div className="wk-row">{design.layers.map(l=><label key={l.id}><input type="checkbox" checked={family.base.lockSeeds.includes(l.id)} onChange={()=>toggle(l.id)}/>{l.name??l.id}</label>)}</div>
            <p>Locked layers still follow changes to their controls.</p>
          </details>}
          <h3>What should change?</h3>
          <p>Sweep moves across the range in order. Grid renders each combination. Enter the same link name for controls that should move together.</p>
          <datalist id="variation-paths">{paths.map(x=><option value={x} key={x}/>)}</datalist>
          {family.axes.map((axis,i)=><details key={i} className="wk-step" open>
            <summary>{axis.path} · {axis.distribution}</summary>
            <label>Control path<input list="variation-paths" value={axis.path} onChange={e=>patch({axes:family.axes.map((x,j)=>i===j?{...x,path:e.target.value}:x)})}/></label>
            <Fields spec={axisFields} value={axis} skip={['path',...(axis.distribution==='grid'?[]:['steps'])]}
              change={x=>patch({axes:family.axes.map((a,j)=>i===j?x as typeof axis:a)})}/>
            <button className="mini-button" onClick={()=>patch({axes:family.axes.filter((_,j)=>i!==j)})}>Remove control</button>
          </details>)}
          <button className="secondary-button" disabled={!paths.length} onClick={()=>{
            const path=paths.find(p=>!family.axes.some(a=>a.path===p))??paths[0];
            const next=path.startsWith('macros.')?{path,distribution:'sweep'}:{path,mode:'add',from:-1,to:1};
            patch({axes:[...family.axes,axisSpec.parse(next)]});
          }}>Add control</button>
          <label>Output name pattern<input value={family.pattern} onChange={e=>patch({pattern:e.target.value})}/></label>
          <JsonEditor value={family} schema={familySpec} apply={update} label="Family JSON"/>
          <div className="wk-row">
            <button className="secondary-button" disabled={busy} onClick={()=>void run(()=>save(false))}>Save new family</button>
            {record && <button className="primary-button" disabled={busy||!!saved||record.archived} onClick={()=>void run(()=>save(true))}>Save revision</button>}
          </div>
          {record && <History record={record} refresh={reset}/>}
        </>}
        {!!past.list.length && <RecordChoice options={past.list} label="Archived families" change={r=>r && open(r)}/>}
        {(error||families.error||designs.error) && <p role="alert">{error||families.error||designs.error}</p>}
      </section>
    </div>
    <section className="wk-panel">
      <h2>Plan takes</h2>
      <p>Increase the generation to reroll random choices. Render only the slots you want to replace. Every output keeps its original settings.</p>
      <div className="wk-row">
        <NumberField label="Generation" min={0} step={1} value={generation} change={roll}/>
        <button className="primary-button" disabled={!family||busy} onClick={inspect}>Plan takes</button>
      </div>
      {status}
      {plan && <>
        <div className="wk-row"><span className="wk-fill">{selected.length} of {plan.total} selected</span>
          <button className="mini-button" onClick={()=>select(selected.length?[]:plan.takes.map(t=>t.index))}>{selected.length?'Clear':'Select all'}</button>
        </div>
        <div className="wk-scroll">{plan.takes.map(t=><div className="wk-step" key={t.index}>
          <div className="wk-row"><label className="wk-fill"><input type="checkbox" checked={selected.includes(t.index)}
            onChange={e=>select(e.target.checked?[...selected,t.index]:selected.filter(i=>i!==t.index))}/>{t.name}</label>
            <button className="mini-button" disabled={busy} onClick={()=>void run(async()=>{
              const p=await workbench<AudioPreview>('design_preview',{projectId,design:plan.design,...t.performance,stereo:true});
              hear(p);pick(t.index);
            })}>Prepare take {t.index}</button>
          </div>
          <p>{Object.entries(t.parameters).map(([key,value])=>key+' '+Number(value.toFixed(3))).join(' · ')||'Seed '+(t.performance.seed??design?.seed)}</p>
        </div>)}</div>
        {active && preview && <Listen preview={preview} title={'take '+index}/>}
        <div className="wk-fields">
          <Choice label="Additional stems" value={stems} change={parts} options={['none','layers','buses','all']}/>
          <label>Collection<input placeholder={family?.name} value={collection} onChange={e=>collect(e.target.value)}/></label>
        </div>
        {!saved && <p>Save your family before rendering.</p>}
        <button className="primary-button" disabled={busy||!saved||!selected.length} onClick={render}>Render selected takes</button>
        <p>Use the batch in Audition to check levels, compare takes in context or send the choices to a review.</p>
      </>}
    </section>
  </div>;
}
