import { useEditor } from './WorkshopNavigation';
import { useEffect, useState } from 'react';
import type { AudioPreview, MapPage, Reel, WindowStats } from '../shared/discovery';
import type { DocumentRecord } from '../shared/documents';
import type { ChopInput, Region, RegionSpec } from '../shared/samples';
import type { AudioAnalysis } from '../shared/types';
import type { WorkshopJob } from '../shared/workshop';
import { workbench, split, message } from './workbench';
import { Choice, History, Listen, NumberField, SourceChoice, useAction, useDocuments, type PanelProps } from './WorkshopControls';

type Cuts = { regions:Region[]; sampleRate:number; truncated:boolean; poolId?:string; samples?:{id:string}[] };
const fresh = { name:'', channel:'all', role:'other', fadeInMs:1, fadeOutMs:4, reverse:false, normalize:false,
  gainDb:0,snapMs:0,preMs:0,postMs:0,notes:'',verdict:'unreviewed',tags:[],markers:[] } satisfies Partial<RegionSpec>;
export default function Samples({ projectId, assets, selected, select, queued }: PanelProps) {
  const [sourceId,setSource]=useState(selected);
  const asset = assets.find(a => a.id === sourceId && a.format !== 'mid') ?? assets.find(a => a.format !== 'mid');
  const id = asset?.id ?? '';
  const [analysis, setAnalysis] = useState<AudioAnalysis>(), [problem, setProblem] = useState('');
  const [record, setRecord] = useState<DocumentRecord<Region>>(), [archived, showArchived] = useState(false);
  const {list,error} = useDocuments(projectId,'sample',archived);
  const [region, setRegion] = useState<RegionSpec>({ ...fresh,assetId:id });
  const [baseline,remember]=useState(JSON.stringify(region));
  const [tags, setTags] = useState(''), [markers, setMarkers] = useState('[]');
  const [map, setMap] = useState<MapPage>(), [reel, setReel] = useState<Reel>(), [jump, setJump] = useState<number>();
  const [strategy, rank] = useState('diverse'), [windowMs, setWindow] = useState(300), [count, limit] = useState(8);
  const [filters, setFilters] = useState('{}'), [reference, setReference] = useState(''), [seed, setSeed] = useState(1);
  const [range, zoom] = useState<{startFrame:number;endFrame:number}>();
  const [mode, modeChange] = useState<ChopInput['mode']>('transients'), [minMs, setMin] = useState(70);
  const [thresholdDb, threshold] = useState(-46), [sensitivityDb, sensitivity] = useState(9), [silenceMs, silence] = useState(85);
  const [overlapMs, overlap] = useState(0), [number, divisions] = useState(8), [at, setAt] = useState(''), [bpm, tempo] = useState('');
  const [cuts, setCuts] = useState<Cuts>(), [preview,setPreview] = useState<AudioPreview>();
  const [tab, setTab] = useState('Explore');
  const { busy, run, status, setNotice } = useAction();
  const rate = analysis?.sampleRate ?? 1;
  const first = region.startFrame ?? 0, last = region.endFrame ?? analysis?.totalFrames ?? 0;
  const update = (patch:Partial<RegionSpec>) => setRegion(old => ({...old,...patch}));
  useEffect(() => {
    if (!id) return;
    let active = true;
    if (id !== selected) select(id);
    if (!region.assetId) {const initial={...fresh,assetId:id};setRegion(initial);remember(JSON.stringify(initial));}
    setAnalysis(undefined); setProblem(''); zoom(undefined); setMap(undefined); setReel(undefined); setCuts(undefined);
    window.sfx.analyzeAudio(id,{bins:300}).then(next => {
      if (active) setAnalysis(next);
    }).catch(e => { if (active) setProblem(message(e)); });
    return () => { active = false; };
  },[id]);
  const reset = (assetId:string,range?:{startFrame:number;endFrame:number}) => {
    const next={...fresh,assetId,...range};
    setSource(assetId); select(assetId); setRecord(undefined); setRegion(next);remember(JSON.stringify(next));
    setMarkers('[]'); setTags(''); setPreview(undefined);
  };
  const load = (doc:DocumentRecord<Region>) => {
    const { assetId, startFrame, endFrame, requested } = doc.content;
    setSource(assetId); select(assetId); setRecord(doc); setPreview(undefined);
    const next={ ...requested,assetId,startFrame,endFrame,startSeconds:undefined,endSeconds:undefined,preMs:0,postMs:0,snapMs:0 };
    setRegion(next);remember(JSON.stringify(next));
    setTags(doc.tags.join(', ')); setMarkers(JSON.stringify(doc.content.markers)); setTab('Edit');
  };
  const dirty=JSON.stringify(region)!==baseline || tags!==(record?.tags.join(', ')??'') || markers!==JSON.stringify(record?.content.markers??[]);
  useEditor('Samples',record,dirty,busy,load,{assetIds:id?[id]:[],
    range:analysis && Number.isSafeInteger(first) && Number.isSafeInteger(last) && first>=0 && last>first && last<=analysis.totalFrames?
      {assetId:id,startFrame:first,endFrame:last,sampleRate:rate}:undefined
  },r=>{reset(r.assetId,{startFrame:r.startFrame,endFrame:r.endFrame});setTab('Edit');});
  const choose = (w:Pick<WindowStats,'startFrame'|'endFrame'>, name = '') => {
    setRecord(undefined); setPreview(undefined); setMarkers('[]');
    update({startFrame:w.startFrame,endFrame:w.endFrame, name, markers:[], loop:undefined});
  };
  const query = () => ({projectId,id,...range,windowMs,limit:count,strategy,filter:JSON.parse(filters),seed,
    like:strategy === 'similar' && reference ? {assetId:reference} : undefined});
  const scan = () => void run(async () => setMap(await workbench('source_explore',query())));
  const hear = (intervals?:Pick<WindowStats,'startFrame'|'endFrame'>[]) => void run(async () => {
    const next = await workbench<Reel>('audio_reel',{...query(),intervals:intervals?.map(({startFrame,endFrame}) => ({startFrame,endFrame}))});
    setReel(next); setJump(0);
  });
  const capture = (copy=false) => void run(async () => {
    const doc = await workbench<DocumentRecord<Region>>('sample_capture',{projectId,
      ...(!copy && record ? {id:record.id,expectedRevision:record.revision} : {}),
      region:{ ...region,assetId:id,name:region.name || asset?.name,startFrame:first,endFrame:last,tags:split(tags),markers:JSON.parse(markers) }
    });
    load(doc); setNotice('Saved ' + doc.name + ' · revision ' + doc.revision);
  });
  const slicing = (save:boolean) => void run(async () => {
    const { channel,reverse,normalize,role,fadeInMs,fadeOutMs,preMs,postMs,snapMs,gainDb } = region;
    const next = await workbench<Cuts>('sample_chop',{ projectId,id,...range,mode,thresholdDb,sensitivityDb,silenceMs,minMs,
      overlapMs,count:number,atSeconds:split(at).map(Number),bpm:bpm ? Number(bpm) : undefined,save,pool:save,
      options:{channel,reverse,normalize,role,fadeInMs,fadeOutMs,preMs,postMs,snapMs,gainDb,tags:split(tags)} });
    setCuts(next);
    if (save) setNotice('Saved ' + next.regions.length + ' samples and a new pool.');
  });
  const consolidate = () => void run(async () => {
    queued(await workbench<WorkshopJob>('sample_consolidate',{ projectId,requestId:crypto.randomUUID(),samples:[{id:record!.id,revision:record!.revision}] }));
  });
  if (!asset) return <div className="wk-panel">Record or import audio before making samples.</div>;
  const total = analysis?.totalFrames ?? 1;
  return <div className="wk-stack">
    <section className="wk-panel">
      <div className="wk-fields">
        <SourceChoice assets={assets} value={id} change={reset}/>
        {selected && id!==selected && assets.some(a=>a.id===selected && a.format!=='mid') &&
          <button className="mini-button" onClick={()=>reset(selected)}>Use selected sound</button>}
        <label>Saved sample<select value={record?record.id+'/'+record.revision:''} onChange={e => {
          const [key,rev] = e.target.value.split('/');
          if (!key) reset(id); else void run(async () => load(await workbench('workshop_get',{projectId,id:key,revision:Number(rev)})));
        }}><option value="">New region</option>
        {record && !list.some(x=>x.id===record.id && x.revision===record.revision) &&
          <option value={record.id+'/'+record.revision}>{record.name} · v{record.revision}</option>}
        {list.map(item => <option key={item.id} value={item.id+'/'+item.revision}>{item.name} · v{item.revision}</option>)}</select></label>
        <label><input type="checkbox" checked={archived} onChange={e => showArchived(e.target.checked)}/> Show archived</label>
      </div>
      {(error || problem) && <p role="alert">{error || problem}</p>}
      {analysis ? <>
        <div className="wk-wave">
          <svg viewBox="0 0 1200 104" preserveAspectRatio="none" role="img" aria-label="Source waveform">
            {analysis.bins.map((bin,i) => <rect key={i} x={i*1200/analysis.bins.length} y={52-Math.min(1,bin.peak)*50} width={0.88*1200/analysis.bins.length} height={1+100*Math.min(1,bin.peak)} fill="var(--muted)" />)}
            {cuts?.regions.map((r,i) => <line key={i} x1={r.startFrame*1200/total} x2={r.startFrame*1200/total} y1={0} y2={104} stroke="var(--warn)" strokeWidth={2}/>)}
            <rect x={1200*first/total} y={0} width={Math.max(1,1200*(last-first)/total)} height={104} fill="var(--accent)" opacity={0.22}/>
          </svg>
          <input aria-label="Sample start" type="range" min={0} max={total} value={first} onChange={e => update({startFrame:Math.min(last-1,Number(e.target.value))})}/>
          <input aria-label="Sample end" type="range" min={0} max={total} value={last} onChange={e => update({endFrame:Math.max(first+1,Number(e.target.value))})}/>
        </div>
        <div className="wk-row">
          <span>{rate} Hz · {analysis.channels} ch · {(first/rate).toFixed(4)}–{(last/rate).toFixed(4)} s · {last-first} frames</span>
          <button className="mini-button" disabled={busy} onClick={() => hear([{startFrame:first,endFrame:last}])}>Prepare selection</button>
          <button className="mini-button" onClick={() => {zoom({startFrame:first,endFrame:last});setMap(undefined);setCuts(undefined);}}>Scan inside selection</button>
          {range && <button className="mini-button" onClick={() => {zoom(undefined);setMap(undefined);setCuts(undefined);}}>Reset scan range</button>}
        </div>
      </> : !problem && <p>Reading waveform…</p>}
      {reel && <><Listen preview={reel} jump={jump} title="reel" />
        <div className="wk-row">{reel.timeline.map((item,i) => <button key={i} className="mini-button" onClick={() => { choose(item); setJump(item.reelStartFrame/reel.sampleRate); }}>{i+1} · {item.startSeconds.toFixed(3)} s</button>)}
          {reel.truncated && <span>Reel limited to 30 seconds.</span>}</div></>}
      {status}
    </section>
    <div className="wk-panel">
      <div className="wk-row"><div className="wk-tabs">{['Explore','Slice','Edit'].map(label => <button key={label} aria-pressed={tab===label} onClick={() => setTab(label)}>{label}</button>)}</div>
        <span>{range ? 'Scan ' + (range.startFrame/rate).toFixed(3) + '–' + (range.endFrame/rate).toFixed(3) + ' s' : 'Scan entire source'}</span></div>
      {tab === 'Explore' && <>
        <div className="wk-fields">
          <Choice label="Order" value={strategy} change={rank} options={['chronological','even','diverse','loudest','quiet','transients','bright','tonal','noise','random','similar']} />
          <NumberField label="Window · ms" min={10} max={120000} value={windowMs} change={setWindow}/>
          <NumberField label="Results" min={1} max={64} step={1} value={count} change={limit}/>
          <NumberField label="Seed" step={1} value={seed} change={setSeed}/>
          {strategy === 'similar' && <SourceChoice assets={assets} value={reference} change={setReference} label="Compare to" empty="Choose reference up to 30 s"/>}
        </div>
        <details><summary>Measurement filters</summary>
          <label>Ranges as JSON, for example {"{\"rmsDb\":[-65,-12],\"silence\":[0,0.5]}"}<textarea value={filters} onChange={e => setFilters(e.target.value)}/></label>
        </details>
        <div className="wk-row"><button className="primary-button" disabled={busy} onClick={scan}>Find moments</button>
          <button className="secondary-button" disabled={busy} onClick={() => hear()}>Prepare reel</button>
          <button className="secondary-button" disabled={busy} onClick={() => void run(async () => queued(await workbench('source_scan',{projectId,id,...range,requestId:crypto.randomUUID(),windowMs})))}>Scan in background</button>
        </div>
        {map && <><p>{map.matched} of {map.total} windows · {(1000*map.windowFrames/map.sampleRate).toFixed(2)} ms · Technical estimates</p>
          <div className="wk-scroll"><table><thead><tr>{['Source time','RMS','Centroid','Hits/s','Flatness','Pitch','Width','Choose'].map(h => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{map.windows.map(w => <tr key={w.startFrame} aria-selected={first===w.startFrame && last===w.endFrame}>
              <td>{w.startSeconds.toFixed(3)}–{w.endSeconds.toFixed(3)} s</td><td>{w.rmsDb.toFixed(1)} dB</td><td>{w.centroidHz} Hz</td>
              <td>{w.transientsPerSecond.toFixed(1)}</td><td>{w.flatness.toFixed(3)}</td><td>{w.pitchHz ? Math.round(w.pitchHz) + ' Hz' : '—'}</td><td>{w.width.toFixed(2)}</td>
              <td><button className="mini-button" onClick={() => choose(w)}>Select</button></td>
            </tr>)}</tbody>
          </table></div></>}
      </>}
      {tab === 'Slice' && <>
        <div className="wk-fields">
          <Choice<ChopInput['mode']> label="Split by" value={mode} change={modeChange} options={['transients','silence','equal','manual','markers','beats','bars']}/>
          <NumberField label="Minimum · ms" value={minMs} change={setMin}/>
          <NumberField label="Overlap · ms" value={overlapMs} change={overlap}/>
          {mode === 'equal' && <NumberField label="Slices" value={number} change={divisions}/>}
          {mode === 'manual' && <label>Cut times · seconds<input value={at} placeholder="0.1, 0.4, 1.3" onChange={e => setAt(e.target.value)}/></label>}
          {['beats','bars'].includes(mode) && <label>Tempo<input type="number" placeholder="Detect" value={bpm} onChange={e => tempo(e.target.value)}/></label>}
          {['silence','transients'].includes(mode) && <>
            <NumberField label="Threshold · dBFS" value={thresholdDb} change={threshold}/>
            <NumberField label="Silence · ms" value={silenceMs} change={silence}/>
          </>}
          {mode==='transients' && <NumberField label="Rise · dB" value={sensitivityDb} change={sensitivity}/>}
        </div>
        <p>Slices use the fades, channel, gain, edge settings and tags from Edit.</p>
        <div className="wk-row"><button className="primary-button" disabled={busy} onClick={() => slicing(false)}>Suggest slices</button>
          <button className="secondary-button" disabled={busy} onClick={() => slicing(true)}>Save slices and pool</button>
          {!!cuts?.regions.length && <button className="secondary-button" disabled={busy} onClick={() => hear(cuts.regions)}>Prepare slice reel</button>}</div>
        {cuts && <div className="wk-row"><span>{cuts.regions.length} slices{cuts.truncated ? ' · first results' : ''}</span>
          {cuts.regions.map((r,i) => <button className="mini-button" key={i} onClick={() => choose(r,r.name)}>{i+1} · {(r.startFrame/rate).toFixed(3)} s</button>)}</div>}
      </>}
      {tab === 'Edit' && <>
        <div className="wk-fields">
          <label>Name<input value={region.name} placeholder={asset.name} onChange={e => update({name:e.target.value})}/></label>
          <NumberField label="Start frame" value={first} change={startFrame => update({startFrame})} min={0} step={1}/>
          <NumberField label="End frame · exclusive" value={last} change={endFrame => update({endFrame})} min={1} step={1}/>
          <Choice label="Channel" value={region.channel} change={channel => update({channel})} options={['all','mono','left','right','mid','side'] as const}/>
          <Choice label="Role" value={region.role} change={role => update({role})} options={['hit','texture','tonal','phrase','vocal','room','other'] as const}/>
          <Choice label="Assessment" value={region.verdict} change={verdict => update({verdict})} options={['unreviewed','candidate','keep','reject'] as const}/>
          {([['fadeInMs','Fade in · ms'],['fadeOutMs','Fade out · ms'],['preMs','Pad before · ms'],['postMs','Pad after · ms'],['snapMs','Zero crossing · ms'],['gainDb','Gain · dB']] as const).map(([key,label]) =>
            <NumberField key={key} label={label} value={region[key]} change={v => update({[key]:v})}/>)}
          <label>Root MIDI pitch<input type="number" value={region.rootPitch ?? ''} placeholder="Estimate" onChange={e => update({rootPitch:e.target.value ? Number(e.target.value) : undefined})}/></label>
          <label>Tags<input value={tags} onChange={e => setTags(e.target.value)} /></label>
          <label><input type="checkbox" checked={region.normalize} onChange={e => update({normalize:e.target.checked})}/>Normalize peak</label>
          <label><input type="checkbox" checked={region.reverse} onChange={e => update({reverse:e.target.checked})}/>Reverse</label>
          <label><input type="checkbox" checked={!!region.loop} onChange={e => update({loop:e.target.checked?{startFrame:first,endFrame:last}:undefined})}/>Sustain loop</label>
          {region.loop && <>
            <NumberField label="Loop start frame" value={region.loop.startFrame} change={startFrame => update({loop:{...region.loop!,startFrame}})}/>
            <NumberField label="Loop end frame" value={region.loop.endFrame} change={endFrame => update({loop:{...region.loop!,endFrame}})}/>
          </>}
        </div>
        <label>Notes<textarea value={region.notes} onChange={e => update({notes:e.target.value})}/></label>
        <details><summary>Named markers</summary><label>Source frames · JSON<textarea value={markers} onChange={e => setMarkers(e.target.value)} /></label>
          <button className="mini-button" onClick={() => void run(async () => setMarkers(JSON.stringify([...JSON.parse(markers),{name:'Attack',role:'attack',frame:first}]))) }>Mark attack at start</button></details>
        <div className="wk-row">
          <button className="primary-button" disabled={busy || !analysis} onClick={() => capture()}>{record ? 'Save revision' : 'Save sample'}</button>
          {record && <><button className="secondary-button" disabled={busy} onClick={() => capture(true)}>Save as new</button>
            <button className="secondary-button" disabled={busy} onClick={() => void run(async () => setPreview(await workbench('sample_preview',{projectId,source:{sampleId:record.id,revision:record.revision}})))}>Preview saved revision</button>
            <button className="secondary-button" disabled={busy} onClick={consolidate}>Consolidate WAV</button></>}
        </div>
        {preview && <Listen preview={preview} title="sample"/>}
        {record && <>
          <p>{record.content.pitchHz ? 'Pitch estimate ' + record.content.pitchHz.toFixed(1) + ' Hz · ' + Math.round(record.content.pitchConfidence*100) + '%' : 'No stable pitch detected'} · {record.content.observedBy}</p>
          <History record={record} refresh={load}/>
        </>}
      </>}
    </div>
  </div>;
}
