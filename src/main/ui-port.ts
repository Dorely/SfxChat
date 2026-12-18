import type { BrowserWindow } from 'electron';
import { randomUUID } from 'node:crypto';
import type { Store } from './store';
import { WorkbenchError, type WorkspaceSelection, type PlaybackState, type UiCommand } from '../shared/workbench';
import type { UiPort } from './operations';

export class RendererPort implements UiPort {
  private pending = new Map<string, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
  private currentSession: string | null = null;
  private playback: PlaybackState = { status: 'stopped', updatedAt: new Date().toISOString() };
  private ready = false;
  constructor(private window: () => BrowserWindow | null, private store: Store, private browser?: { available(): boolean; send(command: UiCommand): void }) {}
  beforeNavigate?: () => void;
  private selected?: WorkspaceSelection & { cursor: string };
  select(selection: WorkspaceSelection) {
    const { projectId, sessionId, assetId, reviewId, excerpts } = selection;
    if (this.store.activeProjectId() !== projectId || this.store.conversation(sessionId).projectId !== projectId) return;
    if (assetId) this.store.asset(assetId, projectId);
    if (reviewId) this.store.review(reviewId, projectId);
    for (const item of excerpts) this.store.asset(item.assetId, projectId);
    const workshop = selection.workshop;
    if (workshop) {
      if (selection.view !== 'workshop') throw new Error('The Workshop is not visible.');
      const found = this.store.db.prepare('SELECT 1 FROM assets WHERE project_id=? AND id=?');
      for (const id of workshop.assetIds ?? []) if (!found.get(projectId,id)) throw new Error('Unknown workshop asset.');
      if (workshop.range && !found.get(projectId,workshop.range.assetId)) throw new Error('Unknown region source.');
      const doc = workshop.document;
      if (doc && !this.store.db.prepare('SELECT 1 FROM workshop_documents d JOIN workshop_history h ON h.id=d.id WHERE d.project_id=? AND d.id=? AND d.kind=? AND h.revision=?')
        .get(projectId,doc.id,doc.kind,doc.revision)) throw new Error('Unknown workshop revision.');
    }
    this.selected = { ...selection, cursor: randomUUID() };
  }
  selection(projectId: string) {
    const window = this.window();
    if (this.ready && (this.browser?.available() || (window && !window.isDestroyed())) && this.selected?.projectId === projectId && this.store.activeProjectId() === projectId) return this.selected;
    return null;
  }
  markReady() { this.ready = true; }
  state(sessionId: string): PlaybackState { return this.currentSession === sessionId ? this.playback : { status: 'stopped', updatedAt: this.playback.updatedAt }; }
  report(sessionId: string, state: PlaybackState) { this.currentSession = sessionId; this.playback = { ...state, updatedAt: new Date().toISOString() }; }
  acknowledge(id: string, error?: string) {
    const pending = this.pending.get(id); if (!pending) return;
    clearTimeout(pending.timer); this.pending.delete(id);
    error ? pending.reject(new WorkbenchError(error.startsWith('Unsaved workshop') ? 'UI_BUSY' : 'PLAYBACK_FAILED', error)) : pending.resolve({ ...this.playback });
  }
  async send(input: Omit<UiCommand, 'id'>) {
    const window = this.window();
    if (((!window || window.isDestroyed()) && !this.browser?.available()) || !this.ready) throw new WorkbenchError('UI_UNAVAILABLE', 'The audition UI is not ready. Try again after it opens.');
    if (this.pending.size && input.action !== 'stop') throw new WorkbenchError('UI_BUSY', 'Another client is changing the audition UI. Inspect playback status and retry after it completes.');
    if (input.action === 'stop' && this.currentSession !== input.sessionId) return this.state(input.sessionId);
    if (input.action !== 'stop' && this.selected?.workshopDrafts && this.selected.projectId === this.store.activeProjectId() && input.projectId !== this.selected.projectId)
      throw new WorkbenchError('UI_BUSY','The current project has unsaved workshop edits. Save or close the draft before switching projects.');
    // The renderer checks its live draft before it commits a project switch.
    // A timed-out command must never have switched the database on its own.
    if (input.action !== 'stop') { this.beforeNavigate?.(); window?.show(); window?.focus(); }
    const command: UiCommand = { ...input, id: randomUUID() };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(command.id); reject(new WorkbenchError('UI_TIMEOUT', 'The audition UI did not acknowledge the command. Inspect playback status before trying again.')); }, 15000);
      this.pending.set(command.id, { resolve, reject, timer });
      if (this.browser?.available()) this.browser.send(command); else window?.webContents.send('sfx:ui-command', command);
    });
  }
  stopForVisibility() {
    const window = this.window();
    if (!window || window.isDestroyed() || !this.currentSession) return;
    const conversation = this.store.conversations().find(item => item.id === this.currentSession);
    if (!conversation) { this.currentSession = null; this.playback = { status: 'stopped', updatedAt: new Date().toISOString() }; return; }
    window.webContents.send('sfx:ui-command', { id: randomUUID(), action: 'stop', sessionId: this.currentSession, projectId: conversation.projectId });
  }
  unavailable() {
    this.selected = undefined; this.ready = false; this.playback = { status: 'stopped', updatedAt: new Date().toISOString() };
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new WorkbenchError('UI_UNAVAILABLE', 'The audition UI closed.')); }
    this.pending.clear();
  }
}
