import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { chromium } = require(path.join(repoRoot, 'tests/browser/node_modules/playwright-core'));
const root = path.join(repoRoot, 'Concierge.Web/wwwroot');
const pathBase = '/concierge';
const isolationHeaders = process.env.CONCIERGE_SQLITE_NO_ISOLATION ? {} : {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};
const requests = [];
const contentType = (name) => name.endsWith('.wasm') ? 'application/wasm'
  : name.endsWith('.mjs') ? 'text/javascript' : name.endsWith('.js') ? 'text/javascript' : 'text/html';
const server = http.createServer((req, res) => {
  const requestPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  requests.push({ method: req.method, path: requestPath });
  if (requestPath === `${pathBase}/`) {
    res.writeHead(200, { 'Content-Type': 'text/html', ...isolationHeaders });
    res.end('<!doctype html><title>Concierge browser storage test</title>');
    return;
  }
  if (!requestPath.startsWith(`${pathBase}/`)) { res.writeHead(404); res.end(); return; }
  const name = requestPath.slice(pathBase.length);
  const file = path.resolve(root, `.${name}`);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) {
    res.writeHead(404); res.end(); return;
  }
  res.writeHead(200, {
    'Content-Type': contentType(file),
    ...isolationHeaders,
  });
  fs.createReadStream(file).pipe(res);
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
let browser;
try {
  browser = await chromium.launch({
    ...(process.env.CONCIERGE_CHROME_PATH ? { executablePath: process.env.CONCIERGE_CHROME_PATH } : {}),
    headless: true,
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${port}${pathBase}/`);
  if (!process.env.CONCIERGE_SQLITE_NO_ISOLATION
      && !(await page.evaluate(() => crossOriginIsolated)))
    throw new Error('Browser SQLite requires a cross-origin-isolated document.');
  const run = async (targetPage, insert) => targetPage.evaluate(async shouldInsert => {
    const { default: factory } = await import('/concierge/vendor/sqlite/sqlite3-worker1-promiser.mjs');
    const sqlite = await factory();
    const opened = await sqlite('open', { filename: 'file:concierge-proof.sqlite3?vfs=opfs' });
    if (opened.type === 'error') throw new Error(JSON.stringify(opened));
    const dbId = opened.result.dbId;
    if (!opened.result.persistent) throw new Error(`Database is not persistent: ${JSON.stringify(opened.result)}`);
    await sqlite('exec', { dbId, sql: 'CREATE TABLE IF NOT EXISTS proof (value TEXT NOT NULL)' });
    if (shouldInsert) await sqlite('exec', { dbId, sql: "INSERT INTO proof (value) VALUES ('stored on this browser')" });
    const rows = await sqlite('exec', { dbId, sql: 'SELECT value FROM proof', rowMode: 'object', resultRows: [] });
    await sqlite('close', { dbId });
    return { vfs: opened.result.vfs, persistent: opened.result.persistent, rows: rows.result.resultRows };
  }, insert);
  const first = await run(page, true);
  await page.reload();
  const second = await run(page, false);
  const otherContext = await browser.newContext();
  const otherPage = await otherContext.newPage();
  await otherPage.goto(`http://127.0.0.1:${port}${pathBase}/`);
  const otherPerson = await run(otherPage, false);
  if (first.rows.length !== 1 || second.rows.length !== 1
      || second.rows[0].value !== 'stored on this browser' || otherPerson.rows.length !== 0)
    throw new Error(`Persistence or profile isolation failed: ${JSON.stringify({ first, second, otherPerson })}`);
  const alice = '11111111-1111-4111-8111-111111111111';
  const bob = '22222222-2222-4222-8222-222222222222';
  const exerciseWorkspace = async (targetPage, owner, conversationId, insert) => targetPage.evaluate(async args => {
    const { openWorkspace } = await import('/concierge/storage/browser-workspace.mjs');
    const store = await openWorkspace(args.owner, new Uint8Array(32).fill(args.owner[0] === '1' ? 7 : 8));
    try {
      const thread = args.insert ? await store.createConversation('A private plan') : null;
      if (thread) await store.appendEvent(thread.id, 'user', 'A private question');
      if (args.insert) {
        await store.createProject('A private business', 'Business');
        await store.createNote('A private note', 'Private meeting details');
      }
      const conversations = await store.listConversations();
      const events = await store.readEvents(args.conversationId ?? thread?.id ?? 'none');
      return { conversations, events, projects: await store.listProjects(),
        notes: await store.listNotes(), createdId: thread?.id };
    } finally { await store.close(); }
  }, { owner, conversationId, insert });
  const aliceFirst = await exerciseWorkspace(page, alice, null, true);
  const bobView = await exerciseWorkspace(page, bob, aliceFirst.createdId, false);
  await page.reload();
  const aliceReloaded = await exerciseWorkspace(page, alice, aliceFirst.createdId, false);
  const otherProfile = await exerciseWorkspace(otherPage, alice, aliceFirst.createdId, false);
  const rejected = await page.evaluate(async id => {
    const { openWorkspace } = await import('/concierge/storage/browser-workspace.mjs');
    const store = await openWorkspace('22222222-2222-4222-8222-222222222222',
      new Uint8Array(32).fill(8));
    try {
      await store.appendEvent(id, 'user', 'cross-account write');
      return false;
    } catch (error) {
      return error.message === 'Conversation not found in this workspace.';
    } finally { await store.close(); }
  }, aliceFirst.createdId);
  if (aliceFirst.conversations.length !== 1 || aliceFirst.events.length !== 1
      || aliceReloaded.conversations.length !== 1 || aliceReloaded.events.length !== 1
      || bobView.conversations.length !== 0 || bobView.events.length !== 0
      || bobView.projects.length !== 0 || bobView.notes.length !== 0
      || aliceReloaded.projects.length !== 1 || aliceReloaded.notes.length !== 1
      || otherProfile.projects.length !== 0 || otherProfile.notes.length !== 0
      || otherProfile.conversations.length !== 0 || otherProfile.events.length !== 0 || !rejected)
    throw new Error(`Browser workspace isolation failed: ${JSON.stringify({ aliceFirst, bobView, aliceReloaded, otherProfile })}`);
  const wrongKeyDenied = await page.evaluate(async ownerId => {
    const { openWorkspace } = await import('/concierge/storage/browser-workspace.mjs');
    const store = await openWorkspace(ownerId, new Uint8Array(32).fill(8));
    try { await store.listNotes(); return false; }
    catch (error) { return error.name === 'OperationError'; }
    finally { await store.close(); }
  }, alice);
  if (!wrongKeyDenied) throw new Error('A different phone key read local content.');
  const ciphertextOnly = await page.evaluate(async ownerId => {
    const bytes = new TextEncoder().encode(ownerId);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const name = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    const { default: factory } = await import('/concierge/vendor/sqlite/sqlite3-worker1-promiser.mjs');
    const sqlite = await factory();
    const opened = await sqlite('open', { filename: `file:concierge-${name}.sqlite3?vfs=opfs` });
    const rows = await sqlite('exec', { dbId: opened.result.dbId,
      sql: 'SELECT title, content FROM notes', rowMode: 'object', resultRows: [] });
    await sqlite('close', { dbId: opened.result.dbId });
    return rows.result.resultRows.length === 1
      && rows.result.resultRows[0].title.startsWith('v1:')
      && rows.result.resultRows[0].content.startsWith('v1:')
      && !JSON.stringify(rows.result.resultRows).includes('Private meeting details');
  }, alice);
  if (!ciphertextOnly) throw new Error('Personal content was plaintext in browser SQLite.');
  const restored = await page.evaluate(async ([fromOwner, toOwner]) => {
    const { openWorkspace } = await import('/concierge/storage/browser-workspace.mjs');
    const from = await openWorkspace(fromOwner, new Uint8Array(32).fill(7));
    const snapshot = await from.exportSnapshot();
    await from.close();
    const to = await openWorkspace(toOwner, new Uint8Array(32).fill(8));
    try {
      const counts = await to.importSnapshot(snapshot);
      const notes = await to.listNotes();
      const projects = await to.listProjects();
      return { counts, note: notes[0]?.content, project: projects[0]?.name };
    } finally { await to.close(); }
  }, [alice, bob]);
  if (restored.counts.notes !== 1 || restored.counts.projects !== 1
      || restored.note !== 'Private meeting details' || restored.project !== 'A private business')
    throw new Error(`Export/import lost work: ${JSON.stringify(restored)}`);
  if (requests.some(request => request.method !== 'GET'
      || request.path.includes('A private question') || request.path.includes('Private meeting details')))
    throw new Error(`Personal content left the browser: ${JSON.stringify(requests)}`);
  console.log(JSON.stringify({ persistent: first.persistent, profileIsolation: true,
    ownerIsolation: true, crossAccountWriteRejected: true, eventReload: true,
    notesAndProjectsIsolated: true, wrongKeyDenied, ciphertextOnly, exportImport: true,
    noContentUpload: true }));
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
