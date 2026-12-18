import { useEditor } from './WorkshopNavigation';
import { useState } from 'react';
import { z } from 'zod';
import { profiles, profileSpec, type Profile, type DeliveryPlan, type DeliverySource } from '../shared/delivery';
import type { DocumentRecord } from '../shared/documents';
import { cuePicks, type ReviewBoard } from '../shared/workbench';
import type { WorkshopJob } from '../shared/workshop';
import { workbench } from './workbench';
import { RecordChoice } from './DesignStrip';
import { AssetSet, type SetProps } from './AssetSet';
import { Choice, History, useAction, useDocuments } from './WorkshopControls';
import { Fields, JsonEditor, type Field } from './WorkshopEditor';

const settings=z.toJSONSchema(profileSpec,{io:'input'}) as Field;
type Saved=DocumentRecord<Profile>;
function hidden(p:Profile) {
  const omit=['tags'];
  if(p.layout==='files') omit.push('gapMs','spriteName');
  if(!p.encoding.startsWith('wav') && p.encoding!=='float32') omit.push('markers','waveEnd');
  if(p.encoding==='original') omit.push('sampleRate','level','channels','layout');
  if(p.encoding!=='ogg') omit.push('quality');
  if(p.encoding!=='m4a') omit.push('bitrateKbps');
  if(['original','float32','m4a'].includes(p.encoding)) omit.push('dither');
  if(p.level!=='loudness') omit.push('lufs');
  if(p.level==='keep') omit.push('peakDb');
  return omit;
}

export default function Delivery(props:SetProps & {reviews:ReviewBoard[]}) {
  const {projectId,reviews,jobs,queued}=props;
  const presets=useDocuments(projectId,'delivery'),archive=useDocuments(projectId,'delivery',true);
  const [profile,change]=useState(profiles[0]),[record,bind]=useState<Saved>();
  const [mode,setMode]=useState<'Sounds'|'Review'|'Job'>('Sounds'),[assetIds,select]=useState<string[]>([]);
  const [reviewId,setReviewId]=useState(''),[omit,skip]=useState<string[]>([]);
  const [jobId,setJobId]=useState(''),[includeStems,stems]=useState(false);
  const [destination,setDestination]=useState(''),[directory,setDirectory]=useState('');
  const [receipt,setReceipt]=useState(''),[reuse,setReuse]=useState(false);
  const [result,show]=useState<{key:string;plan:DeliveryPlan}>();
  const {run,busy,status,setNotice}=useAction();
  const review=reviews.find(r=>r.id===reviewId);
  const kept=review?.cues.filter(c=>cuePicks(c).length)??[];
  const cues=kept.filter(c=>!omit.includes(c.key)).map(c=>c.key);
  const completed=jobs.filter(j=>j.status==='completed');
  const source:DeliverySource=mode==='Sounds'?{assetIds}:mode==='Job'?{jobId,includeStems}:
    {reviewId,expectedRevision:review?.revision??0,cues};
  const disabled=busy || !(mode==='Sounds'?assetIds.length:mode==='Job'?jobId:cues.length);
  const same=record && JSON.stringify(record.content)===JSON.stringify(profile);
  const input={projectId,source,profile:same?{id:record.id,revision:record.revision}:profile};
  const key=JSON.stringify(input);
  const plan=result?.key===key?result.plan:undefined;
  const reset=(doc:Saved)=>{bind(doc);change(doc.content);};
  useEditor('Delivery',record,record?!same:profile!==profiles[0],busy,reset,{assetIds:mode==='Sounds'?assetIds:undefined});
  const update=(p:Profile)=>{
    if(p.encoding==='original') p={...p,level:'keep',channels:'source',layout:'files'};
    if(['ogg','m4a'].includes(p.encoding)) p={...p,layout:'files'};
    if(p.layout!=='files' && p.channels==='source') p={...p,channels:'stereo'};
    change(p);
  };
  const save=(revise:boolean)=>void run(async()=>{
    const doc=await workbench<Saved>('delivery_save',{projectId,profile,...(revise?{id:record!.id,expectedRevision:record!.revision}:{})});
    reset(doc);setNotice('Saved '+doc.name+' · v'+doc.revision);
  });
  const choose=(save:boolean)=>void run(async()=>{
    const path=await window.sfx.chooseDirectory();
    if(path) save?setDestination(path+'/Sounds'):setDirectory(path);
  });
  const verify=()=>void run(async()=>{
    const check=await workbench<{files:number;localReceipt:boolean}>('delivery_verify',{projectId,directory,jobId:receipt||undefined});
    setNotice('Verified '+check.files+' files'+(check.localReceipt?' and local receipt.':' against this manifest.'));
  });
  const build=()=>void run(async()=>{
    const job=await workbench<WorkshopJob>('delivery_export',{...input,requestId:crypto.randomUUID(),destination,
      reuse:reuse && profile.layout!=='sprite'?{jobId:receipt,directory}:undefined});
    setReceipt(job.id);setDirectory(destination);setReuse(false);queued(job);
  });
  return <div className="wk-split">
    <div className="wk-stack">
      <section className="wk-panel">
        <h2>Delivery</h2>
        <Choice<typeof mode> label="Export from" options={['Sounds','Review','Job']} value={mode} change={setMode}/>
        {mode==='Sounds'?<AssetSet {...props} ids={assetIds} change={select} limit={512} includeMidi={profile.encoding==='original'}/>:mode==='Review'?<>
          <label>Saved review<select value={reviewId} onChange={e=>{setReviewId(e.target.value);skip([]);}}>
            <option value="">Choose a review…</option>
            {reviews.map(r=><option key={r.id} value={r.id}>{r.title} · v{r.revision}</option>)}
          </select></label>
          {review && !kept.length && <p>Make and save your picks in Playground first.</p>}
          {kept.map(c=><label key={c.key}><input type="checkbox" checked={!omit.includes(c.key)}
            onChange={e=>skip(e.target.checked?omit.filter(k=>k!==c.key):[...omit,c.key])}/>{c.key} · {cuePicks(c).length} kept</label>)}
        </>:<>
          <label>Completed job<select value={jobId} onChange={e=>setJobId(e.target.value)}>
            <option value="">Choose a batch…</option>
            {completed.filter(j=>j.assetIds.length).map(j=><option key={j.id} value={j.id}>{j.label} · {j.id.slice(0,8)}</option>)}
          </select></label>
          <label><input type="checkbox" checked={includeStems} onChange={e=>stems(e.target.checked)}/>Include stems</label>
        </>}
        <div className="wk-row">
          <button className="secondary-button" disabled={disabled} onClick={()=>void run(async()=>show({key,plan:await workbench('delivery_plan',input)}))}>Preview filenames</button>
          {plan && <span>{plan.clips.length} clips · {plan.profile.encoding}</span>}
        </div>
        {plan && <>
          <div className="wk-scroll">{plan.clips.map(c=><p key={c.index}>{c.name} → {plan.profile.layout==='sprite'?c.key:c.filename}</p>)}</div>
          {plan.sprite && <p>Sprite · {plan.sprite} + sprite.json</p>}
          {plan.warnings.map(w=><p key={w}>{w}</p>)}
        </>}
        <label>New folder<input placeholder="Absolute path including new folder name" value={destination} onChange={e=>setDestination(e.target.value)}/></label>
        <p>Includes a manifest with credits, production details, source prompts and any selected review’s notes. Check before sharing.</p>
        <div className="wk-row">
          <button className="secondary-button" onClick={()=>choose(true)}>Choose parent</button>
          <button className="primary-button" disabled={disabled || !destination || (profile.layout!=='sprite' && reuse && (!receipt || !directory))} onClick={build}>Export pack</button>
        </div>
        {status}
        <details><summary>Verify or reuse an earlier pack</summary>
          <label>Existing folder<input value={directory} onChange={e=>setDirectory(e.target.value)}/></label>
          <label>Local export receipt<select value={receipt} onChange={e=>setReceipt(e.target.value)}>
            <option value="">Manifest only</option>
            {receipt && !completed.some(j=>j.id===receipt) && <option value={receipt}>{receipt.slice(0,8)}</option>}
            {completed.filter(j=>j.operation==='delivery_export').map(j=><option key={j.id} value={j.id}>{j.label} · {new Date(j.createdAt).toLocaleString()} · {j.id.slice(0,8)}</option>)}
          </select></label>
          <div className="wk-row">
            <button className="secondary-button" onClick={()=>choose(false)}>Locate pack</button>
            <button className="secondary-button" disabled={busy || !directory} onClick={verify}>Verify files</button>
          </div>
          {profile.layout!=='sprite' && <label><input type="checkbox" checked={reuse} onChange={e=>setReuse(e.target.checked)}/>Reuse matching files for the new export · requires local receipt</label>}
        </details>
      </section>
    </div>
    <section className="wk-panel">
      <h2>Export profile</h2>
      <div className="wk-fields">
        <label>Start from<select value="" onChange={e=>{if(e.target.value){bind(undefined);change(profiles[Number(e.target.value)]);}}}>
          <option value="">Choose a template…</option>
          {profiles.map((p,i)=><option value={i} key={p.name}>{p.name}</option>)}
        </select></label>
        <RecordChoice label="Saved profiles" empty="Load profile…" options={[...presets.list,...archive.list]}
          change={ref=>{if(ref) void run(async()=>reset(await workbench<Saved>('workshop_get',{projectId,...ref})));}}/>
      </div>
      <Fields spec={settings} value={profile} skip={hidden(profile)} change={v=>update(v as Profile)}/>
      <p>{'{index}  {name}  {cue}  {variant}  {part}  {kind}  {seed}  {collection}  {id}'}</p>
      {profile.encoding==='original' && <p>Copies exact library files. For the original video container, use Export original source in the inspector.</p>}
      {profile.layout!=='files' && <p>Each gap is silent. Sprite offsets are in frames and seconds with exclusive ends.</p>}
      <div className="wk-row">
        <button className="secondary-button" disabled={busy} onClick={()=>save(false)}>Save as new profile</button>
        {record && <button className="secondary-button" disabled={busy || same} onClick={()=>save(true)}>Save revision</button>}
      </div>
      {record && <History record={record} refresh={reset}/>}
      <JsonEditor value={profile} schema={profileSpec} apply={update}/>
    </section>
  </div>;
}
