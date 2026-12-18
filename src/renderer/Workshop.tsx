import { useEffect, useRef, useState, type ReactNode } from 'react';
import { panels, editorFor, type Target } from '../shared/location';
import { NavigationContext, PageBody, useNavigation, type WorkshopState } from './WorkshopNavigation';
import { usePlayer } from './audition';
import type { Asset, Snapshot } from '../shared/types';
import type { Attribution, RecordingRequest } from '../shared/acquisition';
import { isBusy, type WorkshopJob } from '../shared/workshop';
import { workbench, message, split } from './workbench';
import Recipes from './Recipes';
import Delivery from './Delivery';
import Families from './Families';
import AuditionSets from './AuditionSets';
import Designer from './Designer';
import Process from './Process';
import Samples from './Samples';
import Pools from './Pools';
import Recorder from './Recorder';
import './workshop.css';

export interface WorkshopProps {
  visible:boolean;
  target?:Target;
  onLocation(state:WorkshopState):void;
  snapshot: Snapshot;
  selected?: string;
  select(id: string): void;
  recordingId?: string;
  commandId?: string;
  inspect(id: string): void;
  onBusy(state: boolean): void;
}

export function AttributionFields({ value, change }: { value: Attribution; change(next: Attribution): void }) {
  return <div className="wk-fields">
    <label>Intended use<select value={value.usage} onChange={e => change({ ...value, usage: e.target.value as Attribution['usage'] })}>
      <option value="unknown">Unconfirmed</option><option value="reference">Reference only</option><option value="production">Cleared for production</option>
    </select></label>
    {([['title', 'Source title'], ['creator', 'Creator'], ['url', 'Source page'], ['license', 'License'], ['attribution', 'Credit line'], ['restrictions', 'Restrictions']] as const).map(([key, label]) =>
      <label key={key}>{label}<input value={value[key] ?? ''} onChange={e => change({ ...value, [key]: e.target.value || undefined })} /></label>)}
  </div>;
}

export function SourceDetails({ asset }: { asset: Asset }) {
  const info = asset.acquisition!;
  const [value, change] = useState(info.attribution), [destination, setDestination] = useState('');
  const [status, setStatus] = useState('');
  const revision = info.attributionHistory?.length ?? 0;
  useEffect(() => { change(info.attribution); }, [asset.id, revision]);
  const run = async (save: boolean) => {
    try {
      const common = { id: asset.id, projectId: asset.projectId };
      if (save) await workbench('source_attribution', { ...common, attribution: value, expectedRevision: revision });
      else await workbench('export_source', { ...common, destination });
      setStatus(save ? 'Attribution saved.' : 'Verified source copy saved.');
    } catch (e) { setStatus(message(e)); }
  };
  return <details className="wk-panel source-detail">
    <summary>{info.origin === 'recording' ? 'Recording' : 'Original source'} · {info.attribution.usage}</summary>
    <p>{info.relativePath ?? info.name} · {(info.sourceBytes / 1048576).toFixed(2)} MiB</p>
    {info.downloadUrl && <p>{info.downloadUrl}</p>}
    {info.decoder && <p>Audio stream {info.audioStream} · {info.decoder}</p>}
    {info.recording && <p>{info.recording.device} · {info.sampleRate} Hz · {info.channels} ch · {info.recording.clippedSamples} clipped samples</p>}
    <AttributionFields value={value} change={change} />
    <button className="secondary-button" onClick={() => void run(true)}>Save attribution</button>
    <label>Copy original to<input placeholder="New absolute filename" value={destination} onChange={e => setDestination(e.target.value)} /></label>
    <button className="secondary-button" disabled={!destination} onClick={() => void run(false)}>Export original source</button>
    <p role="status">{status}</p>
    <details><summary>Acquisition record</summary><pre>{JSON.stringify(info, null, 2)}</pre></details>
  </details>;
}

function Import({ projectId, queued }: { projectId: string; queued(job: WorkshopJob): void }) {
  const [paths, setPaths] = useState(''), [kind, setKind] = useState('effect');
  const [collection, setCollection] = useState(''), [tags, setTags] = useState(''), [description, setDescription] = useState('');
  const [downmix, mix] = useState('');
  const [audioStream, stream] = useState(0), [add, compare] = useState(false), [recursive, recurse] = useState(true);
  const [attribution, change] = useState<Attribution>({ usage: 'unknown' });
  const [pending, setPending] = useState(false), [error, setError] = useState('');
  const append = (lines: string[]) => setPaths(p => [p, ...lines].filter(Boolean).join('\n'));
  const submit = async () => {
    setPending(true); setError('');
    try {
      const sources = paths.split('\n').map(s => s.trim()).filter(Boolean).map(source => ({
        ...(source.startsWith('folder:') ? { directory: source.slice(7).trim(), recursive } : /^https?:/i.test(source) ? { url: source } : { path: source }),
        attribution, tags: split(tags), description, audioStream, downmix: downmix || undefined
      }));
      queued(await workbench<WorkshopJob>('ingest_media', { projectId, requestId: crypto.randomUUID(), kind, collection, sources, addToPlayground: add }));
    } catch (e) { setError(message(e)); } finally { setPending(false); }
  };
  return <div className="wk-split">
    <section className="wk-panel">
      <div className="wk-row"><h2>Bring in media</h2>
        <button className="secondary-button" onClick={() => void window.sfx.chooseMedia().then(append).catch(e => setError(message(e)))}>Files</button>
        <button className="secondary-button" onClick={() => void window.sfx.chooseDirectory().then(path => path && append(['folder:' + path])).catch(e => setError(message(e)))}>Folder</button>
      </div>
      <label>Files, folders and direct HTTPS links<textarea rows={6} placeholder={'One source per line\nUse folder: before a directory path'} value={paths} onChange={e => setPaths(e.target.value)} /></label>
      <p>Use audio, MIDI or video files you can download. For a video page, supply the media file. The exact original is kept alongside any decoded audio.</p>
      <div className="wk-fields">
        <label>Library<select value={kind} onChange={e => setKind(e.target.value)}><option value="effect">Effects</option><option value="music">Music</option><option value="voice">Voice</option></select></label>
        <label>Audio stream · first is 0<input type="number" min={0} max={63} value={audioStream} onChange={e => stream(Number(e.target.value))}/></label>
        <label>Channels<select value={downmix} onChange={e => mix(e.target.value)}><option value="">Keep source</option><option value="mono">Mix to mono</option><option value="stereo">Mix to stereo</option></select></label>
        <label>Collection<input value={collection} onChange={e => setCollection(e.target.value)} /></label>
        <label>Tags<input value={tags} placeholder="leaves, wind, dry" onChange={e => setTags(e.target.value)} /></label>
      </div>
      <label>Description<textarea rows={2} value={description} onChange={e => setDescription(e.target.value)} /></label>
      <div className="wk-row">
        <label><input type="checkbox" checked={recursive} onChange={e => recurse(e.target.checked)} /> Include subfolders</label>
        <label><input type="checkbox" checked={add} onChange={e => compare(e.target.checked)} /> Add to Playground</label>
      </div>
      <button className="primary-button" onClick={() => void submit()} disabled={pending || !paths.trim()}>Import media</button>
      {error && <p role="alert">{error}</p>}
    </section>
    <section className="wk-panel"><h2>Source and usage</h2>
      <p>These details apply to each file in this batch. You can revise them later in the inspector.</p>
      <AttributionFields value={attribution} change={change} />
    </section>
  </div>;
}

export function Jobs({ projectId, jobs, inspect, open, children }: { open(target:Target):void; projectId: string; jobs: WorkshopJob[]; inspect(id: string): void; children?: ReactNode }) {
  const [error, setError] = useState('');
  return <section className="wk-stack">
    {children}
    {!jobs.length && <section className="wk-panel"><h2>No local jobs yet</h2><p>Import a recording or video to see progress here.</p></section>}
    {error && <p role="alert">{error}</p>}
    {jobs.map(job => <div key={job.id} className="wk-panel">
      <div className="wk-row"><h3>{job.label}</h3><span className="wk-tag">{job.status}</span>
        <span>{new Date(job.createdAt).toLocaleString()}</span>
        {isBusy(job) && <><progress max={1} value={job.progress} /><button className="secondary-button" onClick={() => void workbench('workshop_cancel', { projectId, jobId: job.id }).catch(e => setError(message(e)))}>Cancel</button></>}
      </div>
      {job.operation==='delivery_export' && job.result && <p>{Number(job.result.clips)} clips · {Number(job.result.files)} files · {Number(job.result.reused)} reused · {(Number(job.result.bytes)/1048576).toFixed(2)} MiB</p>}
      {job.operation==='recipe_export' && job.result && <p>{Number(job.result.documents)} revisions · {Number(job.result.files)} files · {(Number(job.result.bytes)/1048576).toFixed(2)} MiB</p>}
      {job.operation==='recipe_import' && job.result && Array.isArray(job.result.documents) && <p>{job.result.documents.length} editable revisions · {job.assetIds.length} included sounds</p>}
      {job.operation==='recipe_import' && !!job.result?.roots && <div className="wk-row">
        {(job.result.roots as {documents:(NonNullable<Target['document']> & {name:string})[]}).documents.map(({id,kind,revision,name})=>
          <button key={id} className="mini-button" onClick={()=>open({page:editorFor[kind],document:{id,kind,revision},requestId:crypto.randomUUID()})}>Open {kind} · {name}</button>)}
      </div>}
      {job.error && <p role="alert">{job.error}</p>}
      {job.notes.map((note,i) => <p key={i}>{note}</p>)}
      <div className="wk-row">{job.assetIds.map((id,i) => <button className="mini-button" key={id} onClick={() => inspect(id)}>Inspect {i + 1}</button>)}</div>
      <details><summary>Job record</summary><pre>{JSON.stringify(job, null, 2)}</pre></details>
    </div>)}
  </section>;
}

export default function Workshop(props: WorkshopProps) {
  const { snapshot, recordingId, commandId, onBusy, inspect } = props;
  const projectId = snapshot.activeProjectId;
  const {visible,target,onLocation}=props;
  const {page,navigate:setPage,context,banner,open}=useNavigation(projectId,'Record',target,onLocation);
  const [busy, lock] = useState(false);
  const player=usePlayer();
  const area=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(!visible) return;
    player.stop();
    if(area.current) area.current.scrollTop=0;
  },[page,visible,player,target?.requestId]);
  const [jobs, setJobs] = useState<WorkshopJob[]>([]), [requests, setRequests] = useState<RecordingRequest[]>([]);
  const [error, setError] = useState(''), [selected, select] = useState(recordingId);
  const serial = useRef(0);
  useEffect(() => {
    if (recordingId) { setPage('Record'); select(recordingId); }
  }, [recordingId, commandId]);
  useEffect(() => {
    if(!visible) return;
    const refresh = () => {
      const token = ++serial.current;
      Promise.all([workbench<WorkshopJob[]>('workshop_jobs', { projectId, limit: 40 }), workbench<RecordingRequest[]>('recording_list', { projectId, status: 'all' })]).then(([next, briefs]) => {
        if (token === serial.current) { setJobs(next); setRequests(briefs); }
      }).catch(e => setError(message(e)));
    };
    refresh();
    const unsub = window.sfx.onChanged(refresh);
    return () => { ++serial.current; unsub(); };
  }, [projectId,visible]);
  const queued = (job: WorkshopJob) => { setJobs(prior => [job, ...prior.filter(item => item.id !== job.id)]); setPage('Jobs'); };
  const panel = { projectId, assets:snapshot.assets, selected:props.selected, select:props.select, queued, inspect };
  const running = jobs.filter(isBusy).length;
  return <NavigationContext.Provider value={context}><section ref={area} hidden={!visible} className="workshop" aria-label="Sound workshop">
    <div className="wk-heading">
      <h1>Workshop</h1>
      <div className="wk-tabs">{panels.map(tab => <button key={tab} aria-pressed={page === tab} disabled={busy && page !== tab} onClick={() => setPage(tab)}>{tab}{tab === 'Jobs' && running > 0 ? ' · ' + running : ''}</button>)}</div>
    </div>
    {error && <p role="alert">{error}</p>}
    {banner}
    {visible && page === 'Record' && <Recorder projectId={projectId} requests={requests} selected={selected} select={select} assets={snapshot.assets} onBusy={state => { lock(state); onBusy(state); }} inspect={inspect} />}
    <PageBody active={visible && page==='Import'}><Import projectId={projectId} queued={queued}/></PageBody>
    <PageBody active={visible && page==='Samples'}><Samples {...panel}/></PageBody>
    <PageBody active={visible && page==='Pools'}><Pools {...panel}/></PageBody>
    <PageBody active={visible && page==='Process'}><Process {...panel} active={visible && page==='Process'}/></PageBody>
    <PageBody active={visible && page==='Design'}><Designer {...panel} active={visible && page==='Design'}/></PageBody>
    <PageBody active={visible && page==='Families'}><Families {...panel} active={visible && page==='Families'}/></PageBody>
    <PageBody active={visible && page==='Audition'}><AuditionSets {...panel} jobs={jobs} active={visible && page==='Audition'}/></PageBody>
    <PageBody active={visible && page==='Delivery'}><Delivery {...panel} jobs={jobs} reviews={snapshot.reviews} active={visible && page==='Delivery'}/></PageBody>
    <PageBody active={visible && page==='Recipes'}><Recipes {...panel} jobs={jobs} active={visible && page==='Recipes'}/></PageBody>
    {page === 'Jobs' && <Jobs projectId={projectId} jobs={jobs} inspect={inspect} open={open}/>}
  </section></NavigationContext.Provider>;
}
