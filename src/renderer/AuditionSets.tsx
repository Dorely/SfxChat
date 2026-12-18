import { useEditor } from './WorkshopNavigation';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { contextSpec, scenarios, type Context, type Simulation } from '../shared/context';
import type { AudioPreview } from '../shared/discovery';
import type { DocumentRecord } from '../shared/documents';
import { rulesSpec, type Report } from '../shared/families';
import type { WorkshopJob } from '../shared/workshop';
import { workbench } from './workbench';
import { RecordChoice } from './DesignStrip';
import { AssetSet, assetName, type SetProps } from './AssetSet';
import { Fields, JsonEditor, MaterialChoice, type Field } from './WorkshopEditor';
import { History, Listen, useAction, useDocuments } from './WorkshopControls';

const sceneFields=z.toJSONSchema(contextSpec,{io:'input'}) as Field;
const checks=z.toJSONSchema(rulesSpec,{io:'input'}) as Field;
type Scene=DocumentRecord<Context>;
type Preview=AudioPreview & {simulation:Simulation;previewGainDb:number};
const initial={...contextSpec.omit({assetIds:true}).parse(scenarios[0]),assetIds:[] as string[]};

export default function AuditionSets(props:SetProps) {
  const {projectId,assets,active,queued,inspect}=props;
  const samples=useDocuments(projectId,'sample'),presets=useDocuments(projectId,'context'),past=useDocuments(projectId,'context',true);
  const [scene,change]=useState<Context>(initial),[record,bind]=useState<Scene>(),[rules,configure]=useState(rulesSpec.parse({}));
  const [preview,hear]=useState<Preview>(),[report,read]=useState<Report>(),[stereo,setStereo]=useState(true);
  const {run,busy,status,setNotice}=useAction();
  const {assetIds}=scene;
  const patch=(input:Partial<Context>)=>change({...scene,...input});
  const saved=record && JSON.stringify(scene)===JSON.stringify(record.content)?{id:record.id,revision:record.revision}:undefined;
  const reset=(next:Scene)=>{change(next.content);bind(next);};
  useEditor('Audition',record,record?!saved:scene!==initial,busy,reset,{assetIds});
  const select=(assetIds:string[])=>patch({assetIds,loops:undefined});
  const save=(revise:boolean)=>void run(async()=>{
    const result=await workbench<Scene>('context_save',{projectId,context:scene,...(revise?{id:record!.id,expectedRevision:record!.revision}:{})});
    reset(result);setNotice('Saved '+result.name+' · v'+result.revision);
  });
  const review=()=>void run(async()=>{
    const label=scene.name.slice(0,200);
    const result=await workbench<{id:string;ui:{status:string}}>('review_create',{projectId,content:{title:label,cues:[
      {key:'set',label,selectedAssetIds:[],candidates:assetIds.map(assetId=>({assetId}))}
    ]}});
    setNotice('Review saved · '+result.id+' · '+result.ui.status);
  });
  useEffect(()=>{read(undefined);},[assetIds,rules]);
  useEffect(()=>{hear(undefined);},[scene,active,stereo]);
  const disabled=busy||!assetIds.length;
  const sim=preview?.simulation;
  return <div className="wk-split">
    <div className="wk-stack">
      <section className="wk-panel">
        <h2>Audition a set</h2>
        <p>Pick a recent render job, collection or individual sounds. Family jobs add the mixes. You can add stems separately.</p>
        <AssetSet {...props} ids={assetIds} change={select}/>
        <div className="wk-row">
          <button className="secondary-button" disabled={disabled} onClick={()=>void run(async()=>read(await workbench('audio_check',{projectId,assetIds,rules})))}>Check sounds</button>
          <button className="secondary-button" disabled={disabled} onClick={review}>Create review</button>
        </div>
        <details><summary>Check thresholds</summary>
          <Fields spec={checks} value={rules} change={r=>configure(r as typeof rules)}/>
        </details>
      </section>
      {!!report && <section className="wk-panel">
        <h2>Technical checks</h2>
        <p>{report.flagged} flagged · {report.spreadDb.toFixed(1)} dB spread · {report.medianLevelDb.toFixed(1)} dB median. For sounds too short for integrated loudness, the level uses ungated K-weighted energy.</p>
        {report.items.map((item,i)=><div key={item.assetId} className="wk-step">
          <div className="wk-row"><strong className="wk-fill">{i+1} · {item.name}</strong><button className="mini-button" onClick={()=>inspect(item.assetId)}>Inspect</button></div>
          <p>{item.duration.toFixed(3)} s · {item.peakDb.toFixed(1)} dBFS · {item.levelDb.toFixed(1)} {item.integratedLufs===null?'dB':'LUFS'}</p>
          <div className="wk-row">{item.flags.map(x=><span key={x} className="wk-tag">{x}</span>)}</div>
          {item.nearest && <p>Closest to {assetIds.indexOf(item.nearest.assetId)+1} · {item.nearest.identical?'identical file':(item.nearest.similarity*100).toFixed(1)+'% acoustic similarity'}</p>}
          <details><summary>Measurements</summary><pre>{JSON.stringify(item,null,2)}</pre></details>
        </div>)}
      </section>}
    </div>
    <section className="wk-panel">
      <h2>Hear in context</h2>
      {status}
      <div className="wk-fields">
        <label>Listening scenario<select value={scene.mode} onChange={e=>{
          const preset=scenarios.find(x=>x.mode===e.target.value);
          change({...initial,...preset,name:scene.name,bed:scene.bed,assetIds,seed:scene.seed});
        }}>{scenarios.map(x=><option key={x.mode} value={x.mode}>{x.mode}</option>)}</select></label>
        <RecordChoice label="Saved scenario" empty="Load a set…" options={[...presets.list,...past.list]} change={ref=>{
          if(ref) void run(async()=>reset(await workbench<Scene>('workshop_get',{projectId,...ref})));
        }}/>
      </div>
      <label>Scenario name<input value={scene.name} onChange={e=>patch({name:e.target.value})}/></label>
      <div className="wk-row">
        <button className="primary-button" disabled={disabled} onClick={()=>void run(async()=>hear(await workbench('context_preview',{projectId,context:saved??scene,stereo})))}>Prepare scenario</button>
        <label><input type="checkbox" checked={stereo} onChange={e=>setStereo(e.target.checked)}/>Stereo</label>
      </div>
      {preview && sim && active && <>
        <Listen preview={preview} title="scenario"/>
        <p>{sim.maxActive} simultaneous · {sim.stolen} cut short · {sim.skipped} skipped · {sim.adjacentRepeats} adjacent repeats</p>
        <p>Mix peak {sim.peakDb.toFixed(1)} dBFS · preview gain {preview.previewGainDb.toFixed(1)} dB{sim.contrastDb!==null?' · foreground minus bed '+sim.contrastDb.toFixed(1)+' dB':''}</p>
        <div className="wk-scroll"><table><thead><tr><th>Start</th><th>Sound</th><th>End</th><th>Trigger</th></tr></thead>
          <tbody>{sim.events.map(x=><tr key={x.index}>
            <td>{x.start.toFixed(3)} s</td><td>{x.pick} · {assetName(assets,x.assetId)}</td><td>{x.end.toFixed(3)} s</td>
            <td>{x.skipped?'Skipped':x.stolenBy?'Cut by '+x.stolenBy:x.truncated?'Truncated':'Played in full'}</td>
          </tr>)}</tbody></table></div>
      </>}
      <MaterialChoice label="Background" assets={assets} samples={samples.list} empty="None" value={scene.bed} change={bed=>patch({bed})}/>
      <Fields spec={sceneFields} value={scene} change={x=>change(x as Context)} skip={['mode','name','assetIds','loops',
        ...(!scene.bed?['bedGainDb']:[]),...(!scene.match?['levelDb']:[]),...(scene.mode==='sequence'?['count','intervalMs','jitterMs']:['events']),
        ...(scene.mode==='walk'?[]:['swing']),...(['walk','scatter'].includes(scene.mode)?[]:['alternatePan']),
        ...(scene.mode==='scatter'?['intervalMs','jitterMs']:[]),...(scene.mode==='accelerate'?[]:['endIntervalMs']),
        ...(scene.mode==='transition'?['jitterMs']:['crossfadeMs'])]}/>
      {scene.mode==='sequence' && <p>Use the event list to specify trigger times in ms. Pick 1 is the first sound in the set.</p>}
      <JsonEditor value={scene} apply={change} schema={contextSpec} label="Scenario JSON"/>
      <div className="wk-row">
        <button className="secondary-button" disabled={disabled} onClick={()=>save(false)}>Save scenario</button>
        {record && <button className="secondary-button" disabled={disabled||!!saved||record.archived} onClick={()=>save(true)}>Save revision</button>}
        <button className="primary-button" disabled={disabled} onClick={()=>void run(async()=>queued(await workbench<WorkshopJob>('context_render',{projectId,requestId:crypto.randomUUID(),context:saved??scene})))}>Render scenario</button>
      </div>
      {record && <History record={record} refresh={reset}/>}
    </section>
  </div>;
}
