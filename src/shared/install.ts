import { readFile, writeFile, mkdir, rename, unlink, rmdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { guidanceDocuments } from './guidance';
import skillText from '../../resources/skill/SKILL.md?raw';
import { installationSchema, WorkbenchError, type InstallationInput } from './workbench';

export { skillText };
export function skillFiles(): Record<string, string> {
  return { 'SKILL.md': skillText, ...Object.fromEntries(Object.entries(guidanceDocuments).map(([name, value]) => [`references/${name}`, value])), 'guidance.json': JSON.stringify({ version: 1, hash: createHash('sha256').update(JSON.stringify(guidanceDocuments)).digest('hex') }, null, 2) + '\n' };
}
async function read(path: string) { try { return await readFile(path, 'utf8'); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw e; } }
export async function installIntegration(raw: InstallationInput) {
  const input = installationSchema.parse(raw);
  input.targets = [...new Set(input.targets)];
  if (!input.targets.length && !input.directory) throw new WorkbenchError('INVALID_ARGUMENTS', 'Choose at least one harness target or custom skills directory.');
  if (input.scope === 'project' && (!input.projectDirectory || !isAbsolute(input.projectDirectory))) throw new WorkbenchError('INVALID_PATH', 'Project scope requires an absolute projectDirectory.');
  if (input.directory && !isAbsolute(input.directory)) throw new WorkbenchError('INVALID_PATH', 'Custom skills directory must be absolute.');
  const home = homedir(), project = input.projectDirectory ? resolve(input.projectDirectory) : '';
  const roots = input.targets.map(target => ({ target, root: join(input.scope === 'project' ? project : home, target === 'codex' ? '.agents' : '.claude', 'skills', 'sfxchat') }));
  if (input.directory && !roots.some(entry => entry.root.toLowerCase() === join(resolve(input.directory!), 'sfxchat').toLowerCase())) roots.push({ target: 'codex', root: join(resolve(input.directory), 'sfxchat') });
  const plan: { path: string; old?: string; content?: string; status: string }[] = [];
  for (const { root } of roots) for (const [relative, content] of Object.entries(skillFiles())) {
    const path = join(root, relative), old = await read(path);
    const conflict = old !== undefined && old !== content;
    if (conflict && !input.force && input.action !== 'status') throw new WorkbenchError('INSTALL_CONFLICT', `File differs: ${path}. Use force only to replace/remove this customization.`);
    plan.push({ path, old, content: input.action === 'uninstall' ? undefined : content, status: old === undefined ? 'missing' : conflict ? 'different' : 'up-to-date' });
  }
  // Preflight every target before writing any. Check again at commit to preserve concurrent edits.
  const applied: { path: string; backup?: string }[] = [];
  if (!input.dryRun && input.action !== 'status') for (const item of plan) {
    if (item.old === item.content) continue;
    if (await read(item.path) !== item.old) throw new WorkbenchError('INSTALL_CONFLICT', `File changed during installation: ${item.path}`, { applied });
    await mkdir(dirname(item.path), { recursive: true });
    let backup: string | undefined;
    if (item.old !== undefined) { backup = item.path + `.sfxchat-backup-${randomUUID()}`; await writeFile(backup, item.old, { flag: 'wx' }); }
    if (item.content === undefined) await unlink(item.path);
    else { const temp = item.path + `.sfxchat-${randomUUID()}`; await writeFile(temp, item.content, { flag: 'wx' }); await rename(temp, item.path); }
    applied.push({ path: item.path, backup });
  }
  if (input.action === 'uninstall' && !input.dryRun) for (const { root } of roots) { await rmdir(join(root, 'references')).catch(() => {}); await rmdir(root).catch(() => {}); }
  return { action: input.action, dryRun: input.dryRun, files: plan.map(({ path, status }) => ({ path, status })), applied };
}
