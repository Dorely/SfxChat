import { useEffect, useRef, useState } from 'react';
import type { DocKind, DocumentHeading, DocumentRecord } from '../shared/documents';
import type { AudioPreview } from '../shared/discovery';
import type { Asset } from '../shared/types';
import type { WorkshopJob } from '../shared/workshop';
import { workbench, message } from './workbench';
import { usePanelActive } from './WorkshopNavigation';
import { usePlayback, usePlayer } from './audition';

export interface PanelProps {
  projectId: string;
  assets: Asset[];
  selected?: string;
  select(id: string): void;
  queued(job: WorkshopJob): void;
  inspect(id: string): void;
}

export function useAction() {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const run = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setError(''); setNotice(''); setBusy(true);
    try { await action(); } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };
  const status = error ? <p role="alert">{error}</p> : busy || notice ? <p role="status">{busy ? 'Working…' : notice}</p> : null;
  return { busy, run, status, setNotice };
}
export function useDocuments(projectId: string, kind?: DocKind, archived = false, query = '') {
  const active=usePanelActive();
  const [list, setList] = useState<DocumentHeading[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if(!active) return;
    let version = 0;
    const refresh = async () => {
      const current = ++version;
      try {
        const items: DocumentHeading[] = [];
        while (current === version) {
          const page = await workbench<{total:number;items:DocumentHeading[]}>('workshop_list',{projectId,kind,archived,query,offset:items.length,limit:512});
          if (current !== version) return;
          items.push(...page.items);
          if (!page.items.length || items.length >= page.total) break;
        }
        setList(items); setError('');
      } catch (e) { if (current === version) setError(message(e)); }
    };
    void refresh();
    const unsub = window.sfx.onChanged(() => void refresh());
    return () => { ++version; unsub(); };
  }, [projectId, kind, archived, query, active]);
  return {list,error};
}
export function SourceChoice({ assets, value, change, label = 'Source', empty, includeMidi = false }: {
  assets: Asset[]; value: string; change(value:string):void; label?: string; empty?: string; includeMidi?: boolean;
}) {
  return <label>{label}<select value={value} onChange={e => change(e.target.value)}>
    {empty && <option value="">{empty}</option>}
    {assets.filter(a => includeMidi || a.format !== 'mid').map(a => <option key={a.id} value={a.id}>{a.name} · {a.duration?.toFixed(2) ?? '?'} s · {a.id.slice(0,8)}</option>)}
  </select></label>;
}

export function NumberField({label,value,change,min,max,step='any',placeholder}:{
  label:string;value?:number;change(value:number):void;min?:number;max?:number;step?:number|'any';placeholder?:string
}) {
  const [draft, update] = useState(String(value ?? ''));
  useEffect(() => { update(String(value ?? '')); },[value]);
  return <label>{label}<input type="number" value={draft} placeholder={placeholder} min={min} max={max} step={step}
    onChange={e => { const text = e.target.value; update(text); if (text !== '' && Number.isFinite(Number(text))) change(Number(text)); }}
    onBlur={() => update(String(value ?? ''))}/></label>;
}
export function Choice<T extends string>({label,value,options,change}:{label:string;value:T;options:readonly T[];change(value:T):void}) {
  return <label>{label}<select value={value} onChange={e => change(e.target.value as T)}>{options.map(o => <option key={o} value={o}>{o}</option>)}</select></label>;
}
export function History<T>({ record, refresh }: { record:DocumentRecord<T>; refresh(record:DocumentRecord<T>):void }) {
  const [history, setHistory] = useState<DocumentHeading[]>([]), {run,status,busy} = useAction();
  const {projectId,id,revision:expectedRevision} = record;
  useEffect(()=>setHistory([]),[id,expectedRevision]);
  const restore = (revision?: number) => void run(async () => {
    const latest = revision ? await workbench<DocumentRecord<T>>('workshop_restore',{projectId,id,expectedRevision,revision})
      : await workbench<DocumentRecord<T>>('workshop_archive',{projectId,id,expectedRevision,archived:!record.archived});
    refresh(latest); setHistory([]);
  });
  return <details>
    <summary>Revision {expectedRevision} · {record.origin}{record.archived ? ' · archived' : ''}</summary>
    <div className="wk-row">
      <button className="secondary-button" disabled={busy} onClick={() => void run(async () => setHistory(await workbench('workshop_history',{projectId,id})))}>History</button>
      <button className="secondary-button" disabled={busy} onClick={() => restore()}>{record.archived ? 'Unarchive' : 'Archive'}</button>
    </div>
    {history.map(item => <div key={item.revision} className="wk-row">
      <span>v{item.revision} · {item.name} · {item.origin} · {new Date(item.updatedAt).toLocaleString()}</span>
      {item.revision !== expectedRevision && <button disabled={busy} className="mini-button" onClick={() => restore(item.revision)}>Restore</button>}
    </div>)}
    {status}
  </details>;
}

export function Listen({ preview, title = 'Preview', jump }: {preview: AudioPreview; title?:string; jump?: number}) {
  const player = usePlayer(), key = useRef('listen-' + crypto.randomUUID()).current, playback = usePlayback(player,key);
  const [url, setUrl] = useState(''), [error, setError] = useState('');
  useEffect(() => {
    const bytes = Uint8Array.from(atob(preview.media.data), c => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
    setUrl(url); setError('');
    return () => { if (player.isCurrent(key)) player.stop(); player.forget(url); URL.revokeObjectURL(url); };
  }, [preview, player, key]);
  useEffect(() => { if (jump !== undefined && player.isCurrent(key)) player.seek(key,jump); },[jump,key,player]);
  return <div className="wk-row">
    <button className="secondary-button" disabled={!url} onClick={() => {
      if (playback) player.stop();
      else void player.play({key,url,gainDb:0,loop:false},jump ?? 0).catch(e => setError(message(e)));
    }}>{playback ? 'Stop' : 'Play ' + title}</button>
    <span>{(playback?.position ?? jump ?? 0).toFixed(2)} / {preview.duration.toFixed(2)} s</span>
    {error && <span role="alert">{error}</span>}
  </div>;
}
