import { z } from 'zod';
import { docKind, docRef, revision, uuid } from './documents';
import { controlId } from './procedural';
import { sourceRef } from './samples';
import { projectScope } from './workshop';

export const panels=['Record','Import','Samples','Pools','Process','Design','Families','Audition','Delivery','Recipes','Jobs'] as const;
export type Panel=typeof panels[number];
export const editorFor={
  sample:'Samples',pool:'Pools',chain:'Process',design:'Design',family:'Families',context:'Audition',delivery:'Delivery'
} as const satisfies Record<z.infer<typeof docKind>,Panel>;
const page=z.enum(panels);
const pin=z.object({id:uuid,revision,kind:docKind}).strict();
const range=z.object({
  assetId:uuid,startFrame:z.number().int().nonnegative(),endFrame:z.number().int().positive(),sampleRate:z.number().int().positive()
}).strict();
export const workshopLocation=z.object({
  page,document:pin.optional(),range:range.optional(),part:z.string().max(160).optional(),
  assetIds:z.array(uuid).max(512).optional(),draft:z.boolean().optional(),pending:z.boolean().optional(),
  requestId:uuid.optional(),error:z.string().max(400).optional()
}).strict();
export type Location=z.infer<typeof workshopLocation>;
export type Target=Pick<Location,'page'|'document'|'range'|'part'> & {requestId:string};
export const workshopOpen=z.object({
  ...projectScope,document:docRef.optional(),source:sourceRef.optional(),page:page.optional(),
  part:controlId.optional().describe('With a design document, focus a layer, group, return or master by ID.')
}).strict().refine(x=>[x.document,x.source,x.page].filter(Boolean).length===1,{
  message:'Choose exactly one page, document or sample source.'
}).refine(x=>!x.part || !!x.document,{message:'A part requires a design document.'});
