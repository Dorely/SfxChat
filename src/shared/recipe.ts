import { z } from 'zod';
import { docRef, nameField, uuid, type DocKind } from './documents';
import { projectScope, requestScope } from './workshop';
import type { Pin } from './design';

type AssetOrigin=import('./types').Asset['source'];

const transfer={
  name:nameField,documents:z.array(docRef).max(128).default([]),assetIds:z.array(uuid).max(512).default([])
};
const directory=z.string().min(1).max(4096);
const existing={directory,manifestHash:z.string().regex(/^[0-9a-f]{64}$/).optional()};
export const recipeDefinitions={
  recipe_plan:{
    schema:z.object({...projectScope,...transfer}).strict(),
    description:'List exact revisions, upstream sounds, usage warnings and full original byte counts before sharing a local recipe. Provide documents and/or assetIds.'
  },
  recipe_export:{
    schema:z.object({...requestScope,...transfer,destination:directory}).strict(),
    description:'Export editable workshop revisions and all required materials to a new absolute folder. Includes full recordings, source containers, notes and prompts. Check permission to share.'
  },
  recipe_inspect:{
    schema:z.object({...projectScope,...existing,verify:z.boolean().default(false)}).strict(),
    description:'Read a recipe inventory without importing. Set verify to check SHA-256 of every material. Optionally supply the expected manifestHash.'
  },
  recipe_import:{
    schema:z.object({...requestScope,...existing,collection:nameField.optional()}).strict(),
    description:'Verify an existing recipe folder and create fresh, linked revisions and copies in this project. No generations. Wait for the job and use result.roots.'
  }
};
export type RecipeInput=z.infer<typeof recipeDefinitions.recipe_export.schema>;
export type ImportRecipe=z.infer<typeof recipeDefinitions.recipe_import.schema>;
export interface Inventory {
  name:string; bytes:number; importBytes:number; warnings:string[];
  documents:(Pin & {name:string;kind:DocKind;root:boolean})[];
  assets:{id:string;name:string;hash:string;root:boolean;bytes:number;originalBytes?:number;originalName?:string;usage?:string;license?:string;creator?:string;restrictions?:string}[];
  manifestHash?:string;verified?:boolean;
}

/** Imported provenance is a historical record. Only remapped IDs point into the local workspace. */
export interface RecipeSource {
  manifestHash:string;
  originalId:string;
  priorSource:AssetOrigin;
  inputs:string[];
  documents:Pin[];
  markers:{name:string;frame:number}[];
  record:string;
}
