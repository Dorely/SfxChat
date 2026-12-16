import { memo, useMemo, useState } from "react";
import type { Arrangement, Track } from "../shared/arrangement";
import { generatorSchema, generateNotes, pulseMask, type Generator } from "../shared/pattern-generator";
import { performanceSchema, type Performance } from "../shared/performance";
import { StudioNumber as NumberBox } from "./StudioNumber";
import { transformSchema, transformPattern } from "../shared/arrangement-operations";

type Pattern = Arrangement["patterns"][number];
const initial = generatorSchema.parse({
  phrases: [
    { pitches: [60, 64, 67, 71], steps: 8 },
    { pitches: [57, 60, 64, 67], steps: 8 },
  ],
  rhythm: "X.x2x-x.",
  order: "bounce",
});
function list(text: string) {
  return text.trim() ? text.trim().split(/[ ,]+/).map(Number) : [];
}
const Sketch = memo(function Sketch({ notes, length }: ReturnType<typeof generateNotes>) {
  const high = Math.max(...notes.map((n) => n.pitch)),
    low = Math.min(...notes.map((n) => n.pitch));
  const height = Math.min(14, 90 / (high - low + 1));
  return (
    <>
      <svg
        className="gen-sketch"
        viewBox="0 0 800 102"
        preserveAspectRatio="none"
        role="img"
        aria-label={`${notes.length} generated notes from MIDI ${low} to ${high}`}
      >
        {Array.from({ length: 16 }, (_, i) => (
          <path key={i} d={`M${50 * i} 0v102`} stroke="var(--line)" />
        ))}
        {notes.map((n) => (
          <rect
            key={n.id}
            x={(n.start * 800) / length}
            y={51 - height / 2 + ((high + low) / 2 - n.pitch) * height}
            width={Math.max(1, (n.duration * 800) / length)}
            height={Math.max(0.6, height * 0.8)}
            rx="1"
            fill="currentColor"
            opacity={0.25 + 0.75 * n.velocity}
          />
        ))}
      </svg>
      <div className="gen-caption">
        {notes.length} notes · {Number(length.toFixed(5))} beats · MIDI {low}–{high}
      </div>
    </>
  );
});

function build(g: Generator, pitches: string[], motif: string) {
  const parsed = generatorSchema.safeParse({
    ...g,
    strum: g.order === "chord" ? g.strum : 0,
    motif: list(motif),
    phrases: g.phrases.map((p, i) => ({ ...p, pitches: list(pitches[i]) })),
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue.path.join(" · ") + " — " + issue.message };
  }
  try {
    return { value: { ...generateNotes(parsed.data), generator: parsed.data } };
  } catch (error) {
    return { error: String(error) };
  }
}

export function PatternDesigner({
  pattern,
  track,
  length,
  apply,
}: {
  pattern?: Pattern;
  track?: Track;
  length: number;
  apply: (data: Pick<Pattern, "generator" | "length" | "notes">, replace: boolean, place?: number) => void;
}) {
  const source = pattern?.generator ?? initial;
  const [g, set] = useState(source);
  const [pitches, setPitches] = useState(source.phrases.map((p) => p.pitches.join(" ")));
  const [motif, setMotif] = useState(source.motif.join(" "));
  const [grid, setGrid] = useState(16),
    [hits, setHits] = useState(5),
    [rotate, setRotate] = useState(0);
  const [place, setPlace] = useState(0);
  const [open, setOpen] = useState(false);
  const preview = useMemo(() => (open ? build(g, pitches, motif) : undefined), [open, g, pitches, motif]);
  const value = preview?.value;
  const update = (values: Partial<Generator>) => set({ ...g, ...values });
  const fields = (keys: [keyof Generator, string, number?, number?, number?][]) =>
    keys.map(([key, label, min, max, step]) => (
      <NumberBox
        key={key}
        value={g[key] as number}
        label={label}
        min={min}
        max={max}
        step={step}
        change={(v) => update({ [key]: v })}
      />
    ));
  return (
    <details className="gen-panel" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        Pattern generator <small>{pattern?.generator ? "Edit recipe" : "Write a new phrase"}</small>
      </summary>
      {open && (
        <>
          <p>
            Each row supplies pitches for a number of steps. Pitch order restarts on each row. Rhythm runs
            across rows.
          </p>
          {g.phrases.map((phrase, i) => (
            <div className="arr-row" key={i}>
              <label className="gen-wide">
                MIDI pitches · {i + 1}
                <input
                  value={pitches[i]}
                  onChange={(e) => setPitches(pitches.map((p, j) => (i === j ? e.target.value : p)))}
                />
              </label>
              <NumberBox
                label="Steps"
                min={1}
                max={1024}
                step={1}
                value={phrase.steps}
                change={(steps) =>
                  update({ phrases: g.phrases.map((p, j) => (j === i ? { ...p, steps } : p)) })
                }
              />
              <button
                disabled={g.phrases.length === 1}
                onClick={() => {
                  setPitches(pitches.filter((_, j) => i !== j));
                  update({ phrases: g.phrases.filter((_, j) => i !== j) });
                }}
              >
                Remove row
              </button>
            </div>
          ))}
          <div className="arr-row">
            <button
              disabled={g.phrases.length >= 128}
              onClick={() => {
                setPitches([...pitches, pitches.at(-1)!]);
                update({ phrases: [...g.phrases, g.phrases.at(-1)!] });
              }}
            >
              Add row
            </button>
            <label>
              Pitch order
              <select
                value={g.order}
                onChange={(e) => update({ order: e.target.value as Generator["order"] })}
              >
                {generatorSchema.shape.order.removeDefault().options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </label>
            {fields([["step", "Beats per step", 1 / 128, 16, 0.125]])}
            <label>
              <input
                type="checkbox"
                checked={g.voiceLead}
                onChange={(e) => update({ voiceLead: e.target.checked })}
              />
              Nearest inversions
            </label>
            {g.order === "motif" && (
              <label className="gen-wide">
                Pitch indices · 0 is first, wrap by octave
                <input value={motif} onChange={(e) => setMotif(e.target.value)} />
              </label>
            )}
            {g.order === "chord" && fields([["strum", "Strum ±", -0.95, 0.95]])}
          </div>
          <div className="arr-row">
            <label className="gen-wide">
              Rhythm · x hit, X accent, . rest, – extend, 2–8 roll
              <input
                className="gen-mask"
                value={g.rhythm}
                maxLength={256}
                onChange={(e) => update({ rhythm: e.target.value.replace(/\s/g, "").replace(/–/g, "-") })}
              />
            </label>
          </div>
          <div className="gen-grid">
            {Array.from(g.rhythm).map((symbol, i) => (
              <button
                key={i}
                aria-label={`Step ${i + 1} · ${symbol}`}
                data-hit={symbol}
                onClick={() =>
                  update({
                    rhythm:
                      g.rhythm.slice(0, i) +
                      (symbol === "." ? "x" : symbol === "x" ? "X" : ".") +
                      g.rhythm.slice(i + 1),
                  })
                }
              >
                {symbol}
              </button>
            ))}
          </div>
          <details>
            <summary>Evenly distribute hits</summary>
            <div className="arr-row">
              <NumberBox label="Grid steps" value={grid} min={1} max={256} step={1} change={setGrid} />
              <NumberBox label="Hits" value={hits} min={1} max={grid} step={1} change={setHits} />
              <NumberBox label="Rotate" value={rotate} min={-256} max={256} step={1} change={setRotate} />
              <button
                disabled={
                  ![grid, hits, rotate].every(Number.isInteger) || grid > 256 || hits > grid || hits < 1
                }
                onClick={() => update({ rhythm: pulseMask(grid, hits, rotate) })}
              >
                Set rhythm
              </button>
            </div>
          </details>
          <div className="arr-row">
            {fields([
              ["gate", "Gate", 0.01, 4],
              ["swing", "Swing", -0.9, 0.9],
              ["velocity", "Velocity", 0.001],
              ["accent", "Accent boost"],
              ["chance", "Hit chance"],
              ["timing", "Timing ± step", 0, 0.45],
              ["dynamics", "Velocity ±"],
              ["seed", "Score seed", 1, 2147483647, 1],
            ])}
            <button onClick={() => update({ seed: (g.seed % 2147483647) + 1 })}>Next seed</button>
          </div>
          {value ? (
            <Sketch {...value} />
          ) : (
            <p className="arr-error" role="alert">
              {preview?.error}
            </p>
          )}
          <div className="arr-row">
            {track && (
              <>
                <NumberBox label="Start beat" value={place} max={length} step={0.25} change={setPlace} />
                <button
                  className="primary-button"
                  disabled={!value || place < 0 || place + value.length > length + 1e-6}
                  onClick={() => value && apply(value, false, place)}
                >
                  Add to {track.name}
                </button>
              </>
            )}
            <button disabled={!value} onClick={() => value && apply(value, false)}>
              New pattern only
            </button>
            {pattern && (
              <button disabled={!value} onClick={() => value && apply(value, true)}>
                Replace notes in {pattern.name}
              </button>
            )}
          </div>
          {track && value && place + value.length > length + 1e-6 && (
            <p>Extend the arrangement or shorten the phrase to place this clip.</p>
          )}
          <p>
            Replacing writes the whole pattern, including hand edits. Existing clips keep their length. Save a
            new pattern to keep both versions.
          </p>
        </>
      )}
    </details>
  );
}

const transforms = {
  transpose: ["Semitones", 12],
  repeat: ["", 0],
  sequence: ["Semitone step", 2],
  rhythm: ["Time factor", 0.5],
  quantize: ["", 0],
  swing: ["Swing ± grid", 0.15],
  humanize: ["Timing span", 0.02],
  retrograde: ["", 0],
  invert: ["", 0],
  rotate: ["Shift beats", 0.5],
  degree: ["Scale steps", 2],
  velocityRamp: ["Velocity change", 0.2],
  articulation: ["Gate factor", 0.65],
} as const;
export function TransformEditor({
  draft,
  pattern,
  apply,
}: {
  draft: Arrangement;
  pattern: Pattern;
  apply: (p: Pattern) => void;
}) {
  const [input, setInput] = useState(() =>
    transformSchema.parse({ patternId: pattern.id, mode: "transpose", amount: 12 }),
  );
  const [error, setError] = useState("");
  const { mode, scale } = input;
  const submit = (copy: boolean) => {
    try {
      const id = copy ? crypto.randomUUID() : pattern.id;
      const result = transformPattern(
        draft,
        transformSchema.parse({
          ...input,
          patternId: pattern.id,
          copyId: copy ? id : undefined,
        }),
      );
      setError("");
      apply(result.patterns.find((p) => p.id === id)!);
    } catch (e) {
      setError(String(e));
    }
  };
  return (
    <>
      <h3>Transform pattern</h3>
      <div className="arr-row">
        <label>
          Transformation
          <select
            value={mode}
            onChange={(e) => {
              const mode = e.target.value as keyof typeof transforms;
              setInput({ ...input, mode, amount: transforms[mode][1] });
              setError("");
            }}
          >
            {transformSchema.shape.mode.options.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        {transforms[mode][0] && (
          <NumberBox
            label={transforms[mode][0]}
            value={input.amount}
            min={-96}
            max={96}
            step={["transpose", "sequence", "degree"].includes(mode) ? 1 : 0.01}
            change={(amount) => setInput({ ...input, amount })}
          />
        )}
        {mode === "invert" && (
          <NumberBox
            label="Axis pitch"
            value={input.axis}
            max={127}
            step={1}
            change={(axis) => setInput({ ...input, axis })}
          />
        )}
        {["quantize", "swing"].includes(mode) && (
          <NumberBox
            label="Grid beats"
            value={input.grid}
            min={1 / 64}
            max={4}
            step={1 / 16}
            change={(grid) => setInput({ ...input, grid })}
          />
        )}
        {["repeat", "sequence"].includes(mode) && (
          <NumberBox
            label="Repeats"
            value={input.repeats}
            min={1}
            max={32}
            step={1}
            change={(repeats) => setInput({ ...input, repeats })}
          />
        )}
        {mode === "humanize" && (
          <NumberBox
            label="Transform seed"
            value={input.seed}
            min={1}
            max={2147483647}
            step={1}
            change={(seed) => setInput({ ...input, seed })}
          />
        )}
      </div>
      {mode === "degree" && (
        <div className="arr-row">
          {["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"].map((n, i) => (
            <label key={n}>
              <input
                type="checkbox"
                checked={scale.includes(i)}
                disabled={scale.length === 1 && scale[0] === i}
                onChange={(e) =>
                  setInput({
                    ...input,
                    scale: e.target.checked ? [...scale, i] : scale.filter((p) => p !== i),
                  })
                }
              />
              {n}
            </label>
          ))}
        </div>
      )}
      {error && (
        <div role="alert" className="arr-error">
          {error}
        </div>
      )}
      <div className="arr-row">
        <button onClick={() => submit(true)}>Transform a copy</button>
        <button onClick={() => submit(false)}>Apply to this pattern</button>
      </div>
    </>
  );
}

export function PerformanceEditor({
  performance: p,
  seed,
  fixedSeed,
  setFixedSeed,
  change,
}: {
  performance?: Performance;
  seed: number;
  fixedSeed?: number;
  setFixedSeed: (value?: number) => void;
  change: (next?: Performance) => void;
}) {
  const update = (patch: Partial<Performance>) => change({ ...p!, ...patch });
  return (
    <details className="gen-panel">
      <summary>
        Performance variation{" "}
        <small>
          {p ? "Enabled" : "Off"}
          {fixedSeed ? " · Seed locked" : ""}
        </small>
      </summary>
      <p>
        Each render seed can change pattern notes. Chords move together. Use the same group on layered tracks
        with the same seed to share choices at matching beats.
      </p>
      <div className="arr-row">
        <label>
          <input
            type="checkbox"
            checked={fixedSeed !== undefined}
            onChange={(e) => setFixedSeed(e.target.checked ? seed : undefined)}
          />
          Lock track seed
        </label>
        {fixedSeed !== undefined && (
          <NumberBox
            label="Fixed seed"
            value={fixedSeed}
            min={1}
            max={2147483647}
            step={1}
            change={setFixedSeed}
          />
        )}
      </div>
      <p>Lock the performance, random motion, noise and grains on this track across takes.</p>
      {p ? (
        <>
          <div className="arr-row">
            <NumberBox label="Hit chance" value={p.chance} change={(chance) => update({ chance })} />
            <NumberBox label="Timing ± beats" value={p.timing} change={(timing) => update({ timing })} />
            <NumberBox label="Velocity ±" value={p.dynamics} change={(dynamics) => update({ dynamics })} />
            <NumberBox
              label="Gate ± fraction"
              value={p.gate}
              max={0.95}
              change={(gate) => update({ gate })}
            />
            <label>
              Group
              <input
                maxLength={80}
                value={p.group ?? ""}
                onChange={(e) => update({ group: e.target.value || undefined })}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={p.protect !== undefined}
                onChange={(e) => update({ protect: e.target.checked ? 0.85 : undefined })}
              />
              Protect accents
            </label>
            {p.protect !== undefined && (
              <NumberBox
                label="Lock velocity ≥"
                value={p.protect}
                change={(protect) => update({ protect })}
              />
            )}
          </div>
          <div className="arr-row">
            {p.transpose.map((v, i) => (
              <NumberBox
                key={i}
                label={`Semitones · ${i + 1}`}
                min={-48}
                max={48}
                step={1}
                value={v}
                change={(value) => update({ transpose: p.transpose.map((n, j) => (i === j ? value : n)) })}
              />
            ))}
            <button
              disabled={p.transpose.length >= 32}
              onClick={() => update({ transpose: [...p.transpose, 0] })}
            >
              Add choice
            </button>
            <button
              disabled={p.transpose.length < 2}
              onClick={() => update({ transpose: p.transpose.slice(0, -1) })}
            >
              Remove last
            </button>
          </div>
          <button onClick={() => change()}>Disable variation</button>
        </>
      ) : (
        <button onClick={() => change(performanceSchema.parse({ dynamics: 0.08, timing: 0.01 }))}>
          Enable variation
        </button>
      )}
    </details>
  );
}
