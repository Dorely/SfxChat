import { RecipeDetails } from './Recipes'
import Workshop, { SourceDetails } from './Workshop'
import { ListeningActions } from './ListeningActions'
import VoiceControls, { VoiceGenerator } from './VoiceControls'
import { SharedProviderKeys, VoiceSettings } from './ProviderSettings'
import ReviewPanel, { ReviewLauncher } from './ReviewPanel'
import { workbench } from './workbench'
import AudioCard from './AudioCard'
import AgentSettings from './AgentSettings'
import { AuditionPlayer, PlayerContext } from './audition'
import type { UiCommand } from '../shared/workbench'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import type { Asset, AssetKind, AssetPatch, AudioModelCatalog, AudioModelKind, GenerationInput, Job, AudioGenerationInput, VoiceGenerationInput, MusicGenerationInput, MusicProviderKind, Project, Review, Snapshot } from '../shared/types'
import type { TrimInput } from '../shared/types'
import { defaultMusicModel, MUSIC_DURATION_MAX_MS, MUSIC_DURATION_MIN_MS, MUSIC_MODELS, MUSIC_PROVIDER_PRESETS } from '../shared/music-models'
import { LATEST_MODEL, REVIEWED_AUDIO_MODELS } from '../shared/elevenlabs-models'
import MidiStudio from './MidiStudio'
import ArrangementStudio from './ArrangementStudio'
import TrimEditor from './TrimEditor'
import Icon from './Icon'
import { THEMES, applyTheme, storedTheme, type ThemeId } from './theme'

type Tab = AssetKind | 'playground' | 'arrangement' | 'workshop'

const emptySnapshot: Snapshot = {
  projects: [], activeProjectId: '', conversations: [], assets: [], jobs: [], playground: {},
  settings: { elevenLabsReady: false, geminiReady: false, providerKeys: [], voiceProviders: [], activeVoiceId: 'elevenlabs', secureStorageAvailable: false, error: null, musicProviders: [], activeMusicId: null },
  reviews: [],
}

const LIBRARY_COPY: Record<AssetKind, { eyebrow: string; title: string; placeholder: string; emptyTitle: string; emptyBody: string; importLabel: string; noun: [string, string] }> = {
  effect: { eyebrow: 'Your sound library', title: 'Effects Library', placeholder: 'Search sounds, tags, prompts…', emptyTitle: 'Your effects library is ready', emptyBody: 'Generate a sound in the Playground or import local audio or video to get started.', importLabel: 'Import a sound', noun: ['sound', 'sounds'] },
  voice: { eyebrow: 'Your voice library', title: 'Voice Library', placeholder: 'Search voices, scripts, tags…', emptyTitle: 'Your voice library is ready', emptyBody: 'Generate speech in the Playground or import local audio or video.', importLabel: 'Import a voice clip', noun: ['clip', 'clips'] },
  music: { eyebrow: 'Your music library', title: 'Music Library', placeholder: 'Search music, prompts, lyrics…', emptyTitle: 'Your music library is ready', emptyBody: 'Generate a track in the Playground or import local audio or video to get started.', importLabel: 'Import a track', noun: ['track', 'tracks'] },
  midi: { eyebrow: 'Your MIDI library', title: 'MIDI Library', placeholder: 'Search MIDI clips, prompts, tags…', emptyTitle: 'Your MIDI library is ready', emptyBody: 'Compose a clip with an external agent or import an existing MIDI file to get started.', importLabel: 'Import a MIDI file', noun: ['clip', 'clips'] },
}

function kindLabel(kind: AssetKind) { return kind === 'midi' ? 'MIDI clip' : kind === 'voice' ? 'Voice' : kind === 'music' ? 'Music' : 'Sound effect' }
function musicSecondsLabel(ms: number) { const seconds = ms / 1000; return seconds >= 60 ? `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}` : `${seconds}s` }

const api = () => window.sfx

/** ElevenLabs sound or music models from live discovery; null until the first answer. */
function useAudioModels(kind: AudioModelKind, enabled = true) {
  const [catalog, setCatalog] = useState<AudioModelCatalog | null>(null)
  useEffect(() => {
    if (!enabled) return
    let live = true
    api().listAudioModels({ kind }).then(result => { if (live) setCatalog(result) }, () => undefined)
    return () => { live = false }
  }, [kind, enabled])
  return catalog
}
const audioModelLabel = (catalog: AudioModelCatalog, id: string | null) => id === null ? 'no eligible model' : catalog.models.find(entry => entry.id === id)?.label ?? id
const pinnedModelLabel = (model: string, resolved: string | null) => model === LATEST_MODEL ? `Latest (${resolved ?? 'no eligible model'})` : `${model} · pinned`

function shortDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Unknown date'
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
}

function StatusPill({ status }: { status: Job['status'] }) {
  return <span className={`status-pill status-${status}`}><span className="status-dot" />{status}</span>
}

function TitleInput({ value, className, ariaLabel, onCommit, onCancel }: { value: string; className: string; ariaLabel: string; onCommit: (value: string) => void; onCancel: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => { inputRef.current?.focus(); inputRef.current?.select() }, [])
  const commit = (next: string) => { const trimmed = next.trim(); if (trimmed && trimmed !== value) onCommit(trimmed); else onCancel() }
  return <input ref={inputRef} className={className} defaultValue={value} aria-label={ariaLabel} maxLength={70}
    onKeyDown={event => { if (event.key === 'Enter') commit(event.currentTarget.value); if (event.key === 'Escape') onCancel() }}
    onBlur={event => commit(event.currentTarget.value)} onClick={event => event.stopPropagation()} />
}

function ProjectDialog({ mode, project, onClose, onCreate, onRename }: { mode: 'create' | 'rename'; project: Project | null; onClose: () => void; onCreate: (name: string) => void; onRename: (id: string, name: string) => void }) {
  const [name, setName] = useState(mode === 'rename' ? project?.name ?? '' : '')
  const submit = () => { const trimmed = name.trim(); if (!trimmed) return; if (mode === 'create') onCreate(trimmed); else if (project) onRename(project.id, trimmed) }
  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className="settings-dialog project-dialog" role="dialog" aria-modal="true" aria-label={mode === 'create' ? 'New project' : 'Rename project'}>
      <div className="drawer-header"><div><p className="eyebrow">Project</p><h2>{mode === 'create' ? 'New project' : 'Rename project'}</h2></div><button className="icon-button" onClick={onClose} aria-label="Close project dialog"><Icon name="close" /></button></div>
      <div className="project-dialog-body">
        <label>Project name<input autoFocus value={name} onChange={event => setName(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') submit() }} maxLength={60} placeholder="Client work" aria-label="Project name" /></label>
        <div className="model-row"><button className="primary-button" onClick={submit} disabled={!name.trim()}>{mode === 'create' ? 'Create project' : 'Save name'}</button><button className="secondary-button" onClick={onClose}>Cancel</button></div>
      </div>
    </section>
  </div>
}

function ProjectSwitcher({ snapshot, onSwitch, onCreate, onRename, onDelete }: { snapshot: Snapshot; onSwitch: (id: string) => void; onCreate: () => void; onRename: () => void; onDelete: () => void }) {
  return <span className="project-switcher">
    <select aria-label="Project" value={snapshot.activeProjectId} onChange={event => onSwitch(event.target.value)}>
      {snapshot.projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
    </select>
    <button className="labeled-button" onClick={onCreate} aria-label="New project" title="New project"><Icon name="plus" /> New</button>
    <button className="icon-button" onClick={onRename} aria-label="Rename project" title="Rename project"><Icon name="edit" /></button>
    <button className="icon-button" onClick={onDelete} aria-label="Delete project" title="Delete project"><Icon name="trash" /></button>
  </span>
}

function SessionSwitcher({ snapshot, selectedId, onSelect, onNew, onRename, onDelete }: { snapshot: Snapshot; selectedId: string | null; onSelect: (id: string) => void; onNew: () => void; onRename: (id: string, title: string) => void; onDelete: () => void }) {
  const [renaming, setRenaming] = useState(false)
  const current = snapshot.conversations.find(conversation => conversation.id === selectedId) ?? null
  return <span className="project-switcher session-switcher">
    {renaming && current ? <TitleInput value={current.title} className="breadcrumb-title breadcrumb-title-edit" ariaLabel="Session title" onCommit={title => { setRenaming(false); onRename(current.id, title) }} onCancel={() => setRenaming(false)} />
      : <select aria-label="Session" value={current?.id ?? ''} onChange={event => onSelect(event.target.value)} disabled={!snapshot.conversations.length}>
        {!current && <option value="">No session</option>}
        {snapshot.conversations.map(conversation => <option key={conversation.id} value={conversation.id}>{conversation.title || 'Untitled session'}</option>)}
      </select>}
    <button className="labeled-button" onClick={onNew} aria-label="New session" title="New session"><Icon name="plus" /> New</button>
    <button className="icon-button" onClick={() => setRenaming(true)} disabled={!current} aria-label="Rename session" title="Rename session"><Icon name="edit" /></button>
    <button className="icon-button" onClick={onDelete} disabled={!current} aria-label="Delete session" title="Delete session"><Icon name="trash" /></button>
  </span>
}

function Library({ projectId, kind, assets, selectedId, query, setQuery, onSelect, onImport, onOpenInspector, onAddToPlayground, inPlayground }: { projectId:string; kind: AssetKind; assets: Asset[]; selectedId: string | null; query: string; setQuery: (value: string) => void; onSelect: (id: string) => void; onImport: () => void; onOpenInspector: () => void; onAddToPlayground: () => void; inPlayground: boolean }) {
  const copy = LIBRARY_COPY[kind]
  const kindAssets = assets.filter(asset => (asset.kind ?? 'effect') === kind)
  const emptyFilters={origin:'',role:'',tag:'',min:'',max:'',parentId:''}
  const [filters,setFilters]=useState(emptyFilters)
  const [expanded,setExpanded]=useState(false)
  const narrowed=Object.values(filters).some(Boolean)
  const searching=!!query.trim() || narrowed
  const [searchAssets, setSearchAssets] = useState<Asset[]>(kindAssets)
  useEffect(() => {
    let cancelled = false
    if (!searching) { setSearchAssets(kindAssets); return () => { cancelled = true } }
    const timer = window.setTimeout(async () => {
      try {
        const found = narrowed ? await workbench<Asset[]>('search_assets',{
          projectId,kind,query:query.trim(),origin:filters.origin || undefined,role:filters.role.trim() || undefined,
          tags:filters.tag.trim()?[filters.tag.trim()]:undefined,parentId:filters.parentId || undefined,
          minSeconds:filters.min?Number(filters.min):undefined,maxSeconds:filters.max?Number(filters.max):undefined
        }) : await api().searchAssets(query.trim()); if (!cancelled && found) setSearchAssets(found.filter(asset => (asset.kind ?? 'effect') === kind)) }
      catch { if (!cancelled) setSearchAssets([]) }
    }, 140)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [assets, query, kind, filters, projectId])
  const [reviewFilter, setReviewFilter] = useState<'all' | Review>('all')
  const filtered = (searching ? searchAssets : kindAssets).filter(asset => (asset.kind ?? 'effect') === kind && (reviewFilter === 'all' || asset.review === reviewFilter))
  return <section className="workspace-panel library-panel"><div className="panel-header"><div><p className="eyebrow">{copy.eyebrow}</p><h1>{copy.title} <span>{kindAssets.length}</span></h1></div><div className="header-actions"><button className="secondary-button" onClick={onImport}><Icon name="import" /> Import audio</button><button className="primary-button" onClick={onOpenInspector} disabled={!selectedId}><Icon name="edit" /> Inspect</button><button className="secondary-button" onClick={onAddToPlayground} disabled={!selectedId || inPlayground}><Icon name="plus" /> Add to playground</button></div></div><div className="library-toolbar"><label className="search-field"><Icon name="search" /><input value={query} onChange={event => setQuery(event.target.value)} placeholder={copy.placeholder} aria-label={`Search ${copy.title.toLowerCase()}`} /></label><span className="toolbar-count">{filtered.length} {filtered.length === 1 ? copy.noun[0] : copy.noun[1]}</span><select className="filter-button" value={reviewFilter} onChange={event => setReviewFilter(event.target.value as 'all' | Review)} aria-label="Filter library by review"><option value="all">All {copy.noun[1]}</option><option value="unreviewed">Unreviewed</option><option value="accepted">Accepted</option><option value="rejected">Rejected</option></select>
      <button className="filter-button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>Filters{narrowed?' •':''}</button>
    </div>
    {expanded && <div className="comparison"><div className="compare-row">
      <label>Notes by<select value={filters.origin} onChange={e=>setFilters({...filters,origin:e.target.value})}>
        <option value="">Anyone</option><option value="agent">Agent</option><option value="user">Listener</option>
      </select></label>
      <label>Parent<select value={filters.parentId} onChange={e=>setFilters({...filters,parentId:e.target.value})}>
        <option value="">Any source</option>{assets.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
      </select></label>
      {(['tag','role','min','max'] as const).map((key,i)=><label key={key}>{['Tag','Role','Min (s)','Max (s)'][i]}
        <input type={i<2?'text':'number'} min="0" step=".1" value={filters[key]} onChange={e=>setFilters({...filters,[key]:e.target.value})}/>
      </label>)}
      <button className="secondary-button" onClick={()=>setFilters(emptyFilters)}>Reset filters</button>
    </div></div>}
    <div className="asset-grid">{filtered.length === 0 ? <div className="empty-state"><div className="empty-icon"><Icon name="waveform" /></div><h2>{kindAssets.length ? `No ${copy.noun[1]} found` : copy.emptyTitle}</h2><p>{kindAssets.length ? 'Try a different search or clear the filter.' : copy.emptyBody}</p>{!kindAssets.length && <button className="secondary-button" onClick={onImport}><Icon name="import" /> {copy.importLabel}</button>}</div> : filtered.map(asset => <AudioCard key={asset.id} asset={asset} selected={asset.id === selectedId} onSelect={() => onSelect(asset.id)} playerKey={`library-${asset.id}`} />)}</div></section>
}

function Playground({ assets, jobs, conversationId, selectedId, playgroundIds, musicProviders, activeMusicId, voiceProviders, activeVoiceId, onGenerateVoice, onSelect, onGenerate, onGenerateMusic, onCancelJob, onRemove, onMove, onOpenInspector, onNewSession, reviewControls, reviewResults, reviewCount }: { onNewSession: () => void; assets: Asset[]; jobs: Job[]; conversationId: string | null; selectedId: string | null; playgroundIds: string[]; musicProviders: Snapshot['settings']['musicProviders']; activeMusicId: string | null; voiceProviders: Snapshot['settings']['voiceProviders']; activeVoiceId: Snapshot['settings']['activeVoiceId']; onGenerateVoice: (input: VoiceGenerationInput) => Promise<boolean>; onSelect: (id: string) => void; onGenerate: (input: GenerationInput) => Promise<boolean>; onGenerateMusic: (input: MusicGenerationInput) => Promise<boolean>; onCancelJob: (id: string) => void; onRemove: (id: string) => void; onMove: (id: string, direction: -1 | 1) => void; onOpenInspector: () => void; reviewControls?: React.ReactNode; reviewResults?: React.ReactNode; reviewCount?: number }) {
  const [mode, setMode] = useState<AssetKind>('effect')
  const [prompt, setPrompt] = useState('')
  const [count, setCount] = useState(1)
  const [duration, setDuration] = useState('auto')
  const [loop, setLoop] = useState(false)
  const [influence, setInfluence] = useState(0.3)
  const [effectModel, setEffectModel] = useState(LATEST_MODEL)
  const effectCatalog = useAudioModels('effect')
  const pinnedEffectModel = effectCatalog?.models.find(entry => entry.id === effectModel)
  const [musicSeconds, setMusicSeconds] = useState('auto')
  const [instrumental, setInstrumental] = useState(false)
  const [musicProviderId, setMusicProviderId] = useState('')
  const sounds = playgroundIds.map(id => assets.find(asset => asset.id === id)).filter((asset): asset is Asset => Boolean(asset))
  const [page, setPage] = useState(0)
  const pageCount = Math.max(1, Math.ceil(sounds.length / 24))
  const currentPage = Math.min(page, pageCount - 1)
  const visibleSounds = sounds.slice(currentPage * 24, (currentPage + 1) * 24)
  const activeJobs = jobs.filter(job => (job.status === 'queued' || job.status === 'running'))
  const terminalJobs = jobs.filter(job => (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled' || job.status === 'uncertain'))
  const activeMusic = musicProviders.find(provider => provider.id === activeMusicId) ?? musicProviders[0] ?? null
  const musicModel = activeMusic ? MUSIC_MODELS[activeMusic.kind].find(entry => entry.id === activeMusic.resolvedModel) ?? null : null
  const generate = async () => { const seconds = duration === 'auto' ? null : Number(duration); if (!prompt.trim() || !conversationId || (seconds !== null && (!Number.isFinite(seconds) || seconds < 0.5 || seconds > 30))) return; if (await onGenerate({ prompt: prompt.trim(), count, duration: seconds, loop, influence, ...(effectModel !== LATEST_MODEL ? { model: effectModel } : {}) })) setPrompt('') }
  const generateMusic = async () => {
    const ms = musicSeconds === 'auto' ? null : Math.round(Number(musicSeconds) * 1000)
    if (!prompt.trim() || !conversationId) return
    if (ms !== null && (!Number.isFinite(ms) || ms < MUSIC_DURATION_MIN_MS || ms > MUSIC_DURATION_MAX_MS)) return
    const input: MusicGenerationInput = { kind: 'music', prompt: prompt.trim(), count, durationMs: ms, instrumental, providerId: musicProviderId || null }
    if (await onGenerateMusic(input)) setPrompt('')
  }
  return <section className="workspace-panel playground-panel"><div className="panel-header"><div><p className="eyebrow">Compare & refine</p><h1>Playground <span>{reviewCount ?? sounds.length}</span></h1></div><div className="header-actions">{reviewControls}<button className="secondary-button" onClick={onOpenInspector} disabled={!selectedId}><Icon name="edit" /> Inspector</button></div></div>{!conversationId ? <div className="empty-state panel-empty"><div className="empty-icon"><Icon name="waveform" /></div><h2>Choose a session first</h2><p>Start a session to create audio for this project.</p><button className="secondary-button" onClick={onNewSession}><Icon name="plus" /> New session</button></div> : <>{reviewResults ?? <><div className="playground-grid">{sounds.length === 0 ? <div className="empty-state playground-empty"><div className="empty-icon"><Icon name="waveform" /></div><h2>A blank canvas for sound</h2><p>Generate a few candidates below, then arrange them here to compare.</p></div> : visibleSounds.map((asset, slot) => { const index = currentPage * 24 + slot; return ( <div className="playground-slot" key={asset.id}><div className="slot-label"><span>Candidate {String(index + 1).padStart(2, '0')} · {kindLabel(asset.kind ?? 'effect')}</span><div><button className="mini-button" onClick={() => onMove(asset.id, -1)} disabled={index === 0} aria-label="Move candidate left"><Icon name="arrow-left" /></button><button className="mini-button" onClick={() => onMove(asset.id, 1)} disabled={index === sounds.length - 1} aria-label="Move candidate right"><Icon name="arrow" /></button><button className="mini-button" onClick={() => onRemove(asset.id)} aria-label="Remove from playground"><Icon name="close" /></button></div></div><AudioCard asset={asset} selected={asset.id === selectedId} onSelect={() => onSelect(asset.id)} playerKey={`playground-${asset.id}`} compact /></div>) })}</div>{pageCount > 1 && <div className="playground-pagination"><button className="secondary-button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous candidates</button><span>Page {currentPage + 1} of {pageCount} · {sounds.length} candidates</span><button className="secondary-button" disabled={currentPage + 1 === pageCount} onClick={() => setPage(currentPage + 1)}>Next candidates</button></div>}</>}<div className="generation-zone"><div className="generation-title"><div><span className="section-kicker"><Icon name="spark" /> Create {mode === 'voice' ? 'voice' : mode === 'music' ? 'music' : 'sound'}</span><h2>{mode === 'voice' ? 'Turn words into a performance' : mode === 'music' ? 'Turn an idea into a track' : 'Turn an idea into candidates'}</h2></div><div className="mode-toggle" role="group" aria-label="Generation kind"><button className={mode === 'effect' ? 'mode-active' : ''} onClick={() => setMode('effect')}>Effect</button><button className={mode === 'music' ? 'mode-active' : ''} onClick={() => setMode('music')}>Music</button><button className={mode === 'voice' ? 'mode-active' : ''} onClick={() => setMode('voice')}>Voice</button></div></div>{mode === 'voice' ? <VoiceGenerator providers={voiceProviders} activeId={activeVoiceId} onGenerate={onGenerateVoice} /> : mode === 'effect' ? <div className="generation-form"><textarea value={prompt} onChange={event => setPrompt(event.target.value)} placeholder="e.g. soft rain on a greenhouse roof, close and detailed…" rows={2} aria-label="Sound generation prompt" /><div className="generation-options"><label>Count <input type="number" min="1" step="1" value={count} onChange={event => setCount(Math.max(1, Number(event.target.value) || 1))} aria-label="Candidate count" /></label><label>Duration <input type="number" min="0.5" max="30" step="0.5" value={duration === 'auto' ? '' : duration} onChange={event => setDuration(event.target.value || 'auto')} placeholder="Auto" aria-label="Duration seconds" /><span className="auto-duration"><button type="button" className={duration === 'auto' ? 'auto-active' : ''} onClick={() => setDuration('auto')}>Auto</button> · 0.5–30s</span></label><label className="check-option"><input type="checkbox" checked={loop} onChange={event => setLoop(event.target.checked)} /> Loop</label><label className="influence-option">Influence <input type="range" min="0" max="1" step="0.05" value={influence} onChange={event => setInfluence(Number(event.target.value))} /><output>{influence.toFixed(2)}</output></label><label>Model <select value={effectModel} onChange={event => setEffectModel(event.target.value)} aria-label="Sound model"><option value={LATEST_MODEL}>Latest{effectCatalog ? ` (${audioModelLabel(effectCatalog, effectCatalog.latestModel)})` : ''}</option>{effectCatalog?.models.map(entry => <option key={entry.id} value={entry.id}>{entry.label}{entry.deprecated ? ' — deprecated' : !entry.available ? ' — refused for this key' : ''}</option>)}</select></label><button className="primary-button generate-button" onClick={() => void generate()} disabled={!prompt.trim()}><Icon name="spark" /> Generate</button></div>{pinnedEffectModel?.deprecated && <p className="field-hint">{pinnedEffectModel.note}</p>}</div> : musicProviders.length === 0 ? <div className="generation-form"><p className="music-hint">Add a music provider in Settings to generate tracks. Music models use the shared provider API keys in Settings.</p></div> : <div className="generation-form"><textarea value={prompt} onChange={event => setPrompt(event.target.value)} placeholder="e.g. 1980s synthwave, 110 BPM in D minor, driving arpeggios, instrumental…" rows={3} aria-label="Music generation prompt" /><div className="generation-options"><label>Count <input type="number" min="1" step="1" value={count} onChange={event => setCount(Math.max(1, Number(event.target.value) || 1))} aria-label="Candidate count" /></label><label>Length <input type="number" min={MUSIC_DURATION_MIN_MS / 1000} max={MUSIC_DURATION_MAX_MS / 1000} step="1" value={musicSeconds === 'auto' ? '' : musicSeconds} onChange={event => setMusicSeconds(event.target.value || 'auto')} placeholder="Auto" aria-label="Music length seconds" /><span className="auto-duration"><button type="button" className={musicSeconds === 'auto' ? 'auto-active' : ''} onClick={() => setMusicSeconds('auto')}>Auto</button> · 3–600s</span></label><label className="check-option"><input type="checkbox" checked={instrumental} onChange={event => setInstrumental(event.target.checked)} /> Instrumental</label><label>Provider <select value={musicProviderId} onChange={event => setMusicProviderId(event.target.value)} aria-label="Music provider"><option value="">Default ({activeMusic?.label ?? 'none'})</option>{musicProviders.map(provider => <option key={provider.id} value={provider.id}>{provider.label}{provider.ready ? '' : ' — no key'}</option>)}</select></label><button className="primary-button generate-button" onClick={() => void generateMusic()} disabled={!prompt.trim()}><Icon name="spark" /> Generate</button></div><p className="music-hint">{activeMusic ? `${activeMusic.label} · ${activeMusic.kind === 'elevenlabs-music' ? pinnedModelLabel(activeMusic.model, activeMusic.resolvedModel) : activeMusic.model}${musicModel?.fixedDurationMs ? ` · fixed ${musicSecondsLabel(musicModel.fixedDurationMs)} clips` : ''}. Length is a whole-file target; write structure and timing into the prompt.` : ''}</p></div>}</div>{activeJobs.length > 0 && <div className="jobs-strip"><div><span className="spinner" /> <strong>Generating {activeJobs.length} {activeJobs.length === 1 ? 'candidate' : 'candidates'}</strong><span className="job-copy">Your results will appear here when ready.</span></div>{activeJobs.map(job => <button key={job.id} className="cancel-job" onClick={() => onCancelJob(job.id)}>Cancel</button>)}</div>}{terminalJobs.length > 0 && <div className="job-history"><span className="field-label">Recent jobs</span>{terminalJobs.slice(-5).reverse().map(job => <div className="job-history-row" key={job.id}><StatusPill status={job.status} /><span className={`kind-chip kind-${job.kind ?? 'effect'}`}>{job.kind === 'voice' ? 'VOICE' : job.kind === 'music' ? 'MUSIC' : 'SFX'}</span><span>{job.input.kind === 'voice' ? job.input.text : job.input.prompt}</span>{job.assetId && <code>{job.assetId.slice(0, 8)}</code>}{job.error && <em>{job.error}</em>}</div>)}</div>}</>}</section>
}

function voiceGenerationSource(asset: Asset | null, assets: Asset[]): Asset | null {
  let current = asset; const visited = new Set<string>();
  while (current && !visited.has(current.id)) {
    if (current.request?.kind === 'voice') return current;
    visited.add(current.id); current = assets.find(item => item.id === current?.parentId) ?? null;
  }
  return null;
}

function Inspector({ asset, assets, onClose, onSave, onExport, onRegenerate, onTrim, voiceProviders, activeVoiceId }: { voiceProviders: Snapshot['settings']['voiceProviders']; activeVoiceId: Snapshot['settings']['activeVoiceId']; assets: Asset[]; asset: Asset | null; onClose: () => void; onSave: (patch: AssetPatch) => void; onExport: (format: 'original' | 'wav' | 'ogg', oggQuality: number) => void; onRegenerate: (input: AudioGenerationInput) => void; onTrim: (input: TrimInput) => Promise<Asset | null> }) {
  const voiceSource = asset?.kind === 'voice' ? voiceGenerationSource(asset, assets) : null
  const request = voiceSource?.request ?? asset?.request ?? null
  const musicRequest: MusicGenerationInput | null = request && request.kind === 'music' ? request : null
  const effectRequest: GenerationInput | null = request && (request.kind === undefined || request.kind === 'effect') ? request : null
  const [voiceEdit, setVoiceEdit] = useState<VoiceGenerationInput>(request?.kind === 'voice' ? request : { kind: 'voice', text: asset?.prompt ?? '', providerId: activeVoiceId })
  const [name, setName] = useState(asset?.name || '')
  const [description, setDescription] = useState(asset?.description || '')
  const [tags, setTags] = useState(asset?.tags.join(', ') || '')
  const [collections, setCollections] = useState(asset?.collections.join(', ') || '')
  const [feedback, setFeedback] = useState(asset?.feedback || '')
  const [generationPrompt, setGenerationPrompt] = useState(asset?.prompt || '')
  const [review, setReview] = useState<Review>(asset?.review || 'unreviewed')
  const [trimOpen, setTrimOpen] = useState(false)
  const [exportFormat, setExportFormat] = useState<'original' | 'wav' | 'ogg'>('original')
  const [oggQuality, setOggQuality] = useState(5)
  const seconds = (value: number | null | undefined) => value === null || value === undefined ? '' : String(Math.round(value * 1000) / 1000)
  const [loopStart, setLoopStart] = useState(seconds(asset?.loopPoint?.startSeconds))
  const [loopEnd, setLoopEnd] = useState(seconds(asset?.loopPoint?.endSeconds))
  useEffect(() => { if (asset) { setName(asset.name); setDescription(asset.description); setTags(asset.tags.join(', ')); setCollections(asset.collections.join(', ')); setFeedback(asset.feedback); setGenerationPrompt(asset.prompt); setVoiceEdit(request?.kind === 'voice' ? request : { kind: 'voice', text: asset.prompt, providerId: activeVoiceId }); setReview(asset.review); setTrimOpen(false); setLoopStart(seconds(asset.loopPoint?.startSeconds)); setLoopEnd(seconds(asset.loopPoint?.endSeconds)) } }, [asset?.id, asset?.loopPoint?.startSeconds, asset?.loopPoint?.endSeconds])
  if (!asset) return null
  // Only a changed loop point is sent, so saving other fields keeps a loop read from the file.
  const loopChanged = loopStart.trim() !== seconds(asset.loopPoint?.startSeconds) || loopEnd.trim() !== seconds(asset.loopPoint?.endSeconds)
  const loopPatch = (): Pick<AssetPatch, 'loopPoint'> => !loopChanged ? {} : { loopPoint: loopStart.trim() === '' ? null : { startSeconds: Number(loopStart), endSeconds: loopEnd.trim() === '' ? null : Number(loopEnd) } }
  const save = () => onSave({ name: name.trim(), description: description.trim(), tags: tags.split(',').map(value => value.trim()).filter(Boolean), collections: collections.split(',').map(value => value.trim()).filter(Boolean), feedback: feedback.trim(), review, ...loopPatch() })
  const regenerate = () => {
    if (!generationPrompt.trim()) return
    if (asset.kind === 'voice') onRegenerate({ ...voiceEdit, text: generationPrompt, count: 1, parentId: asset.id })
    else if (asset.kind === 'music') onRegenerate({ kind: 'music', prompt: generationPrompt.trim(), count: 1, durationMs: musicRequest?.durationMs ?? null, instrumental: musicRequest?.instrumental ?? false, providerId: musicRequest?.providerId ?? null, ...(musicRequest?.model ? { model: musicRequest.model } : {}), parentId: asset.id })
    else onRegenerate({ prompt: generationPrompt.trim(), count: 1, duration: effectRequest?.duration ?? null, loop: Boolean(effectRequest?.loop), influence: effectRequest?.influence ?? 0.3, ...(effectRequest?.model ? { model: effectRequest.model } : {}), parentId: asset.id })
  }
  return <div className="inspector-drawer"><div className="drawer-header"><div><p className="eyebrow">{kindLabel(asset.kind ?? 'effect')} inspector</p><h2>{asset.name || (asset.kind === 'music' ? 'Untitled track' : 'Untitled sound')}</h2></div><button className="icon-button" onClick={onClose} aria-label="Close inspector"><Icon name="close" /></button></div><div className="drawer-scroll"><AudioCard asset={asset} selected onSelect={() => undefined} playerKey={`inspector-${asset.id}`} />{asset.recipeSource && <RecipeDetails source={asset.recipeSource} />}{asset.acquisition && <SourceDetails asset={asset} key={asset.id} />}<div className="trim-action"><button className="primary-button" onClick={() => setTrimOpen(true)}><Icon name="edit" /> Trim or loop…</button></div>{asset.format !== 'mid' && <div className="form-section loop-point-section"><span className="field-label">Loop point</span><div className="trim-fields"><label>Loop start (s)<input type="number" min="0" step="0.001" value={loopStart} placeholder={asset.edit?.loop ? 'loop render region' : 'not set'} onChange={event => setLoopStart(event.target.value)} /></label><label>Loop end (s)<input type="number" min="0" step="0.001" value={loopEnd} placeholder="file end" onChange={event => setLoopEnd(event.target.value)} disabled={loopStart.trim() === ''} /></label></div><p className="field-hint">{asset.loopPoint?.source === 'file' && !loopChanged ? 'Read from the imported file. ' : ''}Looped playback plays the audio before the start once, then repeats start to end; WAV export embeds it for Godot. Clear the start to remove it. Saved with Save changes; the original file is unchanged.</p></div>}<div className="form-section"><label>Name<input value={name} onChange={event => setName(event.target.value)} /></label><label>Description<textarea value={description} onChange={event => setDescription(event.target.value)} rows={3} /></label><label>Tags <span className="field-hint">comma separated</span><input value={tags} onChange={event => setTags(event.target.value)} /></label><label>Collections <span className="field-hint">comma separated</span><input value={collections} onChange={event => setCollections(event.target.value)} /></label><label>{asset.kind === 'voice' ? 'Spoken text' : 'Generation prompt'}<textarea value={generationPrompt} onChange={event => { setGenerationPrompt(event.target.value); if (asset.kind === 'voice') setVoiceEdit(current => ({ ...current, providerText: undefined })) }} rows={asset.kind === 'music' ? 6 : 3} placeholder={asset.kind === 'voice' ? 'The words the voice should say.' : asset.kind === 'music' ? 'Describe the complete track: genre, mood, instrumentation, tempo, key, structure, and any lyrics.' : 'Describe the complete sound: source, action, material, space, character, and timing.'} aria-label="Generation prompt" /><span className="field-hint">{asset.kind === 'voice' ? 'Changing words clears prepared text; delivery controls are saved with the new generation.' : asset.kind === 'music' ? 'Describe the whole track for this generation, including arrangement and lyrics; a revision is a new generation, not an edit.' : 'Describe the full sound for this generation.'}</span></label>{asset.kind === 'voice' && <VoiceControls value={{ ...voiceEdit, text: generationPrompt }} providers={voiceProviders} onChange={setVoiceEdit} />}{voiceSource && voiceSource.id !== asset.id && <p className="field-hint">Controls come from the original generation. Regeneration uses its full script; local trims are not sent.</p>}<label>Feedback<textarea value={feedback} onChange={event => setFeedback(event.target.value)} rows={3} placeholder="What should change in the next pass?" /></label></div><div className="review-section"><span className="field-label">Review decision</span><div className="review-buttons"><button className={review === 'accepted' ? 'review-active accepted' : ''} onClick={() => setReview('accepted')}><Icon name="check" /> Accept</button><button className={review === 'rejected' ? 'review-active rejected' : ''} onClick={() => setReview('rejected')}><Icon name="x" /> Reject</button><button className={review === 'unreviewed' ? 'review-active unreviewed' : ''} onClick={() => setReview('unreviewed')}>Unreviewed</button></div></div><div className="provenance-section"><div className="provenance-heading"><span className="field-label">Provenance</span><span className="immutable-badge"><Icon name="lock" /> Immutable</span></div><dl><dt>Kind</dt><dd>{kindLabel(asset.kind ?? 'effect')}</dd><dt>Source</dt><dd>{asset.source} · {asset.format.toUpperCase()}</dd><dt>Prompt</dt><dd>{asset.prompt || 'No prompt recorded'}</dd><dt>{voiceSource && voiceSource.id !== asset.id ? 'Generation provider / model' : 'Provider / model'}</dt><dd>{[(voiceSource ?? asset).provider, (voiceSource ?? asset).model].filter(Boolean).join(' · ') || 'Not available'}</dd>{asset.providerPrompt && asset.providerPrompt !== asset.prompt && <><dt>Provider text</dt><dd>{asset.providerPrompt}</dd></>}{asset.lyrics && <><dt>Returned lyrics</dt><dd className="lyrics-value">{asset.lyrics}</dd></>}{request?.kind === 'voice' && <><dt>Voice</dt><dd>{request.voiceId}</dd><dt>Delivery settings</dt><dd>{JSON.stringify({ style: request.style, stability: request.stability, similarity: request.similarity, speed: request.speed })}</dd></>}{voiceSource && voiceSource.id !== asset.id && <><dt>Generation source</dt><dd>{voiceSource.id}</dd></>}{asset.requestId && <><dt>Request ID</dt><dd>{asset.requestId}</dd></>}{asset.usage && <><dt>Provider usage</dt><dd>{asset.usage}</dd></>}<dt>Created</dt><dd>{shortDate(asset.createdAt)}</dd><dt>Hash</dt><dd className="hash-value">{asset.hash || 'Not available'}</dd>{asset.parentId && <><dt>Parent asset</dt><dd>{asset.parentId}</dd></>}{asset.edit && <><dt>Edit</dt><dd>{secondsLabel(asset.edit.startFrame / asset.edit.sampleRate)}–{secondsLabel(asset.edit.endFrame / asset.edit.sampleRate)} s · {asset.edit.fadeInFrames || asset.edit.fadeOutFrames ? 'faded' : 'no fades'}</dd></>}</dl></div></div><div className="drawer-footer"><select aria-label="Asset export format" value={exportFormat} onChange={e => setExportFormat(e.target.value as typeof exportFormat)}><option value="original">Original bytes</option><option value="wav">PCM WAV</option><option value="ogg">Ogg Vorbis</option></select>{exportFormat === 'ogg' && <select aria-label="Ogg Vorbis quality" title="Vorbis quality (0-10, like oggenc -q); higher is larger and more transparent" value={oggQuality} onChange={e => setOggQuality(Number(e.target.value))}>{Array.from({ length: 11 }, (_, q) => <option key={q} value={q}>Quality {q}</option>)}</select>}<button className="secondary-button" onClick={() => onExport(exportFormat, oggQuality)}><Icon name="download" /> Export</button><button className="secondary-button" onClick={regenerate} disabled={!generationPrompt.trim()}><Icon name="undo" /> Regenerate</button><button className="primary-button" onClick={save}>Save changes</button></div>{trimOpen && <TrimEditor asset={asset} onClose={() => setTrimOpen(false)} onSave={onTrim} />}</div>
}

function secondsLabel(value: number) { return Number.isFinite(value) ? value.toFixed(3) : '0.000' }

function ThemeOptions({ theme, onChange }: { theme: ThemeId; onChange: (id: ThemeId) => void }) {
  return <div className="theme-options" role="radiogroup" aria-label="Theme">
    {THEMES.map(entry => <button key={entry.id} type="button" role="radio" aria-checked={theme === entry.id} className={`theme-option${theme === entry.id ? ' theme-option-active' : ''}`} onClick={() => onChange(entry.id)}>
      <span className="theme-swatch" style={{ background: entry.swatch[0] }}><i style={{ background: entry.swatch[1] }} /><b style={{ background: entry.swatch[2] }} /></span>
      <span className="theme-copy"><strong>{entry.label}</strong><small>{entry.note}</small></span>
      {theme === entry.id && <Icon name="check" />}
    </button>)}
  </div>
}

function ThemePicker({ theme, onChange }: { theme: ThemeId; onChange: (id: ThemeId) => void }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    window.addEventListener('mousedown', outside); window.addEventListener('keydown', escape)
    return () => { window.removeEventListener('mousedown', outside); window.removeEventListener('keydown', escape) }
  }, [open])
  return <span className="theme-picker" ref={root}>
    <button type="button" className="icon-button" onClick={() => setOpen(value => !value)} aria-label="Theme" aria-expanded={open} title="Theme"><Icon name="palette" /></button>
    {open && <div className="theme-popover"><p className="eyebrow">Theme</p><ThemeOptions theme={theme} onChange={id => { onChange(id); setOpen(false) }} /></div>}
  </span>
}

function MusicProviderSettings({ snapshot, onSave, onDelete, onActivate }: { snapshot: Snapshot; onSave: (input: { id?: string; label: string; kind: MusicProviderKind; model: string }) => Promise<boolean>; onDelete: (id: string) => void; onActivate: (id: string) => void }) {
  const [kind, setKind] = useState<MusicProviderKind>('elevenlabs-music')
  const [label, setLabel] = useState('')
  const [model, setModel] = useState(defaultMusicModel('elevenlabs-music'))
  const elevenCatalog = useAudioModels('music', kind === 'elevenlabs-music')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const preset = MUSIC_PROVIDER_PRESETS.find(entry => entry.kind === kind)!
  const changeKind = (next: MusicProviderKind) => { setKind(next); setModel(defaultMusicModel(next)) }
  const elevenOptions = elevenCatalog?.models ?? REVIEWED_AUDIO_MODELS.music.map(entry => ({ ...entry, deprecated: !!entry.deprecated }))
  const edit = (id: string) => {
    const provider = snapshot.settings.musicProviders.find(entry => entry.id === id)
    if (!provider) return
    setEditingId(provider.id); setKind(provider.kind); setLabel(provider.label); setModel(provider.model); setError(null)
  }
  const save = async () => {
    setError(null)
    if (!await onSave({ ...(editingId ? { id: editingId } : {}), label, kind, model })) { setError('Unable to save the music provider.'); return }
    setEditingId(null); setLabel('')
  }
  return <div className="music-providers">
    <p className="provider-note">Choose music models independently. Each vendor uses its one shared API key. A generation can target another configured music model.</p>
    {snapshot.settings.musicProviders.length > 0 && <div className="provider-list">
      {snapshot.settings.musicProviders.map(provider => <div key={provider.id} className={`provider-row ${provider.id === snapshot.settings.activeMusicId ? 'provider-active' : ''}`}>
        <label className="provider-choice">
          <input type="radio" name="active-music" checked={provider.id === snapshot.settings.activeMusicId} onChange={() => onActivate(provider.id)} aria-label={`Use ${provider.label} for music generation`} />
          <span><strong>{provider.label}</strong><small>{MUSIC_PROVIDER_PRESETS.find(entry => entry.kind === provider.kind)?.label ?? provider.kind} · {provider.kind === 'elevenlabs-music' ? pinnedModelLabel(provider.model, provider.resolvedModel) : provider.model}</small></span>
        </label>
        <span className={`readiness ${provider.ready ? 'ready' : ''}`}><i />{provider.ready ? 'Key saved' : 'No key'}</span>
        <button className="mini-button" onClick={() => edit(provider.id)} aria-label={`Edit ${provider.label}`}><Icon name="edit" /></button>
        <button className="mini-button" onClick={() => onDelete(provider.id)} aria-label={`Delete ${provider.label}`}><Icon name="trash" /></button>
      </div>)}
    </div>}
    <div className="provider-form">
      <label>Provider type<select value={kind} onChange={event => changeKind(event.target.value as MusicProviderKind)} aria-label="Music provider type">{MUSIC_PROVIDER_PRESETS.map(entry => <option key={entry.kind} value={entry.kind}>{entry.label}</option>)}</select></label>
      <label>Provider name<input value={label} onChange={event => setLabel(event.target.value)} placeholder={preset.label} aria-label="Music provider name" /></label>
      <label>Model<select value={model} onChange={event => setModel(event.target.value)} aria-label="Music model">{kind === 'elevenlabs-music' ? <><option value={LATEST_MODEL}>Latest{elevenCatalog ? ` (${audioModelLabel(elevenCatalog, elevenCatalog.latestModel)})` : ''} — always use the newest model</option>{!elevenOptions.some(entry => entry.id === model) && model !== LATEST_MODEL && <option value={model}>{model} — no longer listed</option>}{elevenOptions.map(entry => <option key={entry.id} value={entry.id}>{entry.label} (pin){entry.deprecated ? ' — deprecated' : ''} — {entry.note}</option>)}</> : MUSIC_MODELS[kind].map(entry => <option key={entry.id} value={entry.id}>{entry.label} — {entry.note}</option>)}</select></label>
      <div className="model-row"><button className="secondary-button" onClick={() => void save()} disabled={!label.trim()}>{editingId ? 'Update provider' : 'Save provider'}</button>{editingId && <button className="secondary-button" onClick={() => { setEditingId(null); setLabel('') }}>Cancel edit</button>}</div>
      {error && <p className="settings-error">{error}</p>}
    </div>
  </div>
}

const SETTINGS_PAGES = [
  { id: 'keys', label: 'API keys', icon: 'key', title: 'Provider API keys', blurb: 'One securely saved key per vendor, shared by effects, music and voice.' },
  { id: 'music', label: 'Music', icon: 'music', title: 'Music models', blurb: 'Choose the music models generations can target. They use the shared vendor keys.' },
  { id: 'voice', label: 'Voice', icon: 'mic', title: 'Voice defaults', blurb: 'The default model and voice for each speech provider.' },
  { id: 'appearance', label: 'Appearance', icon: 'palette', title: 'Appearance', blurb: 'Theme applies to this window and is remembered on this device.' },
  { id: 'agents', label: 'Agent integrations', icon: 'plug', title: 'Agent integrations', blurb: 'Install the sound-design skill for Codex or Claude Code to use the local CLI.' },
  { id: 'diagnostics', label: 'Diagnostics', icon: 'file', title: 'Diagnostics', blurb: 'Local logs keep failure details and request IDs. Credentials are redacted, and older logs rotate automatically.' },
] as const
type SettingsPage = typeof SETTINGS_PAGES[number]['id']

function SettingsDialog({ snapshot, theme, onTheme, onClose, onOpenLogs, onSaveMusicProvider, onDeleteMusicProvider, onSetActiveMusic }: { snapshot: Snapshot; theme: ThemeId; onTheme: (id: ThemeId) => void; onClose: () => void; onOpenLogs: () => void; onSaveMusicProvider: (input: { id?: string; label: string; kind: MusicProviderKind; model: string }) => Promise<boolean>; onDeleteMusicProvider: (id: string) => void; onSetActiveMusic: (id: string) => void }) {
  const [page, setPage] = useState<SettingsPage>('keys')
  const current = SETTINGS_PAGES.find(entry => entry.id === page)!
  const keysReady = snapshot.settings.providerKeys.filter(key => key.ready).length
  const badge = (id: SettingsPage) => id === 'keys' ? `${keysReady}/2` : id === 'music' ? String(snapshot.settings.musicProviders.length) : ''
  useEffect(() => { const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }; window.addEventListener('keydown', escape); return () => window.removeEventListener('keydown', escape) }, [onClose])
  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className="settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <nav className="settings-nav" aria-label="Settings sections">
        <h2 id="settings-title">Settings</h2>
        {SETTINGS_PAGES.map(entry => <button key={entry.id} type="button" className={page === entry.id ? 'settings-nav-active' : ''} aria-current={page === entry.id ? 'page' : undefined} onClick={() => setPage(entry.id)}>
          <Icon name={entry.icon} /><span>{entry.label}</span>{badge(entry.id) && <small>{badge(entry.id)}</small>}
        </button>)}
        <p className="settings-nav-foot"><Icon name="lock" /> Secure storage {snapshot.settings.secureStorageAvailable ? 'available' : 'waiting for desktop host'}</p>
      </nav>
      <div className="settings-main">
        <header className="settings-page-header"><div><h3>{current.title}</h3><p>{current.blurb}</p></div><button className="icon-button" onClick={onClose} aria-label="Close settings"><Icon name="close" /></button></header>
        <div className="settings-body">
          {snapshot.settings.error && <p className="settings-error settings-banner"><Icon name="info" /> {snapshot.settings.error}</p>}
          {page === 'keys' && <SharedProviderKeys snapshot={snapshot} />}
          {page === 'music' && <MusicProviderSettings snapshot={snapshot} onSave={onSaveMusicProvider} onDelete={onDeleteMusicProvider} onActivate={onSetActiveMusic} />}
          {page === 'voice' && <VoiceSettings snapshot={snapshot} />}
          {page === 'appearance' && <ThemeOptions theme={theme} onChange={onTheme} />}
          {page === 'agents' && <AgentSettings />}
          {page === 'diagnostics' && <section className="settings-section settings-card"><div className="settings-section-heading"><div><h3>Diagnostic logs</h3><p>Open the folder to attach logs to a bug report. Request IDs help providers trace failures.</p></div></div><button className="secondary-button" onClick={onOpenLogs}><Icon name="folder" /> Open diagnostic logs</button></section>}
        </div>
      </div>
    </section>
  </div>
}

export default function App() {
  const [snapshot, setSnapshot] = useState<Snapshot>(emptySnapshot)
  const [uiError, setUiError] = useState<string | null>(null)
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [tab, navigate] = useState<Tab>('effect')
  const [recording, setRecording] = useState(false)
  const setTab = (next: Tab) => { if (!recording) navigate(next) }
  const [query, setQuery] = useState('')
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [theme, setTheme] = useState<ThemeId>(storedTheme)
  const changeTheme = (id: ThemeId) => { applyTheme(id); setTheme(id) }
  const [deletion, setDeletion] = useState<{ kind: 'project' | 'session'; id: string; projectId: string; name: string } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [projectDialog, setProjectDialog] = useState<'create' | 'rename' | null>(null)
  const [selectedReviewId, setSelectedReviewId] = useState<string | null>(null)
  const [workshopState, setWorkshopState] = useState<import('./WorkshopNavigation').WorkshopState>()
  const [pendingUiCommand, setPendingUiCommand] = useState<UiCommand | null>(null)
  const audition = useRef<AuditionPlayer | null>(null)
  if (!audition.current) audition.current = new AuditionPlayer()
  const handledUi = useRef<string | null>(null)
  const refreshSerial = useRef(0)
  const lastProject = useRef<string | null>(null)

  const refresh = useCallback(async () => {
    const serial = ++refreshSerial.current
    try { const next = await api()?.snapshot(); if (next && serial === refreshSerial.current) { const projectChanged = lastProject.current !== null && lastProject.current !== next.activeProjectId; lastProject.current = next.activeProjectId; setSnapshot(next); if (projectChanged) { audition.current!.stop(); setQuery(''); setPendingUiCommand(null); setWorkshopState(undefined) }; setConversationId(current => current && next.conversations.some(item => item.id === current) ? current : (next.conversations[0]?.id || null)); setSelectedAssetId(current => current && next.assets.some(item => item.id === current) ? current : null) } } catch (error) { setUiError(error instanceof Error ? error.message : 'Unable to refresh the workbench.') }
  }, [])
  const checkProject = useEffectEvent(async (projectId: string) => {
    if (projectId === lastProject.current) return
    if (workshopState?.projectId === lastProject.current && workshopState?.unsaved)
      throw new Error('Unsaved workshop edits are keeping this project open.')
    await api().setActiveProject(projectId)
  })
  useEffect(() => {
    const unsubscribe = api().onUiCommand(command => {
      void (async () => {
        try {
          audition.current!.stop()
          if (command.action !== 'stop') {
            await checkProject(command.projectId)
            const next = await api().snapshot(); ++refreshSerial.current
            if (next.activeProjectId !== command.projectId) throw new Error('The active project changed. Check the selection and try again.')
            if (lastProject.current !== next.activeProjectId) { setQuery(''); setSelectedAssetId(null); setWorkshopState(undefined) }
            lastProject.current = next.activeProjectId; setSnapshot(next); setConversationId(command.sessionId)
            setInspectorOpen(false); setSettingsOpen(false); setDeletion(null); setProjectDialog(null)
            setSelectedReviewId(command.reviewId ?? null); navigate(command.action === 'record' || command.action === 'workshop' ? 'workshop' : 'playground')
          }
          setPendingUiCommand(command)
        } catch (e) { await api().uiAcknowledge(command.id, e instanceof Error ? e.message : 'Could not navigate the workbench.') }
      })()
    })
    void api().uiReady()
    const hidden = () => { if (document.hidden) { audition.current!.stop() } }
    const disconnected = () => { audition.current!.stop(); document.querySelectorAll('audio').forEach(audio => audio.pause()); setUiError('Browser host disconnected. Restart npm run dev:browser and open its printed URL.'); }
    const otherPlayback = (event: Event) => { if (event.target instanceof HTMLMediaElement) audition.current!.stop() }
    document.addEventListener('visibilitychange', hidden); document.addEventListener('play', otherPlayback, true); window.addEventListener('sfx-host-disconnected', disconnected)
    return () => { unsubscribe(); audition.current!.dispose(); document.removeEventListener('visibilitychange', hidden); document.removeEventListener('play', otherPlayback, true); window.removeEventListener('sfx-host-disconnected', disconnected) }
  }, [])
  useEffect(() => { audition.current!.stop() }, [snapshot.activeProjectId, conversationId, selectedReviewId, tab])
  useEffect(() => {
    const command = pendingUiCommand
    if (!command || handledUi.current === command.id) return
    if (command.action !== 'stop' && (snapshot.activeProjectId !== command.projectId || conversationId !== command.sessionId || selectedReviewId !== (command.reviewId ?? null) || ((command.action === 'record' || command.action === 'workshop') && tab !== 'workshop'))) return
    handledUi.current = command.id
    void (async () => {
      try { audition.current!.stop(); await api().uiAcknowledge(command.id) }
      catch (e) { await api().uiAcknowledge(command.id, e instanceof Error ? e.message : 'Playback failed.') }
    })()
  }, [pendingUiCommand, snapshot.activeProjectId, conversationId, selectedReviewId, tab])
  useEffect(() => { void refresh(); const unsubscribe = api()?.onChanged?.(() => void refresh()); return () => unsubscribe?.() }, [refresh])

  const activeReview = snapshot.reviews.find(review => review.id === selectedReviewId)
  const reviewCount = activeReview?.cues.reduce((count, cue) => count + cue.candidates.length + (cue.referenceId ? 1 : 0), 0)
  const selectedAsset = snapshot.assets.find(asset => asset.id === selectedAssetId) || null
  const playgroundIds = snapshot.playground[snapshot.activeProjectId] || []
  const effectCount = snapshot.assets.filter(asset => (asset.kind ?? 'effect') === 'effect').length
  const voiceCount = snapshot.assets.filter(asset => asset.kind === 'voice').length
  const musicCount = snapshot.assets.filter(asset => asset.kind === 'music').length
  const midiCount = snapshot.assets.filter(asset => asset.kind === 'midi').length
  const call = async (action: () => Promise<unknown>): Promise<boolean> => { try { await action(); void refresh(); return true } catch (error) { setUiError(error instanceof Error ? error.message : 'Operation failed.'); return false } }
  const conversation = snapshot.conversations.find(item => item.id === conversationId) ?? null
  const deleteConversation = () => { if (conversation) { setDeleteError(''); setDeletion({ kind: 'session', id: conversation.id, projectId: snapshot.activeProjectId, name: conversation.title }) } }
  const activeProject = snapshot.projects.find(project => project.id === snapshot.activeProjectId) ?? null
  const switchProject = (id: string) => { if (id !== snapshot.activeProjectId) void call(() => api().setActiveProject(id)) }
  const renameSession = (id: string, title: string) => void call(() => api().renameConversation(id, title))
  const projectAction = async (action: () => Promise<unknown>) => { if (await call(action)) setProjectDialog(null) }
  const confirmDelete = async () => {
    if (!deletion || deleting) return
    setDeleting(true); setDeleteError('')
    try {
      await workbench(deletion.kind === 'project' ? 'project_delete' : 'session_delete', { projectId: deletion.projectId, ...(deletion.kind === 'session' ? { sessionId: deletion.id } : {}) })
      audition.current!.stop(); setDeletion(null); await refresh()
    } catch (error) { setDeleteError(error instanceof Error ? error.message : 'Deletion failed.') }
    finally { setDeleting(false) }
  }
  const createConversation = async () => { try { const id = await api()?.createConversation(); if (id) { await refresh(); setConversationId(id) } } catch (error) { setUiError(error instanceof Error ? error.message : 'Unable to create a session.') } }
  const selectAsset = (id: string) => { setSelectedAssetId(id) }
  const updatePlayground = (ids: string[]) => { if (conversationId) void call(() => api().setPlayground(conversationId, ids)) }
  const moveAsset = (id: string, direction: -1 | 1) => { const index = playgroundIds.indexOf(id); const next = index + direction; if (index < 0 || next < 0 || next >= playgroundIds.length) return; const ids = [...playgroundIds]; [ids[index], ids[next]] = [ids[next], ids[index]]; updatePlayground(ids) }
  const removeAsset = (id: string) => updatePlayground(playgroundIds.filter(value => value !== id))

  const generateSound = async (input: GenerationInput) => conversationId ? call(() => api().generate(conversationId, input)) : false
  const generateVoice = async (input: VoiceGenerationInput) => conversationId ? call(() => api().generateVoice(conversationId, input)) : false
  const generateMusic = async (input: MusicGenerationInput) => conversationId ? call(() => api().generateMusic(conversationId, input)) : false
  const trimAsset = async (input: TrimInput): Promise<Asset | null> => {
    if (!selectedAsset || !conversationId) { setUiError('Select a session before trimming audio.'); return null }
    try {
      const created = await api().trimAsset(conversationId, selectedAsset.id, input)
      await refresh()
      setSelectedAssetId(created.id)
      return created
    } catch (error) {
      setUiError(error instanceof Error ? error.message : 'Unable to save the trimmed asset.')
      throw error
    }
  }
  return <PlayerContext.Provider value={audition.current}><ListeningActions workshop={workshopState} snapshot={snapshot} sessionId={conversationId} view={tab} assetId={selectedAsset?.id} reviewId={tab === 'playground' ? activeReview?.id : undefined} open={id=>{setInspectorOpen(false);setTab('playground');setSelectedReviewId(id)}}><div className="app-shell">{uiError && <div className="error-banner" role="alert"><Icon name="info" /><span>{uiError}</span><button className="icon-button" onClick={() => setUiError(null)} aria-label="Dismiss error"><Icon name="close" /></button></div>}<main className="main-workspace"><header className="topbar"><div className="breadcrumb"><Icon name="mark" /><ProjectSwitcher snapshot={snapshot} onSwitch={switchProject} onCreate={() => setProjectDialog('create')} onRename={() => setProjectDialog('rename')} onDelete={() => { if (activeProject) { setDeleteError(''); setDeletion({ kind: 'project', id: activeProject.id, projectId: activeProject.id, name: activeProject.name }) } }} /><span className="breadcrumb-sep">/</span><SessionSwitcher snapshot={snapshot} selectedId={conversationId} onSelect={setConversationId} onNew={createConversation} onRename={renameSession} onDelete={deleteConversation} /></div><div className="topbar-actions">{api().hostMode === 'browser' && <span className="host-status"><i />Browser development</span>}<ThemePicker theme={theme} onChange={changeTheme} /><button className="icon-button" onClick={() => setSettingsOpen(true)} aria-label="Open settings" title="Settings"><Icon name="settings" /></button></div></header><nav className="workspace-tabs" aria-label="Workspace view" inert={recording}><button className={tab === 'arrangement' ? 'tab-active' : ''} onClick={() => setTab('arrangement')}>Studio</button><button className={tab === 'workshop' ? 'tab-active' : ''} onClick={() => setTab('workshop')}>Workshop</button><button className={tab === 'effect' ? 'tab-active' : ''} onClick={() => setTab('effect')}><Icon name="waveform" /> Effects <span>{effectCount}</span></button><button className={tab === 'music' ? 'tab-active' : ''} onClick={() => setTab('music')}><Icon name="music" /> Music <span>{musicCount}</span></button><button className={tab === 'voice' ? 'tab-active' : ''} onClick={() => setTab('voice')}><Icon name="mic" /> Voice <span>{voiceCount}</span></button><button className={tab === 'midi' ? 'tab-active' : ''} onClick={() => setTab('midi')}><Icon name="piano" /> MIDI Studio <span>{midiCount}</span></button><button className={tab === 'playground' ? 'tab-active' : ''} onClick={() => setTab('playground')}><Icon name="play" /> Playground <span>{reviewCount ?? playgroundIds.length}</span></button></nav>
  {(tab === 'workshop' || workshopState?.projectId===snapshot.activeProjectId) && <Workshop visible={tab==='workshop'} onLocation={setWorkshopState}
    target={pendingUiCommand?.projectId===snapshot.activeProjectId ? pendingUiCommand.workshop : undefined}
    key={snapshot.activeProjectId} snapshot={snapshot} selected={selectedAsset?.id} select={selectAsset} onBusy={setRecording} inspect={id => { selectAsset(id); setInspectorOpen(true) }}
    recordingId={pendingUiCommand?.projectId === snapshot.activeProjectId ? pendingUiCommand.recordingId : undefined} commandId={pendingUiCommand?.id} />}
  {tab === 'workshop' ? null : tab === 'arrangement' ? <ArrangementStudio key={snapshot.activeProjectId} snapshot={snapshot} sessionId={conversationId} audition={audition.current!} /> : tab === 'playground' ? <Playground key={snapshot.activeProjectId} reviewCount={reviewCount} reviewResults={activeReview && conversationId ? <ReviewPanel key={activeReview.id} snapshot={snapshot} sessionId={conversationId} selectedId={activeReview.id} onSelect={setSelectedReviewId} onSelectAsset={selectAsset} player={audition.current!} /> : undefined} reviewControls={!activeReview && conversationId && <ReviewLauncher snapshot={snapshot} onSelect={setSelectedReviewId} />} assets={snapshot.assets} jobs={snapshot.jobs} conversationId={conversationId} selectedId={selectedAssetId} playgroundIds={playgroundIds} musicProviders={snapshot.settings.musicProviders} activeMusicId={snapshot.settings.activeMusicId} voiceProviders={snapshot.settings.voiceProviders} activeVoiceId={snapshot.settings.activeVoiceId} onGenerateVoice={generateVoice} onSelect={selectAsset} onGenerate={generateSound} onGenerateMusic={generateMusic} onCancelJob={id => void call(() => api().cancelJob(id))} onRemove={removeAsset} onMove={moveAsset} onOpenInspector={() => setInspectorOpen(true)} onNewSession={createConversation} /> : tab === 'midi' ? <MidiStudio assets={snapshot.assets} conversationId={conversationId} selectedId={selectedAssetId} onSelect={setSelectedAssetId} onSaved={async () => { await refresh() }} /> : <Library key={snapshot.activeProjectId} projectId={snapshot.activeProjectId} kind={tab} assets={snapshot.assets} selectedId={selectedAssetId} query={query} setQuery={setQuery} onSelect={selectAsset} onImport={() => conversationId && void call(() => api().importAudio(conversationId, tab))} onOpenInspector={() => setInspectorOpen(true)} onAddToPlayground={() => { if (selectedAssetId) updatePlayground([...playgroundIds, selectedAssetId]) }} inPlayground={selectedAssetId ? playgroundIds.includes(selectedAssetId) : false} />}</main>{inspectorOpen && <Inspector assets={snapshot.assets} voiceProviders={snapshot.settings.voiceProviders} activeVoiceId={snapshot.settings.activeVoiceId} asset={selectedAsset} onClose={() => setInspectorOpen(false)} onSave={async patch => { if (selectedAsset && await call(() => api().updateAsset(selectedAsset.id, patch, conversationId || undefined))) setInspectorOpen(false) }} onExport={(format, oggQuality) => selectedAsset && void call(() => api().exportAsset(selectedAsset.id, format, oggQuality))} onRegenerate={input => { if (conversationId) void call(() => input.kind === 'voice' ? api().generateVoice(conversationId, input) : input.kind === 'music' ? api().generateMusic(conversationId, input) : api().generate(conversationId, input)) }} onTrim={trimAsset} />}{settingsOpen && <SettingsDialog snapshot={snapshot} theme={theme} onTheme={changeTheme} onClose={() => setSettingsOpen(false)} onOpenLogs={() => void call(() => api().openLogs())} onSaveMusicProvider={input => call(() => api().saveMusicProvider(input))} onDeleteMusicProvider={id => void call(() => api().deleteMusicProvider(id))} onSetActiveMusic={id => void call(() => api().setActiveMusic(id))} />}{deletion && <div className="modal-backdrop"><section className="settings-dialog project-dialog" role="dialog" aria-modal="true" aria-label={`Delete ${deletion.kind}`}><div className="drawer-header"><h2>Delete {deletion.kind}?</h2></div><div className="project-dialog-body"><p><strong>{deletion.name}</strong></p><p>{deletion.kind === 'project' ? 'This permanently removes the project, its sessions, reviews, and library records. Original media files remain on disk.' : 'This permanently removes this session, its job history and any archived transcript. Project audio, reviews, and the shared Playground remain available.'}</p><p>This cannot be undone.</p>{deleteError && <p role="alert" className="settings-error">{deleteError}</p>}<div className="model-row"><button className="primary-button" disabled={deleting} onClick={() => void confirmDelete()}>{deleting ? 'Deleting…' : `Delete ${deletion.kind}`}</button><button className="secondary-button" disabled={deleting} onClick={() => setDeletion(null)}>Cancel</button></div></div></section></div>}{projectDialog && <ProjectDialog mode={projectDialog} project={activeProject} onClose={() => setProjectDialog(null)} onCreate={name => void projectAction(() => api().createProject(name))} onRename={(id, name) => void projectAction(() => api().renameProject(id, name))} />}</div></ListeningActions></PlayerContext.Provider>
}
