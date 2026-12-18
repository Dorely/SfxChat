import { useEditor } from './WorkshopNavigation';
import { useEffect, useState } from 'react';
import type { DocumentRecord } from '../shared/documents';
import type { AudioPreview } from '../shared/discovery';
import type { Pool, SourceRef } from '../shared/samples';
import { Choice, History, Listen, NumberField, SourceChoice, useAction, useDocuments, type PanelProps } from './WorkshopControls';
import { split, workbench } from './workbench';

type Pack = { id:string; name:string; count:number; tags:string[] };
const empty:Pool = { name:'New pool', mode:'roundRobin', tags:[], avoidRepeat:1,items:[] };
export default function Pools({projectId,assets,queued,selected}:PanelProps) {
  const [archive, showArchive] = useState(false), [query, filter] = useState('');
  const samples = useDocuments(projectId,'sample',false,query), pools = useDocuments(projectId,'pool',archive);
  const [doc, setDoc] = useState<DocumentRecord<Pool>>(), [draft, set] = useState<Pool>(empty), [tags, tag] = useState('');
  const [packs, vault] = useState<Pack[]>([]), [assetId, choose] = useState(selected ?? '');
  const [draws, sequence] = useState<string[]>([]), [seed, setSeed] = useState(1), [velocity, setVelocity] = useState(1);
  const [type, instrument] = useState('pads'), [firstPitch, root] = useState(36);
  const [arrangementId, arrange] = useState(''), [revision, version] = useState(1), [trackId, track] = useState('');
  const [preview, audio] = useState<AudioPreview>();
  const {run,busy,status,setNotice} = useAction();
  const [pinned, setPinned] = useState<Record<string,string>>({});
  const references = JSON.stringify(draft.items.flatMap(i => 'sampleId' in i.source ? [{id:i.source.sampleId,revision:i.source.revision}] : []));
  useEffect(() => {
    let current = true;
    const documents = JSON.parse(references);
    if (documents.length) void workbench<DocumentRecord<unknown>[]>('workshop_headings',{ projectId,documents })
      .then(items => { if (current) setPinned(names => ({...names,...Object.fromEntries(items.map(item => [item.id + '/' + item.revision, item.name]))})); })
      .catch(() => { /* Keep showing the immutable ID if a name cannot be read. */ });
    return () => { current = false; };
  },[projectId,references]);
  const itemName = (source:SourceRef) => 'assetId' in source ?
    assets.find(a => a.id === source.assetId)?.name ?? source.assetId :
    (pinned[source.sampleId + '/' + source.revision] ?? samples.list.find(s => s.id === source.sampleId && s.revision === source.revision)?.name ?? source.sampleId.slice(0,8)) + ' · v' + source.revision;
  const update = (patch:Partial<Pool>) => set({...draft,...patch});
  const load = (next?:DocumentRecord<Pool>) => { setDoc(next); set(next?.content ?? empty); tag(next?.tags.join(', ') ?? ''); sequence([]); };
  const initial=doc?.content??empty;
  const dirty=JSON.stringify(draft)!==JSON.stringify(initial) || tags!==initial.tags.join(', ');
  useEditor('Pools',doc,dirty,busy,load,{assetIds:draft.items.flatMap(x=>'assetId' in x.source?[x.source.assetId]:[])});
  const add = (source:SourceRef) => update({items:[...draft.items,{source,low:0,high:1,gainDb:0,pitch:0,weight:1}]});
  const request = () => ({projectId, requestId:crypto.randomUUID()});
  const previewSource = (source:SourceRef) => void run(async () => audio(await workbench('sample_preview',{projectId,source})));
  const save = () => void run(async () => {
    load(await workbench('pool_save',{projectId,id:doc?.id,expectedRevision:doc?.revision,pool:{...draft,tags:split(tags)}}));
    setNotice('Saved a pinned pool.');
  });
  const refresh = async () => vault(await workbench('vault_list',{}));
  useEffect(() => { void run(refresh); },[projectId]);
  return <div className="wk-split">
    <section className="wk-panel">
      <h2>Sample pool</h2>
      <div className="wk-fields">
        <label>Saved pool<select value={doc?.id ?? ''} onChange={e => {
          const id = e.target.value;
          if (!id) load(); else void run(async () => load(await workbench('workshop_get',{projectId,id})));
        }}><option value="">New pool</option>{pools.list.map(p => <option key={p.id} value={p.id}>{p.name} · v{p.revision}</option>)}</select></label>
        <label><input type="checkbox" checked={archive} onChange={e => showArchive(e.target.checked)} /> Show archived</label>
        <label>Pool name<input value={draft.name} onChange={e => update({name:e.target.value})}/></label>
        <label>Tags<input value={tags} onChange={e => tag(e.target.value)}/></label>
        <Choice label="Playback" value={draft.mode} options={['roundRobin','sequence','shuffle','random','weighted'] as const} change={mode => update({mode})}/>
        <NumberField label="Avoid last" value={draft.avoidRepeat} min={0} max={256} change={avoidRepeat => update({avoidRepeat})}/>
      </div>
      <div className="wk-row">
        <button className="primary-button" disabled={!draft.items.length || busy} onClick={save}>Save pool</button>
        <button className="secondary-button" disabled={!draft.items.length || busy} onClick={() => void run(async () => queued(await workbench('vault_publish',{
          ...request(),name:draft.name,tags:split(tags),sources:draft.items.map(i => i.source)
        })))}>Publish audio to vault</button>
      </div>
      {status}
      {preview && <Listen preview={preview} title="member"/>}
      {doc && <>
        <History record={doc} refresh={load}/>
        <details><summary>Try the saved pool</summary>
          <div className="wk-fields"><NumberField label="Seed" value={seed} change={setSeed}/>
            <NumberField label="Velocity" min={0} max={1} step={0.01} value={velocity} change={setVelocity}/></div>
          <button className="secondary-button" disabled={busy} onClick={() => void run(async () => {
            const result = await workbench<{choices:{source:SourceRef}[]}>('pool_draw',{projectId,pool:{id:doc.id,revision:doc.revision},seed,velocity,count:8});
            sequence(result.choices.map(c => itemName(c.source)));
          })}>Draw up to eight</button>
          <p>{draws.join(' → ')}</p>
        </details>
        <details><summary>Use saved pool in Studio</summary>
          <p>Map a pool onto pads, or use a single member as a pitched instrument. A new arrangement includes an audition pattern.</p>
          <div className="wk-fields">
            <Choice label="Instrument" options={['sampler','granular','pads']} value={type} change={instrument}/>
            <NumberField label="First pad · MIDI" value={firstPitch} change={root}/>
          </div>
          <details><summary>Existing arrangement</summary>
            <label>Arrangement ID<input value={arrangementId} onChange={e => arrange(e.target.value)}/></label>
            <NumberField label="Current revision" value={revision} change={version}/>
            <label>Replace track ID<input value={trackId} placeholder="Leave empty to add" onChange={e => track(e.target.value)}/></label>
          </details>
          <button className="secondary-button" disabled={busy} onClick={() => void run(async () => queued(await workbench('sample_instrument',{
            ...request(),source:{id:doc.id,revision:doc.revision},type,firstPitch,arrangementId:arrangementId || undefined,
            expectedRevision:arrangementId ? revision : undefined,trackId:trackId || undefined
          })))}>Build Studio instrument</button>
        </details>
      </>}
      <div className="wk-scroll">
        {draft.items.map((item,i) => <details key={i}>
          <summary>{i+1} · {itemName(item.source)} · weight {item.weight}</summary>
          <div className="wk-fields">
            {([['weight','Weight'],['gainDb','Gain · dB'],['pitch','Semitones'],['low','Min velocity'],['high','Max velocity']] as const).map(([key,label]) =>
              <NumberField key={key} label={label} value={item[key]} change={v => update({items:draft.items.map((entry,j) => j===i ? {...entry,[key]:v} : entry)})}/>)}
          </div>
          <div className="wk-row"><button className="mini-button" onClick={() => previewSource(item.source)}>Prepare source</button>
            <button className="mini-button" disabled={!i} onClick={() => {
              const items = [...draft.items]; [items[i],items[i-1]] = [items[i-1],items[i]]; update({items});
            }}>Move up</button>
            <button className="mini-button" onClick={() => update({items:draft.items.filter((_,j) => i!==j)})}>Remove</button></div>
        </details>)}
      </div>
    </section>
    <div className="wk-stack">
      <section className="wk-panel">
        <h2>Add material</h2>
        <SourceChoice assets={assets} label="Library sound" empty="Choose sound" value={assetId} change={choose}/>
        <button className="secondary-button" disabled={!assetId} onClick={() => add({assetId})}>Add sound</button>
        <label>Find samples<input placeholder="Search names and tags" value={query} onChange={e => filter(e.target.value)}/></label>
        {(pools.error || samples.error) && <p role="alert">{pools.error || samples.error}</p>}
        <div className="wk-scroll">{samples.list.map(s => <div className="wk-row" key={s.id}>
          <span>{s.name} · v{s.revision}</span>
          <button className="mini-button" onClick={() => add({sampleId:s.id,revision:s.revision})}>Add</button>
          <button className="mini-button" onClick={() => previewSource({sampleId:s.id,revision:s.revision})}>Prepare</button>
        </div>)}</div>
      </section>
      <section className="wk-panel">
        <div className="wk-row"><h2>Shared vault</h2><button className="mini-button" onClick={() => void run(refresh)}>Refresh</button></div>
        <p>Publishing copies the audio and its source history into a pack available to every local project.</p>
        {packs.map(p => <div className="wk-row" key={p.id}>
          <span>{p.name} · {p.count} sounds</span>
          <button className="secondary-button" disabled={busy} onClick={() => void run(async () => queued(await workbench('vault_import',{...request(),id:p.id})))}>Import pack</button>
        </div>)}
      </section>
    </div>
  </div>;
}
