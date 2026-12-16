import { useEffect, useMemo, useRef, useState } from 'react';
import type { Asset } from '../shared/types';
import type { ReviewBoard, ReviewCue } from '../shared/workbench';
import type { Comparison, Recipe } from '../shared/listening';
import { usePlayback, usePlayer } from './audition';
import { workbench } from './workbench';
import './listening.css';

export function audioUrl(data: string) {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}

type Item = Recipe['items'][number];
const initialItem = (assetId: string): Item => ({
  assetId,
  startSeconds: 0,
  gainDb: 0,
  channel: 'mono',
  fadeInMs: 0,
  fadeOutMs: 0,
});
export function CompareEditor({
  choices,
  assets,
  projectId,
  save,
  locked,
  initial,
}: {
  choices: Asset[];
  assets: Asset[];
  projectId: string;
  save(id: string, items: Item[]): void;
  locked: boolean;
  initial?: Recipe;
}) {
  const [items, setItems] = useState(
    initial?.items ?? [initialItem(choices[0].id), initialItem((choices[1] ?? choices[0]).id)],
  );
  const [blind, setBlind] = useState(initial?.labels === 'blind'),
    [match, setMatch] = useState(initial?.levels === 'match-window-rms');
  const [aligned, setAligned] = useState(initial?.aligned ?? false),
    [gapMs, setGap] = useState(initial?.gapMs ?? 400);
  const [error, setError] = useState(''),
    [pending, setPending] = useState(false);
  const [scene, setScene] = useState(initial?.mode === 'scene');
  const [triggers, setTriggers] = useState(initial?.triggers?.join(', ') ?? '0, 0.35, 0.7, 1.05, 1.4');
  const [background, setBackground] = useState(initial?.background?.assetId ?? '');
  const [bedStart, setBedStart] = useState(initial?.background?.startSeconds ?? 0),
    [bedGain, setBedGain] = useState(initial?.background?.gainDb ?? -12);
  const update = (i: number, fields: Partial<Item>) =>
    setItems(items.map((t, j) => (i === j ? { ...t, ...fields } : t)));
  async function prepare() {
    setPending(true);
    setError('');
    try {
      const times = triggers.split(',').map((n) => (n.trim() ? Number(n) : NaN));
      if (scene && !times.every(Number.isFinite)) throw new Error('Enter comma-separated times.');
      const result = await workbench<Comparison>('audio_compare', {
        projectId,
        items: scene ? items : items.map(({ loopStart, loopEnd, ...t }) => t),
        ...(scene && {
          mode: 'scene',
          triggers: times,
          ...(background && { background: { assetId: background, startSeconds: bedStart, gainDb: bedGain } }),
        }),
        labels: blind ? 'blind' : 'named',
        levels: match ? 'match-window-rms' : 'original',
        gapMs,
        aligned,
        metadataOnly: true,
      });
      save(result.comparisonId, items);
    } catch (e) {
      setError(String(e));
    } finally {
      setPending(false);
    }
  }
  return (
    <fieldset className="compare-edit" disabled={pending || locked}>
      {items.map((t, i) => (
        <div className="compare-row" key={i}>
          <label>
            Sound {i + 1}
            <select value={t.assetId} onChange={(e) => update(i, { assetId: e.target.value })}>
              {choices.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            From (s)
            <input
              type="number"
              min="0"
              step=".01"
              value={t.startSeconds}
              onChange={(e) => update(i, { startSeconds: +e.target.value })}
            />
          </label>
          <label>
            To (s)
            <input
              type="number"
              min="0"
              step=".01"
              placeholder="End"
              value={t.endSeconds ?? ''}
              onChange={(e) => update(i, { endSeconds: e.target.value ? +e.target.value : undefined })}
            />
          </label>
          <label>
            Channel
            <select value={t.channel} onChange={(e) => update(i, { channel: e.target.value as Item['channel'] })}>
              {['mono', 'left', 'right'].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Gain (dB)
            <input
              type="number"
              value={t.gainDb}
              min="-60"
              max="12"
              onChange={(e) => update(i, { gainDb: +e.target.value })}
            />
          </label>
          {scene && (
            <>
              <label>
                Loop from (s)
                <input
                  type="number"
                  min="0"
                  step=".01"
                  placeholder="Off"
                  value={t.loopStart ?? ''}
                  onChange={(e) => update(i, { loopStart: e.target.value ? +e.target.value : undefined })}
                />
              </label>
              <label>
                Loop to (s)
                <input
                  type="number"
                  min="0"
                  step=".01"
                  placeholder="End"
                  value={t.loopEnd ?? ''}
                  onChange={(e) => update(i, { loopEnd: e.target.value ? +e.target.value : undefined })}
                />
              </label>
            </>
          )}
          {(['fadeInMs', 'fadeOutMs'] as const).map((k) => (
            <label key={k}>
              {k === 'fadeInMs' ? 'Fade in' : 'Fade out'} (ms)
              <input type="number" value={t[k]} min="0" onChange={(e) => update(i, { [k]: +e.target.value })} />
            </label>
          ))}
        </div>
      ))}
      <div className="compare-row">
        <label>
          <input type="checkbox" checked={scene} onChange={(e) => setScene(e.target.checked)} /> Try in context
        </label>
        {scene && (
          <div className="compare-row">
            <label>
              Trigger times (s)
              <input value={triggers} onChange={(e) => setTriggers(e.target.value)} />
            </label>
            <label>
              Background
              <select value={background} onChange={(e) => setBackground(e.target.value)}>
                <option value="">None</option>
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            {background && (
              <>
                <label>
                  From (s)
                  <input
                    type="number"
                    value={bedStart}
                    min="0"
                    step=".1"
                    onChange={(e) => setBedStart(+e.target.value)}
                  />
                </label>
                <label>
                  Bed (dB)
                  <input
                    type="number"
                    value={bedGain}
                    min="-60"
                    max="12"
                    onChange={(e) => setBedGain(+e.target.value)}
                  />
                </label>
              </>
            )}
            <small>Use 0 for a single hit. Optional loop points add two wraps before the release.</small>
          </div>
        )}
        <button
          className="secondary-button"
          onClick={() =>
            setItems(items.length === 3 ? items.slice(0, 2) : [...items, initialItem((choices[2] ?? choices[0]).id)])
          }
        >
          {items.length === 3 ? 'Remove third' : 'Add third'}
        </button>
        <button className="secondary-button" onClick={() => setItems([...items].reverse())}>
          Reverse order
        </button>
        <label>
          Gap (ms)
          <input type="number" min="0" max="3000" value={gapMs} onChange={(e) => setGap(+e.target.value)} />
        </label>
        <label>
          <input type="checkbox" checked={blind} onChange={(e) => setBlind(e.target.checked)} /> Blind order
        </label>
        <label>
          <input type="checkbox" checked={match} onChange={(e) => setMatch(e.target.checked)} /> Match window RMS
        </label>
        <label>
          <input type="checkbox" checked={aligned} onChange={(e) => setAligned(e.target.checked)} /> Aligned excerpts
        </label>
        <button className="primary-button" onClick={() => void prepare()}>
          {pending ? 'Preparing…' : 'Prepare comparison'}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}

export function CueComparison({
  board,
  cue,
  sessionId,
  assets,
  locked,
  dirty,
  change,
  decide,
  notify,
  reveal,
  revealed,
  ask,
}: {
  board: ReviewBoard;
  cue: ReviewCue;
  sessionId: string;
  assets: Asset[];
  locked: boolean;
  dirty: boolean;
  change(patch: Partial<ReviewCue>): void;
  decide(id?: string): void;
  notify(board: ReviewBoard): void;
  reveal(): void;
  revealed: boolean;
  ask?(text: string): void;
}) {
  const { projectId, id: reviewId } = board;
  const player = usePlayer(),
    key = 'compare/' + reviewId + '/' + cue.key + '/' + cue.comparisonId;
  const playback = usePlayback(player, key);
  const [result, setResult] = useState<(Comparison & { url: string }) | null>(null);
  const [madeDecision, setMadeDecision] = useState(false);
  const [original, setOriginal] = useState(false);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [at, setAt] = useState(0),
    [end, setEnd] = useState<number>(),
    [note, setNote] = useState(''),
    [reply, setReply] = useState<string>();
  const [layer, setLayer] = useState('mix');
  const [kind, setKind] = useState('comment');
  const root = useRef<HTMLDivElement>(null);
  const [nearby, setNearby] = useState(false);
  const anchor = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!root.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setNearby(true);
          observer.disconnect();
        }
      },
      { rootMargin: '300px' },
    );
    observer.observe(root.current);
    return () => observer.disconnect();
  }, [cue.comparisonId, assets.length]);
  const choices = useMemo(() => {
    const ids = new Set([cue.referenceId, ...cue.candidates.map((c) => c.assetId)]);
    const byId = new Map(assets.map((a) => [a.id, a]));
    return [...ids].flatMap((id) => (id && byId.has(id) ? [byId.get(id)!] : []));
  }, [cue, assets]);
  const notes = board.annotations?.filter((n) => n.cueKey === cue.key && n.comparisonId === cue.comparisonId) ?? [];
  useEffect(() => {
    if (!cue.comparisonId || !nearby) return;
    let active = true,
      url = '';
    setResult(null);
    setError('');
    void workbench<Comparison>('audio_compare', {
      projectId,
      comparisonId: cue.comparisonId,
      reveal: true,
      originalLevels: original,
    })
      .then((data) => {
        if (!active) return;
        url = audioUrl(data.media!.data);
        setResult({ ...data, media: undefined, url });
        if (data.recipe?.labels !== 'blind') reveal();
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
      if (player.isCurrent(key) || player.isCurrent(key + '/full')) player.stop();
      if (url) {
        player.forget(url);
        URL.revokeObjectURL(url);
      }
    };
  }, [key, original, nearby]);
  const position = playback?.position ?? at;
  const current = result?.timeline.find((t) => position >= t.start && position < t.end);
  const play = (from: number, to?: number) => {
    if (result)
      void player
        .play({ url: result.url, key, sessionId, reviewId, gainDb: 0, loop: false, endAt: to }, from)
        .catch((e) => setError(String(e)));
  };
  async function post() {
    setBusy(true);
    setError('');
    try {
      const next = await workbench<ReviewBoard>('review_annotate', {
        projectId,
        reviewId,
        cueKey: cue.key,
        expectedRevision: board.revision,
        kind,
        ...(result?.recipe?.mode === 'scene' && { layer: layer === 'mix' ? 'mix' : Number(layer) }),
        text: note || (kind === 'tie' ? 'Too close to call' : kind === 'resolve' ? 'Resolved' : ''),
        atSeconds: at,
        endSeconds: end,
        replyTo: reply,
      });
      notify(next);
      setNote('');
      setReply(undefined);
      setKind('comment');
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  function mark(time: number, until?: number) {
    player.stop();
    setAt(time);
    setEnd(until);
  }
  function pointerTime(e: React.PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const time = ((e.clientX - rect.left) / rect.width) * result!.duration;
    return Math.min(result!.duration, Math.max(0, Math.round(time * 1000) / 1000));
  }
  const visibleNotes = notes.filter((n) => revealed || n.origin === 'user');
  const fields = (
    <>
      <label>
        Listening question
        <input
          disabled={locked}
          value={cue.question ?? ''}
          placeholder="Which version fits the cue?"
          onChange={(e) => change({ question: e.target.value })}
        />
      </label>
      <label>
        Recommendation
        <input
          disabled={locked}
          value={cue.recommendation ?? ''}
          onChange={(e) => change({ recommendation: e.target.value })}
        />
      </label>
    </>
  );
  if (!choices.length) return null;
  return (
    <div className="comparison" ref={root}>
      {cue.question && <strong>{cue.question}</strong>}
      {cue.comparisonId && !revealed && error && (
        <button className="secondary-button" onClick={reveal}>
          Reveal sources
        </button>
      )}
      {original && !result && error && (
        <button className="secondary-button" onClick={() => setOriginal(false)}>
          Restore comparison
        </button>
      )}
      {cue.comparisonId && !result && !error && <span>Preparing listening copy…</span>}
      {result && (
        <>
          <div className="compare-row">
            {result.timeline.map((t) => (
              <button key={t.label} className="secondary-button" onClick={() => play(t.start, t.end)}>
                ▶ {t.label}
                {revealed ? ' · ' + assets.find((a) => a.id === t.assetId)?.name : ''}
              </button>
            ))}
            <button className="primary-button" onClick={() => play(0)}>
              ▶ {result.timeline.map((t) => t.label).join(' → ')}
            </button>
            <button className="secondary-button" onClick={() => player.stop()}>
              Stop
            </button>
            {result.aligned &&
              current &&
              result.timeline.map(
                (t) =>
                  t !== current &&
                  position - current.start < t.end - t.start && (
                    <button
                      className="secondary-button"
                      key={t.label}
                      onClick={() => play(t.start + position - current.start, t.end)}
                    >
                      Switch to {t.label} at playhead
                    </button>
                  ),
              )}
            <label>
              <input type="checkbox" checked={original} onChange={(e) => setOriginal(e.target.checked)} /> Original
              levels
            </label>
            {!revealed && (
              <button className="secondary-button" onClick={reveal}>
                Reveal
              </button>
            )}
          </div>
          <div
            className="compare-track"
            title="Click to mark or drag across a take to select a range"
            onPointerDown={(e) => {
              if (e.button !== 0 || e.target instanceof HTMLInputElement) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              anchor.current = pointerTime(e);
              mark(anchor.current);
            }}
            onPointerMove={(e) => {
              if (anchor.current === undefined || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const start = anchor.current,
                last = pointerTime(e);
              setAt(Math.min(start, last));
              setEnd(start === last ? undefined : Math.max(start, last));
            }}
            onLostPointerCapture={() => {
              anchor.current = undefined;
            }}
          >
            {result.timeline.map((t) => (
              <span
                key={t.label}
                style={{
                  left: (t.start / result.duration) * 100 + '%',
                  width: ((t.end - t.start) / result.duration) * 100 + '%',
                }}
              >
                {t.label}
                {revealed && ' · ' + t.gainDb.toFixed(1) + ' dB'}
              </span>
            ))}
            <i
              className="selection"
              style={{
                left: (at / result.duration) * 100 + '%',
                width: (Math.max(0, (end ?? at) - at) / result.duration) * 100 + '%',
              }}
            />
            {visibleNotes.map((n) => (
              <i className="pin" key={n.id} style={{ left: (n.atSeconds / result.duration) * 100 + '%' }} />
            ))}
            <input
              type="range"
              aria-label="Mark comparison time"
              value={position}
              max={result.duration}
              step=".001"
              onChange={(e) => mark(+e.target.value)}
            />
          </div>
          <div className="compare-row">
            <span>
              {position.toFixed(3)} / {result.duration.toFixed(3)} s ·{' '}
              {result.levels === 'original' ? 'Source levels + preview gain' : 'Window RMS'} · Mono
            </span>
            <button className="secondary-button" onClick={() => play(at, end)}>
              Play from mark
            </button>
            <button className="secondary-button" disabled={!current} onClick={() => mark(position)}>
              Comment here
            </button>
            {current && (
              <button
                className="secondary-button"
                onClick={() =>
                  void player
                    .play({ key: key + '/full', sessionId, reviewId, assetId: current.assetId, gainDb: 0, loop: false })
                    .catch((e) => setError(String(e)))
                }
              >
                Full sound {current.label}
              </button>
            )}
          </div>
          {result.warning && <p>{result.warning}</p>}
          {!locked && (
            <div className="compare-row">
              {result.timeline.map(
                (t) =>
                  cue.candidates.some((c) => c.assetId === t.assetId) && (
                    <button
                      className="secondary-button"
                      key={t.label}
                      aria-pressed={(revealed || madeDecision) && cue.selectedAssetId === t.assetId}
                      onClick={() => {
                        setMadeDecision(true);
                        decide(t.assetId);
                      }}
                    >
                      {(revealed || madeDecision) && cue.selectedAssetId === t.assetId ? 'Kept' : 'Keep'} {t.label}
                    </button>
                  ),
              )}
              <button
                className="secondary-button"
                aria-pressed={(revealed || madeDecision) && cue.decision === 'rejected'}
                onClick={() => {
                  setMadeDecision(true);
                  decide();
                }}
              >
                Reject all
              </button>
            </div>
          )}
          {end !== undefined && (
            <small>
              Selection · {at.toFixed(3)}–{end.toFixed(3)} s
            </small>
          )}
          {revealed && cue.recommendation && (
            <p>
              <b>Recommendation</b> · {cue.recommendation}
            </p>
          )}
          {visibleNotes.map((n) => (
            <div className="compare-row" key={n.id}>
              <button
                className="secondary-button"
                onClick={() => {
                  mark(n.atSeconds, n.endSeconds);
                  setLayer(String(n.layer ?? 'mix'));
                }}
              >
                {n.label} · {n.atSeconds.toFixed(3)} s
              </button>
              <span>
                {[n.origin, n.model, n.transport, n.kind].filter(Boolean).join(' · ')} {n.replyTo && '↳'} {n.text}{' '}
                {n.uncertainty && <em>{n.uncertainty}</em>} {n.proposedChange && <b>{n.proposedChange}</b>}{' '}
                {notes.some((r) => r.kind === 'resolve' && r.replyTo === n.id) && '✓ Resolved'}
              </span>
              {!locked && (
                <button
                  className="secondary-button"
                  onClick={() => {
                    mark(n.atSeconds, n.endSeconds);
                    setLayer(String(n.layer ?? 'mix'));
                    setReply(n.id);
                  }}
                >
                  Reply / resolve
                </button>
              )}
            </div>
          ))}
          {!locked && (
            <div className="compare-row">
              <label>
                Mark (s)
                <input type="number" min="0" step=".001" value={at} onChange={(e) => mark(+e.target.value, end)} />
              </label>
              <label>
                End (s)
                <input
                  type="number"
                  placeholder="Point"
                  min="0"
                  step=".001"
                  value={end ?? ''}
                  onChange={(e) => setEnd(e.target.value ? +e.target.value : undefined)}
                />
              </label>
              {result.recipe?.mode === 'scene' && (
                <select aria-label="Scene layer" value={layer} onChange={(e) => setLayer(e.target.value)}>
                  <option value="mix">Whole mix</option>
                  {(result.recipe.triggers ?? [0]).map((t, i) => (
                    <option key={i} value={i}>
                      Hit {i + 1} · {t}s
                    </option>
                  ))}
                </select>
              )}
              <select aria-label="Feedback type" value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="comment">Comment</option>
                <option value="change">Ask for a change</option>
                <option value="tie">Too close to call</option>
                {reply && <option value="resolve">Resolve</option>}
              </select>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={reply ? 'Reply…' : 'What should stay or change?'}
              />
              <button className="secondary-button" disabled={dirty || busy} onClick={() => void post()}>
                {dirty ? 'Save review to comment' : 'Save note'}
              </button>
              {reply && (
                <button
                  className="secondary-button"
                  onClick={() => {
                    setReply(undefined);
                    setKind('comment');
                  }}
                >
                  Cancel reply
                </button>
              )}
              {ask && (
                <button
                  className="secondary-button"
                  disabled={dirty || busy || !!note || !revealed}
                  onClick={() =>
                    ask(
                      `Review the saved feedback on cue ${cue.key}, review ${reviewId} revision ${board.revision}. Listen to comparison ${cue.comparisonId} and the marked ranges if supported. Selected interval in comparison seconds: ${at} to ${end ?? 'point only'}. Saved note IDs: ${notes.map((n) => n.id).join(', ') || 'none'}. Suggest a revision. Keep the existing decisions.`,
                    )
                  }
                >
                  Send feedback to chat
                </button>
              )}
            </div>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {!locked && (!cue.comparisonId || revealed) && !original && (
        <details>
          <summary>{cue.comparisonId ? 'Edit comparison' : 'Compare excerpts'}</summary>
          {fields}
          {cue.recommendation && (
            <small>
              Preparing a new order or edit clears this recommendation. Saved notes stay with the previous comparison.
            </small>
          )}
          <CompareEditor
            key={result?.comparisonId}
            assets={assets}
            choices={choices}
            projectId={projectId}
            locked={locked}
            initial={result?.recipe}
            save={(comparisonId) => change({ comparisonId, recommendation: undefined })}
          />
          {cue.comparisonId && (
            <button
              className="secondary-button"
              onClick={() => change({ comparisonId: undefined, recommendation: undefined })}
            >
              Detach comparison
            </button>
          )}
        </details>
      )}
    </div>
  );
}
