import { z } from 'zod';
import { projectScope, requestScope } from './workshop';
import { uuid } from './documents';

export const seconds = z.number().min(0).max(1e7);
export const frame = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const rangeFields = { startSeconds: seconds.optional(), endSeconds: seconds.optional(), startFrame: frame.optional(), endFrame: frame.optional() };
export type RangeInput = { startSeconds?: number; endSeconds?: number; startFrame?: number; endFrame?: number };
export const sourceRange = z.object({ assetId: uuid, ...rangeFields }).strict();

const minmax = z.tuple([z.number(), z.number()]).describe('Inclusive minimum and maximum.');
const filter = z.object({
  peakDb: minmax.optional(), rmsDb: minmax.optional(), crestDb: minmax.optional(), centroidHz: minmax.optional(),
  flatness: minmax.optional(), flux: minmax.optional(), pitchHz: minmax.optional(), pitchConfidence: minmax.optional(),
  highDb: minmax.optional(), midDb: minmax.optional(), lowDb: minmax.optional(), transientsPerSecond: minmax.optional(),
  width: minmax.optional(), correlation: minmax.optional(), silence: minmax.optional()
}).strict();
const fields = { ...projectScope, id: uuid, ...rangeFields,
  windowMs: z.number().min(10).max(120000).default(1000).describe('Window size. Zoom to a smaller source interval for finer results.'),
};
const query = {
  ...fields, filter: filter.optional(), seed: z.number().int().default(1),
  strategy: z.enum(['chronological','even','loudest','quiet','transients','bright','tonal','noise','diverse','random','similar']).default('chronological'),
  like: sourceRange.optional(), exclude: z.array(z.object(rangeFields).strict()).max(128).optional(),
  minGapMs: z.number().min(0).max(60000).default(0)
};
const explore = z.object({ ...query, limit: z.number().int().min(1).max(512).default(48), offset: z.number().int().nonnegative().default(0) }).strict();
const reel = z.object({
  ...query, limit: z.number().int().min(1).max(64).default(12), gapMs: z.number().min(0).max(2000).default(120),
  excerptMs: z.number().min(10).max(30000).optional(),
  intervals: z.array(z.object({ assetId: uuid.optional(), ...rangeFields, label: z.string().max(200).optional() }).strict()).min(1).max(64).optional(),
  level: z.enum(['original','matchPeak']).default('original')
}).strict();
export type ExploreInput = z.infer<typeof explore>;
export type ReelInput = z.infer<typeof reel>;
export interface WindowStats {
  startFrame: number; endFrame: number; startSeconds: number; endSeconds: number;
  peakDb: number; rmsDb: number; crestDb: number; lowDb: number; midDb: number; highDb: number;
  centroidHz: number; flatness: number; flux: number; pitchHz: number; pitchConfidence: number;
  transientsPerSecond: number; width: number; correlation: number; silence: number;
  attackFrame: number; strongestFrame: number; dynamicDb: number; floorDb: number;
}
export interface SourceMap {
  assetId: string; hash: string; sampleRate: number; channels: number; frames: number;
  startFrame: number; endFrame: number; windowFrames: number; windows: WindowStats[];
}
export interface MapPage extends SourceMap { total: number; matched: number; note: string }
export interface ReelEntry {
  assetId: string; sourceHash: string; sourceRate: number; startFrame: number; endFrame: number;
  startSeconds: number; endSeconds: number; reelStartFrame: number; reelEndFrame: number;
  gain: number; label: string;
}
export interface AudioPreview { media: { type: 'audio'; mimeType: 'audio/wav'; data: string }; duration: number; sampleRate: number }
export interface Reel extends AudioPreview { timeline: ReelEntry[]; truncated: boolean }

export const scanDefinitions = {
  source_scan: {
    schema: z.object({ ...fields, ...requestScope }).strict(),
    description: 'Queue and cache a technical map for long audio. Use source_explore with matching bounds and windowMs to select moments. Does not identify sounds.'
  },
  source_explore: {
    schema: explore,
    description: 'Measure and rank windows. Coarse-to-fine zoom with absolute seconds or frames, inclusive numeric filters, optional like reference for similarity. At most 16384 windows per map.'
  },
  audio_reel: {
    schema: reel,
    description: 'Build a bounded 30 s WAV listening reel with exact source frame mappings. Supply explicit intervals (optional assetId overrides id), or choose ranked excerpts from id. Use --media-out. Listen in your host.'
  }
};
