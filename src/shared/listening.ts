import { z } from 'zod';

const id = z.string().uuid();
const seconds = z.number().min(0);
export const region = z
  .object({
    assetId: id,
    startSeconds: seconds.default(0),
    endSeconds: seconds.optional(),
    gainDb: z.number().min(-60).max(12).default(0),
    loopStart: seconds.optional(),
    loopEnd: seconds.optional(),
    channel: z.enum(['mono', 'left', 'right']).default('mono'),
    fadeInMs: z.number().min(0).max(10000).default(0),
    fadeOutMs: z.number().min(0).max(10000).default(0),
  })
  .strict();

export const recipeSchema = z
  .object({
    items: z.array(region).min(2).max(3),
    mode: z.enum(['sequence', 'scene']).default('sequence'),
    triggers: z.array(seconds.max(30)).min(1).max(32).optional(),
    background: z
      .object({ assetId: id, startSeconds: seconds.default(0), gainDb: z.number().min(-60).max(12).default(-12) })
      .strict()
      .optional(),
    labels: z.enum(['blind', 'named']).default('named'),
    levels: z.enum(['original', 'match-window-rms']).default('original'),
    gapMs: z.number().int().min(0).max(3000).default(400),
    aligned: z.boolean().default(false),
  })
  .strict();
export type Recipe = z.infer<typeof recipeSchema>;
export const compareSchema = z
  .object({
    items: recipeSchema.shape.items.optional(),
    mode: recipeSchema.shape.mode.removeDefault().optional(),
    labels: recipeSchema.shape.labels.removeDefault().optional(),
    levels: recipeSchema.shape.levels.removeDefault().optional(),
    aligned: recipeSchema.shape.aligned.removeDefault().optional(),
    gapMs: recipeSchema.shape.gapMs.removeDefault().optional(),
    background: recipeSchema.shape.background,
    triggers: recipeSchema.shape.triggers,
    projectId: id,
    comparisonId: id.optional(),
    reviewId: id.optional(),
    cueKey: z.string().optional(),
    revision: z.number().int().positive().optional(),
    reveal: z.boolean().default(false),
    originalLevels: z.boolean().default(false),
    metadataOnly: z.boolean().default(false),
  })
  .strict();

export const annotationSchema = z
  .object({
    projectId: id,
    reviewId: id,
    expectedRevision: z.number().int().positive(),
    cueKey: z.string(),
    layer: z.union([z.literal('mix'), z.number().int().min(0).max(31)]).optional(),
    atSeconds: seconds,
    endSeconds: seconds.optional(),
    kind: z.enum(['comment', 'change', 'observation', 'tie', 'resolve']).default('comment'),
    text: z.string().trim().min(1).max(2000),
    replyTo: id.optional(),
    model: z.string().max(120).optional(),
    transport: z.string().max(80).optional(),
    uncertainty: z.string().max(500).optional(),
    proposedChange: z.string().max(1000).optional(),
  })
  .strict();
export type Annotation = Omit<z.infer<typeof annotationSchema>, 'projectId' | 'reviewId' | 'expectedRevision'> & {
  id: string;
  origin: 'user' | 'agent';
  at: string;
  revision: number;
  comparisonId: string;
  label: string;
  assetId: string;
  sourceFrame: number;
  sourceEndFrame?: number;
  sampleRate: number;
};
export interface Span {
  offset: number;
  length: number;
  sourceOffset: number;
  trigger: number;
}
export interface Take {
  spans: Span[];
  bedHash?: string;
  bedSourceHash?: string;
  bedBankHash?: string;
  label: string;
  assetId: string;
  sourceHash: string;
  clipHash: string;
  bankHash?: string;
  startFrame: number;
  endFrame: number;
  sampleRate: number;
  start: number;
  end: number;
  gainDb: number;
}
export interface SavedComparison {
  comparisonId: string;
  recipe: Recipe;
  timeline: Take[];
  hash: string;
}
export interface Comparison {
  comparisonId: string;
  recipe?: Recipe;
  timeline: (Pick<Take, 'label' | 'start' | 'end' | 'gainDb'> & Partial<Take>)[];
  hash: string;
  duration: number;
  sampleRate: number;
  blind: boolean;
  aligned: boolean;
  levels: Recipe['levels'];
  warning?: string;
  media?: { type: 'audio'; mimeType: 'audio/wav'; data: string };
}
export interface Audible {
  media?: Comparison['media'];
  clip?: { duration: number; sampleRate: number; startSeconds?: number; endSeconds?: number };
  duration?: number;
  sampleRate?: number;
  comparisonId?: string;
  timeline?: Comparison['timeline'];
}
