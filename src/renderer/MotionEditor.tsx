import type { Instrument } from "../shared/arrangement";
import {
  defaultPartials,
  motionUnits,
  routeSchema,
  routeValue,
  targetsFor,
  type PartialTone,
  type Route,
  type Target,
} from "../shared/modulation";

import { StudioNumber as Value } from "./StudioNumber";
function Spectrum({ tones, change }: { tones: PartialTone[]; change: (tones: PartialTone[]) => void }) {
  const update = (i: number, patch: Partial<PartialTone>) =>
    change(tones.map((t, j) => (i === j ? { ...t, ...patch } : t)));
  return (
    <details className="gen-panel">
      <summary>
        Partial spectrum <small>{tones.length} tones</small>
      </summary>
      <p>
        Blend from A to B with Morph. Ratio multiplies note frequency. Decay is in seconds, with 0 for
        sustain. Phase is in cycles. Watch the mix level as you add tones.
      </p>
      <div className="gen-spectrum">
        {tones.map((t, i) => (
          <div key={i} title={`Ratio ${t.ratio} · A ${t.gain} · B ${t.endGain ?? t.gain}`}>
            <i style={{ height: t.gain * 72 }} />
            <i style={{ height: (t.endGain ?? t.gain) * 72 }} />
            <span>{t.ratio}×</span>
          </div>
        ))}
      </div>
      {tones.map((t, i) => (
        <div className="arr-row" key={i}>
          <Value
            label={`Ratio · ${i + 1}`}
            value={t.ratio}
            min={0.05}
            max={64}
            change={(ratio) => update(i, { ratio })}
          />
          <Value label="A level" value={t.gain} change={(gain) => update(i, { gain })} />
          <Value label="B level" value={t.endGain ?? t.gain} change={(endGain) => update(i, { endGain })} />
          <Value label="Decay" value={t.decay} max={60} change={(decay) => update(i, { decay })} />
          <Value label="Phase" value={t.phase} change={(phase) => update(i, { phase })} />
          <button disabled={tones.length < 2} onClick={() => change(tones.filter((_, j) => i !== j))}>
            Remove tone
          </button>
        </div>
      ))}
      <button
        disabled={tones.length >= 24}
        onClick={() => change([...tones, { ratio: tones.length + 1, gain: 0.1, decay: 0, phase: 0 }])}
      >
        Add partial
      </button>
    </details>
  );
}

const curve: Route["points"] = [
  { at: 0, value: 1, power: 1 },
  { at: 0.25, value: 0, power: 1 },
];
function MotionGraph({ route }: { route: Route }) {
  const span = route.delay + (route.points?.at(-1)?.at || 2 / Math.max(0.01, route.rate));
  const points = Array.from({ length: 257 }, (_, i) => {
    const y = routeValue(route, (span * i) / 256, 1, 60, 1, 97);
    return `${i * 3},${40 - y * 35}`;
  });
  return (
    <svg
      className="gen-curve"
      viewBox="0 0 768 80"
      preserveAspectRatio="none"
      role="img"
      aria-label="Modulation source before depth, with illustrative random values"
    >
      <path d="M0 40h768" stroke="var(--line-strong)" />
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function MotionEditor({
  instrument,
  change,
}: {
  instrument: Instrument;
  change: (patch: Partial<Instrument>) => void;
}) {
  const targets = targetsFor(instrument);
  if (!targets.length) return null;
  const routes = instrument.motion ?? [];
  const update = (i: number, patch: Partial<Route>) =>
    change({ motion: routes.map((r, j) => (i === j ? { ...r, ...patch } : r)) });
  return (
    <>
      {instrument.type === "additive" && (
        <Spectrum
          tones={instrument.partials ?? defaultPartials}
          change={(partials) => change({ partials })}
        />
      )}
      <h3>Note motion · {routes.length} / 12</h3>
      <p className="gen-caption">
        Each note starts its own modulation. Depth adds to the base setting. Random picks once per note, hold
        steps between values and drift glides.
      </p>
      {routes.map((route, i) => {
        const [units, max] = motionUnits[route.target];
        const cyclic = ["sine", "triangle", "hold", "drift"].includes(route.source);
        const time = route.clock === "seconds" ? "s" : "notes";
        return (
          <details key={i} className="gen-panel" open>
            <summary>
              {route.source} → {route.target}{" "}
              <small>
                {route.depth} {units}
              </small>
            </summary>
            {(cyclic || route.points) && <MotionGraph route={route} />}
            <div className="arr-row">
              <label>
                Source
                <select
                  value={route.source}
                  onChange={(e) => {
                    const source = e.target.value as Route["source"];
                    update(i, { source, points: source === "curve" ? curve : undefined });
                  }}
                >
                  {routeSchema.shape.source.options.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>
                Target
                <select
                  value={route.target}
                  onChange={(e) => {
                    const target = e.target.value as Target,
                      limit = motionUnits[target][1];
                    update(i, { target, depth: Math.min(limit, Math.max(-limit, route.depth)) });
                  }}
                >
                  {targets.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <Value
                label={`Depth · ${units}`}
                value={route.depth}
                min={-max}
                max={max}
                change={(depth) => update(i, { depth })}
              />
              <label>
                Clock
                <select
                  value={route.clock}
                  onChange={(e) => update(i, { clock: e.target.value as Route["clock"] })}
                >
                  <option value="seconds">Seconds</option>
                  <option value="note">Note length</option>
                </select>
              </label>
              <Value
                label={`Delay · ${time}`}
                value={route.delay}
                max={60}
                change={(delay) => update(i, { delay })}
              />
              {cyclic && (
                <>
                  <Value
                    label={route.clock === "seconds" ? "Rate · Hz" : "Cycles / note"}
                    value={route.rate}
                    min={0.01}
                    max={100}
                    change={(rate) => update(i, { rate })}
                  />
                  <Value label="Phase" value={route.phase} change={(phase) => update(i, { phase })} />
                </>
              )}
              <button onClick={() => change({ motion: routes.filter((_, j) => i !== j) })}>
                Remove route
              </button>
            </div>
            {route.points && (
              <div>
                {route.points.map((point, j, points) => {
                  const set = (patch: Partial<typeof point>) =>
                    update(i, { points: points.map((v, k) => (j === k ? { ...v, ...patch } : v)) });
                  return (
                    <div className="arr-row" key={j}>
                      {j === 0 ? (
                        <span>Start</span>
                      ) : (
                        <Value
                          label={`Time · ${time}`}
                          value={point.at}
                          max={600}
                          step={0.001}
                          change={(at) => set({ at })}
                        />
                      )}
                      <Value label="Value" value={point.value} min={-1} change={(value) => set({ value })} />
                      {j < points.length - 1 && (
                        <Value
                          label="Curve power"
                          value={point.power}
                          min={0.05}
                          max={16}
                          step={0.05}
                          change={(power) => set({ power })}
                        />
                      )}
                      {j > 0 && (
                        <button
                          disabled={points.length < 3}
                          onClick={() => update(i, { points: points.filter((_, k) => j !== k) })}
                        >
                          Remove point
                        </button>
                      )}
                    </div>
                  );
                })}
                <button
                  disabled={route.points.length >= 64 || route.points.at(-1)!.at >= 600}
                  onClick={() =>
                    update(i, {
                      points: [
                        ...route.points!,
                        { at: Math.min(600, route.points!.at(-1)!.at + 0.25), value: 0, power: 1 },
                      ],
                    })
                  }
                >
                  Add point
                </button>
              </div>
            )}
          </details>
        );
      })}
      <button
        disabled={routes.length >= 12}
        onClick={() =>
          change({
            motion: [
              ...routes,
              routeSchema.parse(
                instrument.type === "noise"
                  ? { source: "curve", target: "cutoff", depth: -2, points: curve }
                  : { source: "sine", target: "pitch", depth: 0.15, rate: 5 },
              ),
            ],
          })
        }
      >
        Add modulation
      </button>
    </>
  );
}
