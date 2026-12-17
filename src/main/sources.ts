import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, readdir, rm, stat, unlink } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { type Readable, Transform } from 'node:stream';
import { lookup } from 'node:dns/promises';
import { get } from 'node:https';
import { BlockList } from 'node:net';
import { type IncomingMessage } from 'node:http';
import { spawn } from 'node:child_process';
import { mediaExtensions, type Acquisition, type MediaItem } from '../shared/acquisition';
import type { Asset, ImportEntry } from '../shared/types';
import type { WorkbenchService } from './service';
import type { SourceJob } from '../shared/acquisition';
import type { JobContext } from './workshop';

const sourceLimit = 8 * 1024 ** 3;
const waveLimit = 4 * 1024 ** 3 - 1024 * 1024;
const disallowed = new BlockList();
for (const [ip, bits] of [
  ['0.0.0.0',8], ['10.0.0.0',8], ['100.64.0.0',10], ['127.0.0.0',8], ['169.254.0.0',16],
  ['172.16.0.0',12], ['192.0.0.0',24], ['192.0.2.0',24], ['192.88.99.0',24], ['192.168.0.0',16],
  ['198.18.0.0',15], ['198.51.100.0',24], ['203.0.113.0',24], ['224.0.0.0',3]
] as const) disallowed.addSubnet(ip, bits);

export function safeUrl(url: string) {
  const parsed = new URL(url);
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('Use a public web address without credentials.');
  return parsed.origin + parsed.pathname;
}

/** Fetch only a direct file over HTTPS. Pin one validated address and re-check each redirect. */
async function remote(url: URL, signal: AbortSignal, redirects = 0): Promise<{stream: IncomingMessage; name: string}> {
  if (redirects > 4 || url.protocol !== 'https:' || url.port || url.username || url.password) throw new Error('Use a direct public HTTPS media file on the standard port without credentials.');
  const { address, family } = await lookup(url.hostname, { family: 4 });
  if (family !== 4 || disallowed.check(address)) throw new Error('Direct download requires a public IPv4 address.');
  signal.throwIfAborted();
  const stream = await new Promise<IncomingMessage>((resolve, reject) => {
    get(url, { agent: false, signal, family: 4, lookup: (_name, _opts, cb) => cb(null, address, 4),
      headers: { accept: 'audio/*, video/*, application/octet-stream', 'accept-encoding': 'identity' }
    }, resolve).on('error', reject);
  });
  const status = stream.statusCode ?? 0;
  if ([301,302,303,307,308].includes(status) && stream.headers.location) {
    stream.destroy();
    return remote(new URL(stream.headers.location, url), signal, redirects + 1);
  }
  if (status !== 200 || Number(stream.headers['content-length']) > sourceLimit || /html|json|xml|^text\//i.test(stream.headers['content-type'] ?? '')) {
    stream.destroy();
    throw new Error('Expected a direct media response up to 8 GiB. Web pages and playlists cannot be imported.');
  }
  return { stream, name: basename(url.pathname).slice(-240) || 'download' };
}

export async function hashFile(path: string, signal?: AbortSignal) {
  const hash = createHash('sha256');
  for await (const part of createReadStream(path, { signal })) hash.update(part);
  return hash.digest('hex');
}

async function copyStream(stream: Readable, target: string, limit: number, signal?: AbortSignal) {
  let size = 0, created = false;
  const hash = createHash('sha256');
  const file = createWriteStream(target, { flags: 'wx', mode: 0o600 });
  file.once('open', () => { created = true; });
  try {
    await pipeline(stream, new Transform({ transform(bytes: Buffer, _, callback) {
      size += bytes.length;
      if (size > limit) return callback(new Error('Source exceeds the file size limit.'));
      hash.update(bytes);
      callback(null, bytes);
    } }), file, { signal });
    if (!size) throw new Error('Source is empty.');
    return { sourceHash: hash.digest('hex'), sourceBytes: size };
  } catch (err) {
    if (created) await unlink(target).catch(() => {});
    throw err;
  }
}

export async function verifiedCopy(path: string, destination: string, expected: string, signal?: AbortSignal) {
  if (!isAbsolute(destination)) throw new Error('Destination must be a new absolute path.');
  await mkdir(dirname(destination), { recursive: true });
  const { sourceHash, sourceBytes } = await copyStream(createReadStream(path), destination, sourceLimit, signal);
  if (sourceHash !== expected) { await unlink(destination); throw new Error('Source integrity check failed.'); }
  return { path: destination, hash: sourceHash, bytes: sourceBytes };
}

export function originalPath(root: string, id: string) { return join(root, id + '.source'); }
export function exportSource(root: string, asset: Asset, destination: string) {
  const acquisition = asset.acquisition;
  if (!acquisition) throw new Error('Choose an imported source or recording with acquisition metadata. For earlier assets use export_asset.');
  const path = acquisition.decoder ? originalPath(root, asset.id) : join(root, asset.id + '.' + asset.format);
  return verifiedCopy(path, destination, acquisition.sourceHash);
}

export interface SourceOptions {
  signal?: AbortSignal;
  relativePath?: string;
  recording?: Acquisition['recording'];
}

export async function stageSource<T>(root: string, input: MediaItem, options: SourceOptions,
  process: (file: string, info: Acquisition, fields: Omit<ImportEntry, 'path'>) => Promise<T>): Promise<T> {
  await mkdir(root, { recursive: true });
  const dir = await mkdtemp(join(root, '.import-'));
  const file = join(dir, 'original');
  const timeout = AbortSignal.timeout(30 * 60_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  try {
    const attribution = { ...(input.attribution ?? { usage: 'unknown' as const }) };
    if (attribution.url) attribution.url = safeUrl(attribution.url);
    const url = 'url' in input ? input.url : undefined;
    let stream: Readable, name: string;
    if (url) {
      attribution.url ??= safeUrl(url);
      try { ({ stream, name } = await remote(new URL(url), signal)); }
      catch { throw new Error('Cannot download media. Use a public HTTPS audio or video file up to 8 GiB, or supply a local file.'); }
    } else if ('path' in input) {
      if (!isAbsolute(input.path)) throw new Error('Supply an absolute path.');
      const info = await lstat(input.path);
      if (!info.isFile() || info.size > sourceLimit) throw new Error('Choose a regular file up to 8 GiB.');
      name = basename(input.path);
      stream = createReadStream(input.path);
    } else throw new Error('Expand the folder before importing.');
    if (url) { try { name = basename(decodeURIComponent(name)); } catch { /* literal filename */ } }
    const copied = await copyStream(stream, file, sourceLimit, signal);
    const info: Acquisition = {
      name, acquiredAt: new Date().toISOString(), ...copied, relativePath: options.relativePath,
      origin: options.recording ? 'recording' : url ? 'url' : 'file', attribution,
      audioStream: input.audioStream ?? 0, recording: options.recording
    };
    if (url) info.downloadUrl = safeUrl(url);
    return await process(file, info, input);
  } finally { await rm(dir, { recursive: true, force: true }); }
}

/** All arguments are built locally. No shell, network, external playlists or arbitrary filter expressions. */
export async function runCodec(helper: string, args: string[], signal?: AbortSignal) {
  const child = spawn(helper, ['-hide_banner', '-nostdin', '-v', 'error', '-xerror', '-n', ...args],
    { stdio: 'ignore', windowsHide: true, timeout: 900_000, signal });
  await new Promise<void>((resolve, reject) => {
    let failed = false;
    child.on('error', () => { failed = true; });
    child.on('close', code => {
      if (!failed && code === 0) resolve();
      else reject(new Error('Audio conversion failed. Check the stream index, codec, file integrity and available disk space.'));
    });
  });
}

export async function extractAudio(helper: string, file: string, stream: number, downmix?: 'mono' | 'stereo', signal?: AbortSignal) {
  const wav = join(dirname(file), randomUUID() + '.wav');
  await runCodec(helper, ['-protocol_whitelist', 'file', '-i', file, '-map', '0:a:' + stream,
    '-vn', '-sn', '-dn', '-map_metadata', '-1', ...(downmix ? ['-ac', downmix === 'mono' ? '1' : '2'] : []), '-c:a', 'pcm_f32le', '-fs', String(waveLimit), '-f', 'wav', wav], signal);
  if ((await stat(wav)).size >= waveLimit) throw new Error('Decoded audio exceeds the 4 GiB WAV limit. Split the file or select a shorter source.');
  return wav;
}

export async function ingest(service: WorkbenchService, input: SourceJob, job: JobContext) {
  const items: { source: MediaItem; relativePath?: string }[] = [];
  const add = (source: MediaItem, relativePath?: string) => {
    if (items.length >= 1000) throw new Error('Import up to 1000 files per batch.');
    items.push({ source, relativePath });
  };
  let folders = 0;
  for (const source of input.sources) {
    if (!('directory' in source)) { add(source); continue; }
    const { directory, recursive, ...fields } = source;
    if (!isAbsolute(directory) || !(await lstat(directory)).isDirectory()) throw new Error('Choose an absolute folder, without symlinks.');
    const visit = async (folder: string) => {
      job.signal.throwIfAborted();
      if (++folders > 4096) throw new Error('Choose a smaller folder tree.');
      const entries = await readdir(folder, { withFileTypes: true });
      for (const entry of entries.sort((a,b) => a.name.localeCompare(b.name))) {
        if (entry.isSymbolicLink()) continue;
        const path = join(folder, entry.name);
        if (entry.isDirectory() && recursive) await visit(path);
        if (entry.isFile() && mediaExtensions.includes(extname(entry.name).slice(1).toLowerCase())) {
          add({ ...fields, path }, relative(directory, path).replaceAll('\\', '/'));
        }
      }
    };
    await visit(directory);
  }
  if (!items.length) throw new Error('No supported media files found.');
  let failed = 0;
  for (const [i, { source, relativePath }] of items.entries()) {
    job.signal.throwIfAborted();
    try {
      const asset = await service.media.acquire(source, input.projectId, input.kind, { signal: job.signal, relativePath });
      if (input.collection) asset.collections = [input.collection];
      service.store.insertAsset(asset);
      job.output(asset.id);
      if (input.addToPlayground) service.store.addToPlayground(service.store.ensureConversation(input.projectId), [asset.id]);
    } catch (error) {
      job.signal.throwIfAborted();
      failed++;
      job.note('Item ' + (i + 1) + ' · ' + (error instanceof Error ? error.message : 'Import failed.'));
    }
    job.progress((i+1) / items.length);
  }
  if (failed === items.length) throw new Error('No files were imported. See the job notes.');
  return { imported: items.length - failed, failed };
}
