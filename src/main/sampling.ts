import { listeningCopy } from './preview';
import { randomUUID } from 'node:crypto';
import { arrangementSchema, trackSchema, instrumentSchema } from '../shared/arrangement';
import { documentDefinitions } from '../shared/documents';
import { scanDefinitions } from '../shared/discovery';
import { poolSpec, sampleDefinitions, type Pool, type Region, type SampleInstrument, type SourceRef } from '../shared/samples';
import type { Asset } from '../shared/types';
import type { Arrangements } from './arrangements';
import { floatWav } from './audio';
import { Discovery } from './discovery';
import { Documents, type Identity, type Origin } from './documents';
import { PoolCursor } from './pools';
import { chop, pinSource, readMaterial, resolveRegion } from './regions';
import { Vault } from './vault';
import { clamp } from './wave';
import type { WorkbenchService } from './service';
import type { JobContext, Workshop } from './workshop';
import type { z } from 'zod';

export const samplingDefinitions = { ...documentDefinitions, ...scanDefinitions, ...sampleDefinitions };
export type SamplingCall = { [K in keyof typeof samplingDefinitions]: [K,z.infer<typeof samplingDefinitions[K]['schema']>] }[keyof typeof samplingDefinitions];

export class Sampling {
  readonly docs: Documents;
  private discovery: Discovery;
  private vault: Vault;
  constructor(private service: WorkbenchService, private workshop: Workshop, private arrangements: Arrangements) {
    this.docs = new Documents(service.store);
    this.discovery = new Discovery(service);
    this.vault = new Vault(service,this.docs);
  }
  savePool(scope:Identity,pool:Pool,origin:Origin) {
    for (const item of pool.items) {
      if (item.low > item.high) throw new Error('The lower velocity bound must not exceed the upper bound.');
      item.source = pinSource(this.docs,this.service,scope.projectId,item.source);
    }
    if (!pool.items.some(item => item.weight)) throw new Error('Enable at least one pool member.');
    return this.docs.save(scope,'pool',pool,origin);
  }

  async call(origin: Origin, ...[name,a]: SamplingCall) {
    const { store, media } = this.service;
    const { docs, workshop } = this;
    switch (name) {
      case 'workshop_list': return docs.list(a);
      case 'workshop_get': return docs.get(a.projectId,a.id,a.revision);
      case 'workshop_headings': return docs.headings(a.projectId,a.documents);
      case 'workshop_history': return docs.history(a.projectId,a.id);
      case 'workshop_restore': return docs.restore(a,origin,a.revision);
      case 'workshop_archive': return docs.restore(a,origin,undefined,a.archived);
      case 'source_scan': {
        const asset = store.asset(a.id,a.projectId);
        return workshop.submit(name,'Scan · ' + asset.name,a,async job => {
          const { windows, ...info } = await this.discovery.map(asset,a,job);
          return { ...info, count:windows.length };
        });
      }
      case 'source_explore': return this.discovery.explore(a);
      case 'audio_reel': return this.discovery.reel(a);
      case 'sample_capture': {
        const asset = store.asset(a.region.assetId,a.projectId);
        const region = await media.withSource(asset, source => resolveRegion(source,asset,a.region,origin));
        return docs.save(a,'sample',region,origin);
      }
      case 'sample_chop': {
        const page = await chop(this.service,a,origin);
        if (!a.save) return page;
        if (!page.regions.length) throw new Error('No slices matched. Adjust the threshold or minimum length.');
        return store.db.transaction(() => {
          const samples = page.regions.map(region => docs.save({projectId:a.projectId},'sample',region,origin));
          const pool = a.pool ? docs.save({projectId:a.projectId},'pool',poolSpec.parse({
            name:(a.name ?? store.asset(a.id,a.projectId).name).slice(0,240), tags:a.options?.tags,
            items:samples.map(s => ({source:{sampleId:s.id,revision:s.revision}}))
          }),origin) : undefined;
          return { ...page, samples:samples.map(s => ({id:s.id,revision:s.revision,name:s.name})), poolId:pool?.id };
        })();
      }
      case 'sample_preview': {
        const sound = await readMaterial(this.service,docs,a.projectId,a.source);
        return { ...await listeningCopy(sound,a.startSeconds,a.seconds),
          sourceHash:sound.asset.hash,startFrame:sound.startFrame,endFrame:sound.endFrame,revision:sound.sample?.revision };
      }
      case 'sample_consolidate': {
        const sources = a.samples.map(ref => pinSource(docs,this.service,a.projectId,{sampleId:ref.id,revision:ref.revision}));
        return workshop.submit(name,'Consolidate samples',a,async job => {
          for (const [i,source] of sources.entries()) {
            await this.consolidate(a.projectId,source,job);
            job.progress((i+1)/sources.length);
          }
        });
      }
      case 'sample_instrument': {
        const record = docs.get<Region|Pool>(a.projectId,a.source.id,a.source.revision);
        const sources: SourceRef[] = record.kind === 'pool' ? (record.content as Pool).items.map(i => i.source) :
          record.kind === 'sample' ? [{sampleId:record.id,revision:record.revision}] : [];
        if (!sources.length || (a.type !== 'pads' && sources.length !== 1)) throw new Error('Choose one sample or use pads for a pool.');
        if (a.type === 'pads' && sources.length+a.firstPitch > 128) throw new Error('Pad pitches would exceed 127. Choose fewer samples or lower firstPitch.');
        return workshop.submit(name,'Studio instrument · ' + record.name,a,job => this.instrument(a,origin,job,sources,record.name));
      }
      case 'pool_save': return this.savePool(a,a.pool,origin);
      case 'pool_draw': {
        const pool = docs.get<Pool>(a.projectId,a.pool.id,a.pool.revision,'pool');
        const cursor = new PoolCursor(pool.content,a.seed);
        const choices = [];
        for (let i=0;i<a.count+a.offset;i++) {
          const next = cursor.draw(a.velocity);
          if (!next) break;
          if (i >= a.offset) choices.push(next);
        }
        return {revision:pool.revision,choices};
      }
      case 'vault_publish': {
        const sources = a.sources.map(ref => pinSource(docs,this.service,a.projectId,ref));
        return workshop.submit(name,'Publish · ' + a.name,a,job => this.vault.publish(a.projectId,a.name,a.tags,sources,job));
      }
      case 'vault_list': return a.id ? this.vault.get(a.id) : this.vault.list(a.query);
      case 'vault_import': return workshop.submit(name,'Import vault pack',a,job => this.vault.import(a.projectId,a.id,a.pool,origin,job));
    }
  }
  private async consolidate(projectId: string, source: SourceRef, job: JobContext) {
    job.signal.throwIfAborted();
    const sound = await readMaterial(this.service,this.docs,projectId,source);
    job.signal.throwIfAborted();
    const region = sound.sample?.content, parent = sound.asset;
    const asset = await this.service.media.save(floatWav(sound.channels,sound.sampleRate),'wav',{
      projectId, name:region?.name ?? parent.name, description:region?.notes ?? parent.description,
      tags:[...new Set([...parent.tags,...(region?.tags ?? []),'sample',...(region ? [region.role] : [])])],
      source:'edited', kind:'effect', parentId:parent.id, prompt:parent.prompt, sampleRender:sound.sample,
      ...(sound.loop ? {loopPoint:{startSeconds:sound.loop.startFrame/sound.sampleRate,endSeconds:sound.loop.endFrame/sound.sampleRate,source:'user'}} : {})
    });
    this.service.store.insertAsset(asset);
    job.output(asset.id);
    return { asset, loop:sound.loop, root:region?.rootPitch ?? (region?.pitchHz && region.pitchConfidence >= .75 ? clamp(69+12 * Math.log2(region.pitchHz/440),0,127) : 60) };
  }
  private async instrument(a: SampleInstrument, origin: Origin, job: JobContext, sources: SourceRef[], title: string) {
    const { projectId, arrangementId, trackId, expectedRevision } = a;
    if (!!arrangementId !== !!expectedRevision || (trackId && !arrangementId)) throw new Error('For an existing arrangement pass arrangementId and expectedRevision.');
    const previous = arrangementId ? this.arrangements.get(projectId,arrangementId) : undefined;
    if (previous && previous.revision !== expectedRevision) throw new Error('Read the current Studio revision before editing.');
    const name = (a.name ?? title).slice(0,200);
    const doc = previous?.document ?? arrangementSchema.parse({name,kind:'effect',intent:'Playable samples from the Workshop.'});
    const track = trackId ? doc.tracks.find(t => t.id === trackId) : null;
    if (trackId && !track) throw new Error('Track not found.');
    const pads = a.type === 'pads', assets: Asset[] = [];
    let loop: { startFrame: number; endFrame: number } | undefined, root = 60;
    for (const [i,source] of sources.entries()) {
      const result = await this.consolidate(projectId,source,job);
      if (result.asset.bytes > 64 * 1024 ** 2) throw new Error('Studio needs a smaller sample. The consolidated WAV was retained.');
      assets.push(result.asset); loop = result.loop; root = result.root;
      job.progress((i+1)/(sources.length+1));
    }
    job.signal.throwIfAborted();
    const instrument = instrumentSchema.parse({
      type:pads ? 'sampler' : a.type, sampleId:assets[0].id,
      params:{rootPitch:root,loop:!pads && loop ? 1 : 0,attack:0.001,release:0.06},
      sustainLoop:pads ? undefined : loop,
      pads:pads ? assets.map((asset,i) => ({pitch:a.firstPitch+i,rootPitch:a.firstPitch+i,sampleId:asset.id})) : []
    });
    const id = track?.id ?? randomUUID();
    if (track) track.instrument = instrument;
    else {
      const added = trackSchema.parse({id,name,role:pads ? 'sample kit' : 'sample',instrument});
      if (!previous) {
        const patternId = randomUUID();
        const notes = assets.map((asset,i) => ({id:randomUUID(),pitch:pads ? a.firstPitch+i : Math.round(root),start:i*2,velocity:0.85,
          duration:Math.max(0.1,Math.min(12,(asset.duration ?? 1)*2))}));
        const length = Math.ceil(Math.max(4,...notes.map(n => n.start+n.duration+.5)));
        doc.length = length;
        doc.patterns.push({id:patternId,name,length,notes,intent:'Audition each mapped sample once.'});
        added.clips.push({id:randomUUID(),name,start:0,length,patternId,offset:0,transpose:0,gain:1,repeat:false,reverse:false});
      }
      doc.tracks.push(added);
    }
    const saved = await this.arrangements.save(projectId,doc,origin,arrangementId,expectedRevision);
    return { arrangementId:saved.id,revision:saved.revision,trackId:id,assetIds:assets.map(asset => asset.id) };
  }
}
