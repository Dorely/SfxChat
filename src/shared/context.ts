import { z } from 'zod';
import { docRef, nameField, tagsField, updateFields, uuid } from './documents';
import { seedField, unit, type Pin } from './design';
import { selectedAssets } from './families';
import { sourceRef } from './samples';
import { projectScope, requestScope } from './workshop';

const trigger=z.object({
  atMs:z.number().min(0).max(30000),pick:z.number().int().min(1).max(128).optional(),
  gainDb:unit(-96,24,0),pan:unit(-1,1,0),pitch:unit(-36,36,0),
  lengthMs:z.number().min(1).max(30000).optional()
}).strict();
export const contextSpec=z.object({
  name:nameField.default('In context'),tags:tagsField,
  assetIds:selectedAssets,seed:seedField.default(1),
  mode:z.enum(['walk','burst','accelerate','scatter','cycle','transition','sequence']).default('walk'),
  order:z.enum(['cycle','shuffle','random']).default('cycle'),
  duration:unit(.05,30,6),intervalMs:unit(5,30000,480),endIntervalMs:unit(5,30000,160),
  jitterMs:unit(0,6000,0),swing:unit(-.9,.9,0),count:z.number().int().min(1).max(512).default(10),
  gainDb:unit(-96,24,0),alternatePan:unit(0,1,.18),gainJitter:unit(0,36,0),pitchJitter:unit(0,36,0),
  maxVoices:z.number().int().min(1).max(128).default(12),steal:z.enum(['oldest','quietest','skip']).default('oldest'),
  fadeMs:unit(0,1000,5),crossfadeMs:unit(0,10000,250),match:z.boolean().default(false),
  levelDb:unit(-90,0,-22),bed:sourceRef.optional(),bedGainDb:unit(-96,24,-14),
  loops:z.record(uuid,z.object({startSeconds:z.number().nonnegative(),endSeconds:z.number().positive().nullable()}).strict()).optional(),
  events:z.array(trigger).max(512).default([])
}).strict();
export type Context=z.infer<typeof contextSpec>;
export interface Trigger {
  index:number; assetId:string; pick:number; start:number; end:number; pan:number; gainDb:number; pitch:number;
  stolenBy?:number; skipped?:boolean; truncated?:boolean;
}
export interface Simulation {
  events:Trigger[]; maxActive:number; skipped:number; stolen:number; adjacentRepeats:number;
  peakDb:number; foregroundDb:number; bedDb:number|null; contrastDb:number|null;
}
export interface ContextRender {
  version:1; preset?:Pin; context:Context; simulation:Simulation; hashes:Record<string,string>;
}
const ref=z.union([docRef,contextSpec]);
export const contextDefinitions={
  context_save:{schema:z.object({...projectScope,...updateFields,context:contextSpec}).strict(),
    description:'Save a repeat, overlap or transition scenario for an ordered set of sounds, optionally over a background source.'},
  context_preview:{schema:z.object({...projectScope,context:ref,stereo:z.boolean().default(false)}).strict(),
    description:'Simulate up to 30 seconds of footsteps, rapid triggers, changing cadence, scatter, state transitions or explicit events. Returns WAV and placement, voice stealing, levels and repeat details. Event picks start at 1. Use --media-out.'},
  context_render:{schema:z.object({...requestScope,context:ref}).strict(),
    description:'Queue the same scenario as a separate stereo asset suitable for a review reference. Preserves the timeline, settings and source hashes.'}
};
export const scenarios:Partial<Context>[]=[
  {mode:'walk',intervalMs:500,count:10,duration:6,swing:.06,jitterMs:16,alternatePan:.23,order:'shuffle'},
  {mode:'burst',intervalMs:90,count:16,duration:3,maxVoices:4,pitchJitter:.7},
  {mode:'accelerate',intervalMs:610,endIntervalMs:122,count:32,duration:7,order:'cycle'},
  {mode:'scatter',jitterMs:0,count:20,duration:8,gainJitter:4,pitchJitter:1,alternatePan:.8,order:'shuffle'},
  {mode:'cycle',intervalMs:850,count:6,duration:6},
  {mode:'transition',intervalMs:2100,count:4,duration:9,crossfadeMs:360},
  {mode:'sequence',duration:4,events:[trigger.parse({atMs:100}),trigger.parse({atMs:610,pan:.45}),trigger.parse({atMs:1400,pitch:-4})]}
];
