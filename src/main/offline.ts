import type { Plan } from './design-plan';
import type { DesignRender, VoiceInfo } from '../shared/design';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { ProcessStep } from '../shared/processing';
import type { SourceRef } from '../shared/samples';
import type { Documents } from './documents';
import type { WorkbenchService } from './service';
import { readMaterial, type Material } from './regions';
import { sourceKey, type MediaBank } from './process-sound';
import { maxSamples, size, type levels } from './processing-utils';
import type { Sound } from './wave';

export type OfflineDesign = {kind:'design';plan:Plan;part:string;stems:DesignRender['stems']};
export type OfflineTask = OfflineDesign |
  {kind:'check';source:SourceRef;rules:import('../shared/families').Rules;loop?:{startFrame:number;endFrame:number}|null} |
  {kind:'context';context:import('../shared/context').Context;loops:import('./simulate').Loops} |
  {kind:'process';source:SourceRef;steps:ProcessStep[];seed:number};
export interface Output {
  audio:Sound;
  levels:ReturnType<typeof levels>;
  events?: VoiceInfo[];
  stems?: {id:string;audio:Sound}[];
  measurement?:import('./quality').Measurement;
  simulation?:import('../shared/context').Simulation;
  before?:ReturnType<typeof levels>;
}
export interface Work {task:OfflineTask;bank:MediaBank}
export class RenderSources {
  bank:MediaBank={};
  hashes:Record<string,string>={};
  private loaded=new Map<string,Material>();
  private count=0;
  constructor(private service:WorkbenchService,private docs:Documents,readonly projectId:string,readonly signal:AbortSignal) {}
  async add(source:SourceRef) {
    const key=sourceKey(source);
    const existing=this.loaded.get(key);
    if(existing) return existing;
    this.signal.throwIfAborted();
    const s=await readMaterial(this.service,this.docs,this.projectId,source);
    this.signal.throwIfAborted();
    this.count+=size(s);
    if(this.count>maxSamples) throw new Error('The combined source material exceeds 48 million channel samples. Choose shorter regions.');
    this.loaded.set(key,s);
    this.hashes[s.asset.id]=s.asset.hash;
    this.bank[key]={channels:s.channels,sampleRate:s.sampleRate};
    return s;
  }
  async chain(steps:ProcessStep[]) {
    for(const p of steps) if (!p.bypass && p.wet && 'reference' in p && p.reference) await this.add(p.reference);
  }
}

/** Serialize memory-intensive previews and jobs. An aborted render never registers an output. */
export class Offline {
  private stopping=new AbortController();
  private queue=Promise.resolve();
  run<T>(fn:(signal:AbortSignal)=>Promise<T>,signal?:AbortSignal) {
    const stop=signal?AbortSignal.any([this.stopping.signal,signal]):this.stopping.signal;
    const result=this.queue.then(()=>{stop.throwIfAborted();return fn(stop);});
    this.queue=result.then(()=>{},()=>{});
    return result;
  }
  async close() { this.stopping.abort(); await this.queue; }
}

export async function renderOffline(sources:RenderSources,task:OfflineTask):Promise<Output> {
  const {signal,bank}=sources;
  signal.throwIfAborted();
  const worker=new Worker(join(__dirname,'offline-worker.cjs'));
  let timer:ReturnType<typeof setTimeout>|undefined;
  const cancel=()=>{void worker.terminate();};
  try {
    return await new Promise<Output>((resolve,reject)=>{
      signal.addEventListener('abort',cancel,{once:true});
      timer=setTimeout(()=>reject(new Error('The local render ran for over ten minutes. Shorten the input or simplify the chain.')),600000);
      worker.once('error',reject);
      worker.once('exit',()=>reject(new Error(signal.aborted?'Local render cancelled.':'The rendering worker stopped unexpectedly.')));
      worker.once('message',(result:Output|{error:string})=>{
        if(signal.aborted) reject(signal.reason);
        else if('error' in result) reject(new Error(result.error));
        else resolve(result);
      });
      const buffers=new Set(Object.values(bank).flatMap(sound=>sound.channels.map(c=>c.buffer as ArrayBuffer)));
      worker.postMessage({task,bank} satisfies Work,[...buffers]);
    });
  } finally {
    signal.removeEventListener('abort',cancel);
    clearTimeout(timer);
    await worker.terminate();
  }
}
