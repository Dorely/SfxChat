import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Asset, Snapshot, TrimInput } from '../shared/types';
import type { Recipe, Comparison, Annotation } from '../shared/listening';
import { audioUrl, CompareEditor } from './Comparison';
import { workbench } from './workbench';
import { usePlayer } from './audition';

interface Selection {
  assetId: string;
  region?: TrimInput;
  reference?: boolean;
}
type Moment = Annotation & { reviewId: string };
interface Actions {
  moments: Map<string, Moment[]>;
  picks: Selection[];
  add(item: Selection): void;
  ask?(text: string): void;
  open(id: string): void;
  snapshot: Snapshot;
}
const Context = createContext<Actions | null>(null);

export function ListeningActions({
  children,
  snapshot,
  open,
  ask,
}: {
  children: ReactNode;
  snapshot: Snapshot;
  open(id: string): void;
  ask?(text: string): void;
}) {
  const [picks, setPicks] = useState<Selection[]>([]),
    [editing, setEditing] = useState(false);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState('Which version works better?');
  const projectId = snapshot.activeProjectId;
  const player = usePlayer();
  useEffect(() => {
    setPicks([]);
    setEditing(false);
    setError('');
  }, [projectId]);
  const moments = useMemo(() => {
    const byAsset = new Map<string, Moment[]>();
    for (const review of snapshot.reviews)
      for (const n of review.annotations ?? []) {
        if (!byAsset.has(n.assetId)) byAsset.set(n.assetId, []);
        byAsset.get(n.assetId)!.push({ ...n, reviewId: review.id });
      }
    return byAsset;
  }, [snapshot.reviews]);
  const choices = picks.flatMap((p) => snapshot.assets.filter((a) => a.id === p.assetId));
  const add = (item: Selection) => {
    const current = picks.filter((p) => !(item.reference && p.reference));
    const index = current.findIndex(
      (p) => p.assetId === item.assetId && JSON.stringify(p.region) === JSON.stringify(item.region),
    );
    const next = index >= 0 ? current.filter((_, i) => i !== index) : current;
    if (index < 0 || item.reference) next.push(item);
    if (next.length <= 3) setPicks(next);
  };
  const save = async (comparisonId: string, items: Recipe['items']) => {
    setBusy(true);
    setError('');
    try {
      const ids = [...new Set(items.map((t) => t.assetId))];
      const referenceId =
        ids.length > 1 ? picks.find((p) => p.reference && ids.includes(p.assetId))?.assetId : undefined;
      const candidates = ids.filter((id) => id !== referenceId).map((assetId) => ({ assetId }));
      const board = await workbench<{ id: string }>('review_create', {
        projectId,
        open: false,
        content: {
          title: question.trim().slice(0, 100) || 'Listening comparison',
          cues: [{ key: 'comparison', label: 'Compare takes', question, referenceId, candidates, comparisonId }],
        },
      });
      setPicks([]);
      setEditing(false);
      open(board.id);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const initial: Recipe = {
    mode: 'sequence',
    gapMs: 400,
    aligned: false,
    levels: 'original',
    labels: 'named',
    items: picks.map((p) => ({
      assetId: p.assetId,
      channel: 'mono',
      gainDb: 0,
      startSeconds: p.region?.startSeconds ?? 0,
      endSeconds: p.region?.endSeconds,
      fadeInMs: p.region?.fadeInMs ?? 0,
      fadeOutMs: p.region?.fadeOutMs ?? 0,
    })),
  };
  return (
    <Context.Provider value={{ picks, add, open, ask, snapshot, moments }}>
      {children}
      {!!picks.length && (
        <div className="listening-tray">
          {choices.map((a, i) => (
            <button key={i} className="secondary-button" onClick={() => setPicks(picks.filter((_, j) => i !== j))}>
              {picks[i]?.reference ? 'Ref · ' : ''}
              {a.name} ×
            </button>
          ))}
          <button
            className="primary-button"
            disabled={picks.length < 2}
            onClick={() => {
              player.stop();
              setEditing(true);
            }}
          >
            Compare {picks.length}/3
          </button>
        </div>
      )}
      {editing && choices.length >= 2 && (
        <div className="listening-overlay">
          <section className="comparison" role="dialog" aria-modal="true" aria-label="Prepare comparison">
            <div className="compare-row">
              <strong>Compare excerpts</strong>
              <button disabled={busy} className="secondary-button" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </div>
            <label>
              Listening question
              <input value={question} onChange={(e) => setQuestion(e.target.value)} />
            </label>
            <small>
              Choose two or three excerpts totaling up to 30 seconds including gaps. Preparing opens a new review
              without playback.
            </small>
            <CompareEditor
              choices={[...new Set(choices)]}
              projectId={projectId}
              assets={snapshot.assets}
              save={save}
              locked={busy}
              initial={initial}
            />
            {error && <p role="alert">{error}</p>}
          </section>
        </div>
      )}
    </Context.Provider>
  );
}

export function CardActions({
  asset,
  region,
  close,
  showNotes = false,
}: {
  asset: Asset;
  region?: TrimInput;
  close?(): void;
  showNotes?: boolean;
}) {
  const context = useContext(Context);
  const player = usePlayer();
  const [error, setError] = useState('');
  const token = useRef(0);
  useEffect(
    () => () => {
      token.current++;
    },
    [],
  );
  if (!context) return null;
  const { picks, add, ask, snapshot } = context;
  const picked = picks.some((p) => p.assetId === asset.id && JSON.stringify(p.region) === JSON.stringify(region));
  const notes = showNotes ? (context.moments.get(asset.id) ?? []) : [];
  const { name, loop, introStartSeconds, ...options } = region ?? {};
  const input = loop ? { loopSeam: options } : options;
  async function audition(note: (typeof notes)[number]) {
    player.stop();
    const idle = player.getSnapshot(),
      serial = ++token.current;
    try {
      const mix = note.layer === 'mix';
      const result = await workbench<Comparison>(mix ? 'audio_compare' : 'audio_listen', {
        projectId: snapshot.activeProjectId,
        ...(mix
          ? { comparisonId: note.comparisonId }
          : { id: asset.id, input: { reviewId: note.reviewId, annotationId: note.id } }),
      });
      if (token.current !== serial || document.hidden || player.getSnapshot() !== idle) return;
      const url = audioUrl(result.media!.data);
      try {
        await player.play(
          {
            url,
            key: note.id,
            gainDb: 0,
            loop: false,
            endAt: mix ? (note.endSeconds ?? note.atSeconds + 1) : undefined,
          },
          mix ? Math.max(0, note.atSeconds - 0.5) : 0,
        );
      } finally {
        URL.revokeObjectURL(url);
        player.forget(url);
      }
    } catch (e) {
      setError(String(e));
    }
  }
  return (
    <details className="sound-actions" onClick={(e) => e.stopPropagation()}>
      <summary>
        {region ? 'Use selection' : 'Compare & discuss'}
        {notes.length ? ' · ' + notes.length + ' notes' : ''}
      </summary>
      <div className="compare-row">
        {!loop && (
          <button
            className="secondary-button"
            disabled={!picked && picks.length >= 3}
            onClick={() => {
              add({ assetId: asset.id, region });
              close?.();
            }}
          >
            {picked ? 'Remove from comparison' : 'Add to comparison'}
          </button>
        )}
        {!loop && (
          <button
            className="secondary-button"
            disabled={picks.length >= 3 && !picks.some((p) => p.reference)}
            onClick={() => {
              add({ assetId: asset.id, region, reference: true });
              close?.();
            }}
          >
            Use as reference
          </button>
        )}
        {ask && (
          <button
            className="secondary-button"
            onClick={() => {
              ask(
                'Listen to ' +
                  (loop ? 'this loop seam' : region ? 'this selection' : 'this sound') +
                  ' using audio_listen if available. Asset ' +
                  asset.id +
                  ' · ' +
                  JSON.stringify(input),
              );
              close?.();
            }}
          >
            Ask about {region ? 'selection' : 'sound'}
          </button>
        )}
      </div>
      {notes.map((n) => (
        <div key={n.id} className="moment">
          <button className="secondary-button" onClick={() => void audition(n)}>
            ▶ {(n.sourceFrame / n.sampleRate).toFixed(2)} s{n.layer === 'mix' ? ' in scene' : ''}
          </button>{' '}
          {n.origin} · {n.text}
        </div>
      ))}
      {!!notes.length && (
        <button
          className="secondary-button"
          onClick={() => {
            token.current++;
            player.stop();
          }}
        >
          Stop
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}

export function ReviewLink({ comparisonId }: { comparisonId: string }) {
  const context = useContext(Context);
  const board = context?.snapshot.reviews.find((r) => r.cues.some((c) => c.comparisonId === comparisonId));
  return board ? (
    <button className="secondary-button" onClick={() => context?.open(board.id)}>
      Open {board.title}
    </button>
  ) : null;
}
