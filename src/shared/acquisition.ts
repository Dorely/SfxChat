import { z } from 'zod';
import { projectScope, requestScope } from './workshop';

export const mediaExtensions = ['wav','mp3','ogg','flac','aif','aiff','aifc','aac','m4a','alac','opus','mp4','mov','webm','mkv','mid','midi'];
const short = z.string().trim().max(240);
export const attributionSchema = z.object({
  url: z.string().url().max(2000).optional(),
  title: short.optional(),
  creator: short.optional(),
  license: short.optional(),
  attribution: z.string().max(2000).optional(),
  restrictions: z.string().max(2000).optional(),
  usage: z.enum(['unknown', 'reference', 'production']).default('unknown')
}).strict();
export type Attribution = z.infer<typeof attributionSchema>;
export interface Acquisition {
  name: string;
  relativePath?: string;
  downloadUrl?: string;
  acquiredAt: string;
  sourceBytes: number;
  sourceHash: string;
  origin: 'file' | 'url' | 'recording';
  attribution: Attribution;
  attributionHistory?: { at: string; prior: Attribution }[];
  audioStream?: number;
  decoder?: string;
  frames?: number;
  channels?: number;
  sampleRate?: number;
  recording?: TakeInfo;
}
const fields = {
  name: short.min(1).optional(), tags: z.array(short.min(1)).max(64).optional(),
  description: z.string().max(10000).optional(),
  downmix: z.enum(['mono','stereo']).optional(),
  attribution: attributionSchema.optional(), audioStream: z.number().int().min(0).max(63).optional()
};
export const fileImportSchema = z.object({ path: z.string().min(1), ...fields }).strict();
const mediaItem = z.union([
  fileImportSchema, z.object({ url: z.string().url().max(2048), ...fields }).strict(),
  z.object({ directory: z.string().min(1), recursive: z.boolean().default(true), ...fields }).strict()
]);
export type MediaItem = z.infer<typeof mediaItem>;
const sourceJob = z.object({
  ...requestScope, sources: z.array(mediaItem).min(1).max(256),
  kind: z.enum(['effect','music','voice']).default('effect'),
  collection: short.optional(), addToPlayground: z.boolean().default(false)
}).strict();
export type SourceJob = z.infer<typeof sourceJob>;

const recordingScope = { ...projectScope, recordingId: z.string().uuid() };
const brief = z.object({
  ...requestScope, title: short.min(1), instructions: z.string().trim().max(8000).default(''),
  takes: z.number().int().min(1).max(100).default(1),
  seconds: z.number().min(0.1).max(7200).optional(),
  variations: z.array(short.min(1)).max(100).default([]),
  purpose: short.optional(), open: z.boolean().default(true)
}).strict();
export type RecordingBrief = z.infer<typeof brief>;
export interface RecordingRequest extends RecordingBrief {
  id: string;
  createdAt: string;
  status: 'pending' | 'completed' | 'cancelled';
  revision: number;
  assetIds: string[];
  notes: string;
}

export const recordingFormat = z.object({
  ...recordingScope, sampleRate: z.number().int().min(8000).max(192000),
  channels: z.union([z.literal(1), z.literal(2)]),
  device: short, raw: z.boolean(), inputRate: z.number().int().optional(),
  processing: z.object({ echoCancellation: z.union([z.boolean(), z.string().max(60)]).optional(), noiseSuppression: z.boolean().optional(), autoGainControl: z.boolean().optional() }).strict().optional()
}).strict();
export const recordingFinish = z.object({
  id: z.string().uuid(), name: short.min(1), roomTone: z.boolean(), notes: z.string().max(4000),
  markers: z.array(z.object({ frame: z.number().int().nonnegative(), name: short }).strict()).max(1024)
}).strict();
export type FinishInput = z.infer<typeof recordingFinish>;
export type CaptureFormat = z.infer<typeof recordingFormat>;
export type TakeInfo = CaptureFormat & Omit<z.infer<typeof recordingFinish>, 'id'> & { peak: number; clippedSamples: number; frames: number; rms: number };
export const acquisitionDefinitions = {
  ingest_media: {
    schema: sourceJob,
    description: 'Queue media from absolute files, folders or public HTTPS files you may download. Supports WAV, MP3, Vorbis, FLAC, AIFF, AAC, M4A, Opus, MP4, MOV, WebM, MKV and MIDI. audioStream is zero-based. Record creator, license and usage in attribution. Follow workshop_wait with returned job ID.'
  },
  source_attribution: {
    schema: z.object({ ...projectScope, id: z.string().uuid(), attribution: attributionSchema, expectedRevision: z.number().int().nonnegative() }).strict(),
    description: 'Replace source attribution and usage while retaining prior values. expectedRevision starts at zero and equals acquisition.attributionHistory.length.'
  },
  export_source: {
    schema: z.object({ ...projectScope, id: z.string().uuid(), destination: z.string().min(1) }).strict(),
    description: 'Copy the exact archived source, including any original video container, to a new absolute path. Source assets only.'
  },
  recording_request: {
    schema: brief,
    description: 'Prepare a Foley or room-tone recording brief. Opens the capture panel by default, never activates the microphone. The user controls input and takes.'
  },
  recording_list: {
    schema: z.object({ ...projectScope, status: z.enum(['pending','completed','cancelled','all']).default('pending') }).strict(),
    description: 'List recording requests and retained takes in one project.'
  },
  recording_open: { schema: z.object(recordingScope).strict(), description: 'Show a recording request without activating any input.' },
  recording_wait: {
    schema: z.object({ ...recordingScope, afterRevision: z.number().int().nonnegative().optional(), wait: z.number().int().min(0).max(1800).default(50) }).strict(),
    description: 'Wait for a completed or cancelled brief. Supply afterRevision to also return when a new take is kept. Use wait:0 to read now.'
  },
  recording_finish: {
    schema: z.object({ ...recordingScope, status: z.enum(['completed','cancelled']), expectedRevision: z.number().int().positive(), notes: z.string().max(4000).optional() }).strict(),
    description: 'Close a recording request or withdraw it. Never controls a microphone. Retained takes remain in the project.'
  }
};
