import type { Excited, materialNames } from '../shared/procedural';
import { clamp, interpolate } from './wave';
import { tau, type Random } from './processing-utils';
import type { Modulate } from './movement';

// Creative starting points, independent of measured or proprietary object libraries.
// Rows specify partial ratios, decay relative to ringMs and high-mode damping.
export const materials:Record<typeof materialNames[number],[number[],number,number]>={
  wood:[[1,2.63,4.69,6.6,8.2,10.08],.46,.68],
  metal:[[1,1.42,2.14,2.91,4.31,5.83,8.09,10.6,13.9],1.8,.16],
  glass:[[1,2.32,3.81,5.03,6.74,8.88,12.04],1.43,.22],
  stone:[[1,1.61,2.37,3.91,6.32,7.71,10.1],.37,.54],
  ceramic:[[1,1.74,2.82,4.56,7.35],1.05,.38],
  plastic:[[1,1.23,2.21,2.9,4.72,5.8],.53,.59],
  paper:[[1,1.12,1.35,1.51,1.93,2.33,3.07,4.19,6.31,8.15],.14,.83],
  membrane:[[1,1.593,2.136,2.296,2.654,2.918,3.155,3.5],.95,.31],
  bell:[[.5,1,1.19,1.5,2,2.51,2.98,4.16,5.43],2.5,.14],
  bar:[[1,2.756,5.404,8.933,13.35,18.64],1.3,.16],
  water:[[1,1.06,2.03,3.11,4.3],.29,.67]
};
function exciter(s:Excited,rate:number,rng:Random,ref?:Float32Array) {
  let tick=0,low=0,stick=0;
  const drop=Math.exp(-1000/(rate*(.07+4*(1-s.hardness))));
  const filter=.05+.95*s.hardness;
  return (i:number,feedback:number)=>{
    const white=rng()*2-1;
    let x=0;
    if(ref) x=ref[i]??0;
    else switch(s.exciter) {
      case 'impact':case 'pluck':
        if(!i) tick=1;
        x=(i===0?1:white*(s.exciter==='pluck'?1:.58))*tick;
        tick*=drop;break;
      case 'rattle':
        if(!i||rng()<s.density/rate) tick=(.5+.5*rng())*(rng()>.5?1:-1);
        x=tick*(.8+white*.2);tick*=drop;break;
      case 'air':x=(white*.2+.09*Math.tanh(feedback*4))*(.2+s.roughness);break;
      case 'friction':
        stick+=s.density/rate*(.5+rng());
        if(stick>1) {stick-=1;tick=white;}
        x=white*(.03+s.roughness*.1)+tick*.6; tick*=drop;break;
      case 'bow':{
        const slip=.3+.04*white*s.roughness-feedback;
        x=.3*slip/(1+10*slip*slip)+white*.01*s.roughness;
        break;
      }
    }
    low+=filter*(x-low);
    return low*s.pressure;
  };
}
type Physical=(i:number,t:number,hz:number)=>number;
export function resonator(s:Excited,rate:number,rng:Random,mod:Modulate,ref?:Float32Array):Physical {
  const hit=exciter(s,rate,rng,ref);
  let previous=0;
  if(s.type==='material') {
    const [ratios,time,fall]=materials[s.material];
    const modes=s.modes.length?s.modes:ratios.map((ratio,index)=>({ratio,gain:1/(1+index*.22),decay:time/(1+fall*index)}));
    if(rate*s.durationMs*modes.length>180e9) throw new Error('Shorten the modal voice or use fewer partials.');
    const states=modes.map(({ratio,gain,decay},i)=>{
      const tuned=ratio*(1+s.inharmonicity*i/Math.max(1,modes.length-1));
      const duration=s.ringMs*.001*decay*(.25+.75*Math.sqrt(s.size))/(.55+s.damping*1.6);
      return {ratio:tuned/s.size,gain:gain*Math.sin((i+1)*Math.PI*s.strike),
        radius:Math.exp(-Math.log(1000)/(rate*duration)),re:0,im:0,cos:0,sin:0};
    });
    let lastHz=-1;
    return (i,t,hz)=>{
      const drive=hit(i,previous)*clamp(mod('excitation',t,1),0,8);
      const brightness=clamp(mod('brightness',t,s.brightness));
      const base=s.material==='water'?hz*(1+.6*(1-Math.exp(-t*7))):hz;
      let x=0;
      for(let k=0;k<states.length;k++) {
        const m=states[k],freq=base*m.ratio;
        if(freq>=rate*.485) continue;
        if(base!==lastHz) { const angle=tau*freq/rate; m.cos=Math.cos(angle)*m.radius;m.sin=Math.sin(angle)*m.radius; }
        const re=m.re*m.cos-m.im*m.sin+drive;
        m.im=m.im*m.cos+m.re*m.sin; m.re=re;
        const tilt=1/(1+k*(1-brightness)*1.6);
        x+=m.im*m.gain*tilt;
      }
      lastHz=base;previous=Math.tanh(x*.4);
      return (1-s.direct)*previous+s.direct*drive;
    };
  }
  // Fractional-delay loop. A negative reflection at one end gives a closed pipe.
  const closed=s.type==='tube' && s.closed,buffer=new Float32Array(Math.ceil(rate/5)+8);
  const damping=clamp(s.damping*.85+.04,0,.95);
  let low=0,last=0;
  const read=(at:number)=>{
    const pos=(at%buffer.length+buffer.length)%buffer.length;
    return pos<buffer.length-1?interpolate(buffer,pos):buffer[buffer.length-1]+(buffer[0]-buffer[buffer.length-1])*(pos+1-buffer.length);
  };
  return (i,t,hz)=>{
    const delay=clamp(rate/((closed?2:1)*hz)-damping/(1-damping),2,buffer.length-3);
    const drive=hit(i,previous)*clamp(mod('excitation',t,1),0,8);
    const delayed=read(i-delay),reflected=(closed?-1:1)*delayed;
    low=damping*low+(1-damping)*reflected;
    const loss=Math.exp(-Math.log(1000)*delay/(rate*s.ringMs*.001));
    const dispersed=s.type==='string'?low+(last-low)*s.stiffness:low;
    last=low;
    const y=Math.tanh(drive+loss*dispersed);
    buffer[i%buffer.length]=y;
    const out=s.type==='string'?y-read(i-s.strike*delay):y;
    previous=out;
    return (1-s.direct)*out+s.direct*drive;
  };
}
