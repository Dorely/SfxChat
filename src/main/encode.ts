import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Profile } from '../shared/delivery';
import { runCodec } from './sources';
import { floatWav, smplChunk } from './audio';
import { pcmWav, type DitherSpan } from './pcm';
import type { Sound } from './wave';

export type Marker={frame:number;name:string};
export type LoopFrames={startFrame:number;endFrame:number};

export function encodeVorbis(encoder:string,wav:Buffer,quality:number,loop?:LoopFrames|null,signal?:AbortSignal) {
  return new Promise<Buffer>((resolve,reject)=>{
    const args=['encode',String(quality)];
    if(loop) args.push(String(loop.startFrame),String(loop.endFrame-loop.startFrame));
    const child=spawn(encoder,args,{windowsHide:true,stdio:['pipe','pipe','pipe'],signal});
    const chunks:Buffer[]=[];
    let length=0,error='';
    const timer=setTimeout(()=>{child.kill(); reject(new Error('Audio encoding timed out.'));},120000);
    child.stdout.on('data',(chunk:Buffer)=>{
      length+=chunk.length;
      if(length>64*1024**2) {child.kill();reject(new Error('Encoded audio exceeds 64 MiB.'));}
      else chunks.push(chunk);
    });
    child.stderr.on('data',chunk=>{error=(error+chunk.toString()).slice(0,2000);});
    child.on('error',e=>{clearTimeout(timer);reject(e);});
    child.on('close',code=>{
      clearTimeout(timer);
      if(code===0) resolve(Buffer.concat(chunks));
      else reject(new Error(error||'Vorbis encoding failed.'));
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(wav);
  });
}

function chunk(key:string,bytes:Buffer) {
  const out=Buffer.alloc(8+bytes.length+bytes.length%2);
  out.write(key,0);
  out.writeUInt32LE(bytes.length,4);
  bytes.copy(out,8);
  return out;
}

/** Input has a canonical 44-byte header. Offset and position are sample frames. */
function riff(wav:Buffer,markers:Marker[],loop?:LoopFrames) {
  const chunks=[wav.subarray(0,36)];
  const sampleRate=wav.readUInt32LE(24);
  if(wav.readUInt16LE(20)===3) {
    const count=Buffer.alloc(4);
    count.writeUInt32LE(wav.readUInt32LE(40)/wav.readUInt16LE(32));
    chunks.push(chunk('fact',count));
  }
  if(loop) chunks.push(smplChunk(sampleRate,loop.startFrame,loop.endFrame));
  if(markers.length) {
    const cues=Buffer.alloc(4+markers.length*24);
    cues.writeUInt32LE(markers.length);
    const labels=[Buffer.from('adtl')];
    for(const [i,marker] of markers.entries()) {
      const at=4+i*24;
      cues.writeUInt32LE(i+1,at);
      cues.writeUInt32LE(marker.frame,at+4);
      cues.write('data',at+8);
      cues.writeUInt32LE(marker.frame,at+20);
      const label=Buffer.from(marker.name.replaceAll('\0',' ')+'\0','utf8');
      const n=Buffer.alloc(4);
      n.writeUInt32LE(i+1);
      labels.push(chunk('labl',Buffer.concat([n,label])));
    }
    chunks.push(chunk('cue ',cues),chunk('LIST',Buffer.concat(labels)));
  }
  if(chunks.length===1) return wav;
  const out=Buffer.concat([...chunks,wav.subarray(36)]);
  out.writeUInt32LE(out.length-8,4);
  return out;
}

/** The bundled codec only sees app-created, canonical WAV and a new private file. */
async function compress(codec:string,wav:Buffer,profile:Profile,signal:AbortSignal) {
  const dir=await mkdtemp(join(tmpdir(),'sfxchat-encode-'));
  try {
    const input=join(dir,'audio.wav'),out=join(dir,'encoded');
    await writeFile(input,wav,{flag:'wx',mode:0o600,signal});
    const args=profile.encoding==='m4a'
      ? ['-c:a','aac','-b:a',profile.bitrateKbps+'k','-f','ipod']
      : ['-c:a','flac','-sample_fmt',profile.encoding==='flac24'?'s32':'s16','-f','flac'];
    await runCodec(codec,['-protocol_whitelist','file','-f','wav','-i',input,'-map','0:a:0','-map_metadata','-1',...args,out],signal);
    return await readFile(out,{signal});
  } finally { await rm(dir,{recursive:true,force:true}); }
}

export interface Codecs { vorbis:string; media:string }
export async function encodeSound(codecs:Codecs,sound:Sound,p:Profile,seed:number,markers:Marker[],loop:LoopFrames|undefined,signal:AbortSignal,spans?:DitherSpan[]) {
  signal.throwIfAborted();
  const type=p.encoding;
  if(type==='original') throw new Error('Source copies bypass encoding.');
  const bits=type==='wav32'?32:type==='wav24'||type==='flac24'?24:16;
  const wav=type==='float32'||type==='m4a'?floatWav(sound.channels,sound.sampleRate):
    await pcmWav(sound,bits,p.dither,seed,signal,spans);
  signal.throwIfAborted();
  if(type==='ogg') return encodeVorbis(codecs.vorbis,wav,p.quality,loop,signal);
  if(type==='m4a' || type.startsWith('flac')) return compress(codecs.media,wav,p,signal);
  const waveLoop=loop && p.waveEnd==='inclusive'?{...loop,endFrame:loop.endFrame-1}:loop;
  return riff(wav,p.markers?markers:[],waveLoop);
}
