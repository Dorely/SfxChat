import { z } from 'zod';
import type { Asset } from './types';
import type { DocumentRecord } from './documents';
import { frame, rangeFields, seconds } from './discovery';
import { docRef, nameField, tagsField, revision, updateFields, uuid } from './documents';
import { projectScope, requestScope } from './workshop';

export const markerSchema = z.object({
  name: nameField, frame, role: z.enum(['cue','attack','sustain','release','sync','loopStart','loopEnd']).default('cue')
}).strict();
const regionFields = {
  name: nameField, assetId: uuid, ...rangeFields,
  channel: z.enum(['all','mono','left','right','mid','side']).default('all'), reverse: z.boolean().default(false),
  fadeInMs: z.number().min(0).max(60000).default(1), fadeOutMs: z.number().min(0).max(60000).default(4),
  preMs: z.number().min(0).max(60000).default(0), postMs: z.number().min(0).max(60000).default(0),
  snapMs: z.number().min(0).max(100).default(0), gainDb: z.number().min(-120).max(60).default(0),
  normalize: z.boolean().default(false), rootPitch: z.number().min(0).max(127).optional(),
  markers: z.array(markerSchema).max(1024).default([]),
  loop: z.object({ startFrame: frame, endFrame: frame }).strict().optional(),
  tags: tagsField, role: z.enum(['hit','texture','tonal','phrase','vocal','room','other']).default('other'),
  notes: z.string().max(8000).default(''),
  verdict: z.enum(['unreviewed','candidate','keep','reject']).default('unreviewed')
};
export const regionSpec = z.object(regionFields).strict();
export type RegionSpec = z.infer<typeof regionSpec>;
export interface Region extends RegionSpec {
  startFrame: number; endFrame: number;
  requested: RegionSpec;
  hash: string; sampleRate: number; channels: number;
  pitchHz: number; pitchConfidence: number;
  observedBy: 'user' | 'agent';
}
export const sourceRef = z.union([z.object({ assetId: uuid, ...rangeFields }).strict(),
  z.object({ sampleId: uuid, revision: revision.optional() }).strict()]);
export type SourceRef = z.infer<typeof sourceRef>;
export const poolItem = z.object({
  source: sourceRef, weight: z.number().min(0).max(1000).default(1), gainDb: z.number().min(-90).max(24).default(0),
  pitch: z.number().min(-48).max(48).default(0), low: z.number().min(0).max(1).default(0), high: z.number().min(0).max(1).default(1)
}).strict();
export const poolSpec = z.object({
  name: nameField, tags: tagsField, mode: z.enum(['sequence','roundRobin','shuffle','random','weighted']).default('roundRobin'),
  avoidRepeat: z.number().int().min(0).max(256).default(1),
  items: z.array(poolItem).min(1).max(512)
}).strict();
export type Pool = z.infer<typeof poolSpec>;

export const chopSchema = z.object({
  ...projectScope, id: uuid, ...rangeFields, name: nameField.optional(),
  mode: z.enum(['transients','silence','manual','equal','beats','bars','markers']).default('transients'),
  thresholdDb: z.number().min(-120).max(0).default(-46), sensitivityDb: z.number().min(1).max(60).default(9),
  minMs: z.number().min(1).max(60000).default(70), silenceMs: z.number().min(1).max(60000).default(85),
  maxMs: z.number().min(1).max(120000).optional(), overlapMs: z.number().min(0).max(30000).default(0),
  count: z.number().int().min(1).max(512).default(8), limit: z.number().int().min(1).max(512).default(64),
  atSeconds: z.array(seconds).max(512).default([]), atFrames: z.array(frame).max(512).default([]),
  bpm: z.number().min(1).max(1000).optional(), beatsPerBar: z.number().int().min(1).max(32).default(4),
  options: regionSpec.omit({name:true, assetId:true, startFrame:true, endFrame:true, startSeconds:true, endSeconds:true, loop:true, markers:true}).partial().optional(),
  save: z.boolean().default(false), pool: z.boolean().default(false)
}).strict();
export type ChopInput = z.infer<typeof chopSchema>;

const captureSchema = z.object({ ...projectScope, ...updateFields, region: regionSpec }).strict();
const savePoolSchema = z.object({ ...projectScope, ...updateFields, pool: poolSpec }).strict();
const consolidate = z.object({ ...requestScope, samples: z.array(docRef).min(1).max(512) }).strict();
const instrument = z.object({
  ...requestScope, source: docRef, type: z.enum(['sampler','granular','pads']).default('sampler'),
  arrangementId: uuid.optional(), expectedRevision: revision.optional(), trackId: z.string().max(80).optional(),
  firstPitch: z.number().int().min(0).max(127).default(36), name: nameField.optional()
}).strict();
export type SampleInstrument = z.infer<typeof instrument>;
export const poolDraw = z.object({
  ...projectScope, pool: docRef, seed: z.number().int().default(1), count: z.number().int().min(1).max(512).default(8),
  offset: z.number().int().min(0).max(4096).default(0), velocity: z.number().min(0).max(1).default(1)
}).strict();
export interface VaultItem {
  name: string; hash: string; lineage: Asset[]; sample?: DocumentRecord<Region>;
  loop?: { startFrame: number; endFrame: number };
  sampleRate: number; frames: number; startFrame: number; endFrame: number;
}
export interface VaultPack { id: string; name: string; tags: string[]; createdAt: string; items: VaultItem[] }
export const sampleDefinitions = {
  sample_capture: { schema: captureSchema, description: 'Save an editable region on immutable source audio. Times are absolute. Markers and loop use absolute source frames before reversal. Supply id and expectedRevision for edits.' },
  sample_chop: { schema: chopSchema, description: 'Suggest slices by onset, silence, equal sections, recorded markers, manual cuts or tempo. save:true commits editable regions. pool:true groups saved slices.' },
  sample_preview: { schema: z.object({ ...projectScope, source: sourceRef, startSeconds: seconds.default(0), seconds: z.number().positive().max(30).default(30) }).strict(), description: 'Listen to a saved sample or an asset range through the same render used for consolidation. Times relative to the processed sample. Use --media-out.' },
  sample_consolidate: { schema: consolidate, description: 'Queue independent float WAV assets for pinned samples. Preserves source hash, absolute frames, loop and region revision.' },
  sample_instrument: { schema: instrument, description: 'Queue a playable Studio sampler, granular instrument or drum kit from a region or pool. Creates a new arrangement or adds or replaces a track on a specified revision.' },
  pool_save: { schema: savePoolSchema, description: 'Save a sample pool with pinned regions or asset intervals, weights, velocity ranges and a playback policy. Use id and expectedRevision to edit.' },
  pool_draw: { schema: poolDraw, description: 'Inspect deterministic sample choices at a given velocity. Use offset to continue the sequence with the same seed.' },
  vault_publish: { schema: z.object({ ...requestScope, name: nameField, tags: tagsField, sources: z.array(sourceRef).min(1).max(128) }).strict(), description: 'Publish a named pack of pinned audio to this library’s shared vault. Explicitly makes the material available across projects.' },
  vault_list: { schema: z.object({ query: z.string().max(400).default(''), id: uuid.optional() }).strict(), description: 'Search the shared vault or inspect one pack and its source provenance.' },
  vault_import: { schema: z.object({ ...requestScope, id: uuid, pool: z.boolean().default(true) }).strict(), description: 'Copy verified vault items into the target project and optionally create a reusable sample pool.' }
};
