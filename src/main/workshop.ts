import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { Store } from './store';
import { WorkbenchError } from '../shared/workbench';
import { isBusy, type WorkshopJob } from '../shared/workshop';
import { redactText } from './diagnostics';

export interface JobContext {
  signal: AbortSignal;
  progress(fraction: number): void;
  note(text: string): void;
  output(...assetIds: string[]): void;
}
type Task = (ctx: JobContext) => Promise<Record<string, unknown> | void>;
const now = () => new Date().toISOString();

/** One local production queue. Interrupted work keeps its output IDs and never restarts itself. */
export class Workshop {
  private tail: Promise<void> = Promise.resolve();
  private controllers = new Map<string, AbortController>();
  private closing = false;
  constructor(private store: Store) {
    for (const row of store.db.prepare("SELECT json FROM workshop_jobs WHERE json_extract(json,'$.status') IN ('running','queued')").all() as {json: string}[]) {
      const job: WorkshopJob = JSON.parse(row.json);
      this.save({ ...job, status: 'interrupted', error: 'Application closed. Inspect retained outputs before starting new work.' });
    }
  }
  private save(job: WorkshopJob) {
    const at = now();
    if (at > job.updatedAt) job.updatedAt = at;
    this.store.db.prepare('UPDATE workshop_jobs SET json=? WHERE id=?').run(JSON.stringify(job), job.id);
    this.store.notify();
  }
  get(projectId: string, id: string): WorkshopJob {
    const row = this.store.db.prepare('SELECT json FROM workshop_jobs WHERE project_id=? AND id=?').get(projectId, id) as {json: string} | undefined;
    if (!row) throw new WorkbenchError('NOT_FOUND', 'Workshop job not found.');
    return JSON.parse(row.json);
  }
  list(projectId: string, limit = 20) {
    return (this.store.db.prepare('SELECT json FROM workshop_jobs WHERE project_id=? ORDER BY rowid DESC LIMIT ?').all(projectId, limit) as {json: string}[]).map(row => JSON.parse(row.json) as WorkshopJob);
  }
  submit(operation: string, label: string, input: { projectId: string; requestId: string }, task: Task): WorkshopJob {
    if (this.closing) throw new Error('Application is closing.');
    const { projectId, requestId } = input;
    // Persist a digest only. Source URLs and local paths may include private information.
    const fingerprint = createHash('sha256').update(JSON.stringify([operation, input])).digest('hex');
    const previous = this.store.db.prepare('SELECT digest,json FROM workshop_jobs WHERE request_id=?').get(requestId) as { digest: string; json: string } | undefined;
    if (previous) {
      if (previous.digest !== fingerprint) throw new WorkbenchError('REQUEST_CONFLICT', 'This request ID belongs to other work.');
      return JSON.parse(previous.json);
    }
    const job: WorkshopJob = {
      id: randomUUID(), projectId, requestId, operation, label, progress: 0, status: 'queued',
      assetIds: [], notes: [], createdAt: now(), updatedAt: now()
    };
    this.store.db.prepare('INSERT INTO workshop_jobs(id,project_id,request_id,digest,json) VALUES (?,?,?,?,?)')
      .run(job.id, projectId, requestId, fingerprint, JSON.stringify(job));
    const controller = new AbortController();
    this.controllers.set(job.id, controller);
    const signal = controller.signal;
    this.tail = this.tail.catch(() => {}).then(async () => {
      let last = 0;
      try {
        signal.throwIfAborted();
        job.status = 'running';
        this.save(job);
        const result = await task({
          signal,
          progress: fraction => {
            job.progress = Math.min(1, Math.max(job.progress, fraction));
            if (Date.now() - last > 500) { this.save(job); last = Date.now(); }
          },
          output: (...ids) => { job.assetIds.push(...ids); this.save(job); },
          note: message => { if (job.notes.length < 100) job.notes.push(redactText(message).slice(0, 500)); }
        });
        if (result) job.result = result;
        job.status = 'completed';
        job.progress = 1;
      } catch (error) {
        job.status = signal.aborted ? this.closing ? 'interrupted' : 'cancelled' : 'failed';
        job.error = signal.aborted ? 'Stopped. Previously registered outputs are retained.' :
          redactText(error instanceof Error ? error.message : 'Local job failed.').slice(0, 1500);
      } finally {
        this.controllers.delete(job.id);
        this.save(job);
      }
    });
    this.store.notify();
    return structuredClone(job);
  }
  cancel(projectId: string, id: string) {
    const job = this.get(projectId, id);
    this.controllers.get(id)?.abort();
    return { ...job, cancellationRequested: isBusy(job) };
  }
  async wait(projectId: string, id: string, seconds: number) {
    const deadline = Date.now() + seconds * 1000;
    let job = this.get(projectId, id);
    while (!this.closing && isBusy(job) && Date.now() < deadline) {
      await delay(Math.min(250, deadline - Date.now()));
      job = this.get(projectId, id);
    }
    return job;
  }
  get busy() { return this.controllers.size > 0; }
  async close() {
    this.closing = true;
    for (const controller of this.controllers.values()) controller.abort();
    await this.tail.catch(() => {});
  }
}
