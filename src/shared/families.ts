import { z } from 'zod';
import { docRef, nameField, tagsField, updateFields, uuid } from './documents';
import { key, mapped, performance, seedField, stemMode, unit, type Performance, type Pin } from './design';
import { projectScope, requestScope } from './workshop';

const count=z.number().int().min(1).max(128);
export const axisSpec=mapped.extend({
  from:z.number().default(0),to:z.number().default(1),
  distribution:z.enum(['uniform','triangle','sweep','grid']).default('uniform'),
  link:key.optional(), steps:count.default(3), values:z.array(z.number()).max(128).default([])
});
export const familySpec=z.object({
  name:nameField, tags:tagsField, design:docRef, seed:seedField.default(1),
  count:count.default(6), axes:z.array(axisSpec).max(32).default([]),
  base:performance.default(performance.parse({})), varySeed:z.boolean().default(true),
  pattern:nameField.default('{family} · {index}')
}).strict();
export type Family=z.infer<typeof familySpec>;
export interface Take {
  index:number; name:string; generation:number; performance:Performance; parameters:Record<string,number>;
}
export interface FamilyPlan {
  family?:Pin; design:Pin; total:number; takes:Take[];
}
export interface FamilyMember { family:Pin; index:number; generation:number; parameters:Record<string,number> }
const select={
  indices:z.array(count).min(1).max(128).optional(),
  generation:z.number().int().min(0).max(2147483647).default(0)
};
const plan=z.object({...projectScope,family:z.union([docRef,familySpec]),...select}).strict();
const render=z.object({
  ...requestScope,family:docRef,...select,stems:stemMode.default('none'),collection:nameField.optional()
}).strict();
export const rulesSpec=z.object({
  maxPeakDb:unit(-120,24,-.3),maxDcDb:unit(-120,0,-42),minPeakDb:unit(-120,0,-55),
  silenceDb:unit(-120,0,-60),maxLeadMs:unit(0,600000,80),maxTrailingMs:unit(0,600000,500),
  maxEdgeDb:unit(-120,24,-36),maxMonoLossDb:unit(0,120,8),
  maxSpreadDb:unit(0,120,4), minSimilarity:unit(0,1,.985), expectLoop:z.boolean().default(false),
  durationMs:z.number().min(0).max(7200000).optional(),toleranceMs:unit(0,600000,10)
}).strict();
export type Rules=z.infer<typeof rulesSpec>;
export interface Check {
  frames:number; sampleRate:number; channels:number; duration:number; peakDb:number; levelDb:number;
  integratedLufs:number|null; rmsDb:number; crestDb:number; dcDb:number; fullScaleSamples:number;
  leadMs:number; trailingMs:number; edgeDb:number; monoLossDb:number; correlation:number;
  attackMs:number; centroidHz:number; loop?:{startFrame:number;endFrame:number;jumpDb:number;slopeDb:number};
  flags:string[];
}
export interface Finding extends Check {
  assetId:string;name:string;hash:string;
  nearest?:{assetId:string; similarity:number; identical:boolean};
}
export interface Report {
  items:Finding[]; medianLevelDb:number; spreadDb:number; flagged:number;
}
export const selectedAssets=z.array(uuid).min(1).max(128);
export const familyDefinitions={
  family_save:{schema:z.object({...projectScope,...updateFields,family:familySpec}).strict(),
    description:'Save a seeded variation recipe against a pinned design. Axes target macros.ID or numeric design paths. Link axes to share one random draw or grid coordinate.'},
  family_plan:{schema:plan,
    description:'Inspect deterministic takes before rendering. Count repeats each grid cell. Use the returned design and one performance with design_preview. Indices are one-based. Change generation to reroll just the requested takes.'},
  family_render:{schema:render,
    description:'Queue a family or specific takes, optionally with stems. Keeps the recipe, exact performance and technical levels with each output. Originals and existing picks stay untouched.'},
  audio_check:{schema:z.object({...projectScope,assetIds:selectedAssets,rules:rulesSpec.default(rulesSpec.parse({}))}).strict(),
    description:'Check levels, headroom, DC, edges, timing, mono loss, loop boundaries and suspected duplicates across sounds. These are technical flags for listening, never approval decisions.'}
};
