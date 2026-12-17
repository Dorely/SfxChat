import { granular } from './grains';
import { idle, movement, type Modulate } from './movement';
import type { Layer, Group, Send, Strip, VoiceInfo } from '../shared/design';
import { layerSeed } from '../shared/design-edit';
import type { Plan, Voice } from './design-plan';
import type { OfflineDesign, Output } from './offline';
import { fades } from './edits';
import { lookup, processSound, type MediaBank } from './process-sound';
import { allocate, atRate, automation, changeSpeed, channelAt, copy, finite, frames, guard, levels, maxSamples, peakAt, resize, size, tau } from './processing-utils';
import { pitchTime } from './spectral';
import { generator } from './voice';
import { clamp, gain, mono, peakOf, seeded, type Sound } from './wave';

type Lane=Strip['automation'][number];
const ms=(value:number,rate:number)=>Math.round(value*rate/1000);
function control(strip:Strip,target:Lane['target'],fallback:number,send?:string) {
  const lane=strip.automation.find(a=>a.target===target && (!send || send===a.send));
  return lane ? automation(lane.points,fallback,lane.curve) : ()=>fallback;
}

/** Sparse inserts share a growing stereo buffer. Capacity is charged before allocation. */
class Budget {
  live=0;
  processed=0;
  reserve(count:number) {
    this.live+=count;
    if(this.live>2*maxSamples) throw new Error('Reduce the number of simultaneous buses or stem length.');
  }
  charge(count:number) {
    this.processed+=count;
    if(this.processed>maxSamples*12) throw new Error('Too much material for one pass. Freeze layers or trim event sources.');
  }
}
class Bus {
  private data?:Sound;
  private used=0;
  constructor(private rate:number,private budget:Budget,private stop?:number) {}
  add(s:Sound,at=0,level?:(time:number)=>number) {
    const start=Math.max(0,at),end=Math.min(this.stop??Infinity,at+frames(s));
    if(start>=end) return;
    const previous=this.data?frames(this.data):0;
    if(end>previous) {
      const capacity=Math.min(this.stop??Infinity,maxSamples/2,Math.max(end,Math.ceil(previous*1.4)));
      guard(end,2);
      this.budget.reserve((capacity-previous)*2);
      const next=allocate(capacity,2,this.rate);
      if(this.data) for(const [i,c] of next.channels.entries()) c.set(this.data.channels[i]);
      this.data=next;
    }
    const [left,right]=this.data!.channels,a=s.channels[0],b=channelAt(s,1);
    const denom=Math.max(1,frames(s)-1);
    for(let i=start;i<end;i++) {
      const j=i-at,k=level?gain(clamp(level(j/denom),-120,36)):1;
      left[i]+=a[j]*k; right[i]+=b[j]*k;
    }
    this.used=Math.max(end,this.used);
  }
  take():Sound {
    if(!this.data) return allocate(1,2,this.rate);
    this.budget.reserve(-size(this.data));
    const s=this.data; this.data=undefined;
    return {sampleRate:this.rate,channels:s.channels.map(c=>c.subarray(0,this.used))};
  }
}

function fader(s:Sound,strip:Strip,voice?:Voice,mod:Modulate=idle) {
  const volume=control(strip,'gainDb',strip.gainDb),pan=control(strip,'pan',strip.pan),width=control(strip,'width',strip.width);
  const lp=control(strip,'lowpassHz',strip.lowpassHz),hp=control(strip,'highpassHz',strip.highpassHz);
  const manualGain=(voice?.gainDb??strip.gainDb)-strip.gainDb,manualPan=(voice?.pan??strip.pan)-strip.pan;
  const stereo=s.channels.length>1,a=s.channels[0],b=channelAt(s,1),out=allocate(frames(s),2,s.sampleRate);
  const low=[0,0],high=[0,0],factor=-tau/s.sampleRate;
  for(let i=0;i<a.length;i++) {
    const t=i/Math.max(1,a.length-1),p=clamp(mod('pan',t,pan(t)+manualPan),-1,1),w=clamp(mod('width',t,width(t)),0,4);
    const amount=gain(clamp(mod('gainDb',t,volume(t)+manualGain),-120,48))*(stereo?1:Math.SQRT1_2);
    const mid=(a[i]+b[i])*.5,side=(a[i]-b[i])*w*.5;
    const cutoff=mod('lowpassHz',t,lp(t)),floor=mod('highpassHz',t,hp(t));
    const l=cutoff>=s.sampleRate*.499?0:Math.exp(factor*Math.max(5,cutoff)),h=floor<=0?1:Math.exp(factor*floor);
    for(let c=0;c<2;c++) {
      const k=c?1:-1;
      const value=mid-k*side;
      low[c]=value+l*(low[c]-value);
      high[c]=low[c]+h*(high[c]-low[c]);
      out.channels[c][i]=(low[c]-high[c])*amount*Math.sqrt(1+k*p);
    }
  }
  return out;
}
function fit(s:Sound,layer:Layer,voice:Voice,rate:number,mod:Modulate) {
  const offset=ms(layer.offsetMs,rate);
  if(offset>=frames(s)) throw new Error('Layer offset exceeds the source length on '+layer.id);
  if(layer.reverse) for(const c of s.channels) c.reverse();
  if(offset) s={sampleRate:rate,channels:s.channels.map(c=>c.slice(offset))};
  const original=frames(s),pitch=control(layer,'pitch',layer.pitch),speed=control(layer,'speed',layer.speed);
  const ratio=(t:number)=>clamp(mod('speed',t,speed(t))*2**(clamp(mod('pitch',t,pitch(t)+voice.pitch-layer.pitch),-120,120)/12),.025,24);
  const moving=layer.automation.some(a=>a.target==='pitch'||a.target==='speed');
  const modulated=layer.motion.some(m=>m.routes.some(r=>r.target==='speed'||r.target==='pitch'));
  const divisions=modulated?Math.min(60000,Math.max(256,Math.ceil(original*1000/rate))):256;
  if(moving || modulated) s=changeSpeed(s,{type:'speed',rate:1,wet:1,bypass:false,points:Array.from({length:divisions+1},(_,i)=>({at:i/divisions,value:ratio(i/divisions)}))});
  else if(ratio(0)!==1) s=resize(s,Math.max(1,Math.round(original/ratio(0))));
  let scale=frames(s)/original;
  if(layer.durationMs!==undefined) {
    const n=Math.max(1,ms(layer.durationMs,rate));
    switch(layer.fit) {
      case 'speed':s=resize(s,n);scale=n/original;break;
      case 'stretch':
        s=pitchTime(s,{type:'pitchTime',mode:'balanced',semitones:0,formant:0,preserveFormants:false,pitchEnvelope:[],stretch:n/frames(s),wet:1,bypass:false},seeded(voice.seed));
        scale=n/original;break;
      case 'pad':case 'crop':case 'loop':s=pad(s,layer.fit==='crop'?Math.min(n,frames(s)):n,layer.fit==='loop');break;
    }
  }
  const sourceMarker=ms(voice.markerSeconds??0,rate);
  const marker=Math.round(((layer.reverse?original+offset-1-sourceMarker:sourceMarker)-offset)*scale);
  return {s:fades(s,ms(layer.fadeInMs,rate),ms(layer.fadeOutMs,rate),'cosine'),marker};
}
function pad(s:Sound,length:number,loop=false) {
  if(length===frames(s)) return s;
  const out=allocate(length,s.channels.length,s.sampleRate);
  for(const [i,c] of out.channels.entries()) {
    c.set(s.channels[i].subarray(0,length));
    if(loop) for(let j=frames(s);j<length;j*=2) c.copyWithin(j,0,Math.min(j,length-j));
  }
  return out;
}
function alignment(s:Sound,l:Layer,marker:number) {
  if(l.align==='start') return 0;
  if(l.align==='end') return frames(s);
  if(l.align==='marker'||l.align==='sync') return marker;
  const edge=peakOf(s)*(l.align==='peak'?1:.16);
  for(let i=0;i<frames(s);i++) if(peakAt(s,i)>=edge) return i;
  return 0;
}
function effects(s:Sound,strip:Strip,bank:MediaBank,seed:number) {
  return strip.bypass?s:atRate(processSound(s,strip.chain,bank,seeded(seed)),s.sampleRate);
}

interface Mix { audio:Sound; stems:Map<string,Sound>; events:VoiceInfo[] }
function mix(plan:Plan,bank:MediaBank,budget:Budget,wanted:Set<string>):Mix {
  const d=plan.design,rate=d.sampleRate,stop=d.durationMs===undefined?undefined:Math.max(1,ms(d.durationMs,rate));
  const create=()=>new Bus(rate,budget,stop);
  const main=create(),groups=new Map(d.groups.map(g=>[g.id,create()])),returns=new Map(d.returns.map(r=>[r.id,create()]));
  const stems=new Map<string,Sound>(),events:VoiceInfo[]=[];
  const retain=(id:string,s:Sound)=>{
    if(wanted.has(id)) { budget.reserve(size(s)); stems.set(id,s); }
  };
  const send=(strip:Strip,sends:Send[],pre:Sound,post:Sound,at:number)=>{
    for(const output of sends) returns.get(output.id)!.add(output.pre?pre:post,at,control(strip,'sendDb',output.gainDb,output.id));
  };
  const voices=new Map<string,Voice[]>();
  for(const event of plan.voices) {
    if(!voices.has(event.layer)) voices.set(event.layer,[]);
    voices.get(event.layer)!.push(event);
  }
  for(const layer of d.layers) {
    const bus=create();
    for(const event of voices.get(layer.id)??[]) {
      let s:Sound,mod:Modulate|undefined;
      if(event.source) s=copy(lookup(bank,event.source));
      else if(event.nested) s=mix(event.nested,bank,budget,new Set()).audio;
      else if(layer.source.type==='granular') {
        const ref=atRate(lookup(bank,layer.source.reference),rate);
        mod=movement(d,layer,event,bank,layer.source.duration??frames(ref)/rate);
        s=granular(ref,{...layer.source,wet:1,bypass:false},seeded(event.seed),mod);
      }
      else if(layer.source.type!=='sample' && layer.source.type!=='pool' && layer.source.type!=='design')
      {
        mod=movement(d,layer,event,bank,layer.source.durationMs/1000);
        s=generator(layer.source,rate,seeded(event.seed),mod,bank);
      }
      else throw new Error('No source for '+layer.id);
      budget.charge(size(s));
      mod??=movement(d,layer,event,bank,frames(s)/s.sampleRate);
      const prepared=fit(atRate(s,rate),layer,event,rate,mod);
      const pre=effects(prepared.s,layer,bank,layerSeed(event.seed,'chain'));
      const post=fader(pre,layer,event,mod);
      budget.charge(size(post));
      const position=event.at-alignment(post,layer,prepared.marker);
      const {nested,markerSeconds,...info}=event;
      events.push({...info,position,frames:frames(post)});
      bus.add(post,position); send(layer,layer.sends,pre,post,position);
    }
    const buffer=bus.take();
    retain(layer.id,buffer);
    if(layer.group) groups.get(layer.group)!.add(buffer);
    else if(!plan.onlyReturns) main.add(buffer);
  }
  for(const bus of [...d.groups,...d.returns]) {
    const input=(groups.get(bus.id)??returns.get(bus.id))!.take();
    if(bus.mute) continue;
    const pre=effects(input,bus,bank,layerSeed(d.seed,bus.id));
    const post=fader(pre,bus);
    if('sends' in bus) send(bus,(bus as Group).sends,pre,post,0);
    if(!plan.onlyReturns || !groups.has(bus.id)) main.add(post);
    retain(bus.id,post);
  }
  const rawMix=main.take();
  let result=pad(rawMix,stop??(frames(rawMix)+ms(d.tailMs,rate)));
  result=fader(effects(result,d.master,bank,layerSeed(d.seed,'master')),d.master);
  if(d.channels===1) result={channels:[mono(result.channels)],sampleRate:rate};
  if(stop) result=pad(result,stop);
  if(!stop && frames(result)===1 && !peakOf(result)) throw new Error('No audible events. Check solo, probability and timing, or specify a fixed duration for silence.');
  return {audio:finite(result),stems,events};
}

export function mixDesign(task:OfflineDesign,bank:MediaBank):Output {
  const d=task.plan.design,parts=new Set<string>();
  if(task.part!=='mix') parts.add(task.part);
  if(task.stems==='all'||task.stems==='layers') for(const l of d.layers) parts.add(l.id);
  if(task.stems==='all'||task.stems==='buses') for(const b of [...d.groups,...d.returns]) parts.add(b.id);
  const result=mix(task.plan,bank,new Budget(),parts);
  const n=frames(result.audio);
  guard(n,parts.size*2+result.audio.channels.length);
  const extract=(id:string)=>finite(pad(result.stems.get(id)??allocate(1,2,d.sampleRate),n));
  const audio=task.part==='mix'?result.audio:extract(task.part);
  parts.delete(task.part);
  const stems=[...parts].map(id=>({id,audio:extract(id)}));
  return {audio,levels:levels(audio),stems,events:result.events};
}
