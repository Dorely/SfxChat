import { z } from 'zod';
import { projectScope } from './workshop';

export const docKind = z.enum(['sample','pool','chain','design','family','context','delivery']);
export type DocKind = z.infer<typeof docKind>;
export const uuid = z.string().uuid();
export const revision = z.number().int().positive();
export const nameField = z.string().trim().min(1).max(240);
export const tagsField = z.array(z.string().trim().min(1).max(160)).max(128).default([]);
export const updateFields = { id: uuid.optional(), expectedRevision: revision.optional() };
export const docRef = z.object({ id: uuid, revision: revision.optional() }).strict();

export interface DocumentRecord<T> {
  id: string;
  projectId: string;
  kind: DocKind;
  name: string;
  tags: string[];
  revision: number;
  origin: 'user' | 'agent';
  archived: boolean;
  updatedAt: string;
  content: T;
}
export type DocumentHeading = Omit<DocumentRecord<unknown>, 'content'>;
const scope = { ...projectScope, id: uuid };
export const documentDefinitions = {
  workshop_list: {
    schema: z.object({ ...projectScope, kind: docKind.optional(), query: z.string().max(300).default(''),
      archived: z.boolean().default(false), offset: z.number().int().nonnegative().default(0), limit: z.number().int().min(1).max(512).default(100)
    }).strict(),
    description: 'Find project workshop documents by name or tags. Returns headings. Pass archived:true for the archive.'
  },
  workshop_get: {
    schema: z.object({ ...scope, revision: revision.optional() }).strict(),
    description: 'Read an editable local document at its latest or a pinned revision.'
  },
  workshop_headings: {
    schema: z.object({ ...projectScope, documents:z.array(docRef).min(1).max(512) }).strict(),
    description: 'Resolve names and tags of pinned workshop revisions in the supplied order.'
  },
  workshop_history: {
    schema: z.object(scope).strict(),
    description: 'List saved revisions, their authors and timestamps.'
  },
  workshop_restore: {
    schema: z.object({ ...scope, revision, expectedRevision: revision }).strict(),
    description: 'Restore a previous revision into a new current revision, including archived state. Existing revisions stay addressable.'
  },
  workshop_archive: {
    schema: z.object({ ...scope, expectedRevision: revision, archived: z.boolean().default(true) }).strict(),
    description: 'Archive or unarchive a local document. Pinned dependencies and history stay intact.'
  }
};
