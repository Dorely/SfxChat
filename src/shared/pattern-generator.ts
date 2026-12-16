import { z } from "zod";
import type { Note } from "./arrangement";
import { uniform } from "./performance";

const unit = z.number().min(0).max(1);
export const generatorSchema = z
  .object({
    phrases: z
      .array(
        z
          .object({
            pitches: z.array(z.number().int().min(0).max(127)).min(1).max(16),
            steps: z.number().int().min(1).max(1024),
          })
          .strict(),
      )
      .min(1)
      .max(128),
    step: z
      .number()
      .min(1 / 128)
      .max(16)
      .default(0.25),
    rhythm: z
      .string()
      .regex(/^[xX.2-8-]{1,256}$/)
      .default("x")
      .describe("Repeating grid: x hit, X accent, . rest, - extend, 2..8 ratchet. Continues across phrases."),
    order: z.enum(["forward", "reverse", "bounce", "random", "walk", "motif", "chord"]).default("forward"),
    motif: z
      .array(z.number().int().min(-64).max(64))
      .min(1)
      .max(128)
      .default([0, 2, 1, 3])
      .describe("Zero-based indices into each pitch list. Wrap by octaves, including below zero."),
    voiceLead: z.boolean().default(false),
    strum: z
      .number()
      .min(-0.95)
      .max(0.95)
      .default(0)
      .describe("Signed fraction of chord slot from first to last note."),
    gate: z.number().min(0.01).max(4).default(0.85),
    swing: z.number().min(-0.9).max(0.9).default(0),
    velocity: unit.min(0.001).default(0.7),
    accent: unit.default(0.2),
    chance: unit.default(1).describe("Probability for unaccented hits. X stays locked."),
    timing: z.number().min(0).max(0.45).default(0).describe("Maximum timing jitter in fractions of a step."),
    dynamics: unit.default(0),
    seed: z.number().int().min(1).max(2147483647).default(1),
  })
  .strict();
export type Generator = z.infer<typeof generatorSchema>;

// Distribute pulses across a repeating grid. The resulting editable mask is the recipe.
export function pulseMask(steps: number, pulses: number, rotation: number) {
  return Array.from({ length: steps }, (_, i) =>
    ((((i - rotation) * pulses) % steps) + steps) % steps < pulses ? "x" : ".",
  ).join("");
}

// For each cyclic inversion, minimize total travel through an ascending sequence
// of pitches. A running prefix minimum allows open voicings without trying every
// combination of octaves. Preserve each pitch class, including octave doublings.
function nearestVoicing(pitches: number[], previous: number[]) {
  const sorted = [...pitches].sort((a, b) => a - b);
  if (!previous.length) return sorted;
  if (previous.length !== sorted.length)
    throw new Error("Voice leading needs the same number of voices in every row.");
  const classes = sorted.map((p) => p % 12).sort((a, b) => a - b);
  let best = sorted,
    distance = Infinity;
  for (let rotation = 0; rotation < classes.length; rotation++) {
    let paths: { pitch: number; cost: number; voices: number[] }[] = [{ pitch: -1, cost: 0, voices: [] }];
    for (let i = 0; i < classes.length; i++) {
      const next: typeof paths = [];
      let cursor = 0,
        cheapest: (typeof paths)[number] | undefined;
      for (let pitch = classes[(i + rotation) % classes.length]; pitch <= 127; pitch += 12) {
        while (cursor < paths.length && paths[cursor].pitch < pitch) {
          const path = paths[cursor++];
          if (!cheapest || path.cost < cheapest.cost) cheapest = path;
        }
        if (cheapest)
          next.push({
            pitch,
            cost: cheapest.cost + Math.abs(previous[i] - pitch),
            voices: [...cheapest.voices, pitch],
          });
      }
      paths = next;
    }
    for (const path of paths) {
      if (path.cost < distance) {
        distance = path.cost;
        best = path.voices;
      }
    }
  }
  if (!Number.isFinite(distance)) throw new Error("No ascending voicing fits within the MIDI range.");
  return best;
}

export function generateNotes(g: Generator): { notes: Note[]; length: number } {
  const steps = g.phrases.reduce((sum, p) => sum + p.steps, 0);
  if (steps > 10000 || steps * g.step > 32000)
    throw new Error("Reduce the phrase lengths to at most 10,000 steps and 32,000 beats.");
  if (g.strum && g.order !== "chord") throw new Error("Strum requires chord order.");
  const notes: Note[] = [];
  const length = steps * g.step;
  const beat = (i: number) => (i + (i % 2 && i < steps ? g.swing : 0)) * g.step;
  const mask = (i: number) => g.rhythm[i % g.rhythm.length];
  let base = 0,
    pitches: number[] = [];
  for (const phrase of g.phrases) {
    pitches = g.voiceLead ? nearestVoicing(phrase.pitches, pitches) : phrase.pitches;
    const count = pitches.length;
    let index = 0,
      walk = 0;
    for (let i = base; i < base + phrase.steps; i++) {
      const symbol = mask(i);
      if (symbol === "." || symbol === "-") continue;
      let end = i + 1;
      while (end < steps && mask(end) === "-") end++;
      // Key independent draws by grid step. Editing an earlier rest leaves later jitter intact.
      const choose = uniform(g.seed, 4 * i),
        keep = uniform(g.seed, 4 * i + 1),
        shift = uniform(g.seed, 4 * i + 2),
        level = uniform(g.seed, 4 * i + 3);
      const cycle = Math.max(1, 2 * count - 2);
      let pitch = pitches[index % count];
      switch (g.order) {
        case "reverse":
          pitch = pitches[count - 1 - (index % count)];
          break;
        case "bounce":
          pitch = pitches[Math.min(index % cycle, cycle - (index % cycle))];
          break;
        case "random":
          pitch = pitches[Math.floor(choose * count)];
          break;
        case "walk":
          pitch = pitches[walk];
          walk = Math.max(0, Math.min(count - 1, walk + (choose < 0.5 ? -1 : 1)));
          break;
        case "motif": {
          const n = g.motif[index % g.motif.length];
          pitch = pitches[((n % count) + count) % count] + 12 * Math.floor(n / count);
          if (pitch < 0 || pitch > 127) throw new Error("Motif leaves MIDI range at step " + (i + 1));
          break;
        }
      }
      index++;
      if (symbol !== "X" && keep >= g.chance) continue;
      const group = g.order === "chord" ? pitches : [pitch];
      const repeats = Number(symbol) || 1;
      const slot = (beat(end) - beat(i)) / repeats;
      const start = beat(i) + (shift * 2 - 1) * g.timing * Math.min(g.step, slot);
      const velocity = Math.min(
        1,
        Math.max(0.001, g.velocity + (symbol === "X" ? g.accent : 0) + (level * 2 - 1) * g.dynamics),
      );
      for (let r = 0; r < repeats; r++) {
        for (let j = 0; j < group.length; j++) {
          if (notes.length >= 10000)
            throw new Error("Generated pattern exceeds 10,000 notes. Use shorter patterns or fewer repeats.");
          const roll = group.length === 1 ? 0 : (Math.abs(g.strum) * j) / (group.length - 1);
          const at = Math.max(0, start + (r + roll) * slot);
          if (at >= length) continue;
          notes.push({
            id: `g-${i}-${r}-${j}`,
            start: at,
            pitch: group[g.strum < 0 ? group.length - 1 - j : j],
            duration: Math.min(length - at, slot * g.gate),
            velocity,
          });
        }
      }
    }
    base += phrase.steps;
  }
  if (!notes.length) throw new Error("No notes generated. Add a hit, increase chance or change the seed.");
  notes.sort((a, b) => a.start - b.start);
  return { notes, length };
}
