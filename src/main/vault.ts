import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { floatWav } from './audio';
import { hashFile } from './sources';
import { readMaterial } from './regions';
import { type Documents, type Origin } from './documents';
import { type JobContext } from './workshop';
import type { WorkbenchService } from './service';
import type { Asset } from '../shared/types';
import { poolSpec, type SourceRef, type VaultPack } from '../shared/samples';

export function lineage(service: WorkbenchService, asset: Asset) {
  const result = [asset];
  while (asset.parentId && !result.some(item => item.id === asset.parentId)) {
    asset = service.store.asset(asset.parentId,asset.projectId);
    result.push(asset);
  }
  return result;
}
export class Vault {
  constructor(private service: WorkbenchService, private docs: Documents) {}
  private get db() { return this.service.store.db; }
  private path(id: string) { return join(this.service.media.root,'vault',id); }
  get(id: string): VaultPack {
    const row = this.db.prepare('SELECT json FROM sample_vault WHERE id=?').get(id) as {json: string} | undefined;
    if (!row) throw new Error('Vault pack not found.');
    return JSON.parse(row.json);
  }
  list(query: string) {
    const packs = this.db.prepare('SELECT json FROM sample_vault ORDER BY rowid DESC').iterate() as Iterable<{json:string}>;
    const results = [];
    for (const row of packs) {
      const { id, name, tags, createdAt, items } = JSON.parse(row.json) as VaultPack;
      if ([name,...tags,...items.map(i => i.name)].join(' ').toLowerCase().includes(query.toLowerCase())) results.push({id,name,tags,createdAt,count:items.length});
    }
    return results;
  }
  async publish(projectId: string, name: string, tags: string[], sources: SourceRef[], job: JobContext) {
    const pack: VaultPack = { id: randomUUID(), name, tags, createdAt: new Date().toISOString(), items:[] };
    const dir = this.path(pack.id), staging = dir + '.partial';
    await mkdir(staging,{recursive:true});
    try {
      for (const [i,source] of sources.entries()) {
        job.signal.throwIfAborted();
        const sound = await readMaterial(this.service,this.docs,projectId,source);
        const path = join(staging,i + '.wav');
        await writeFile(path,floatWav(sound.channels,sound.sampleRate),{flag:'wx',mode:0o600});
        pack.items.push({
          name:sound.sample?.name ?? sound.asset.name, hash:await hashFile(path,job.signal),
          lineage:lineage(this.service,sound.asset), sample:sound.sample, loop:sound.loop,
          sampleRate:sound.sampleRate, frames:sound.channels[0].length, startFrame:sound.startFrame,endFrame:sound.endFrame
        });
        job.progress((i+1)/sources.length);
      }
      job.signal.throwIfAborted();
      const json = JSON.stringify(pack);
      if (Buffer.byteLength(json) > 16 * 1024 ** 2) throw new Error('Combined source history exceeds 16 MiB. Publish a smaller set.');
      await rename(staging,dir);
      this.db.prepare('INSERT INTO sample_vault VALUES(?,?)').run(pack.id,json);
      this.service.store.notify();
      return { packId:pack.id, items:pack.items.length };
    } catch (error) { await rm(staging,{force:true,recursive:true}); throw error; }
  }
  async import(projectId: string, id: string, createPool: boolean, origin: Origin, job: JobContext) {
    const pack = this.get(id), assetIds: string[] = [];
    for (const [i,item] of pack.items.entries()) {
      job.signal.throwIfAborted();
      const path = join(this.path(id),i + '.wav');
      if (await hashFile(path,job.signal) !== item.hash) throw new Error('Source integrity check failed for ' + item.name);
      const asset = await this.service.media.save(await readFile(path),'wav',{
        projectId, name:item.name, kind:'effect', source:'imported', tags:[...new Set([...pack.tags,...(item.sample?.tags ?? [])])],
        collections:[pack.name], description:'Imported from the shared vault.',
        ...(item.loop ? {loopPoint:{startSeconds:item.loop.startFrame/item.sampleRate,endSeconds:item.loop.endFrame/item.sampleRate,source:'user'}} : {}),
        vaultSource:{packId:id,item:i,hash:item.hash,lineage:item.lineage}, sampleRender:item.sample
      });
      if (asset.hash !== item.hash) throw new Error('Vault file changed during import.');
      this.service.store.insertAsset(asset);
      assetIds.push(asset.id); job.output(asset.id); job.progress((i+1)/pack.items.length);
    }
    const pool = createPool ? this.docs.save({projectId},'pool',poolSpec.parse({name:pack.name,tags:pack.tags,items:assetIds.map(assetId => ({source:{assetId}}))}),origin) : undefined;
    return { packId:id, poolId:pool?.id };
  }
}
