import { z } from "zod";
import {
  arrangementSchema,
  trackSchema,
  patternWriteSchema,
  materialize,
  clipSchema,
  instrumentSchema,
  paramsSchema,
  noteSchema,
  automationSchema,
  ENGINE_VERSION,
  sectionSchema,
  busSchema,
  tempoSchema,
  effectSchema,
  parameterRanges,
  instrumentParams,
  effectParams,
  starterPatches,
  arrangementLimits,
  validateArrangement,
  type Arrangement,
} from "./arrangement";
import { performanceSchema } from "./performance";
import { defaultPartials, motionUnits } from "./modulation";

const project = { projectId: z.string().uuid() },
  target = { ...project, arrangementId: z.string().uuid() },
  revision = { ...target, expectedRevision: z.number().int().positive() };
export const transformSchema = z.object({
  patternId: z.string(),
  copyId: trackSchema.shape.id.optional().describe("Write a new pattern and retain the source. Place it with a clip."),
  mode: z.enum([
    "transpose", "repeat", "sequence", "rhythm", "quantize", "swing", "humanize",
    "retrograde", "invert", "rotate", "degree", "velocityRamp", "articulation",
  ]),
  amount: z.number().min(-96).max(96).default(0),
  axis: z.number().int().min(0).max(127).default(60),
  scale: z.array(z.number().int().min(0).max(11)).min(1).max(12).default([0,2,4,5,7,9,11])
    .describe("Degree mode snaps to nearest pitch class (C=0), then shifts by amount scale steps."),
  grid: z.number().min(0.015625).max(4).default(0.25),
  repeats: z.number().int().min(1).max(32).default(2),
  seed: z.number().int().min(1).max(2147483647).default(1),
}).strict();
const mutation = z.discriminatedUnion("type", [
  z.object({ type: z.literal("automation"), trackId: trackSchema.shape.id, value: automationSchema }).strict(),
  z.object({ type: z.literal("clip"), trackId: trackSchema.shape.id, value: clipSchema }).strict(),
  z.object({ type: z.literal("effect"), trackId: trackSchema.shape.id, value: effectSchema }).strict(),
  z.object({
    type: z.literal("removeFromTrack"),
    trackId: trackSchema.shape.id,
    collection: z.enum(["clips", "effects", "automation"]),
    id: trackSchema.shape.id,
  }).strict(),
  z.object({ type: z.literal("transform"), input: transformSchema }).strict(),
  z.object({
    type: z.literal("notes"),
    patternId: trackSchema.shape.id,
    upsert: z.array(noteSchema).max(10000).default([]),
    remove: z.array(noteSchema.shape.id).max(10000).default([]),
  }).strict(),
  z
    .object({
      type: z.literal("settings"),
      // Creation defaults must never populate omitted fields in a targeted edit.
      values: z.object({
        name: arrangementSchema.shape.name.optional(),
        intent: arrangementSchema.shape.intent.removeDefault().optional(),
        kind: arrangementSchema.shape.kind.removeDefault().optional(),
        seed: arrangementSchema.shape.seed.removeDefault().optional(),
        length: arrangementSchema.shape.length.removeDefault().optional(),
        tempos: arrangementSchema.shape.tempos.removeDefault().optional(),
        master: arrangementSchema.shape.master.removeDefault().optional(),
      }).strict(),
    })
    .strict(),
  z.object({ type: z.literal("track"), value: trackSchema }).strict(),
  z.object({ type: z.literal("pattern"), value: patternWriteSchema }).strict(),
  z.object({
    type: z.literal("shape"),
    trackId: trackSchema.shape.id,
    patch: z.enum(starterPatches.map(p => p.name)).optional().describe("Replace the instrument with this starter patch before applying overrides."),
    waveform: instrumentSchema.shape.waveform.removeDefault().optional(),
    params: paramsSchema,
    motion: instrumentSchema.shape.motion,
    partials: instrumentSchema.shape.partials,
    fixedSeed: trackSchema.shape.fixedSeed.nullable(),
    performance: performanceSchema.nullable().optional(),
  }).strict(),
  z.object({ type: z.literal("section"), value: sectionSchema }).strict(),
  z.object({ type: z.literal("bus"), value: busSchema }).strict(),
  z
    .object({
      type: z.literal("remove"),
      collection: z.enum(["tracks", "patterns", "sections", "buses"]),
      id: z.string(),
    })
    .strict(),
]);
export const renderSchema = z
  .object({
    startBeat: z.number().min(0).optional(),
    endBeat: z.number().positive().optional(),
    sectionId: z.string().optional(),
    stems: z.boolean().default(false),
    loop: z.boolean().default(false),
    crossfadeMs: z.number().min(0).max(100).default(5),
    tailSeconds: z.number().min(0).max(20).default(3),
    encoding: z.enum(["float32", "pcm24"]).default("float32"),
    variations: z.number().int().min(1).max(16).default(1),
    seed: z.number().int().positive().max(2147483647).optional(),
  })
  .strict();
export type RenderInput = z.infer<typeof renderSchema>;
export const arrangementOperationDefinitions = {
  local_catalog: {
    schema: z.object({ topic: z.enum(["patterns", "synthesis", "effects"]).optional() }).strict(),
    description:
      "Discover local creative tools. Choose patterns, synthesis or effects for focused schemas, examples and ranges. Omit topic for full catalog including SoundFont.",
  },
  arrangement_create: {
    schema: z.object({ ...project, document: arrangementSchema.extend({
      patterns: z.array(patternWriteSchema).max(1024).default([]),
    }), summary: z.boolean().default(false) }).strict(),
    description:
      "Create editable local music or SFX. Patterns accept a generator instead of notes and length. Use instrument.motion for per-note gestures, performance for seeded variation. summary omits returned notes.",
  },
  arrangement_list: {
    schema: z.object(project).strict(),
    description:
      "List arrangements in an explicit project, without note payloads.",
  },
  arrangement_get: {
    schema: z
      .object({
        ...target,
        revision: z.number().int().positive().optional(),
        trackId: z.string().optional(),
        patternId: z.string().optional(),
        noteOffset: z.number().int().min(0).max(10000).optional(),
        noteLimit: z.number().int().min(1).max(10000).optional(),
        sectionId: z.string().optional(),
        summary: z.boolean().default(false),
      })
      .strict(),
    description:
      "Read current or historical score. Filter by track or section, or use patternId for one pattern with optional noteOffset and noteLimit. Summary omits notes.",
  },
  arrangement_edit: {
    schema: z
      .object({ ...revision, edits: z.array(mutation).min(1).max(128), summary: z.boolean().default(false) })
      .strict(),
    description:
      "Atomic edits at expected revision. Track/pattern/section/bus replace complete elements. Omit length and notes to generate. Use transform, notes (complete upserts), clip/effect/automation (one full item by ID), removeFromTrack or shape (starter patch, merge params, replace supplied motion, partials or performance). summary omits returned notes.",
  },
  arrangement_restore: {
    schema: z
      .object({ ...revision, sourceRevision: z.number().int().positive() })
      .strict(),
    description:
      "Restore a historical document as a new revision. History remains intact.",
  },
  arrangement_history: {
    schema: z.object(target).strict(),
    description:
      "Read arrangement revision metadata for comparison, undo and redo.",
  },
  arrangement_transform: {
    schema: z.object({ ...revision, input: transformSchema }).strict(),
    description:
      "Transform a pattern or create a derived copy with copyId. Use invert with axis, rotate by beats, degree with scale, velocityRamp by signed difference or articulation by duration factor. Also supported in edits and previews.",
  },
  arrangement_from_midi: {
    schema: z.object({ ...project, assetId: z.string().uuid() }).strict(),
    description:
      "Create an editable arrangement from an existing MIDI asset, preserving the original.",
  },
  arrangement_preview: {
    schema: z.object({ ...revision, edits: z.array(mutation).max(128).default([]),
      input: renderSchema.default(renderSchema.parse({})), solo: z.array(z.string()).max(64).optional(),
      mute: z.array(z.string()).max(64).optional() }).strict(),
    description: "Hear one temporary mix (30 s including tail). Apply optional arrangement_edit edits and solo/mute track IDs without saving. Uses the pinned revision, seed and full pre-roll. Keep with arrangement_keep_preview before the preview expires.",
  },
  arrangement_keep_preview: {
    schema: z.object({ ...revision, previewId: z.string().uuid() }).strict(),
    description: "Commit the exact temporary recipe as a new revision and register its full stereo render as a take. Pass the original expectedRevision.",
  },
  arrangement_render: {
    schema: z
      .object({
        ...revision,
        sessionId: z.string().uuid().optional(),
        requestId: z.string().uuid(),
        summary: z.boolean().default(false),
        input: renderSchema.default(renderSchema.parse({})),
      })
      .strict(),
    description:
      "Queue local mix, section, loop, stem or seeded-variation rendering from an exact revision. Returns a durable render job. Poll arrangement_job; retry identical requestId only for recovery.",
  },
  arrangement_job: {
    schema: z.object({ ...project, jobId: z.string().uuid(), summary: z.boolean().default(false) }).strict(),
    description:
      "Read local render progress, diagnostics, outputs and immutable recipe. Does not play audio.",
  },
  arrangement_jobs: {
    schema: z.object(project).strict(),
    description: "List local arrangement render jobs in this project.",
  },
  arrangement_cancel: {
    schema: z.object({ ...project, jobId: z.string().uuid() }).strict(),
    description: "Cancel a local render without changing source arrangements.",
  },
  arrangement_export: {
    schema: z
      .object({
        ...target,
        revision: z.number().int().positive(),
        destination: z.string().min(1),
        format: z.enum(["package", "midi"]).default("package"),
      })
      .strict(),
    description:
      "Export a portable arrangement folder with sources/provenance, or representable note tracks as MIDI files and a limitations manifest. Refuses existing destinations.",
  },
  arrangement_import: {
    schema: z.object({ ...project, source: z.string().min(1) }).strict(),
    description:
      "Verify and reopen an exported local arrangement package into this project.",
  },
};
// Discovery describes what callers must supply, before schema defaults are applied.
const inputSchema = (schema: z.ZodType) => z.toJSONSchema(schema, { io: "input" });
export const creativeTopics = {
  patterns: {
    pattern: inputSchema(patternWriteSchema),
    clip: inputSchema(clipSchema),
    transform: inputSchema(transformSchema),
    performance: inputSchema(performanceSchema),
    fixedSeed: inputSchema(trackSchema.shape.fixedSeed),
    example: { id: "turn", name: "Turn", generator: {
      phrases: [{ pitches: [60,64,67], steps: 8 }, { pitches: [62,65,69], steps: 8 }],
      order: "motif", motif: [0,2,1,3], rhythm: "X.x2x-x.", swing: 0.12,
    } },
    note: "Omit notes and length to write a new score. Generator seed fixes notes. Track performance varies pattern onsets per render seed. See guidance generative.",
  },
  synthesis: {
    instrument: inputSchema(instrumentSchema),
    instrumentParameters: instrumentParams,
    parameters: parameterRanges,
    motionUnits, defaultPartials, patches: starterPatches,
  },
  effects: {
    effect: inputSchema(effectSchema),
    automation: inputSchema(automationSchema),
    effectParameters: effectParams, parameters: parameterRanges,
  },
};
export const localCatalog = {
  version: 2,
  engine: ENGINE_VERSION,
  instruments: instrumentSchema.shape.type.options,
  motionUnits, defaultPartials,
  effects: effectSchema.shape.type.options,
  parameters: parameterRanges,
  instrumentParameters: instrumentParams,
  effectParameters: effectParams,
  patches: starterPatches,
  limits: arrangementLimits,
  automation:
    "gain, pan, instrument.PARAMETER, effect.EFFECT_ID.PARAMETER; ordered beat/value points, step, smooth or linear, optional cycleBeats from first point",
  units:
    "Note, clip and section timing and pattern offsets use quarter-note beats. Sample regions, audio offsets and delay time use seconds. Velocity 0..1 and MIDI pitch 0..127. Parameter ranges are [min, max, default].",
  schemas: {
    track: inputSchema(trackSchema),
    pattern: creativeTopics.patterns.pattern,
    transform: creativeTopics.patterns.transform,
    section: inputSchema(sectionSchema),
    bus: inputSchema(busSchema),
    tempo: inputSchema(tempoSchema),
  },
};
function upsert<T extends { id: string }>(items: T[], value: T) {
  const index = items.findIndex(item => item.id === value.id);
  if (index < 0) items.push(structuredClone(value));
  else items[index] = structuredClone(value);
}
export function applyEdits(
  doc: Arrangement,
  edits: z.infer<typeof mutation>[],
): Arrangement {
  const next = structuredClone(doc);
  for (const edit of edits) {
    if (edit.type === "settings") Object.assign(next, edit.values);
    else if (edit.type === "automation" || edit.type === "clip" || edit.type === "effect" || edit.type === "removeFromTrack") {
      const track = next.tracks.find(t => t.id === edit.trackId);
      if (!track) throw new Error(`Missing track ${edit.trackId}.`);
      if (edit.type === "clip") upsert(track.clips, edit.value);
      else if (edit.type === "effect") upsert(track.effects, edit.value);
      else if (edit.type === "automation") upsert(track.automation, edit.value);
      else {
        const items = track[edit.collection];
        const index = items.findIndex(item => item.id === edit.id);
        if (index < 0) throw new Error(`No item ${edit.id} in ${edit.trackId}.${edit.collection}.`);
        items.splice(index, 1);
      }
    }
    else if (edit.type === "transform") transformInPlace(next, edit.input);
    else if (edit.type === "notes") {
      const pattern = next.patterns.find(p => p.id === edit.patternId);
      if (!pattern) throw new Error("Pattern not found.");
      const notes = new Map(pattern.notes.map(note => [note.id, note]));
      const ids = [...edit.remove, ...edit.upsert.map(n => n.id)];
      if (!ids.length || new Set(ids).size !== ids.length)
        throw new Error("Supply at least one note edit, with distinct IDs.");
      for (const id of edit.remove) if (!notes.delete(id)) throw new Error(`Missing note ${id}.`);
      for (const note of edit.upsert) notes.set(note.id, { ...note });
      pattern.notes = Array.from(notes.values());
    }
    else if (edit.type === "shape") {
      const track = next.tracks.find(t => t.id === edit.trackId);
      if (!track) throw new Error(`Missing track ${edit.trackId}.`);
      if (edit.patch) {
        const patch = starterPatches.find(item => item.name === edit.patch);
        if (!patch) throw new Error(`Unknown starter patch ${edit.patch}.`);
        track.instrument = structuredClone(patch.instrument);
      }
      if (edit.waveform) {
        if (track.instrument.type !== "subtractive") throw new Error("Waveform edits require a subtractive instrument.");
        track.instrument.waveform = edit.waveform;
      }
      Object.assign(track.instrument.params, edit.params);
      if (edit.motion) track.instrument.motion = edit.motion;
      if (edit.partials) track.instrument.partials = edit.partials;
      if (edit.fixedSeed === null) delete track.fixedSeed;
      else if (edit.fixedSeed !== undefined) track.fixedSeed = edit.fixedSeed;
      if (edit.performance === null) delete track.performance;
      else if (edit.performance) track.performance = edit.performance;
    }
    else if (edit.type === "remove")
      (next[edit.collection] as { id: string }[]) = next[
        edit.collection
      ].filter((x) => x.id !== edit.id);
    else {
      const collection = (
        {
          track: "tracks",
          pattern: "patterns",
          section: "sections",
          bus: "buses",
        } as const
      )[edit.type];
      const entries = next[collection] as { id: string }[];
      const index = entries.findIndex((x) => x.id === edit.value.id);
      const value = edit.type === "pattern" ? materialize(edit.value) : structuredClone(edit.value);
      if (index < 0) entries.push(value);
      else entries[index] = value;
    }
    if (next.patterns.reduce((n,p) => n + p.notes.length, 0) > arrangementLimits.notes)
      throw new Error("Arrangement exceeds 100,000 stored notes.");
  }
  return validateArrangement(next);
}
export function transformPattern(
  doc: Arrangement,
  input: z.infer<typeof transformSchema>,
): Arrangement {
  const next = structuredClone(doc);
  transformInPlace(next, input);
  return validateArrangement(next);
}
function transformInPlace(next: Arrangement, input: z.infer<typeof transformSchema>) {
  let pattern = next.patterns.find((p) => p.id === input.patternId);
  if (!pattern) throw new Error("Pattern not found.");
  if (input.copyId) {
    if (next.patterns.some(p => p.id === input.copyId)) throw new Error("Choose an unused pattern copy ID.");
    pattern = { ...structuredClone(pattern), id: input.copyId, name: (pattern.name + " · " + input.mode).slice(0,200) };
    next.patterns.push(pattern);
  }
  const classes = new Set(input.scale);
  const scale = Array.from({length:128}, (_, i) => i).filter(p => classes.has(p % 12));
  const last = pattern.notes.reduce((max, note) => Math.max(max, note.start), 0);
  if (input.mode === "articulation" && input.amount <= 0)
    throw new Error("Articulation needs a positive duration factor.");
  if (input.mode === "velocityRamp" && Math.abs(input.amount) > 1)
    throw new Error("Velocity ramp amount must be between -1 and 1.");
  let seed = input.seed;
  const random = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  if (input.mode === "rhythm")
    pattern.length *= Math.max(0.125, Math.min(8, input.amount));
  if (input.mode === "repeat" || input.mode === "sequence") {
    if (pattern.notes.length * input.repeats > 10000) throw new Error("Repeated pattern exceeds 10,000 notes.");
    const notes = [...pattern.notes],
      length = pattern.length;
    const used = new Set(notes.map(n => n.id)); let serial = 0;
    const nextId = () => { let id: string; do { id = `variation-${serial++}`; } while (used.has(id)); used.add(id); return id; };
    for (let i = 1; i < input.repeats; i++)
      for (const n of notes)
        pattern.notes.push({
          ...n,
          id: nextId(),
          start: n.start + length * i,
          pitch: Math.round(
            n.pitch + (input.mode === "sequence" ? input.amount * i : 0),
          ),
        });
    pattern.length *= input.repeats;
  } else
    for (const n of pattern.notes) {
      if (input.mode === "retrograde") n.start = pattern.length - n.start - n.duration;
      if (input.mode === "invert") n.pitch = 2 * input.axis - n.pitch;
      if (input.mode === "rotate")
        n.start = ((n.start + input.amount) % pattern.length + pattern.length) % pattern.length;
      if (input.mode === "degree") {
        const nearest = scale.reduce((best, pitch, i) =>
          Math.abs(pitch - n.pitch) < Math.abs(scale[best] - n.pitch) ? i : best, 0);
        const value = scale[nearest + Math.round(input.amount)];
        if (value === undefined) throw new Error("Scale shift leaves MIDI range.");
        n.pitch = value;
      }
      if (input.mode === "velocityRamp" && last)
        n.velocity = Math.max(0.001, Math.min(1, n.velocity + input.amount * n.start / last));
      if (input.mode === "articulation") n.duration *= input.amount;
      if (input.mode === "transpose") n.pitch += Math.round(input.amount);
      if (input.mode === "rhythm") {
        const scale = Math.max(0.125, Math.min(8, input.amount));
        n.start *= scale;
        n.duration *= scale;
      }
      if (input.mode === "quantize")
        n.start = Math.round(n.start / input.grid) * input.grid;
      if (input.mode === "swing" && Math.round(n.start / input.grid) % 2 === 1)
        n.start += input.grid * Math.max(-0.9, Math.min(0.9, input.amount));
      if (input.mode === "humanize") {
        n.start = Math.max(
          0,
          n.start + (random() - 0.5) * Math.min(0.25, Math.abs(input.amount)),
        );
        n.velocity = Math.max(
          0.001,
          Math.min(1, n.velocity + (random() - 0.5) * 0.12),
        );
      }
      n.start = Math.max(0, Math.min(pattern.length - Math.min(0.001, n.duration), n.start));
      n.duration = Math.min(n.duration, pattern.length - n.start);
    }
  if (pattern.notes.length > 10000) throw new Error("Pattern exceeds 10,000 notes.");
}
