import { treatmentSteps } from './treatment';
import { z } from 'zod';
import { docRef, nameField, tagsField, updateFields, uuid } from './documents';
import { projectScope, requestScope } from './workshop';
import { sourceRef } from './samples';

const number = (min: number, max: number, value: number) => z.number().min(min).max(max).default(value);
const db = number(-120,48,0), ms = number(0,600000,0), hz = number(1,96000,1000), mix = number(0,1,1);
const seconds = z.number().min(0).max(7200);
const curve = z.enum(['linear','cosine','exponential','log','smooth','equalPower']).default('cosine');
export const points = z.array(z.object({ at:z.number().min(0).max(1), value:z.number().min(-100000).max(100000) }).strict()).max(512).default([]);
const step = <K extends string, S extends z.ZodRawShape>(type:K,fields:S) => z.object({
  type:z.literal(type), bypass:z.boolean().default(false), wet:mix, ...fields
}).strict();

const band = z.object({
  shape:z.enum(['peak','lowpass','highpass','bandpass','notch','lowShelf','highShelf','allpass']).default('peak'),
  hz, q:number(0.05,60,0.707), db, poles:z.union([z.literal(2),z.literal(4),z.literal(6),z.literal(8)]).default(2)
}).strict();
export type EqBand = z.infer<typeof band>;
const dynamics = {
  thresholdDb:number(-100,12,-20), ratio:number(1,100,4), attackMs:number(0,5000,10), releaseMs:number(0,30000,120),
  makeupDb:number(-36,36,0), kneeDb:number(0,36,3), lookaheadMs:number(0,100,0), detection:z.enum(['peak','rms']).default('peak')
};
const compressor = z.object(dynamics).strict();
const emptyCompressor = compressor.parse({});
export type Compressor = z.infer<typeof compressor>;

export const processStep = z.discriminatedUnion('type',[
  step('gain',{db}),
  step('normalize',{peakDb:number(-90,0,-1)}),
  step('loudness',{lufs:number(-70,0,-18),ceilingDb:number(-36,0,-1),reference:sourceRef.optional()}),
  step('removeDC',{}),
  step('reverse',{}),
  step('trim',{start:seconds.default(0),end:seconds.optional()}),
  step('fade',{inMs:number(0,600000,4),outMs:number(0,600000,40),curve}),
  step('envelope',{points,curve}),
  step('splice',{reference:sourceRef,at:seconds.optional(),replaceMs:ms,crossfadeMs:number(0,60000,5),curve}),
  step('silence',{mode:z.enum(['insert','remove','tighten','edges']).default('edges'), at:seconds.default(0),durationMs:number(0,600000,100),
    thresholdDb:number(-120,0,-54),minimumMs:number(0,30000,60),keepMs:number(0,30000,8)}),
  step('channels',{mode:z.enum(['mono','stereo','left','right','swap','invert','invertLeft','invertRight','mid','side','encodeMS','decodeMS']).default('mono')}),
  step('sampleRate',{hz:z.number().int().min(8000).max(192000).default(48000)}),
  step('speed',{rate:number(.025,24,1),points}),
  step('pitchTime',{semitones:number(-48,48,0),stretch:number(.05,100,1),formant:number(-36,36,0),
    preserveFormants:z.boolean().default(false),pitchEnvelope:points,mode:z.enum(['balanced','percussive','smooth','diffuse']).default('balanced')}),
  step('warp',{anchors:z.array(z.object({ source:seconds,target:seconds }).strict()).min(1).max(256),semitones:number(-48,48,0)}),
  step('freeze',{at:seconds.default(0),duration:number(.01,120,2),drift:number(0,1,.12)}),
  step('eq',{bands:z.array(band).min(1).max(48).default([band.parse({})])}),
  step('comb',{delayMs:number(.01,200,7),feedback:number(-.995,.995,.55),feedforward:number(-2,2,.5),tailMs:ms}),
  step('dynamicEQ',{band:band.default(band.parse({db:-6})),thresholdDb:number(-100,6,-32),attackMs:number(0,1000,5),releaseMs:number(0,5000,120),reference:sourceRef.optional()}),
  step('matchEQ',{reference:sourceRef,amount:mix,maxDb:number(0,36,9)}),
  step('compressor',{...dynamics,reference:sourceRef.optional()}),
  step('duck',{...dynamics,reference:sourceRef}),
  step('multiband',{lowHz:number(20,10000,180),highHz:number(100,20000,4000),
    low:compressor.default(emptyCompressor),mid:compressor.default(emptyCompressor),high:compressor.default(emptyCompressor)}),
  step('gate',{...dynamics,thresholdDb:number(-100,0,-48),rangeDb:number(0,120,72),holdMs:number(0,5000,20),reference:sourceRef.optional()}),
  step('expander',{...dynamics,thresholdDb:number(-100,0,-40),rangeDb:number(0,120,45),reference:sourceRef.optional()}),
  step('limiter',{ceilingDb:number(-36,0,-1),lookaheadMs:number(0,100,3),releaseMs:number(0,10000,80)}),
  step('transient',{attackDb:number(-36,36,5),sustainDb:number(-36,36,0),attackMs:number(.1,100,2),releaseMs:number(1,2000,60)}),
  step('follow',{reference:sourceRef,attackMs:number(0,1000,3),releaseMs:number(0,10000,60),floorDb:number(-120,0,-72),depth:mix,invert:z.boolean().default(false)}),
  step('distort',{shape:z.enum(['soft','hard','tube','tape','fold','rectify','asymmetric','cubic']).default('soft'),driveDb:number(-36,72,9),outputDb:number(-72,24,-6),bias:number(-1,1,0)}),
  step('crush',{bits:z.number().int().min(1).max(24).default(8),hold:z.number().int().min(1).max(4096).default(4),dither:z.boolean().default(false)}),
  step('modulate',{mode:z.enum(['am','ring','frequencyShift','tremolo']).default('ring'),hz:number(-24000,24000,80),depth:mix,phase:number(-360,360,0),reference:sourceRef.optional()}),
  ...treatmentSteps,
  step('wow',{wowHz:number(.01,16,.7),wowMs:number(0,60,1.4),flutterHz:number(1,120,8),flutterMs:number(0,10,.12),jitter:number(0,1,0)}),
]);
export type ProcessStep = z.infer<typeof processStep>;
export type Step<K extends ProcessStep['type']> = Extract<ProcessStep,{type:K}>;
export const chainSteps = z.array(processStep).max(64);
export const chainSpec = z.object({name:nameField,tags:tagsField,steps:chainSteps}).strict();
export type Chain = z.infer<typeof chainSpec>;
export const chainRef = z.union([docRef,chainSteps]);
const seed = z.number().int().min(0).max(2147483647).default(1);
export const previewRange = {stereo:z.boolean().default(false),startSeconds:seconds.default(0),seconds:number(.01,30,12)};
const preview = z.object({
  ...projectScope,source:sourceRef,chain:chainRef,seed,...previewRange,
  mode:z.enum(['before','after','compare']).default('after'), levelMatch:z.boolean().default(false)
}).strict();
const render = z.object({
  ...requestScope,id:uuid.optional(),sources:z.array(sourceRef).min(1).max(256).optional(),
  chain:chainRef,seed,name:nameField.optional(),tags:tagsField,collection:nameField.optional()
}).strict();
export type ProcessPreview = z.infer<typeof preview>;
export type ProcessRender = z.infer<typeof render>;
export interface ProcessRecipe {
  version:1; source:z.infer<typeof sourceRef>; seed:number; steps:ProcessStep[]; preset?:{id:string;revision:number;name:string};
  hashes:Record<string,string>;
}
export const processDefinitions = {
  process_catalog:{schema:z.object({type:z.string().max(50).optional()}).strict(),description:'List local processors, parameter schemas and starter chains.'},
  process_save:{schema:z.object({...projectScope,...updateFields,chain:chainSpec}).strict(),description:'Save or revise an ordered processing preset. Inline references to sample regions are pinned.'},
  process_preview:{schema:preview,description:'Render a temporary WAV from an asset range or a sample. Supply inline steps or a saved chain reference. Compare before and after without registering any files. Use --media-out.'},
  process_asset:{schema:render,description:'Queue an immutable derivative or batch. Supply id for one asset or sources for asset ranges and sample versions. Name supports {name} and {index}. No intermediate assets.'}
};

export const templates:Chain[] = [
  {name:'Quiet field recording',steps:[{type:'dehum',hz:60,harmonics:3},{type:'wind'},{type:'declick'},{type:'denoise',reductionDb:8,profileSeconds:.16},{type:'normalize',peakDb:-3}]},
  {name:'Wind through glass',steps:[{type:'granular',duration:4,travel:.48,reverse:.4,pitch:7,density:68,fadeInMs:380,fadeOutMs:560,scatterMs:240,sizeMs:157,spread:.8},{type:'reverb',space:'plate',decay:2.6,wet:.46},{type:'normalize',peakDb:-3}]},
  {name:'Close pass',steps:[{type:'motion',path:[{at:0,x:-12,z:1.5},{at:.5,x:0,z:1.5},{at:1,x:10,z:2}]},{type:'early'},{type:'normalize',peakDb:-2}]},
  {name:'Reverse bloom',steps:[{type:'reverb',space:'hall',reverse:true,decay:1.9,wet:.77},{type:'fade',inMs:180,outMs:6},{type:'normalize',peakDb:-2}]},
  {name:'Clean up a take',steps:[{type:'removeDC'},{type:'eq',bands:[{shape:'highpass',hz:50}]},{type:'silence',keepMs:20},{type:'fade'},{type:'normalize',peakDb:-3}]},
  {name:'Handheld radio',steps:[{type:'eq',bands:[{shape:'highpass',hz:380,poles:4},{shape:'lowpass',hz:3300,poles:4},{shape:'peak',hz:1400,db:5}]},{type:'compressor',ratio:8},{type:'distort',driveDb:18},{type:'crush',bits:9,hold:3},{type:'normalize',peakDb:-3}]},
  {name:'Worn tape',steps:[{type:'distort',shape:'tape',driveDb:6},{type:'wow',jitter:.1},{type:'eq',bands:[{shape:'lowpass',hz:7400},{shape:'peak',hz:125,db:3}]},{type:'normalize',peakDb:-3}]},
  {name:'Small machine',steps:[{type:'pitchTime',semitones:5,formant:-3,preserveFormants:true},{type:'modulate',hz:71,depth:.6},{type:'comb',delayMs:8,tailMs:140},{type:'limiter'}]},
  {name:'Glitch',steps:[{type:'speed',points:[{at:0,value:1},{at:.6,value:.25},{at:.68,value:2},{at:1,value:1}]},{type:'crush',bits:6,hold:9,dither:true},{type:'modulate',mode:'frequencyShift',hz:-150,wet:.3},{type:'limiter'}]},
  {name:'Crisp impact',steps:[{type:'transient',attackDb:9,sustainDb:-3},{type:'eq',bands:[{hz:200,db:4},{hz:4500,db:3}]},{type:'normalize',peakDb:-1}]}
].map(x=>chainSpec.parse(x));
