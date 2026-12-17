import { controlId, eventPattern, motionSpec, synthOptions } from './procedural';
import { z } from 'zod';
import { docRef, nameField, revision, tagsField, updateFields, uuid } from './documents';
import { chainSteps, points, previewRange } from './processing';
import { sourceRef, type SourceRef } from './samples';
import { projectScope, requestScope } from './workshop';

export const unit = (min:number,max:number,value:number) => z.number().min(min).max(max).default(value);
export const key=controlId;
export const seedField=z.number().int().min(0).max(2147483647);
const level=unit(-120,36,0),pan=unit(-1,1,0),width=unit(0,4,1),positiveMs=unit(0,600000,0);
const timeMs=unit(-600000,600000,0);
const param=z.number().min(0).max(1);
const values=z.record(key,param);
export const pathSpec=z.string().min(1).max(512).regex(/^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/);
export const mapped=z.object({
  path:pathSpec,from:z.number(),to:z.number(),mode:z.enum(['set','add','scale']).default('set'),
  curve:unit(.05,20,1),round:z.boolean().default(false)
}).strict();
export const macroSpec=z.object({id:key,name:nameField.optional(),value:param.default(.5),targets:z.array(mapped).min(1).max(64)}).strict();
export const variationFields={timingMs:positiveMs,gainDb:unit(0,48,0),pitch:unit(0,48,0),pan:unit(0,2,0)};
export const variation=z.object(variationFields).strict();
const repeat=z.object({count:z.number().int().min(1).max(1024).default(1),spacingMs:unit(0,600000,120)}).strict();
export const layerSource=z.discriminatedUnion('type',[
  z.object({type:z.literal('sample'),sample:sourceRef}).strict(),
  z.object({type:z.literal('pool'),pool:docRef,velocity:unit(0,1,1),offset:z.number().int().min(0).max(4096).default(0)}).strict(),
  z.object({type:z.literal('design'),design:docRef,values:values.default({})}).strict(),
  ...synthOptions
]);
export type LayerSource=z.infer<typeof layerSource>;
const lanes=z.array(z.object({
  target:z.enum(['gainDb','pan','width','lowpassHz','highpassHz','pitch','speed','sendDb']),send:key.optional(),points,
  curve:z.enum(['linear','cosine','exponential','log','smooth','equalPower']).default('linear')
}).strict()).max(32).default([]);
const sends=z.array(z.object({id:key,gainDb:unit(-120,18,-12),pre:z.boolean().default(false)}).strict()).max(16).default([]);
const mixFields={gainDb:level,pan,width,lowpassHz:unit(5,96000,96000),highpassHz:unit(0,48000,0),
  preset:docRef.optional(),chain:chainSteps.default([]),automation:lanes,bypass:z.boolean().default(false)};
const identity={id:key,name:nameField.optional(),mute:z.boolean().default(false)};
export const stripSpec=z.object(mixFields).strict();
export const layerSpec=z.object({...identity,...mixFields,source:layerSource,
  role:z.enum(['attack','body','tail','texture','detail','transition','ambience','other']).default('body'),
  atMs:timeMs,atFrame:z.number().int().min(-120000000).max(120000000).optional(),sync:key.optional(),
  align:z.enum(['start','end','peak','attack','marker','sync']).default('start'),marker:nameField.optional(),
  offsetMs:positiveMs,durationMs:z.number().min(.01).max(600000).optional(),fit:z.enum(['crop','speed','stretch','loop','pad']).default('crop'),
  reverse:z.boolean().default(false),pitch:unit(-60,60,0),speed:unit(.01,32,1),fadeInMs:positiveMs,fadeOutMs:positiveMs,
  group:key.optional(),sends,probability:unit(0,1,1),seed:seedField.optional(),
  events:eventPattern.optional(),motion:motionSpec,
  random:variation.default(variation.parse({})),repeat:repeat.default(repeat.parse({}))
}).strict();
export const groupSpec=z.object({...identity,...mixFields,sends}).strict();
export const returnSpec=z.object({...identity,...mixFields}).strict();
export type Strip=z.infer<typeof stripSpec>;
export type Layer=z.infer<typeof layerSpec>;
export type Group=z.infer<typeof groupSpec>;
export type Send=Layer['sends'][number];
export const designSpec=z.object({
  name:nameField,tags:tagsField,notes:z.string().max(12000).default(''),seed:seedField.default(1),
  sampleRate:z.number().int().min(8000).max(192000).default(48000),channels:z.union([z.literal(1),z.literal(2)]).default(2),
  leadMs:positiveMs,durationMs:z.number().min(.01).max(600000).optional(),tailMs:positiveMs,bpm:unit(1,1000,120),
  markers:z.array(z.object({id:key,atMs:timeMs,name:nameField.optional()}).strict()).max(256).default([]),
  layers:z.array(layerSpec).min(1).max(128),groups:z.array(groupSpec).max(24).default([]),returns:z.array(returnSpec).max(16).default([]),
  master:stripSpec.default(stripSpec.parse({})),macros:z.array(macroSpec).max(48).default([])
}).strict();
export type Design=z.infer<typeof designSpec>;
export type DocRef=z.infer<typeof docRef>;
export type Pin={id:string;revision:number};
export const designRef=z.union([docRef,designSpec]);
const adjustment=mapped.pick({path:true,mode:true}).extend({value:z.number()});
export const performanceFields={
  adjust:z.array(adjustment).max(64).default([]),lockSeeds:z.array(key).max(128).default([]),
  values:values.default({}),seed:seedField.optional(),
  solo:z.array(key).max(168).default([]),mute:z.array(key).max(168).default([]),bypass:z.array(key).max(169).default([])};
export const performance=z.object(performanceFields).strict();
export type Performance=z.infer<typeof performance>;
const audition={...projectScope,design:designRef,...performanceFields};
export const auditionSpec=z.object(audition).strict();
export const selectedPart=z.union([key,z.literal('mix')]).default('mix');
const preview=z.object({...audition,...previewRange,part:selectedPart}).strict();
export const stemMode=z.enum(['none','layers','buses','all']);
export const renderFields={...performanceFields,part:selectedPart,stems:stemMode.default('none'),
  name:nameField.optional(),tags:tagsField,collection:nameField.optional()};
const render=z.object({...requestScope,design:docRef,...renderFields}).strict();
const freeze=z.object({...requestScope,id:uuid,expectedRevision:revision,layer:key,...performanceFields}).strict();
export const changeSpec=z.object({op:z.enum(['set','append','remove']).default('set'),path:pathSpec,value:z.unknown().optional()}).strict();
export type Change=z.infer<typeof changeSpec>;
export type DesignRender=z.infer<typeof render>;
export type Audition=z.infer<typeof auditionSpec>;
export interface DesignRecord {
  version:1;design:Pin;performance:Performance;part:string;hashes:Record<string,string>;
  markers:{id:string;frame:number;name?:string}[];originFrame:number;
}
export interface VoiceInfo {
  layer:string;index:number;seed:number;at:number;position?:number;frames?:number;
  gainDb:number;pan:number;pitch:number;velocity?:number;count?:number;source?:SourceRef;poolIndex?:number;
}
export const designDefinitions={
  procedural_catalog:{schema:z.object({type:z.string().max(64).optional()}).strict(),description:'Discover procedural voice schemas, material ratios, modulation sources and event patterns.'},
  event_schedule:{schema:z.object({events:eventPattern,seed:seedField.default(1),bpm:unit(1,1000,120)}).strict(),description:'Inspect one local gesture in milliseconds before applying per-layer probability, offsets and jitter.'},
  design_catalog:{schema:z.object({}).strict(),description:'Local layered sound starters and control conventions.'},
  design_save:{schema:z.object({...projectScope,...updateFields,design:designSpec}).strict(),description:'Save an editable layered sound. Pin source, pool, processor and nested design revisions. IDs are stable keys for layers and mix buses.'},
  design_patch:{schema:z.object({...projectScope,id:uuid,expectedRevision:revision,changes:z.array(changeSpec).min(1).max(256)}).strict(),description:'Apply validated edits together as one revision. Paths use dots and stable IDs or indices, e.g. layers.crack.pan or master.chain.0.ceilingDb.'},
  design_inspect:{schema:auditionSpec,description:'Resolve macro values, named timing, seed, selected sources and dependencies without rendering or creating files.'},
  design_preview:{schema:preview,description:'Prepare a short WAV of the mix or a named part. Accepts a saved reference or inline design. Use --media-out.'},
  design_render:{schema:render,description:'Render a saved revision locally. Optionally emit time-aligned layer, group and return stems before the master chain. Inspect outputs with workshop_wait.'},
  design_freeze:{schema:freeze,description:'Render one layer as aligned stereo audio and replace its source in a new revision. Prior revisions remain editable. Uses the specified macro performance.'}
};
