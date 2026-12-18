import { z } from 'zod';
import { designSpec, type DocRef, type Pin } from '../shared/design';
import { type DocKind } from '../shared/documents';
import { contextSpec } from '../shared/context';
import { familySpec } from '../shared/families';
import { chainSpec, type ProcessStep } from '../shared/processing';
import { profileSpec } from '../shared/delivery';
import { poolSpec, regionSpec, type SourceRef } from '../shared/samples';

const resolved=regionSpec.extend({
  startFrame:z.number().int().nonnegative(),endFrame:z.number().int().positive(),
  hash:z.string().regex(/^[a-f0-9]{64}$/),channels:z.number().int().positive(),sampleRate:z.number().int().positive(),
  observedBy:z.enum(['user','agent']),pitchHz:z.number(),pitchConfidence:z.number(),requested:regionSpec
}).strict();
interface Links {
  asset(id:string):string;
  doc(ref:DocRef,kind:DocKind):Pin;
}

/** Visit only schema-declared references. Strings in prompts, layer IDs and user tags stay literal. */
export function relink(kind:DocKind,data:unknown,links:Links) {
  function material(ref:SourceRef) {
    if('assetId' in ref) ref.assetId=links.asset(ref.assetId);
    else {
      const pin=links.doc({id:ref.sampleId,revision:ref.revision},'sample');
      ref.sampleId=pin.id;
      ref.revision=pin.revision;
    }
  }
  function chain(steps:ProcessStep[]) {
    for(const step of steps) if('reference' in step && step.reference) material(step.reference);
  }
  switch(kind) {
    case 'sample': {
      const region=resolved.parse(data);
      if(region.assetId!==region.requested.assetId || region.snapMs || region.preMs || region.postMs ||
        region.startSeconds!==undefined || region.endSeconds!==undefined) throw new Error('Expected a resolved sample region.');
      region.requested.assetId=region.assetId=links.asset(region.assetId);
      return {kind,content:region};
    }
    case 'pool': {
      const pool=poolSpec.parse(data);
      for(const item of pool.items) material(item.source);
      return {kind,content:pool};
    }
    case 'chain': {
      const preset=chainSpec.parse(data);
      chain(preset.steps);
      return {kind,content:preset};
    }
    case 'design': {
      const d=designSpec.parse(data);
      for(const strip of [...d.layers,...d.groups,...d.returns,d.master]) {
        if(strip.preset) strip.preset=links.doc(strip.preset,'chain');
        chain(strip.chain);
      }
      for(const layer of d.layers) {
        for(const mod of layer.motion) if(mod.reference) material(mod.reference);
        const src=layer.source;
        if('reference' in src && src.reference) material(src.reference);
        if(src.type==='sample') material(src.sample);
        if(src.type==='pool') src.pool=links.doc(src.pool,'pool');
        if(src.type==='design') src.design=links.doc(src.design,'design');
      }
      return {kind,content:d};
    }
    case 'family': {
      const family=familySpec.parse(data);
      family.design=links.doc(family.design,'design');
      return {kind,content:family};
    }
    case 'context': {
      const scene=contextSpec.parse(data);
      scene.assetIds=scene.assetIds.map(id=>links.asset(id));
      if(scene.bed) material(scene.bed);
      if(scene.loops) scene.loops=Object.fromEntries(Object.entries(scene.loops).map(([id,l])=>[links.asset(id),l]));
      return {kind,content:scene};
    }
    case 'delivery':return {kind,content:profileSpec.parse(data)};
  }
}
export type Linked=ReturnType<typeof relink>;
