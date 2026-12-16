import { z } from "zod";
import type { Arrangement, Track } from "./arrangement";

export const performanceSchema = z
  .object({
    chance: z.number().min(0).max(1).default(1),
    timing: z.number().min(0).max(1).default(0).describe("Maximum onset shift in beats."),
    dynamics: z.number().min(0).max(1).default(0),
    gate: z.number().min(0).max(0.95).default(0).describe("Fractional duration variation."),
    transpose: z.array(z.number().int().min(-48).max(48)).min(1).max(32).default([0]),
    protect: z
      .number()
      .min(0)
      .max(1)
      .optional()
      .describe("Leave onsets with any velocity at or above this threshold untouched."),
    group: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,80}$/)
      .optional()
      .describe("Share random draws across layers at the same beat."),
  })
  .strict();
export type Performance = z.infer<typeof performanceSchema>;

export function hash(text: string) {
  let n = 2166136261;
  for (const c of text) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return n >>> 0;
}

// Independent draws keep one change from scrambling all the following events.
export function uniform(seed: number, index: number) {
  let x = seed + Math.imul(index, 0x9e3779b9);
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export interface PlayedNote {
  start: number;
  end: number;
  pitch: number;
  velocity: number;
  cents?: number;
  touch?: number;
}

export function* playedNotes(doc: Arrangement, track: Track): Generator<PlayedNote> {
  let visited = 0;
  const p = track.performance;
  const seed = track.fixedSeed ?? doc.seed;
  for (const clip of track.clips) {
    if (!clip.patternId) continue;
    const pattern = doc.patterns.find((item) => item.id === clip.patternId)!;
    if (!pattern.notes.length) continue;
    const locked = new Set<number>();
    if (p?.protect !== undefined)
      for (const note of pattern.notes) if (note.velocity >= p.protect) locked.add(note.start);
    // Wrap the source offset, including the last partial repeat at the clip edge.
    // Count actual slots in the clip so a short excerpt can use a large source score.
    const offset = clip.repeat ? clip.offset % pattern.length : clip.offset;
    for (const note of pattern.notes) {
      let first = note.start - offset;
      if (first < 0) {
        if (!clip.repeat) continue;
        first += pattern.length;
      }
      for (let i = 0; ; i++) {
        let start = first + i * pattern.length;
        if (start >= clip.length || (i > 0 && !clip.repeat)) break;
        if (++visited > 200000) throw new Error("Expanded track exceeds 200,000 note slots.");
        let { pitch, velocity, duration } = note;
        if (p && !locked.has(note.start)) {
          const key = hash(`${seed}:${p.group ?? track.id}:${Math.round((clip.start + start) * 1e8)}`);
          if (uniform(key, 0) >= p.chance) continue;
          start = Math.max(0, Math.min(clip.length - 0.0001, start + (uniform(key, 1) * 2 - 1) * p.timing));
          velocity = Math.min(1, Math.max(0.001, velocity + (uniform(key, 2) * 2 - 1) * p.dynamics));
          duration *= 1 + (uniform(key, 3) * 2 - 1) * p.gate;
          pitch += p.transpose[Math.floor(uniform(key, 4) * p.transpose.length)];
        }
        yield {
          start: clip.start + start,
          end: clip.start + Math.min(clip.length, start + duration),
          pitch: Math.min(127, Math.max(0, pitch + clip.transpose)),
          velocity: velocity * clip.gain,
          cents: note.cents,
          touch: note.touch,
        };
      }
    }
  }
}
