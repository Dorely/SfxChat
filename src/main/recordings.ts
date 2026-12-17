import { randomUUID } from 'node:crypto';
import { mkdir, open, readdir, rename, unlink, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import type { CaptureFormat, FinishInput, RecordingBrief, RecordingRequest, TakeInfo } from '../shared/acquisition';
import type { Asset } from '../shared/types';
import { WorkbenchError } from '../shared/workbench';
import type { WorkbenchService } from './service';
import { hashFile } from './sources';

interface Take {
  id: string;
  path: string;
  file: FileHandle | null;
  format: CaptureFormat;
  part: number;
  bytes: number;
  peak: number;
  sum: number;
  clipped: number;
}

function header(rate: number, channels: number, bytes: number) {
  const b = Buffer.alloc(56);
  b.write('RIFF'); b.writeUInt32LE(48 + bytes, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(3, 20); b.writeUInt16LE(channels, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * channels * 4, 28); b.writeUInt16LE(channels * 4, 32); b.writeUInt16LE(32, 34);
  b.write('fact', 36); b.writeUInt32LE(4, 40); b.writeUInt32LE(bytes / channels / 4, 44);
  b.write('data', 48); b.writeUInt32LE(bytes, 52);
  return b;
}

/** Briefs are public workbench operations. Only the isolated recording UI can supply PCM. */
export class Recordings {
  private take?: Take;
  private reservation?: { recordingId: string; projectId: string };
  private tail: Promise<unknown> = Promise.resolve();
  private get store() { return this.service.store; }
  constructor(private service: WorkbenchService) {}
  async cleanAbandoned() {
    const dir = this.service.media.root;
    await mkdir(dir, { recursive: true });
    for (const file of await readdir(dir)) {
      if (/^\.capture-[a-f0-9-]{36}\.partial$/.test(file)) await unlink(join(dir, file));
    }
  }
  private serialize<T>(run: () => Promise<T>) {
    const task = this.tail.then(run);
    this.tail = task.catch(() => {});
    return task;
  }
  get busy() { return !!this.reservation; }
  checkIdle() {
    if (this.busy) throw new WorkbenchError('UI_BUSY', 'Keep or discard the active recording before leaving this page.');
  }
  get(projectId: string, id: string): RecordingRequest {
    const row = this.store.db.prepare('SELECT json FROM recording_requests WHERE project_id=? AND id=?').get(projectId, id) as {json: string} | undefined;
    if (!row) throw new WorkbenchError('NOT_FOUND', 'Recording request not found in this project.');
    return JSON.parse(row.json);
  }
  list(projectId: string, status: string) {
    const rows = this.store.db.prepare("SELECT json FROM recording_requests WHERE project_id=? AND (?='all' OR json_extract(json,'$.status')=?) ORDER BY rowid DESC").all(projectId, status, status) as {json: string}[];
    return rows.map(row => JSON.parse(row.json) as RecordingRequest);
  }
  create(input: RecordingBrief) {
    const previous = this.store.db.prepare('SELECT brief,json FROM recording_requests WHERE request_id=?').get(input.requestId) as {brief: string; json: string} | undefined;
    const brief = JSON.stringify(input);
    if (previous) {
      if (brief !== previous.brief) throw new WorkbenchError('REQUEST_CONFLICT', 'This request ID has a different recording brief.');
      return JSON.parse(previous.json) as RecordingRequest;
    }
    const record: RecordingRequest = { ...input, id: randomUUID(), assetIds: [], revision: 1, createdAt: new Date().toISOString(), notes: '', status: 'pending' };
    this.store.db.prepare('INSERT INTO recording_requests VALUES(?,?,?,?,?)').run(record.id, input.projectId, input.requestId, brief, JSON.stringify(record));
    this.store.notify();
    return record;
  }
  private update(record: RecordingRequest) {
    record.revision++;
    this.store.db.prepare('UPDATE recording_requests SET json=? WHERE id=?').run(JSON.stringify(record), record.id);
    this.store.notify();
    return record;
  }
  finish(projectId: string, id: string, revision: number, status: 'completed' | 'cancelled', notes = '') {
    const record = this.get(projectId, id);
    if (record.revision !== revision || record.status !== 'pending') throw new WorkbenchError('REVISION_CONFLICT', 'Read the current brief before closing.');
    if (this.reservation?.recordingId === id) this.checkIdle();
    return this.update({ ...record, status, notes });
  }
  reserve(projectId: string, recordingId: string) {
    this.checkIdle();
    if (this.store.activeProjectId() !== projectId || this.get(projectId, recordingId).status !== 'pending') throw new Error('Select an open brief in the visible project.');
    this.reservation = { projectId, recordingId };
  }
  begin(format: CaptureFormat) {
    return this.serialize(async () => {
      if (this.reservation?.recordingId !== format.recordingId || this.reservation.projectId !== format.projectId || this.take) throw new Error('Arm a fresh recording first.');
      const id = randomUUID(), path = join(this.service.media.root, '.capture-' + id + '.partial');
      const file = await open(path, 'wx', 0o600);
      this.take = { id, file, path, format, bytes: 0, peak: 0, sum: 0, clipped: 0, part: 0 };
      return id;
    });
  }
  append(id: string, part: number, encoded: string) {
    return this.serialize(async () => {
      const t = this.take;
      if (!t?.file || t.id !== id || part !== t.part) throw new Error('Out of sequence audio. Stop and check the take.');
      const chunk = Buffer.from(encoded, 'base64');
      if (!chunk.length || chunk.length % (t.format.channels * 4) || t.bytes + chunk.length > Math.min(4_200_000_000, 7200 * t.format.sampleRate * t.format.channels * 4))
        throw new Error('Invalid frames or recording limit reached. Keep the captured audio before continuing.');
      let peak = t.peak, sum = 0, clips = 0;
      for (let i = 0; i < chunk.length; i += 4) {
        const x = Math.abs(chunk.readFloatLE(i));
        if (!Number.isFinite(x)) throw new Error('Invalid microphone samples.');
        peak = Math.max(peak, x);
        sum += x * x;
        if (x >= 1) clips++;
      }
      if ((await t.file.write(chunk, 0, chunk.length, 56 + t.bytes)).bytesWritten !== chunk.length) throw new Error('Incomplete recording write. Check free space.');
      t.peak = peak; t.sum += sum; t.clipped += clips; t.part++; t.bytes += chunk.length;
      return t.bytes / 4 / t.format.channels;
    });
  }
  preview(id: string, startSeconds: number) {
    return this.serialize(async () => {
      const t = this.take;
      if (!t || t.id !== id || !t.bytes) throw new Error('No recorded samples to preview.');
      const { sampleRate, channels } = t.format;
      const offset = Math.round(startSeconds * sampleRate) * channels * 4;
      const length = Math.min(t.bytes - offset, 15 * sampleRate * channels * 4);
      if (length <= 0) throw new Error('Preview start must be within the take.');
      const body = Buffer.alloc(length);
      const file = await open(t.path, 'r');
      try {
        if ((await file.read(body, 0, length, 56 + offset)).bytesRead !== length) throw new Error('Incomplete preview.');
        return new Uint8Array(Buffer.concat([header(sampleRate, channels, length), body]));
      } finally { await file.close(); }
    });
  }
  keep(input: FinishInput) {
    return this.serialize(async () => {
      const t = this.take;
      if (!t || t.id !== input.id || !t.bytes) throw new Error('No recorded samples to keep.');
      const { sampleRate, channels, projectId, recordingId } = t.format;
      const record = this.get(projectId, recordingId);
      if (record.status !== 'pending') throw new Error('This brief has closed.');
      if (t.file) {
        const head = header(sampleRate, channels, t.bytes);
        if ((await t.file.write(head, 0, head.length, 0)).bytesWritten !== head.length) throw new Error('Could not finish the WAV header.');
        await t.file.close(); t.file = null;
      }
      const { name, roomTone, notes } = input, frames = t.bytes / channels / 4;
      const recording: TakeInfo = { ...t.format, name, roomTone, notes, markers: input.markers.filter(m => m.frame < frames),
        frames, peak: t.peak, clippedSamples: t.clipped, rms: Math.sqrt(t.sum * 4 / t.bytes) };
      const hash = await hashFile(t.path), now = new Date().toISOString();
      const asset: Asset = {
        id: t.id, projectId, name, description: notes, tags: ['recording', roomTone ? 'room tone' : 'foley'],
        collections: [record.title], review: 'unreviewed', feedback: '', source: 'imported', kind: 'effect',
        format: 'wav', hash, bytes: t.bytes + 56, duration: frames / sampleRate, prompt: '', provider: null, model: null,
        requestId: null, request: null, usage: null, parentId: null, createdAt: now,
        acquisition: { recording, origin: 'recording', name: name + '.wav', sampleRate, frames, channels, sourceHash: hash,
          sourceBytes: t.bytes + 56, acquiredAt: now, attribution: { usage: 'unknown', title: record.title } }
      };
      const target = this.service.media.path(asset);
      await rename(t.path, target);
      try {
        this.store.db.transaction(() => {
          this.store.insertAsset(asset);
          this.update({ ...record, assetIds: [...record.assetIds, asset.id] });
        })();
      } catch (error) { await rename(target, t.path); throw error; }
      this.take = undefined; this.reservation = undefined;
      return asset;
    });
  }
  discard() {
    return this.serialize(async () => {
      const t = this.take;
      this.take = undefined; this.reservation = undefined;
      if (t) { await t.file?.close(); await unlink(t.path); }
    });
  }
}
