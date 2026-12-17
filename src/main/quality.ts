import type { Check, Finding, Report, Rules } from '../shared/families';
import { fft, hann } from './dsp';
import { measure } from './measure';
import { frames, levels } from './processing-utils';
import { clamp, db, gain, type Sound } from './wave';

export interface Measurement {
  check:Check;
  envelope:number[];
  spectrum:number[];
}
function signature(s:Sound,from:number,end:number) {
  const n=1024,window=hann(n),re=new Float32Array(n),im=re.slice();
  const envelope=new Array<number>(64).fill(0),spectrum=new Array<number>(72).fill(0);
  const length=Math.max(1,end-from);
  for(const c of s.channels) {
    for(let i=from;i<end;i++) envelope[Math.floor((i-from)*64/length)]+=c[i]*c[i];
    for(let j=0;j<32;j++) {
      const start=from+Math.floor(length*(j+.5)/32)-n/2;
      for(let i=0;i<n;i++) re[i]=(c[start+i]??0)*window[i];
      im.fill(0);
      fft(re,im);
      for(let k=1;k<n/2;k++) {
        const band=clamp(Math.round(8*Math.log2(k*s.sampleRate/n/40)),0,71);
        spectrum[band]+=re[k]**2+im[k]**2;
      }
    }
  }
  const unit=(values:number[])=>{
    const sum=values.reduce((a,b)=>a+b);
    return values.map(x=>Math.sqrt(x/(sum||1)));
  };
  return {envelope:unit(envelope),spectrum:unit(spectrum)};
}

type Loop={startFrame:number;endFrame:number};
function seam(s:Sound,{startFrame:a,endFrame:b}:Loop) {
  if(a<0 || a>=b || b>frames(s)) throw new Error('Invalid sustain loop bounds.');
  let jump=0,slope=0;
  for(const c of s.channels) {
    jump=Math.max(jump,Math.abs(c[a]-c[b-1]));
    if(b-a>1) slope=Math.max(slope,Math.abs((c[a+1]-c[a])-(c[b-1]-c[b-2])));
  }
  return {startFrame:a,endFrame:b,jumpDb:db(jump),slopeDb:db(slope)};
}

/** The report only names technical risks. No threshold can select a creative take. */
export function inspectSound(s:Sound,r:Rules,region?:Loop|null):Measurement {
  const n=frames(s),rate=s.sampleRate,meta=levels(s),stats=measure(s.channels,rate,0);
  const threshold=gain(r.silenceDb),ms=(frames:number)=>frames*1000/rate;
  let from=n,end=0,fullScaleSamples=0,dc=0,edge=0,total=0,fold=0;
  for(const c of s.channels) {
    let sum=0;
    for(let i=0;i<n;i++) {
      const x=c[i];
      if(!Number.isFinite(x)) throw new Error('Invalid samples in audio.');
      if(Math.abs(x)>=threshold) {from=Math.min(from,i);end=Math.max(end,i+1);}
      if(Math.abs(x)>=1) fullScaleSamples++;
      sum+=x;
      total+=x*x;
    }
    dc=Math.max(dc,Math.abs(sum/n));
    edge=Math.max(edge,Math.abs(c[0]),Math.abs(c[n-1]));
  }
  for(let i=0;i<n;i++) {
    let sum=0;
    for(const c of s.channels) sum+=c[i];
    fold+=sum*sum;
  }
  const monoLossDb=total?Math.max(0,-db(Math.sqrt(fold/(total*s.channels.length)))):0;
  const leadMs=ms(from),trailingMs=ms(n-end),flags:string[]=[];
  const loop=region?seam(s,region):undefined;
  if(meta.peakDb>r.maxPeakDb) flags.push('headroom');
  if(fullScaleSamples) flags.push('fullScale');
  if(meta.peakDb<r.minPeakDb || !end) flags.push('quiet');
  if(db(dc)>r.maxDcDb) flags.push('dc');
  if(db(edge)>r.maxEdgeDb && !loop) flags.push('edge');
  if(leadMs>r.maxLeadMs) flags.push('lead');
  if(trailingMs>r.maxTrailingMs && !loop) flags.push('tail');
  if(r.durationMs!==undefined && Math.abs(ms(n)-r.durationMs)>r.toleranceMs) flags.push('duration');
  if(monoLossDb>r.maxMonoLossDb) flags.push('monoLoss');
  if(r.expectLoop && !loop) flags.push('noLoop');
  if(loop && Math.max(loop.jumpDb,loop.slopeDb)>r.maxEdgeDb) flags.push('loopSeam');
  return {check:{...meta,crestDb:stats.crestDb,dcDb:db(dc),fullScaleSamples,leadMs,trailingMs,
    edgeDb:db(edge),monoLossDb,correlation:stats.correlation,attackMs:ms(stats.attackFrame),centroidHz:stats.centroidHz,loop,flags},
    ...signature(s,from,end)};
}

function dot(a:number[],b:number[]) { return a.reduce((sum,x,i)=>sum+x*b[i],0); }
export function summarize(batch:(Measurement & {assetId:string;name:string;hash:string})[],rules:Rules):Report {
  const dbs=batch.map(x=>x.check.levelDb).sort((a,b)=>a-b);
  const medianLevelDb=(dbs[Math.floor((dbs.length-1)/2)]+dbs[Math.floor(dbs.length/2)])/2;
  const spreadDb=dbs[dbs.length-1]-dbs[0];
  const items=batch.map(a=>{
    const {assetId,name,hash}=a;
    const entry:Finding={assetId,name,hash,...a.check};
    for(const b of batch) {
      if(a===b) continue;
      const identical=hash===b.hash;
      const ratio=Math.min(a.check.duration,b.check.duration)/Math.max(a.check.duration,b.check.duration);
      const similarity=identical?1:Math.min(.999999,ratio**.25*(.55*dot(a.spectrum,b.spectrum)+.45*dot(a.envelope,b.envelope)));
      if(!entry.nearest || similarity>entry.nearest.similarity) entry.nearest={assetId:b.assetId,similarity,identical};
    }
    if(entry.nearest?.identical) entry.flags.push('identical');
    else if(entry.nearest && entry.nearest.similarity>=rules.minSimilarity) entry.flags.push('similar');
    if(spreadDb>rules.maxSpreadDb && Math.abs(a.check.levelDb-medianLevelDb)>rules.maxSpreadDb*.5) entry.flags.push('levelSpread');
    return entry;
  });
  return {items,medianLevelDb,spreadDb,flagged:items.filter(x=>x.flags.length).length};
}
