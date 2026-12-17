import { z } from 'zod';
import { sourceRef } from './samples';

const number=(lo:number,hi:number,value:number)=>z.number().min(lo).max(hi).default(value);
const int=(lo:number,hi:number,value:number)=>z.number().int().min(lo).max(hi).default(value);
const amount=(v:number)=>number(0,1,v);
const seconds=z.number().min(0).max(7200);
const envelope=z.array(z.object({at:z.number().min(0).max(1),value:z.number().min(-100000).max(100000)}).strict()).max(512).default([]);
const processor=<T extends string,F extends z.ZodRawShape>(type:T,fields:F,wet=1)=>z.object({
  type:z.literal(type),bypass:z.boolean().default(false),wet:amount(wet),...fields
}).strict();
const analysis={fftSize:z.union([z.literal(512),z.literal(1024),z.literal(2048),z.literal(4096),z.literal(8192)]).default(2048)};
const spectralMask=z.object({
  start:seconds.default(0),end:seconds.optional(),lowHz:number(0,96000,0),highHz:number(1,96000,96000),
  mode:z.enum(['gain','repair','erase','keep']).default('gain'),gainDb:number(-120,48,-18),featherMs:number(0,5000,12),featherHz:number(0,24000,60)
}).strict();
const position=z.object({
  at:z.number().min(0).max(1),x:number(-1000,1000,0),y:number(-1000,1000,0),z:number(-1000,1000,1)
}).strict();
const tap=z.object({timeMs:number(.001,30000,240),pan:number(-1,1,0),gainDb:number(-120,24,-6),feedback:number(-.99,.99,0)}).strict();
const delayFields={timeMs:number(.01,30000,285),feedback:number(-.99,.99,.37),tailMs:number(0,120000,1300)};
const sweepFields={hz:number(.001,40,.23),feedback:number(-.985,.985,.15),offset:number(-360,360,90)};
export const grainFields={
  duration:seconds.optional(),sizeMs:number(1,4000,89),sizeJitter:amount(.14),density:number(.1,500,35),jitter:amount(.15),
  distribution:z.enum(['grid','random','poisson']).default('grid'),tempo:number(1,1000,120),syncBeats:number(0,64,0),
  position:amount(0),travel:number(-20,20,1),positionEnvelope:envelope,densityEnvelope:envelope,
  scatterMs:number(0,600000,48),pitch:number(-48,48,0),pitchJitter:number(0,48,1),pitchEnvelope:envelope,
  reverse:amount(0),drift:amount(0),pan:number(-1,1,0),spread:amount(.4),gainJitter:number(0,60,2),
  fadeInMs:number(0,60000,4),fadeOutMs:number(0,60000,15),
  window:z.enum(['hann','triangle','gaussian','trapezoid','sine']).default('hann'),attack:amount(.18),release:amount(.35),
  wrap:z.boolean().default(true),normalize:z.boolean().default(true),quantize:z.array(z.number().min(-48).max(48)).max(128).default([])
};
export const treatmentSteps=[
  processor('dehum',{hz:number(10,400,60),harmonics:int(1,64,8),q:number(.1,300,40)}),
  processor('wind',{hz:number(20,1500,130),thresholdDb:number(-100,6,-42),reductionDb:number(0,72,22)}),
  processor('declick',{thresholdDb:number(2,80,19),widthMs:number(.01,20,.22),floorDb:number(-120,0,-48)}),
  processor('declip',{thresholdDb:number(-36,0,-.2),widthMs:number(.01,200,6),extraDb:number(0,18,3)}),
  processor('denoise',{...analysis,reference:sourceRef.optional(),profileStart:seconds.default(0),profileSeconds:number(.001,120,.25),
    adaptive:z.boolean().default(false),reductionDb:number(0,96,16),sensitivityDb:number(-48,48,3),smoothing:int(0,64,3),residue:z.boolean().default(false)}),
  processor('spectralEdit',{...analysis,masks:z.array(spectralMask).min(1).max(128).default([spectralMask.parse({})])}),
  processor('spectral',{...analysis,mode:z.enum(['smear','blur','tilt','contrast','mirror','scramble','gate','tonal','noisy','harmonic','percussive','whisper']).default('smear'),
    radius:int(1,80,7),amount:amount(1),db:number(-120,48,-42),pivotHz:number(10,96000,1200),decayMs:number(1,10000,130)}),
  processor('crossSynthesis',{...analysis,reference:sourceRef,mode:z.enum(['vocode','morph','envelope','phase','multiply','subtract','imprint']).default('vocode'),
    amount:amount(.8),smoothBins:int(0,128,8),alignment:z.enum(['loop','fit','start']).default('loop'),shift:number(-36,36,0),followLevel:z.boolean().default(true)}),
  processor('granular',grainFields),
  processor('stereo',{width:number(-3,4,1),pan:number(-1,1,0),panEnvelope:envelope,widthEnvelope:envelope,
    midDb:number(-90,24,0),sideDb:number(-90,24,0),balance:number(-1,1,0),delayMs:number(-100,100,0),bassMonoHz:number(0,2000,0),swap:z.boolean().default(false)}),
  processor('motion',{path:z.array(position).min(1).max(512).default([{at:0,x:-6,y:0,z:1},{at:1,x:6,y:0,z:1}]),
    referenceMeters:number(.01,100,1),falloff:number(0,4,1),doppler:amount(1),speedOfSound:number(100,1000,343),
    air:amount(.35),occlusion:amount(0),earSpacing:number(0,.5,.18),maxDelayMs:number(0,5000,1000),keepDelay:z.boolean().default(false)}),
  processor('early',{width:number(.5,200,6),length:number(.5,200,9),height:number(.5,100,3),absorption:amount(.43),
    sourceX:amount(.23),sourceY:amount(.31),sourceZ:amount(.5),listenerX:amount(.68),listenerY:amount(.62),listenerZ:amount(.46)},.26),
  processor('delay',{...delayFields,pingPong:z.boolean().default(false),lowpassHz:number(20,96000,7200),highpassHz:number(0,96000,80),
    tempo:number(1,1000,120),syncBeats:number(0,64,0),reverse:z.boolean().default(false),
    taps:z.array(tap).max(24).default([])},.32),
  processor('chorus',{...sweepFields,depthMs:number(.01,30,3.6),delayMs:number(.1,100,15),voices:int(1,8,3)},.38),
  processor('flanger',{...sweepFields,depthMs:number(.01,20,2.4),delayMs:number(.01,50,2.8)},.48),
  processor('phaser',{...sweepFields,stages:int(1,16,6),lowHz:number(5,24000,220),highHz:number(10,96000,3600)},.5),
  processor('reverb',{space:z.enum(['room','hall','plate','chamber','spring','outdoor']).default('room'),decay:number(.02,30,1.25),preMs:number(0,1000,12),
    damping:amount(.42),diffusion:amount(.84),width:amount(.85),reverse:z.boolean().default(false),gateMs:number(0,30000,0)},.23),
  processor('convolve',{reference:sourceRef,duration:seconds.optional(),preMs:number(0,3000,0),normalize:z.boolean().default(true),reverse:z.boolean().default(false),
    trimTail:z.boolean().default(false)},.36)
] as const;
