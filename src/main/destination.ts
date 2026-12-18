import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { editorFor, type Target, type workshopOpen } from '../shared/location';
import type { Design } from '../shared/design';
import { WorkbenchError } from '../shared/workbench';
import type { Documents } from './documents';
import type { WorkbenchService } from './service';
import { bounds } from './wave';

/** Pin before navigation, even if the renderer is still opening. */
export async function destination(service:WorkbenchService,docs:Documents,a:z.infer<typeof workshopOpen>):Promise<Target> {
  const {projectId,page,document,source,part}=a;
  const requestId=randomUUID();
  if(page) return {page,requestId};
  const ref=document??(source && 'sampleId' in source?{id:source.sampleId,revision:source.revision}:null);
  if(ref) {
    const {id,kind,revision,content}=docs.get(projectId,ref.id,ref.revision,source?'sample':part?'design':undefined);
    if(part && part!=='master') {
      const d=content as Design;
      if(![...d.layers,...d.groups,...d.returns].some(item=>item.id===part))
        throw new WorkbenchError('INVALID_ARGUMENTS','Unknown part in this design revision.');
    }
    return {requestId,page:editorFor[kind],document:{kind,id,revision},part};
  }
  if(!source || !('assetId' in source)) throw new Error('Choose a workshop destination.');
  const asset=service.store.asset(source.assetId,projectId);
  const range=await service.media.withSource(asset,async media=>{
    const {start,end}=bounds(media,source);
    return {assetId:asset.id,startFrame:start,endFrame:end,sampleRate:media.sampleRate};
  });
  return {requestId,page:'Samples',range};
}
