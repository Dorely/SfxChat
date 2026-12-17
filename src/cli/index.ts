import { connect } from 'node:net';
import { readFile, access, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { native } from '../shared/native';
import { appExecutableName, helperName, profileRoot, windows } from '../shared/platform';
import { installIntegration, skillText } from '../shared/install';
import { WorkbenchError, type OperationResponse, type ReviewWait } from '../shared/workbench';

declare const SFXCHAT_VERSION: string;
const helper = join(__dirname, helperName);
const bridgeDirectory = join(profileRoot(), 'bridge');
async function discovery() {
  let value;
  if (windows) value = JSON.parse((await native(helper, ['unprotect'], await readFile(join(bridgeDirectory, 'endpoint.bin')))).toString());
  else {
    // Trust Linux discovery only inside a private directory owned by this user.
    const directory = await stat(bridgeDirectory);
    if (!directory.isDirectory() || directory.uid !== process.getuid?.() || (directory.mode & 0o077)) throw new Error('Bridge discovery directory is not private.');
    value = JSON.parse(await readFile(join(bridgeDirectory, 'endpoint.json'), 'utf8'));
  }
  const pipe = windows ? /^\\\\\.\\pipe\\sfxchat-[a-f0-9]{64}$/ : /^sfxchat-[a-f0-9]{32}\.sock$/;
  if (value.version !== 1 || typeof value.pipe !== 'string' || !pipe.test(windows ? value.pipe : basename(value.pipe)) || (!windows && dirname(value.pipe) !== bridgeDirectory) || !/^[a-f0-9]{64}$/.test(value.token)) throw new Error('Invalid bridge discovery.');
  return value as { pipe: string; token: string };
}
async function startApp() {
  const packaged = resolve(__dirname, '../..', appExecutableName);
  let command = packaged, args: string[] = [];
  try { await access(packaged); } catch {
    const repository = resolve(__dirname, '../..');
    command = join(repository, 'node_modules/electron/dist', windows ? 'electron.exe' : 'electron'); args = [repository];
    try { await access(command); } catch { throw new WorkbenchError('APP_NOT_FOUND', 'Install the SfxChat desktop app with its bundled CLI.'); }
  }
  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
  await new Promise<void>((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); }); child.unref();
}
async function endpoint() {
  try { const e = await discovery(); await exchange(e, 'status', {}); return e; } catch { /* absent or stale: start the owning app once */ }
  await startApp();
  const until = Date.now() + 30000;
  while (Date.now() < until) {
    try { const e = await discovery(); await exchange(e, 'status', {}); return e; } catch { await new Promise(r => setTimeout(r, 250)); }
  }
  throw new WorkbenchError('APP_UNAVAILABLE', 'SfxChat did not start its local bridge. Open the app and inspect its diagnostic logs.');
}
// Long enough for the longest operation wait (review_wait up to 1800 s) plus the request itself.
const REQUEST_TIMEOUT = 1860000;
function exchange(e: { pipe: string; token: string }, operation: string, args: unknown): Promise<OperationResponse> {
  return new Promise((resolve, reject) => {
    const socket = connect(e.pipe); let buffer = '';
    socket.setEncoding('utf8'); socket.setTimeout(REQUEST_TIMEOUT, () => { socket.destroy(); reject(new WorkbenchError('TIMEOUT', 'Request timed out. Inspect existing jobs before resubmitting.')); });
    socket.on('connect', () => socket.write(JSON.stringify({ token: e.token, operation, args }) + '\n'));
    socket.on('error', reject);
    socket.on('data', data => { buffer += data; if (Buffer.byteLength(buffer) > 32 * 1024 * 1024) { socket.destroy(); reject(new Error('Bridge response exceeds 32 MiB.')); } });
    socket.on('end', () => { try { const response = JSON.parse(buffer); resolve(response); } catch { reject(new WorkbenchError('CONNECTION_LOST', 'Connection closed without a result. Do not repeat paid work with a new request ID.')); } });
  });
}
async function call(operation: string, args: unknown = {}) { return exchange(await endpoint(), operation, args); }
function argsFrom(argv: string[]) {
  const positional: string[] = [], flags: Record<string, string[]> = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) { positional.push(argv[i]); continue; }
    const key = argv[i].slice(2); const value = argv[i+1] && !argv[i+1].startsWith('--') ? argv[++i] : 'true';
    (flags[key] ??= []).push(value);
  }
  return { positional, flags };
}
async function result<T>(operation: string, args: unknown): Promise<T> {
  const response = await call(operation, args);
  if (!response.ok) throw new WorkbenchError(response.error?.code ?? 'CLI_FAILED', response.error?.message ?? 'SfxChat returned an error.');
  return response.result as T;
}
/**
 * Streams a review's events as JSON lines until it is completed or deleted, so an agent can hold one
 * connection and respond as the user reviews. Survives app restarts by resuming from its cursor.
 */
async function watchReview(projectId: string, reviewId: string, from: string, once: boolean) {
  const line = (value: unknown) => process.stdout.write(JSON.stringify(value) + '\n');
  let cursor: number | undefined, backoff = 1000;
  for (;;) {
    // The first call returns at once so the watch reports its start (and an already completed review) immediately.
    let page: ReviewWait;
    try { page = await result<ReviewWait>('review_wait', { projectId, reviewId, from, ...(cursor === undefined ? { wait: 0 } : { wait: 300, afterRevision: cursor }) }); backoff = 1000; }
    catch (error) {
      if (error instanceof WorkbenchError && ['NOT_FOUND', 'INVALID_ARGUMENTS'].includes(error.code)) throw error;
      line({ kind: 'watch.retrying', error: error instanceof Error ? error.message : 'SfxChat could not be reached.' });
      await delay(backoff); backoff = Math.min(backoff * 2, 30000); continue;
    }
    if (cursor === undefined) line({ kind: 'watch.started', review: page.review, cursor: page.cursor });
    cursor = page.cursor;
    for (const event of page.events) line(event);
    if (page.review.status === 'completed') { line({ kind: 'watch.ended', reason: 'completed', review: page.review }); return; }
    if (once && page.events.length) { line({ kind: 'watch.ended', reason: 'once', review: page.review, cursor }); return; }
  }
}
async function main() {
  const { positional, flags } = argsFrom(process.argv.slice(2)); const [command, name] = positional;
  // An old harness entry should exit quietly instead of launching the desktop.
  if (command === 'mcp') throw new WorkbenchError('UNKNOWN_OPERATION', 'Use sfxchat tools and sfxchat call. Remove the obsolete server entry from your agent settings.');
  const installation = ['skill', 'install', 'uninstall'].includes(command);
  const allowed = new Set(installation ? ['scope', 'target', 'project', 'directory', 'dry-run', 'force', 'help'] : command === 'watch-review' ? ['from', 'once', 'help'] : ['input', 'json', 'media-out', 'help']);
  for (const [key, values] of Object.entries(flags)) {
    if (!allowed.has(key) || (key !== 'target' && values.length !== 1)) throw new WorkbenchError('INVALID_ARGUMENTS', `Unknown or repeated option: --${key}`);
    if (['dry-run', 'force', 'help', 'once'].includes(key) ? values[0] !== 'true' : values.some(v => v === 'true')) throw new WorkbenchError('INVALID_ARGUMENTS', `Invalid value for --${key}`);
  }
  if (positional.length > (['call', 'skill', 'tools'].includes(command) ? 2 : command === 'watch-review' ? 3 : 1)) throw new WorkbenchError('INVALID_ARGUMENTS', 'Unexpected positional arguments.');
  if (command === 'watch-review' && !flags.help) {
    if (positional.length !== 3) throw new WorkbenchError('INVALID_ARGUMENTS', 'Usage: sfxchat watch-review <projectId> <reviewId> [--from user|any] [--once]');
    const from = flags.from?.[0] ?? 'user';
    if (!['user', 'any'].includes(from)) throw new WorkbenchError('INVALID_ARGUMENTS', 'Invalid value for --from');
    await watchReview(positional[1], positional[2], from, !!flags.once); return;
  }
  if (command === 'skill' && !name) { process.stdout.write(skillText); return; }
  if (command === 'skill' || command === 'install' || command === 'uninstall') {
    const action = (command === 'skill' ? name : command) as 'install' | 'uninstall' | 'status';
    const result = await installIntegration({ action, scope: flags.scope?.[0] as 'project' | 'user', targets: flags.target as ('codex' | 'claude')[] ?? [], projectDirectory: flags.project?.[0] ? resolve(flags.project[0]) : undefined, directory: flags.directory?.[0] ? resolve(flags.directory[0]) : undefined, dryRun: !!flags['dry-run'], force: !!flags.force });
    output({ ok: true, result }); return;
  }
  if (!command || command === 'help' || flags.help) {
    output({ ok: true, result: { version: SFXCHAT_VERSION, commands: ['status', 'tools [operation]', 'guidance', 'call <operation> --input <file.json> | --json <JSON> [--media-out <new-file>]', 'watch-review <projectId> <reviewId> [--from user|any] [--once]', 'skill', 'skill install|uninstall|status --scope project|user --target codex|claude [--project <absolute-directory>] [--directory <skills-parent>] [--dry-run] [--force]'], note: 'Generation returns durable IDs. Supply projectId for project work. Session IDs are optional for production. App starts on demand. No provider credentials are accepted by this CLI.' } }); return;
  }
  if (command === 'call' && !name) throw new WorkbenchError('INVALID_ARGUMENTS', 'Specify an operation; run sfxchat tools for schemas.');
  if (flags.input && flags.json) throw new WorkbenchError('INVALID_ARGUMENTS', 'Use either --input or --json.');
  const raw = flags.input ? await readFile(resolve(flags.input[0]), 'utf8') : flags.json?.[0] ?? '{}';
  const operation = command === 'call' ? name : command;
  const destination = flags['media-out']?.[0];
  if (destination && !['audio_reel', 'sample_preview', 'process_preview', 'design_preview', 'context_preview', 'audio_listen', 'audio_compare', 'spectrogram_view', 'arrangement_preview'].includes(operation))
    throw new WorkbenchError('INVALID_ARGUMENTS', '--media-out requires an operation returning preview media.');
  const response = await call(operation, command === 'tools' && name ? { name } : JSON.parse(raw.replace(/^\uFEFF/, '')));
  if (response.ok && command === 'tools' && name) {
    const found = (response.result as { name: string }[]).find(item => item.name === name);
    if (!found) throw new WorkbenchError('UNKNOWN_OPERATION', 'No such operation. Run sfxchat tools.');
    response.result = found;
  }
  if (response.ok && destination) {
    const value = response.result as { media?: { data?: string; mimeType: string; path?: string; bytes?: number } };
    if (!value.media?.data) throw new WorkbenchError('NO_MEDIA', 'No media returned. Check the preview settings.');
    const path = resolve(destination);
    const bytes = Buffer.from(value.media.data, 'base64');
    await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
    delete value.media.data;
    Object.assign(value.media, { path, bytes: bytes.length });
  }
  output(response);
}
function output(response: OperationResponse) { process.stdout.write(JSON.stringify(response) + '\n'); if (!response.ok) process.exitCode = 1; }
main().catch(error => output({ ok: false, error: {
  code: error instanceof WorkbenchError ? error.code : 'CLI_FAILED',
  message: error instanceof Error ? error.message : 'CLI failed.'
} }));
