import { join } from 'node:path';
import type { z } from 'zod';
import { recipeDefinitions } from '../shared/recipe';
import type { Origin } from './documents';
import type { JobContext, Workshop } from './workshop';
import { createPack, readJson, saveJson, verifyMember } from './pack-files';
import { assemble, contents, recipeSpec, type Recipe } from './recipe-pack';
import { importRecipe } from './recipe-import';
import { originalPath, verifiedCopy } from './sources';

type Ops=typeof recipeDefinitions;
export type RecipeCall={ [K in keyof Ops]:[K,z.infer<Ops[K]['schema']>] }[keyof Ops];

async function open(directory:string,expected?:string) {
  const {value,hash}=await readJson(directory,'recipe.json',expected);
  const pack=recipeSpec.parse(value);
  return {hash,pack,...contents(pack)};
}

export class Recipes {
  constructor(private owners:Parameters<typeof importRecipe>[0],private workshop:Workshop) {}
  async call(origin:Origin,...[name,a]:RecipeCall) {
    switch(name) {
      case 'recipe_plan':
      case 'recipe_export':{
        const pack=assemble(this.owners.service.store,this.owners.sampling.docs,a);
        const {inventory}=contents(pack);
        if(name==='recipe_plan') return inventory;
        return this.workshop.submit(name,'Share recipe · '+a.name,a,job=>this.write(pack,a.destination,inventory.bytes,job));
      }
      case 'recipe_inspect':{
        const {inventory,hash,files}=await open(a.directory,a.manifestHash);
        if(a.verify) for(const receipt of files) await verifyMember(a.directory,receipt);
        return {...inventory,manifestHash:hash,verified:a.verify};
      }
      case 'recipe_import':
        return this.workshop.submit(name,'Import recipe',a,async job=>{
          const {hash,pack}=await open(a.directory,a.manifestHash);
          return importRecipe(this.owners,a,pack,hash,origin,job);
        });
    }
  }

  private async write(pack:Recipe,destination:string,bytes:number,job:JobContext) {
    const {media}=this.owners.service;
    const root=await createPack(destination);
    const written=new Set<string>();
    let total=0;
    try {
      for(const asset of pack.assets) {
        for(const item of [asset.audio,asset.original]) {
          if(!item || written.has(item.path)) continue;
          const path=item===asset.audio?media.path(asset):originalPath(media.root,asset.id);
          const copy=await verifiedCopy(path,join(root,item.path),item.hash,job.signal);
          if(copy.bytes!==item.bytes) throw new Error('Unexpected material size for '+asset.name);
          written.add(item.path);
          total+=copy.bytes;
          job.progress(.98*total/Math.max(1,bytes));
        }
      }
      job.signal.throwIfAborted();
      pack.warnings.forEach(job.note);
      const file=await saveJson(root,'recipe.json',pack);
      return {manifestHash:file.hash,bytes,files:written.size,assets:pack.assets.length,documents:pack.documents.length};
    } catch(e) {
      await saveJson(root,'incomplete.json',{complete:false,files:[...written]}).catch(()=>{});
      throw e;
    }
  }
}
