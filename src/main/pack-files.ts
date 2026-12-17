import { z } from 'zod';
import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { WorkbenchError } from '../shared/workbench';
import { hashFile } from './sources';

export const sha=(value:Buffer|string)=>createHash('sha256').update(value).digest('hex');
export const metaLimit=64*1024**2;
export const receipt=z.object({
  path:z.string().min(1).max(1024),bytes:z.number().int().nonnegative().max(8*1024**3),hash:z.string().regex(/^[a-f0-9]{64}$/)
});
export type Receipt=z.infer<typeof receipt>;

export async function createPack(path:string) {
  if(!isAbsolute(path)) throw new WorkbenchError('INVALID_PATH','Choose a new absolute folder path.');
  const root=resolve(path);
  await mkdir(dirname(root),{recursive:true});
  try { await mkdir(root,{mode:0o700}); }
  catch(e) {
    if((e as NodeJS.ErrnoException).code==='EEXIST') throw new WorkbenchError('DESTINATION_EXISTS','Choose a new folder. The destination already exists.');
    throw e;
  }
  return root;
}

/** Relative manifest names use forward slashes on both platforms. Never follow package links. */
export async function member(root:string,name:string,limit=8*1024**3) {
  const parts=name.split('/');
  if(!isAbsolute(root)||parts.length>4||parts.some(x=>!x||/[\\<>:"|?*\x00-\x1f]/.test(x)||/[. ]$/.test(x)||
    /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(?:\s*\.|$)/i.test(x)))
    throw new Error('Invalid package member name.');
  let path=resolve(root);
  if(!(await lstat(path)).isDirectory()) throw new Error('Choose a package directory.');
  for(const [i,part] of parts.entries()) {
    path=join(path,part);
    const stat=await lstat(path);
    if(i===parts.length-1?(!stat.isFile() || stat.size>limit):!stat.isDirectory()) throw new Error('Invalid or oversized package member '+name+'.');
  }
  return path;
}

export async function saveBytes(root:string,name:string,bytes:Buffer,signal?:AbortSignal):Promise<Receipt> {
  const path=join(root,name);
  if(dirname(path)!==root) await mkdir(dirname(path),{recursive:true});
  await writeFile(path,bytes,{flag:'wx',mode:0o600,signal});
  return {path:name,hash:sha(bytes),bytes:bytes.length};
}
export async function saveJson(root:string,name:string,value:unknown) {
  const bytes=Buffer.from(JSON.stringify(value,null,2)+'\n');
  if(bytes.length>metaLimit) throw new Error('Package metadata exceeds 64 MiB. Split the delivery.');
  return saveBytes(root,name,bytes);
}
export async function readJson(root:string,name:string,expected?:string) {
  const data=await readFile(await member(root,name,metaLimit));
  const hash=sha(data);
  if(expected && hash!==expected) throw new Error('Manifest differs from the local export receipt.');
  return {value:JSON.parse(data.toString('utf8')) as unknown,hash};
}
export async function verifyMember(root:string,item:Receipt,signal?:AbortSignal) {
  const path=await member(root,item.path,item.bytes);
  if((await lstat(path)).size!==item.bytes || await hashFile(path,signal)!==item.hash)
    throw new Error('Package integrity check failed for '+item.path);
  return path;
}
