import { designSpec, type Design } from './design';

const clear={chain:[{type:'normalize',peakDb:-3}]};
const shapes={attackMs:0,sustain:1,releaseMs:40};
export const proceduralStarters:Design[]=[
  {
    name:'Tin marble · bounce',tags:['material','metal','impact'],
    layers:[{id:'strike',source:{type:'material',material:'metal',hz:1220,durationMs:184,ringMs:170,hardness:.88,...shapes},
      events:{type:'bounce',height:.38,gravity:9.81,restitution:.68,durationMs:1550,count:11,jitter:.022,decayDb:1,spread:.04,group:'touch'},
      random:{pitch:.7,pan:.08}},
    {id:'floor',source:{type:'material',material:'wood',hz:130,durationMs:104,ringMs:163,...shapes},
      events:{type:'bounce',height:.38,gravity:9.81,restitution:.68,durationMs:1550,count:11,jitter:.022,decayDb:1,spread:.04,group:'touch'}}],
    macros:[{id:'weight',targets:['strike','floor'].flatMap(id=>[{path:'layers.'+id+'.source.size',from:.5,to:2.4},{path:'layers.'+id+'.events.restitution',from:.79,to:.61}])}],
    master:clear
  },
  {
    name:'Gravel · skitter',tags:['stone','scatter'],
    layers:[
      {id:'chips',source:{type:'material',material:'stone',hz:1980,durationMs:72,hardness:.79,attackMs:0,decayMs:16,ringMs:84,direct:.56,damping:.74},
        random:{pitch:10,gainDb:3},events:{type:'scatter',durationMs:1040,count:83,shape:1.65,jitter:.51,spread:.65,decayDb:13}},
      {id:'stones',source:{type:'material',material:'wood',hz:604,durationMs:90,attackMs:0,ringMs:126,damping:.74,hardness:.8,direct:.3},
        events:{type:'bounce',height:.3,restitution:.67,spread:.28,durationMs:1150,decayDb:4,group:'stones'},random:{pitch:8},gainDb:3},
      {id:'silt',source:{type:'noise',color:'pink',durationMs:70,attackMs:1,decayMs:27,sustain:.02,releaseMs:25},
        events:{type:'friction',rate:52,durationMs:1100,count:149,spread:.72,pressure:[{at:0,value:.9},{at:.5,value:.72},{at:1,value:0}],decayDb:11},
        random:{pitch:7},highpassHz:970,lowpassHz:5340,gainDb:-1}
    ],
    master:{chain:[{type:'transient',attackDb:3},{type:'normalize',peakDb:-3}]}
  },
  {
    name:'Cable · pluck',tags:['pluck','string'],
    layers:[{id:'wire',source:{type:'string',exciter:'pluck',stiffness:.12,strike:.27,damping:.22,hz:110,durationMs:1300,ringMs:2400,...shapes}},
      {id:'bridge',source:{type:'material',material:'bar',hz:340,durationMs:320,ringMs:172,...shapes},gainDb:-13}],
    macros:[{id:'tension',targets:[{path:'layers.wire.source.hz',from:59,to:237},{path:'layers.wire.source.damping',from:.31,to:.08}]}],
    master:clear
  },
  {
    name:'Drive · ignition and climb',tags:['engine','vehicle'],
    layers:[{id:'starter',source:{type:'material',material:'metal',hz:490,durationMs:43,ringMs:60,...shapes},
      events:{type:'ratchet',durationMs:266,count:13,rate:28,decayDb:2,spread:.04},gainDb:-7},
      {id:'motor',atMs:168,source:{type:'engine',rpm:720,endRpm:4140,durationMs:2420,attackMs:72,releaseMs:310,sustain:1,whine:.33},
       motion:[{id:'load',type:'curve',points:[{at:0,value:.06},{at:.14,value:.54},{at:.24,value:.31},{at:.68,value:1},{at:.77,value:.58},{at:1,value:.92}],
         routes:[{target:'rpm',mode:'set',depth:3870,offset:750},{target:'gainDb',depth:5,offset:-4}]}],
       chain:[{type:'distort',shape:'tube',driveDb:3,wet:.32},{type:'eq',bands:[{shape:'highpass',hz:36}]}]}],
    macros:[{id:'throttle',targets:[{path:'layers.motor.motion.load.routes.0.depth',from:1600,to:6500}]}],master:clear
  },
  {
    name:'Marsh · hollow trill',tags:['creature','call'],
    layers:[{id:'throat',source:{type:'fm',hz:306,endHz:240,index:.72,durationMs:508,attackMs:51,releaseMs:179,
      operators:[{ratio:2.007,amplitude:.8,feedback:.7},{ratio:1,inputs:[0],index:2,output:1}]},
      motion:[{id:'arch',type:'curve',points:[{at:0,value:0},{at:.28,value:1},{at:1,value:.1}],routes:[{target:'pitch',depth:5},{target:'fmIndex',depth:1.1}]},
        {id:'trill',type:'sine',rate:23,rateControl:'arch',rateDepth:18,routes:[{target:'gainDb',depth:18,offset:-16},{target:'pitch',depth:1.85}]}],
      events:{type:'sequence',sequence:[{atMs:0},{atMs:532,pitch:2,gainDb:-3},{atMs:1282,pitch:-4,gainDb:-1}]},highpassHz:170,lowpassHz:3400,
      chain:[{type:'eq',bands:[{hz:720,q:2.2,db:9},{hz:1620,q:3,db:8},{hz:2700,q:2,db:3}]},{type:'distort',shape:'tube',driveDb:12,wet:.4}]},
      {id:'breath',source:{type:'tube',exciter:'air',hz:1050,endHz:690,durationMs:440,roughness:.81,attackMs:43,releaseMs:176,ringMs:240},
        events:{type:'sequence',sequence:[{atMs:28},{atMs:553},{atMs:1333}]},gainDb:12,motion:[{id:'breath',type:'drift',bipolar:true,rate:65,routes:[{target:'gainDb',depth:6}]}]}],
    master:clear
  },
  {
    name:'Pulse · digital pickup',tags:['interface','arcade'],
    layers:[{id:'chime',source:{type:'oscillator',shape:'pulse',pulseWidth:.2,hz:523.25,durationMs:81,releaseMs:18},
      events:{type:'sequence',sequence:[{atMs:0},{atMs:65,pitch:4},{atMs:130,pitch:7},{atMs:207,pitch:12}]},
      motion:[{id:'sweep',type:'saw',clock:'voice',routes:[{target:'pulseWidth',depth:.31}]}],chain:[{type:'crush',bits:7,hold:3}]}],
    master:clear
  },
  {
    name:'Ice · shifting harmonics',tags:['wavetable','shimmer'],
    layers:[{id:'halo',source:{type:'wavetable',hz:420,endHz:781,durationMs:1010,attackMs:160,releaseMs:640},
      motion:[{id:'motion',type:'drift',rate:8,routes:[{target:'morph',depth:1}]}],lowpassHz:5500},
      {id:'light',source:{type:'additive',hz:480,durationMs:460,attackMs:53,releaseMs:300},
        events:{type:'swarm',durationMs:890,count:5,spread:.95},random:{pitch:7},gainDb:-4}],
    master:clear
  }
].map(x=>designSpec.parse(x));
