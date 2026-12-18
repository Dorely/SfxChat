import { useEditor } from './WorkshopNavigation';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import type { DocumentRecord } from '../shared/documents';
import {
  designSpec, groupSpec, layerSpec, performance, returnSpec, type Design, type DesignRecord, type DocRef, type Performance, type VoiceInfo
} from '../shared/design';
import { designs } from '../shared/design-templates';
import type { AudioPreview } from '../shared/discovery';
import type { WorkshopJob } from '../shared/workshop';
import { split, workbench } from './workbench';
import { Choice, History, Listen, NumberField, useAction, useDocuments, type PanelProps } from './WorkshopControls';
import { Fields, JsonEditor, type Field } from './WorkshopEditor';
import { DesignStrip, RecordChoice, type Part } from './DesignStrip';
import { Timeline } from './DesignTimeline';

const empty=performance.parse({});
const settings=z.toJSONSchema(designSpec.pick({sampleRate:true,channels:true,bpm:true,leadMs:true,tailMs:true,durationMs:true,markers:true,macros:true}),{io:'input'}) as Field;
type Preview=AudioPreview & Pick<DesignRecord,'markers'|'originFrame'> & {events:VoiceInfo[];levels:{duration:number;peakDb:number};part:string};
type RecordOf=DocumentRecord<Design>;
export default function Designer({assets,projectId,queued,active}:PanelProps & {active:boolean}) {
  const [design,update]=useState(designs[0]),[selected,select]=useState(designs[0].layers[0].id);
  const [record,bind]=useState<RecordOf>(),[archived,archive]=useState(false),[picked,pick]=useState('');
  const [values,control]=useState<Performance>(empty),[preview,listen]=useState<Preview>(),[report,inspect]=useState<unknown>();
  const [start,seek]=useState(0),[seconds,length]=useState(10),[part,target]=useState('mix');
  const [stems,setStems]=useState('none'),[newId,identify]=useState(''),[collection,collect]=useState(''),[title,rename]=useState(''),[tags,tag]=useState('');
  const {busy,run,status,setNotice}=useAction();
  const designsList=useDocuments(projectId,'design'),past=useDocuments(projectId,'design',true);
  const samples=useDocuments(projectId,'sample'),pools=useDocuments(projectId,'pool'),presets=useDocuments(projectId,'chain');
  const library={assets,samples:samples.list,pools:pools.list,designs:designsList.list,presets:presets.list};
  const parts=[...design.layers,...design.groups,...design.returns];
  const current=parts.find(l=>l.id===selected)??design.master;
  const patch=(v:Partial<Design>)=>update({...design,...v});
  const set=(value:Part)=>{
    if(selected==='master') return patch({master:value});
    for(const key of ['layers','groups','returns'] as const) {
      const index=design[key].findIndex(p=>p.id===selected);
      if(index===-1) continue;
      patch({[key]:design[key].map((old,i)=>i===index?value:old)});
      if('id' in value && value.id!==selected) select(value.id);
      break;
    }
  };
  function reset(d:Design,r?:RecordOf,options?:DesignRecord,focus?:string) {
    // Pinned source references may be serialized in a different key order.
    // Use the same parsed design for the editor and its clean comparison.
    update(d);bind(r && {...r,content:d});control(performance.parse(options?.performance??{}));select(focus??d.layers[0].id);target(options?.part??'mix');
    seek(0);rename('');inspect(undefined);identify('');setNotice('');
  }
  async function open(ref:DocRef,options?:DesignRecord) {
    const r=await workbench<RecordOf>('workshop_get',{projectId,...ref});
    reset(designSpec.parse(r.content),r,options);
  }
  function add(type:'layer'|'group'|'return') {
    void run(async()=>{
      const id=newId.trim()||type+(parts.length+1);
      if(['mix','master',...parts.map(p=>p.id)].includes(id)) throw new Error('Choose an unused part ID.');
      if(type==='layer') patch({layers:[...design.layers,layerSpec.parse({id,source:{type:'oscillator'}})]});
      if(type==='group') patch({groups:[...design.groups,groupSpec.parse({id})]});
      if(type==='return') patch({returns:[...design.returns,returnSpec.parse({id})]});
      select(id);identify('');
    });
  }
  function remove() {
    void run(async()=>{
      if('source' in current && design.layers.length===1) throw new Error('Keep one layer.');
      if(design.macros.some(m=>m.targets.some(t=>t.path.split('.')[1]===selected))) throw new Error('Remove macro mappings to this part first.');
      const keep=<T extends {id:string}>(p:T)=>p.id!==selected;
      const clean=<T extends {sends:Design['layers'][number]['sends']}>(p:T)=>({...p,sends:p.sends.filter(keep),automation:('automation' in p?(p.automation as Design['master']['automation']).filter(a=>a.send!==selected):[])});
      patch({layers:design.layers.filter(keep).map(l=>({...clean(l),group:l.group===selected?undefined:l.group})),groups:design.groups.filter(keep).map(clean),returns:design.returns.filter(keep)});
      control(empty);target('mix');select('master');
    });
  }
  async function save(revise:boolean) {
    const saved=await workbench<RecordOf>('design_save',{projectId,...(revise && record?{id:record.id,expectedRevision:record.revision}:{}),design});
    bind(saved);update(saved.content);setNotice('Saved '+saved.name+' · v'+saved.revision);
    return saved;
  }
  const changed=!record || JSON.stringify(record.content)!==JSON.stringify(design);
  const draft=(record?changed:design!==designs[0]) || JSON.stringify(values)!==JSON.stringify(empty);
  useEditor('Design',record,draft,busy,(r,focus)=>reset(designSpec.parse(r.content),r,undefined,focus),{part:selected});
  const reference=record && !changed?{id:record.id,revision:record.revision}:design;
  const audition={projectId,design:reference,...values};
  useEffect(()=>{listen(undefined);inspect(undefined);},[active,start,seconds,part,values,design]);
  const render=(freeze:boolean)=>void run(async()=>{
    if(!record || changed) throw new Error('Save this design before rendering.');
    const common={projectId,requestId:crypto.randomUUID(),...values};
    const job=freeze?await workbench<WorkshopJob>('design_freeze',{...common,id:record.id,expectedRevision:record.revision,layer:selected}):
      await workbench<WorkshopJob>('design_render',{...common,design:reference,part,stems,collection:collection||undefined,name:title||undefined,tags:split(tags)});
    queued(job);
    if(freeze) {
      const done=await workbench<WorkshopJob>('workshop_wait',{projectId,jobId:job.id,wait:60});
      if(done.status==='completed') await open({id:record.id});
    }
  });
  return <div className="wk-split">
    <div className="wk-stack">
      <section className="wk-panel">
        <div className="wk-row"><h2>Layered sound</h2><span className="wk-tag">{changed?'Draft':'Revision '+record?.revision}</span></div>
        <div className="wk-fields">
          <label>Start from<select value="" onChange={e=>reset(designs[Number(e.target.value)])}>
            <option disabled value="">Choose a starter…</option>{designs.map((d,i)=><option key={i} value={i}>{d.name}</option>)}
          </select></label>
          <RecordChoice label="Load design" empty="Choose a design…" options={archived?past.list:designsList.list} change={r=>r && void run(()=>open(r))}/>
        </div>
        <label><input type="checkbox" checked={archived} onChange={e=>archive(e.target.checked)}/>Show archived designs</label>
        <label>Reopen a render<select value={picked} onChange={e=>{
          const info=assets.find(a=>a.id===e.target.value)?.designRender;
          pick(e.target.value);if(info) void run(async()=>{await open(info.design,info);pick('');});
        }}>
          <option value="">Choose an output…</option>{assets.filter(a=>a.designRender).map(a=><option key={a.id} value={a.id}>{a.name} · {a.id.slice(0,8)}</option>)}
        </select></label>
        <div className="wk-fields">
          <label>Design name<input value={design.name} onChange={e=>patch({name:e.target.value})}/></label>
          <NumberField label="Design seed" value={design.seed} change={seed=>patch({seed})} min={0} step={1}/>
        </div>
        <Timeline design={design} selected={selected} choose={select} library={library} events={preview?.events} duration={preview?.levels.duration} originFrame={preview?.originFrame} markers={preview?.markers}/>
        <div className="wk-row">
          <input placeholder="New part ID" aria-label="New part ID" value={newId} onChange={e=>identify(e.target.value)}/>
          {(['layer','group','return'] as const).map(t=><button className="mini-button" key={t} onClick={()=>add(t)}>+ {t}</button>)}
        </div>
        <details><summary>Timing, routing and macro mappings</summary>
          <label>Tags<input defaultValue={design.tags.join(', ')} key={design.tags.join(',')} onBlur={e=>patch({tags:split(e.target.value)})}/></label>
          <label>Notes<textarea value={design.notes} onChange={e=>patch({notes:e.target.value})}/></label>
          <p>Set Lead ms for sound before the origin. Map a macro to a numeric path such as layers.body.pitch. Send IDs match a return ID.</p>
          <Fields spec={settings} value={design} change={x=>update(x as Design)}/>
        </details>
        <JsonEditor schema={designSpec} value={design} label="Design JSON" apply={d=>{update(d);select(d.layers[0].id);target('mix');control(empty);}}/>
        <div className="wk-row">
          <button className="secondary-button" disabled={busy} onClick={()=>void run(()=>save(false))}>Save new design</button>
          {record && <button className="primary-button" disabled={busy||record.archived||!changed} onClick={()=>void run(()=>save(true))}>Save revision</button>}
        </div>
        {record && <History record={record} refresh={doc=>reset(designSpec.parse(doc.content),doc)}/>}
        {status}
        {[designsList,past,samples,pools,presets].find(source=>source.error)?.error}
      </section>
      <section className="wk-panel">
        <div className="wk-row"><h2>Performance</h2><button className="mini-button" onClick={()=>control(empty)}>Reset</button></div>
        {design.macros.map(m=><label key={m.id}>{m.name??m.id} · {(values.values[m.id]??m.value??0).toFixed(2)}
          <input type="range" min={0} max={1} step={.01} value={values.values[m.id]??m.value??0}
            onChange={e=>control({...values,values:{...values.values,[m.id]:Number(e.target.value)}})}/>
        </label>)}
        <div className="wk-fields">
          <NumberField label="Take seed" value={values.seed} placeholder={String(design.seed)} min={0} step={1} change={seed=>control({...values,seed})}/>
          <Choice label="Output" value={part} options={['mix',...parts.map(p=>p.id)]} change={target}/>
          <NumberField label="Start (s)" value={start} min={0} change={seek}/>
          <NumberField label="Length (s)" value={seconds} min={.01} max={30} change={length}/>
        </div>
        <div className="wk-row">{(['solo','mute','bypass'] as const).map(action=>
          <label key={action}><input type="checkbox" disabled={selected==='master'&&action!=='bypass'} checked={values[action].includes(selected)}
            onChange={e=>control({...values,[action]:e.target.checked?[...values[action],selected]:values[action].filter(id=>id!==selected)})}/>{action} {selected}</label>)}</div>
        {'source' in current && <label><input type="checkbox" checked={values.lockSeeds.includes(selected)}
          onChange={e=>control({...values,lockSeeds:e.target.checked?[...values.lockSeeds,selected]:values.lockSeeds.filter(id=>id!==selected)})}/>
          Keep {selected} at its original seed</label>}
        {!!values.adjust.length && <details><summary>Variation adjustments · {values.adjust.length}</summary><pre>{JSON.stringify(values.adjust,null,2)}</pre></details>}
        <JsonEditor schema={performance} value={values} apply={control} label="Performance JSON"/>
        <div className="wk-row">
          <button className="primary-button" disabled={busy} onClick={()=>void run(async()=>listen(await workbench('design_preview',{...audition,part,startSeconds:start,seconds,stereo:true})))}>Prepare preview</button>
          <button className="secondary-button" disabled={busy} onClick={()=>void run(async()=>inspect(await workbench('design_inspect',audition)))}>Inspect sources</button>
        </div>
        {preview && active && <><Listen preview={preview} title={preview.part}/><p>{preview.levels.duration.toFixed(3)} s · {preview.levels.peakDb.toFixed(1)} dBFS · {preview.events.length} events</p></>}
        {!!report && <pre>{JSON.stringify(report,null,2)}</pre>}
      </section>
      <section className="wk-panel">
        <h2>Render a saved design</h2>
        <div className="wk-fields">
          <Choice label="Additional stems" value={stems} options={['none','layers','buses','all']} change={setStems}/>
          <label>Output name<input placeholder={design.name} value={title} onChange={e=>rename(e.target.value)}/></label>
          <label>Collection<input value={collection} onChange={e=>collect(e.target.value)}/></label>
          <label>Output tags<input value={tags} onChange={e=>tag(e.target.value)}/></label>
        </div>
        <div className="wk-row">
          <button className="primary-button" disabled={busy||changed} onClick={()=>render(false)}>Render {part}</button>
          {'source' in current && <button className="secondary-button" disabled={busy||changed} onClick={()=>render(true)}>Freeze {selected}</button>}
        </div>
        <p>Stems include the channel fader and omit master effects. Freezing replaces one layer with its stem in a new revision.</p>
      </section>
    </div>
    <DesignStrip key={selected} strip={current} library={library} change={set} design={design} remove={remove}/>
  </div>;
}
