import { randomUUID } from 'node:crypto';
import type { DocKind, DocumentRecord } from '../shared/documents';
import { WorkbenchError } from '../shared/workbench';
import type { Store } from './store';

export type Origin = 'user' | 'agent';
export type Identity = { projectId: string; id?: string; expectedRevision?: number };
export type DocumentContent = { name: string; tags: string[] };

function heading<T>(doc: DocumentRecord<T>) {
  const { content: _content, ...result } = doc;
  return result;
}

/** Immutable revisions pinned at write time. All writes validate project and kind. */
export class Documents {
  constructor(private store: Store) {}
  private get db() { return this.store.db; }
  get<T = DocumentContent>(projectId: string, id: string, revision?: number, kind?: DocKind): DocumentRecord<T> {
    const row = (revision === undefined ?
      this.db.prepare('SELECT json FROM workshop_documents WHERE project_id=? AND id=?').get(projectId, id) :
      this.db.prepare('SELECT h.json FROM workshop_history h JOIN workshop_documents d ON d.id=h.id WHERE d.project_id=? AND h.id=? AND h.revision=?').get(projectId, id, revision)) as { json: string } | undefined;
    if (!row) throw new WorkbenchError('NOT_FOUND', 'Workshop document or revision not found in this project.');
    const record = JSON.parse(row.json) as DocumentRecord<T>;
    if (kind !== undefined && record.kind !== kind) throw new Error('Expected a ' + kind + ' document.');
    return record;
  }
  list(input: { projectId: string; kind?: DocKind; query: string; archived: boolean; offset: number; limit: number }) {
    const rows = this.db.prepare("SELECT json_remove(json,'$.content') AS json FROM workshop_documents WHERE project_id=? AND (? IS NULL OR kind=?) AND json_extract(json,'$.archived')=? ORDER BY json_extract(json,'$.updatedAt') DESC, rowid DESC").all(input.projectId, input.kind ?? null, input.kind ?? null, Number(input.archived)) as {json: string}[];
    const words = input.query.toLowerCase().trim().split(/\s+/);
    const items = rows.map(row => JSON.parse(row.json) as ReturnType<typeof heading>).filter(item => {
      const text = [item.name, ...item.tags].join(' ').toLowerCase();
      return words.every(word => text.includes(word));
    });
    return { total: items.length, items: items.slice(input.offset, input.offset + input.limit) };
  }
  headings(projectId: string, refs: {id:string;revision?:number}[]) {
    return refs.map(ref => heading(this.get(projectId,ref.id,ref.revision)));
  }
  history(projectId: string, id: string) {
    this.get(projectId, id);
    const rows = this.db.prepare("SELECT json_remove(json,'$.content') AS json FROM workshop_history WHERE id=? ORDER BY revision DESC").all(id) as {json: string}[];
    return rows.map(row => JSON.parse(row.json));
  }
  save<T extends DocumentContent>(scope: Identity, kind: DocKind, content: T, origin: Origin, archived?: boolean): DocumentRecord<T> {
    const { projectId, expectedRevision } = scope;
    const previous = scope.id ? this.get(projectId, scope.id, undefined, kind) : undefined;
    if (previous?.revision !== expectedRevision) throw new WorkbenchError('REVISION_CONFLICT', 'Read the latest document and pass its expectedRevision before saving.');
    const id = scope.id ?? randomUUID();
    const record: DocumentRecord<T> = {
      id, projectId, name: content.name, tags: content.tags, revision: (expectedRevision ?? 0) + 1,
      kind, origin, updatedAt: new Date().toISOString(), archived: archived ?? previous?.archived ?? false, content
    };
    const json = JSON.stringify(record);
    if (Buffer.byteLength(json) > 2 * 1024 ** 2) throw new Error('Workshop document exceeds 2 MiB.');
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO workshop_documents VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json').run(id, projectId, kind, json);
      this.db.prepare('INSERT INTO workshop_history VALUES(?,?,?)').run(id, record.revision, json);
    })();
    this.store.notify();
    return record;
  }
  restore(scope: Required<Identity>, origin: Origin, revision?: number, archived?: boolean) {
    const record = this.get(scope.projectId, scope.id, revision);
    return this.save(scope, record.kind, record.content, origin, archived ?? record.archived);
  }
}
