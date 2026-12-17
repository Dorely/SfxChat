import { z } from 'zod';
import { docRef, nameField, tagsField, updateFields, uuid, revision } from './documents';
import { projectScope, requestScope } from './workshop';

const encoding=z.enum(['wav16','wav24','wav32','float32','ogg','flac16','flac24','m4a','original']);
export const profileSpec=z.object({
  name:nameField,tags:tagsField,encoding:encoding.default('wav24'),
  sampleRate:z.number().int().min(8000).max(192000).default(48000),
  channels:z.enum(['source','mono','stereo']).default('source'),
  dither:z.boolean().default(true),quality:z.number().min(0).max(10).default(5),
  bitrateKbps:z.number().int().min(32).max(512).default(192),
  level:z.enum(['keep','peak','loudness']).default('keep'),
  peakDb:z.number().min(-60).max(0).default(-1),lufs:z.number().min(-70).max(0).default(-20),
  pattern:nameField.default('{index}_{name}'),folders:z.enum(['none','cue','kind','collection']).default('none'),
  layout:z.enum(['files','sprite','both']).default('files'),
  gapMs:z.number().min(0).max(60000).default(150),spriteName:nameField.default('sprite'),
  markers:z.boolean().default(true),waveEnd:z.enum(['exclusive','inclusive']).default('exclusive')
}).strict();
export type Profile=z.infer<typeof profileSpec>;
export const profiles:Profile[]=[
  {name:'Production WAV',encoding:'wav24'},
  {name:'Small mono effects',encoding:'ogg',channels:'mono',quality:4},
  {name:'Ordered variations',encoding:'wav16',pattern:'{cue}_{variant}',folders:'cue'},
  {name:'Sprite with individual clips',encoding:'wav16',layout:'both',channels:'stereo'},
  {name:'Lossless archive',encoding:'flac24'},
  {name:'Source copies',encoding:'original'}
].map(p=>profileSpec.parse(p));
export const deliverySource=z.union([
  z.object({assetIds:z.array(uuid).min(1).max(512)}).strict(),
  z.object({reviewId:uuid,expectedRevision:revision,cues:z.array(z.string().max(80)).min(1).max(128).optional()}).strict(),
  z.object({jobId:uuid,includeStems:z.boolean().default(false)}).strict()
]);
export type DeliverySource=z.infer<typeof deliverySource>;
const plan={source:deliverySource,profile:z.union([docRef,profileSpec])};
const directory=z.string().min(1).max(4096);
export interface PlannedClip {
  index:number; assetId:string; name:string; hash:string; filename:string; key:string;
  cue?:string; variant:number; part?:string; duration:number|null;
}
export interface DeliveryPlan {
  profile:Profile;preset?:{id:string;revision:number};
  clips:PlannedClip[];sprite?:string;warnings:string[];
}
export const deliveryDefinitions={
  delivery_catalog:{schema:z.object({}).strict(),description:'List built-in delivery profiles, encodings and safe filename substitutions.'},
  delivery_save:{schema:z.object({...projectScope,...updateFields,profile:profileSpec}).strict(),
    description:'Save a reusable profile. WAV, FLAC, Vorbis, M4A or exact library bytes. Sprites require a fixed channel count and lossless encoding.'},
  delivery_plan:{schema:z.object({...projectScope,...plan}).strict(),
    description:'Preview filenames, order, source hashes and attribution warnings for assetIds, a pinned review selection or a completed render job. Creates no files.'},
  delivery_export:{schema:z.object({...requestScope,...plan,destination:directory,reuse:z.object({directory,jobId:uuid}).strict().optional()}).strict(),
    description:'Build a new local directory with audio, hashes, provenance, timing and optional sprite. Supply an earlier delivery job and its directory to reuse unchanged verified files. Wait for completion.'},
  delivery_verify:{schema:z.object({...projectScope,directory,jobId:uuid.optional()}).strict(),
    description:'Check file lengths and SHA-256 against a delivery manifest. Supply its jobId to verify the manifest against the local receipt.'}
};
