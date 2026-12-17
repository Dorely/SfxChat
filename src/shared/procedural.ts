import { grainFields } from './treatment';
import { z } from 'zod';
import { points } from './processing';
import { sourceRef } from './samples';
import { defaultPartials, partialSchema } from './modulation';

const scalar=(lo:number,hi:number,d:number)=>z.number().min(lo).max(hi).default(d);
const time=scalar(0,600000,0),amount=scalar(0,1,1);
export const controlId=z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,47}$/).refine(x=>!Object.hasOwn(Object.prototype,x)&&x!=='prototype');
export const eventKinds=['scatter','burst','bounce','cascade','pulse','stream','collision','friction','ratchet','swarm','footsteps','sequence'] as const;
const manualEvent=z.object({atMs:time,velocity:amount,pitch:scalar(-60,60,0),pan:scalar(-1,1,0),gainDb:scalar(-120,48,0)}).strict();
export const eventPattern=z.object({
  type:z.enum(eventKinds),durationMs:scalar(.1,600000,1000),count:z.number().int().min(1).max(4096).default(12),
  rate:scalar(.001,1000,10),clock:z.enum(['seconds','beats']).default('seconds'),rateEnvelope:points,
  density:amount,minimumMs:time,jitter:scalar(0,1,.12),swing:scalar(-.95,.95,0),shape:scalar(.05,20,1),
  decayDb:scalar(-36,120,6),pitchStep:scalar(-48,48,0),spread:scalar(0,1,.2),
  pressure:points,velocity:amount,velocityJitter:scalar(0,1,.1),restitution:scalar(.05,.99,.7),
  height:scalar(.0001,100,1),gravity:scalar(.01,100,9.81),accentEvery:z.number().int().min(1).max(1024).default(4),
  accentDb:scalar(-24,24,0),group:controlId.optional(),sequence:z.array(manualEvent).max(4096).default([])
}).strict();
export type EventPattern=z.infer<typeof eventPattern>;
export type EventPoint=z.infer<typeof manualEvent>;

export const modTypes=['sine','triangle','saw','square','steps','curve','adsr','random','hold','drift','walk','follower','pitchTrack','trigger','velocity','index','macro','constant'] as const;
export const modTargets=['gainDb','pan','width','lowpassHz','highpassHz','pitch','speed','fmIndex','morph','pulseWidth','rpm','brightness','excitation','grainPosition','grainPitch','grainDensity'] as const;
export type ModTarget=typeof modTargets[number];
const route=z.object({target:z.enum(modTargets),depth:scalar(-96000,96000,1),offset:scalar(-96000,96000,0),
  mode:z.enum(['add','scale','set']).default('add'),curve:scalar(.01,20,1)}).strict();
const stage=z.object({
  id:controlId,type:z.enum(modTypes),rate:scalar(0,250,1),phase:scalar(0,1,0),clock:z.enum(['seconds','beats','voice']).default('seconds'),
  delayMs:time,attackMs:scalar(0,600000,5),decayMs:scalar(0,600000,80),sustain:scalar(0,1,.5),releaseMs:scalar(0,600000,100),
  smoothMs:time,thresholdDb:scalar(-120,12,-30),width:scalar(.001,.999,.5),bipolar:z.boolean().default(false),
  points,steps:z.array(z.number().min(-1).max(1)).min(1).max(256).default([1,0,.5,0]),
  reference:sourceRef.optional(),macro:controlId.optional(),input:controlId.optional(),
  combine:z.enum(['multiply','add','subtract','min','max']).default('multiply'),
  rateControl:controlId.optional(),rateDepth:scalar(-250,250,1),scale:scalar(-100,100,1),offset:scalar(-100,100,0),
  routes:z.array(route).max(16).default([])
}).strict();
export const motionSpec=z.array(stage).max(32).default([]);
export type Motion=z.infer<typeof motionSpec>;
export const voiceEnvelope={
  durationMs:scalar(.1,600000,300),attackMs:scalar(0,600000,1),decayMs:scalar(0,600000,60),
  sustain:scalar(0,1,.75),releaseMs:scalar(0,600000,120),levelDb:scalar(-120,18,-9)
};
const frequency={
  hz:scalar(.01,40000,180),endHz:z.number().min(.01).max(40000).optional(),sweep:scalar(.01,24,1),phase:scalar(0,1,0)
};
const shape=z.enum(['sine','triangle','square','saw','pulse']).default('sine');
export const oscSpec=z.object({type:z.literal('oscillator'),...voiceEnvelope,...frequency,shape,
  pulseWidth:scalar(.01,.99,.5),unison:z.number().int().min(1).max(16).default(1),detuneCents:scalar(0,2400,15),
  syncRatio:scalar(0,32,0),sub:scalar(0,1,0),drift:scalar(0,1,0)
}).strict();
export const noiseSpec=z.object({type:z.literal('noise'),...voiceEnvelope,
  color:z.enum(['white','brown','pink','blue','violet','scooped','dust','impulse','crackle','walk','velvet']).default('white'),
  density:scalar(.01,96000,90),roughness:scalar(0,1,.5)
}).strict();
const operator=z.object({
  ratio:scalar(.001,128,1),offsetHz:scalar(-24000,24000,0),shape,phase:scalar(0,1,0),amplitude:scalar(0,10,1),
  index:scalar(0,100,1),feedback:scalar(-10,10,0),decayMs:time,attackMs:time,
  inputs:z.array(z.number().int().min(0).max(11)).max(12).default([]),output:scalar(-1,1,0)
}).strict();
const modes=z.array(z.object({ratio:scalar(.01,128,1),gain:scalar(0,5,1),decay:scalar(.01,5,1)}).strict()).max(64).default([]);
export const materialNames=['wood','metal','glass','stone','ceramic','plastic','paper','membrane','bell','bar','water'] as const;
const excitation={
  reference:sourceRef.optional(),exciter:z.enum(['impact','pluck','friction','rattle','bow','air']).default('impact'),
  hardness:scalar(0,1,.6),pressure:scalar(0,1,.8),roughness:scalar(0,1,.35),strike:scalar(0,1,.28),
  damping:scalar(0,1,.35),ringMs:scalar(1,60000,550),density:scalar(.1,12000,45),direct:scalar(0,1,.1)
};
export const synthOptions=[
  oscSpec,noiseSpec,
  z.object({type:z.literal('granular'),reference:sourceRef,...grainFields}).strict(),
  z.object({type:z.literal('additive'),...voiceEnvelope,...frequency,morph:scalar(0,1,0),partials:z.array(partialSchema).min(1).max(96).default(defaultPartials)}).strict(),
  z.object({type:z.literal('fm'),...voiceEnvelope,...frequency,index:scalar(0,50,1),
    operators:z.array(operator).min(1).max(12).default([operator.parse({ratio:2.01,index:1,decayMs:180}),operator.parse({inputs:[0],index:4,output:1})])}).strict(),
  z.object({type:z.literal('wavetable'),...voiceEnvelope,...frequency,morph:scalar(0,1,0),reference:sourceRef.optional(),
    tables:z.array(z.array(z.number().min(-1).max(1)).min(2).max(16384)).max(32).default([]),
    cycles:z.number().int().min(1).max(256).default(1),removeDC:z.boolean().default(true)}).strict(),
  z.object({type:z.literal('material'),...voiceEnvelope,...frequency,...excitation,material:z.enum(materialNames).default('wood'),
    modes,size:scalar(.05,32,1),inharmonicity:scalar(-.4,.4,0),brightness:scalar(0,1,.5)}).strict(),
  z.object({type:z.literal('string'),...voiceEnvelope,...frequency,...excitation,stiffness:scalar(0,1,.1)}).strict(),
  z.object({type:z.literal('tube'),...voiceEnvelope,...frequency,...excitation,closed:z.boolean().default(true)}).strict(),
  z.object({type:z.literal('engine'),...voiceEnvelope,rpm:scalar(1,100000,1200),endRpm:z.number().min(1).max(100000).optional(),
    cylinders:z.number().int().min(1).max(32).default(4),stroke:z.enum(['two','four','electric']).default('four'),
    load:scalar(0,1,.65),roughness:scalar(0,1,.08),whine:scalar(0,1,.2),gearRatio:scalar(.01,300,6)}).strict()
] as const;
export const synthSpec=z.discriminatedUnion('type',synthOptions);
export type Synth=z.infer<typeof synthSpec>;
export type Excited=Extract<Synth,{type:'material'|'string'|'tube'}>;
