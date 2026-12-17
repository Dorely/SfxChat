import { proceduralStarters } from './procedural-templates';
import { designSpec, type Design } from './design';

const limiter=[{type:'limiter',ceilingDb:-1}];
export const designs:Design[]=[
  {
    name:'Latch · spring and casing',tags:['mechanical','small'],leadMs:25,markers:[{id:'catch',atMs:58}],
    layers:[
      {id:'tap',role:'attack',atMs:-2,source:{type:'noise',durationMs:22,decayMs:8,sustain:.04,releaseMs:8},lowpassHz:6600},
      {id:'body',source:{type:'oscillator',hz:540,endHz:174,sweep:.36,durationMs:125,sustain:.1,decayMs:40},gainDb:-5},
      {id:'snap',role:'detail',sync:'catch',source:{type:'noise',color:'pink',durationMs:49,sustain:0,decayMs:30,releaseMs:14},highpassHz:1300,gainDb:5,
        chain:[{type:'comb',delayMs:1.9,feedback:.83,tailMs:80,wet:.45}]},
      {id:'spring',role:'tail',sync:'catch',atMs:8,source:{type:'oscillator',shape:'triangle',hz:2190,endHz:1890,durationMs:140,sustain:.02,decayMs:50},gainDb:-12}
    ],master:{chain:[{type:'normalize',peakDb:-3}]},
    macros:[{id:'size',name:'Casing size',value:.4,targets:[{path:'layers.body.pitch',from:8,to:-14},{path:'layers.snap.chain.0.delayMs',from:1,to:4},{path:'markers.catch.atMs',from:32,to:105}]}]
  },{
    name:'Flyby · air and drive',tags:['sweep'],leadMs:580,markers:[{id:'pass',atMs:0}],
    layers:[
      {id:'wind',atMs:-580,role:'texture',source:{type:'noise',color:'pink',durationMs:1310,attackMs:540,decayMs:220,sustain:.37,releaseMs:510},gainDb:3,group:'flight',
        automation:[{target:'lowpassHz',points:[{at:0,value:370},{at:.42,value:9200},{at:1,value:270}]}]},
      {id:'drive',atMs:-440,source:{type:'oscillator',shape:'saw',hz:190,endHz:83,sweep:1.5,durationMs:1040,attackMs:430,releaseMs:530},group:'flight',lowpassHz:650,gainDb:-7},
      {id:'whine',role:'detail',atMs:-180,source:{type:'oscillator',hz:1610,endHz:750,durationMs:455,attackMs:140,releaseMs:315},group:'flight',gainDb:-13}
    ],
    groups:[{id:'flight',automation:[{target:'pan',curve:'cosine',points:[{at:0,value:-.95},{at:.48,value:0},{at:1,value:.95}]}]}],
    master:{chain:[{type:'normalize',peakDb:-2}]},
    macros:[{id:'distance',targets:[{path:'groups.flight.lowpassHz',from:20000,to:900,curve:.35},{path:'layers.wind.gainDb',from:4,to:-6}]}]
  },{
    name:'Signal · two stage',tags:['interface'],layers:[
      {id:'start',role:'attack',source:{type:'oscillator',hz:740,endHz:880,durationMs:92,attackMs:5,releaseMs:60}},
      {id:'reply',atMs:88,source:{type:'oscillator',hz:1320,durationMs:260,attackMs:8,decayMs:100,releaseMs:200},gainDb:-1},
      {id:'overtone',atMs:91,role:'tail',source:{type:'oscillator',hz:2643,durationMs:185,attackMs:5,releaseMs:160},gainDb:-16}
    ],master:{chain:limiter},macros:[{id:'tune',targets:['start','reply','overtone'].map(id=>({path:'layers.'+id+'.pitch',from:-12,to:12}))}]
  }
].map(x=>designSpec.parse(x)).concat(proceduralStarters);
