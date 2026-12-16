import { z } from "zod";
import { uniform } from "./performance";
import type { Instrument } from "./arrangement";

export const partialSchema = z
  .object({
    ratio: z.number().min(0.05).max(64),
    gain: z.number().min(0).max(1),
    endGain: z.number().min(0).max(1).optional().describe("Amplitude at morph 1. Defaults to gain."),
    decay: z
      .number()
      .min(0)
      .max(60)
      .default(0)
      .describe("Exponential time constant in seconds, zero sustains."),
    phase: z.number().min(0).max(1).default(0),
  })
  .strict();
export const defaultPartials: PartialTone[] = [
  { ratio: 1, gain: 0.8, endGain: 0.4, phase: 0, decay: 0 },
  { ratio: 2, gain: 0.2, endGain: 0.55, phase: 0, decay: 0 },
  { ratio: 3, gain: 0, endGain: 0.35, phase: 0, decay: 0 },
];
export type PartialTone = z.infer<typeof partialSchema>;
export const motionUnits = {
  pitch: ["semitones", 96],
  gain: ["linear offset", 2],
  pan: ["balance", 1],
  cutoff: ["octaves", 10],
  fmIndex: ["index", 20],
  morph: ["blend", 1],
  pulseWidth: ["fraction", 1],
  position: ["region fraction", 1],
} as const;
export type Target = keyof typeof motionUnits;
export const routeSchema = z
  .object({
    source: z.enum(["curve", "sine", "triangle", "hold", "drift", "random", "velocity", "key", "touch"]),
    target: z.enum(Object.keys(motionUnits) as Target[]),
    depth: z.number().min(-96).max(96),
    clock: z.enum(["seconds", "note"]).default("seconds").describe("Seconds or fractions of the held note."),
    rate: z.number().min(0.01).max(100).default(1),
    delay: z.number().min(0).max(60).default(0),
    phase: z.number().min(0).max(1).default(0),
    points: z
      .array(
        z
          .object({
            at: z.number().min(0).max(600),
            value: z.number().min(-1).max(1),
            power: z
              .number()
              .min(0.05)
              .max(16)
              .default(1)
              .describe("Exponent of the segment leaving this point."),
          })
          .strict(),
      )
      .min(2)
      .max(64)
      .optional(),
  })
  .strict();
export type Route = z.infer<typeof routeSchema>;
export function targetsFor(ins: Instrument): Target[] {
  if (ins.type === "soundfont") return [];
  const targets: Target[] = ["gain", "pan"];
  if (ins.type !== "noise") targets.push("pitch");
  if (ins.type !== "sampler" && ins.type !== "granular") targets.push("cutoff");
  if (ins.type === "granular") targets.push("position");
  if (ins.type === "fm") targets.push("fmIndex");
  if (ins.type === "additive") targets.push("morph");
  if (ins.type === "subtractive" && ins.waveform === "square") targets.push("pulseWidth");
  return targets;
}
export function validateMotion(ins: Instrument) {
  if (ins.partials && ins.type !== "additive") throw new Error("Partials require an additive instrument.");
  for (const route of ins.motion ?? []) {
    if (!targetsFor(ins).includes(route.target))
      throw new Error(`Unsupported motion target ${route.target} for ${ins.type}.`);
    const [unit, max] = motionUnits[route.target];
    if (Math.abs(route.depth) > max)
      throw new Error(`Motion depth for ${route.target} must be within ±${max} ${unit}.`);
    if (route.source === "curve") {
      if (
        !route.points ||
        route.points[0].at !== 0 ||
        route.points.some((p, i, a) => i > 0 && p.at <= a[i - 1].at)
      )
        throw new Error("Motion curves must start at zero with strictly increasing times.");
    } else if (route.points) throw new Error("Only curves use motion points.");
  }
}

export function routeValue(
  route: Route,
  elapsed: number,
  held: number,
  pitch: number,
  velocity: number,
  seed: number,
  touch = 0,
) {
  const time = (route.clock === "note" ? elapsed / Math.max(1e-6, held) : elapsed) - route.delay;
  if (time < 0) return 0;
  const cycle = time * route.rate + route.phase;
  const index = Math.floor(cycle),
    phase = cycle - index;
  switch (route.source) {
    case "velocity":
      return Math.min(1, velocity);
    case "touch":
      return touch;
    case "key":
      return (pitch - 60) / 60;
    case "random":
      return uniform(seed, 0) * 2 - 1;
    case "sine":
      return Math.sin(phase * 2 * Math.PI);
    case "triangle":
      return 1 - 4 * Math.abs(phase - 0.5);
    case "hold":
      return uniform(seed, index) * 2 - 1;
    case "drift": {
      const a = uniform(seed, index),
        b = uniform(seed, index + 1);
      return (a + (b - a) * phase * phase * (3 - 2 * phase)) * 2 - 1;
    }
    case "curve": {
      const points = route.points!;
      let lo = 0,
        hi = points.length;
      while (hi - lo > 1) {
        const mid = (hi + lo) >>> 1;
        if (points[mid].at <= time) lo = mid;
        else hi = mid;
      }
      const a = points[lo],
        b = points[hi];
      return b ? a.value + (b.value - a.value) * Math.pow((time - a.at) / (b.at - a.at), a.power) : a.value;
    }
  }
}
