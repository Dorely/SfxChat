import { useEffect, useRef, useState } from 'react';
import type { Asset } from '../shared/types';
import type { FinishInput, RecordingRequest } from '../shared/acquisition';
import { Microphone, dB, emptyMeter, type InputSettings, type Phase } from './capture';
import { usePlayback, usePlayer } from './audition';
import AudioCard, { playbackTime } from './AudioCard';
import { message, split, workbench } from './workbench';

interface Props {
  projectId: string;
  requests: RecordingRequest[];
  selected?: string;
  select(id: string): void;
  assets: Asset[];
  onBusy(state: boolean): void;
  inspect(id: string): void;
}
const previewKey = 'take-preview';
const initialSettings: InputSettings = { channels: 1, device: '', raw: true, rate: 0, preRoll: 0.5, limit: 0, threshold: null };

export default function Recorder({ projectId, requests, selected, select, assets, onBusy, inspect }: Props) {
  const [title, setTitle] = useState(''), [instructions, describe] = useState(''), [takes, setTakes] = useState(1);
  const [seconds, setSeconds] = useState(''), [variations, setVariations] = useState(''), [purpose, setPurpose] = useState('');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]), [config, setConfig] = useState<InputSettings>(initialSettings);
  const [phase, setPhase] = useState<Phase>('off'), [meter, setMeter] = useState(emptyMeter), [error, setError] = useState('');
  const [room, setRoom] = useState(false), [notes, setNotes] = useState(''), [name, setName] = useState('');
  const [markers, mark] = useState<FinishInput['markers']>([]), [marker, setMarker] = useState(''), [saving, setSaving] = useState(false);
  const [previewStart, seek] = useState(0), [finalNotes, setFinalNotes] = useState('');
  const mic = useRef<Microphone | null>(null), url = useRef(''), previewId = useRef(0);
  const player = usePlayer(), playback = usePlayback(player, previewKey);
  const active = requests.find(r => r.id === selected) ?? requests.find(r => r.status === 'pending');
  const busy = phase !== 'off', duration = meter.frames / meter.rate;
  const readDevices = () => void navigator.mediaDevices?.enumerateDevices().then(all => setDevices(all.filter(d => d.kind === 'audioinput'))).catch(() => {});
  const clearPreview = () => {
    previewId.current++;
    if (player.isCurrent(previewKey)) player.stop();
    if (url.current) { player.forget(url.current); URL.revokeObjectURL(url.current); url.current = ''; }
  };
  const reset = () => {
    clearPreview(); mic.current = null; setPhase('off'); onBusy(false); setMeter(emptyMeter); seek(0); mark([]);
  };
  const discard = async () => {
    const current = mic.current;
    if (!current) return;
    try { await current.discard(); } catch (e) { setError(message(e)); }
    finally { reset(); }
  };
  useEffect(() => {
    readDevices();
    const disconnected = () => void discard();
    const guard = (event: BeforeUnloadEvent) => { if (mic.current && mic.current.phase !== 'off') { event.preventDefault(); event.returnValue = true; } };
    window.addEventListener('beforeunload', guard);
    window.addEventListener('sfx-host-disconnected', disconnected);
    return () => {
      window.removeEventListener('beforeunload', guard); window.removeEventListener('sfx-host-disconnected', disconnected);
      clearPreview(); void mic.current?.discard().catch(() => {});
    };
  }, []);
  useEffect(() => { setFinalNotes(''); setNotes(''); setRoom(false); setError(''); }, [active?.id]);
  const create = async () => {
    setError(''); setSaving(true);
    try {
      const created = await workbench<RecordingRequest>('recording_request', {
        requestId: crypto.randomUUID(), projectId, title: title.trim() || 'Field recording ' + new Date().toLocaleString(),
        instructions, purpose, variations: split(variations), takes, seconds: seconds ? Number(seconds) : undefined, open: false
      });
      select(created.id); setTitle(''); describe(''); setPurpose(''); setVariations(''); setSeconds(''); setTakes(1);
    } catch (e) { setError(message(e)); } finally { setSaving(false); }
  };
  const finish = async (status: 'completed' | 'cancelled') => {
    if (!active) return;
    setSaving(true); setError('');
    try { await workbench('recording_finish', { projectId, recordingId: active.id, expectedRevision: active.revision, notes: finalNotes, status }); }
    catch (e) { setError(message(e)); } finally { setSaving(false); }
  };
  const arm = async () => {
    if (!active || busy) return;
    if (config.limit < 0 || config.limit > 7200 || config.preRoll < 0 || config.preRoll > 3) { setError('Pre-roll must be 0–3 seconds. Maximum duration is 7200 seconds.'); return; }
    setError(''); player.stop();
    const current = mic.current = new Microphone(config, next => { setPhase(next); onBusy(next !== 'off'); }, setMeter, setError);
    setName((active.title.slice(0, 205) + (room ? ' · room tone ' : ' · take ') + (active.assetIds.length + 1)));
    await current.arm(active);
    if (mic.current === current) readDevices();
  };
  const keep = async () => {
    if (saving || !mic.current?.id) return;
    setSaving(true); setError(''); clearPreview();
    try {
      await window.sfx.keepTake({ id: mic.current.id, name, notes, markers, roomTone: room });
      reset(); setNotes(''); setRoom(false);
    } catch (e) { setError(message(e)); } finally { setSaving(false); }
  };
  const preview = async () => {
    if (!mic.current?.id) return;
    clearPreview();
    const token = previewId.current;
    try {
      const bytes = await window.sfx.previewTake(mic.current.id, previewStart);
      if (token !== previewId.current) return;
      url.current = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'audio/wav' }));
      await player.play({ url: url.current, key: previewKey, loop: false, gainDb: 0 });
    } catch (e) { setError(message(e)); }
  };
  const update = (values: Partial<InputSettings>) => setConfig({ ...config, ...values });
  const format = mic.current?.format;
  return <div className="wk-split">
    <section className="wk-stack">
      <div className="wk-panel">
        <div className="wk-row"><h2>Field recorder</h2><span className={'wk-tag wk-' + phase}>{phase === 'off' ? 'Mic off' : phase}</span></div>
        {!!requests.length && <label>Recording brief<select disabled={busy} value={active?.id ?? ''} onChange={e => select(e.target.value)}>
          {!active && <option value="">Choose an earlier brief</option>}
          {requests.map(r => <option key={r.id} value={r.id}>{r.title} · {r.status} · {r.assetIds.length} saved</option>)}
        </select></label>}
        {active ? <>
          <p className="wk-brief">{active.purpose && <strong>{active.purpose} · </strong>}{active.instructions || 'Free recording'}</p>
          <div className="wk-row"><span>{active.takes} requested{active.seconds ? ' · ' + active.seconds + ' s each' : ''}</span>
            {active.variations.map((v,i) => <span className="wk-tag" key={i}>{v}</span>)}
          </div>
          {active.status !== 'pending' && <p>{active.status} · {active.notes}</p>}
        </> : <p>Create a brief for a free recording or open one prepared by an external agent. Only you can enable the input.</p>}
        {active?.status === 'pending' && <>
          {!busy && <>
            <label>Microphone<select value={config.device} onChange={e => update({ device: e.target.value })}>
              <option value="">System default</option>{devices.filter(d => !!d.deviceId).map((d,i) => <option value={d.deviceId} key={d.deviceId}>{d.label || 'Input ' + (i+1)}</option>)}
            </select></label>
            <div className="wk-fields">
              <label>Channels<select value={config.channels} onChange={e => update({ channels: Number(e.target.value) as 1 | 2 })}><option value={1}>Mono</option><option value={2}>Stereo when available</option></select></label>
              <label>Recording rate<select value={config.rate} onChange={e => update({ rate: Number(e.target.value) })}><option value={0}>Device default</option>{[44100,48000,96000].map(rate => <option key={rate} value={rate}>{rate} Hz</option>)}</select></label>
              <label>Pre-roll · seconds<input type="number" min={0} max={3} step={0.1} value={config.preRoll} onChange={e => update({ preRoll: Number(e.target.value) })}/></label>
              <label>Stop after · 0 for manual<input type="number" min={0} max={7200} step={0.1} value={config.limit} onChange={e => update({ limit: Number(e.target.value) })}/></label>
              <label>Start trigger<select value={config.threshold ?? ''} onChange={e => update({ threshold: e.target.value ? Number(e.target.value) : null })}><option value="">Record button</option>{[-60,-48,-36,-30,-24,-18,-12].map(db => <option key={db} value={db}>{db} dBFS</option>)}</select></label>
              <label><input type="checkbox" checked={config.raw} onChange={e => update({ raw: e.target.checked })}/> Request raw input</label>
            </div>
          </>}
          <div className="wk-meter">
            <div className="wk-row"><strong>{playbackTime(duration)}</strong><span>{dB(meter.peak).toFixed(1)} dBFS peak</span><span>{dB(meter.rms).toFixed(1)} RMS</span>{meter.clips > 0 && <b>{meter.clips} clips</b>}</div>
            <div className="wk-trace" aria-label="Recent input peaks">{meter.history.map((peak,i) => <i key={i} style={{height: Math.max(2, (dB(peak) + 66) / 66 * 100) + '%', background: peak >= 1 ? 'var(--danger)' : undefined}} />)}</div>
            <small>{busy && format ? format.device + ' · ' + format.channels + ' ch · ' + format.sampleRate + ' Hz' : 'Float32 WAV · No live monitoring'}</small>
          </div>
          <div className="wk-row">
            {phase === 'off' && <button className="primary-button" onClick={() => void arm()}>{config.threshold === null ? 'Enable microphone' : 'Arm threshold recording'}</button>}
            {phase === 'armed' && <button className="primary-button" onClick={() => mic.current?.start()}>Record now</button>}
            {['recording','paused'].includes(phase) && <>
              <button className="primary-button" onClick={() => void mic.current?.stop()}>Stop recording</button>
              <button className="secondary-button" onClick={() => mic.current?.pause()}>{phase === 'paused' ? 'Resume' : 'Pause'}</button>
            </>}
            {busy && phase !== 'stopping' && <button className="secondary-button" disabled={saving} onClick={() => void discard()}>{['opening','armed'].includes(phase) ? 'Cancel input' : 'Discard take'}</button>}
          </div>
          {phase === 'recording' && <div className="wk-row">
            <input aria-label="Marker name" placeholder="Marker name" value={marker} onChange={e => setMarker(e.target.value)} />
            <button className="secondary-button" disabled={markers.length >= 1024} onClick={() => { mark([...markers, { frame: meter.frames, name: marker || 'Mark ' + (markers.length + 1) }]); setMarker(''); }}>Drop marker · {markers.length}</button>
          </div>}
          {phase === 'review' && meter.frames > 0 && <>
            <label>Preview from {previewStart.toFixed(1)} s<input type="range" min={0} max={Math.max(0,duration - 0.1)} step={0.1} value={previewStart} onChange={e => seek(Number(e.target.value))}/></label>
            <button className="secondary-button" onClick={() => playback ? clearPreview() : void preview()}>{playback ? 'Stop preview' : 'Preview up to 15 s'}</button>
            <label>Take name<input value={name} maxLength={240} onChange={e => setName(e.target.value)} /></label>
            <label>Take notes<textarea value={notes} maxLength={4000} onChange={e => setNotes(e.target.value)} /></label>
            <div className="wk-row"><button className="primary-button" disabled={saving || !name.trim()} onClick={() => void keep()}>Keep take</button>
              <label><input type="checkbox" checked={room} onChange={e => setRoom(e.target.checked)} /> Room tone</label><span>{markers.length} markers</span>
            </div>
          </>}
        </>}
        {error && <p role="alert">{error}</p>}
      </div>
      {!busy && <div className="wk-panel">
        <h3>New recording brief</h3>
        <label>Title<input placeholder="Free recording" value={title} onChange={e => setTitle(e.target.value)} /></label>
        <details open={!active}><summary>Instructions and takes</summary>
          <label>What to record<textarea rows={2} value={instructions} onChange={e => describe(e.target.value)} /></label>
          <div className="wk-fields"><label>Requested takes<input type="number" min={1} max={100} value={takes} onChange={e => setTakes(Number(e.target.value))}/></label>
            <label>Target seconds<input type="number" min={0.1} max={7200} step={0.1} value={seconds} onChange={e => setSeconds(e.target.value)} /></label>
            <label>Purpose<input value={purpose} onChange={e => setPurpose(e.target.value)} /></label>
            <label>Variations<input placeholder="slow, fast, close" value={variations} onChange={e => setVariations(e.target.value)} /></label>
          </div>
        </details>
        <button className="secondary-button" disabled={saving} onClick={() => void create()}>Create recording brief</button>
      </div>}
    </section>
    <section className="wk-stack">
      <div className="wk-panel"><h2>Saved takes · {active?.assetIds.length ?? 0}</h2>
        <p>Each kept take goes straight to Effects and becomes available to the agent. Finish the brief to signal that the set is ready.</p>
        {active?.status === 'pending' && !busy && <>
          <label>Notes for the agent<textarea rows={2} value={finalNotes} onChange={e => setFinalNotes(e.target.value)}/></label>
          <div className="wk-row">
            <button className="primary-button" disabled={saving} onClick={() => void finish('completed')}>Finish brief</button>
            <button className="secondary-button" disabled={saving} onClick={() => void finish('cancelled')}>Cancel brief</button>
          </div>
        </>}
      </div>
      {!busy && active?.assetIds.slice().reverse().map(id => {
        const asset = assets.find(a => a.id === id);
        return asset && <AudioCard key={id} asset={asset} selected={false} onSelect={() => inspect(id)} />;
      })}
    </section>
  </div>;
}
