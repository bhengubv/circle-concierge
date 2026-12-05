import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { chromium } = require(path.join(root, 'tests/browser/node_modules/playwright-core'));
const web = path.join(root, 'Concierge.Web/wwwroot');
const client = path.join(root, 'Concierge.Web/wwwroot');
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'" };
let signedIn = true;
let owner = '11111111-1111-4111-8111-111111111111';
const posts = [];
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost').pathname;
  if (req.method === 'POST') posts.push(url);
  if (url === '/concierge/auth/session') {
    res.writeHead(200, { ...headers, 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ signedIn, ownerId: owner })); return;
  }
  if (url === '/concierge/auth/signout') {
    signedIn = false; res.writeHead(204, headers); res.end(); return;
  }
  if (url === '/concierge/sign-in') {
    res.writeHead(200, { ...headers, 'Content-Type': 'text/html' });
    res.end('<!doctype html><title>Sign in to Concierge</title>'); return;
  }
  let file = url === '/concierge/' ? path.join(web, 'browser-workspace.html') : null;
  if (url.includes('/_content/Concierge.Shared.Components/'))
    file = path.join(root, 'Concierge.Shared.Components/wwwroot/lib/circlemetro/tokens.css');
  if (url.startsWith('/concierge/storage/') || url.startsWith('/concierge/vendor/'))
    file = path.join(client, url.slice('/concierge/'.length));
  else if (!file && url.startsWith('/concierge/'))
    file = path.join(web, url.slice('/concierge/'.length));
  if (!file || !file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, headers); res.end(); return;
  }
  const mime = file.endsWith('.wasm') ? 'application/wasm' : file.endsWith('.css') ? 'text/css'
    : file.endsWith('.mjs') || file.endsWith('.js') ? 'text/javascript' : 'text/html';
  res.writeHead(200, { ...headers, 'Content-Type': mime }); fs.createReadStream(file).pipe(res);
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({ headless: true,
    ...(process.env.CONCIERGE_CHROME_PATH ? { executablePath: process.env.CONCIERGE_CHROME_PATH } : {}) });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.on('console', message => console.log('browser:', message.type(), message.text()));
  page.on('pageerror', error => console.log('pageerror:', error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/concierge/sign-in`);
  await page.evaluate(key => sessionStorage.setItem(
    'concierge-web-key:11111111-1111-4111-8111-111111111111', key),
  Buffer.alloc(32, 7).toString('base64'));
  await page.goto(`http://127.0.0.1:${server.address().port}/concierge/`);
  await page.getByRole('heading', { name: 'What shall we make?' }).waitFor({ timeout: 8000 });
  if (await page.evaluate(() => sessionStorage.getItem(
    'concierge-web-key:11111111-1111-4111-8111-111111111111')) !== null)
    throw new Error('The phone key remained in browser session storage after opening.');
  if (!(await page.evaluate(() => crossOriginIsolated))) throw new Error('SQLite worker is not isolated.');
  await page.locator('.nav button[data-view="notes"]').click();
  await page.getByPlaceholder('Title').fill('Meeting');
  await page.getByPlaceholder('What would you like to remember?').fill('Private meeting notes');
  await page.getByRole('button', { name: 'Save note' }).click();
  await page.getByText('Private meeting notes').waitFor();
  await page.locator('.nav button[data-view="studio"]').click();
  await page.getByPlaceholder('Project name').fill('Family calendar');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByText('Family calendar').waitFor();
  await page.reload();
  await page.waitForURL('**/concierge/sign-in');
  // Reload requires another phone handoff; inject that handoff in this
  // browser-storage test, while the QR test covers the actual unwrap flow.
  await page.evaluate(key => sessionStorage.setItem(
    'concierge-web-key:11111111-1111-4111-8111-111111111111', key),
  Buffer.alloc(32, 7).toString('base64'));
  await page.goto(`http://127.0.0.1:${server.address().port}/concierge/`);
  await page.getByRole('heading', { name: 'What shall we make?' }).waitFor();
  if (await page.evaluate(() => sessionStorage.getItem(
    'concierge-web-key:11111111-1111-4111-8111-111111111111')) !== null)
    throw new Error('The reapproval key remained in session storage.');
  const newTab = await page.context().newPage();
  await newTab.goto(`http://127.0.0.1:${server.address().port}/concierge/`);
  await newTab.waitForURL('**/concierge/sign-in');
  await newTab.close();
  if (process.env.CONCIERGE_SHELL_SCREENSHOT)
    await page.screenshot({ path: process.env.CONCIERGE_SHELL_SCREENSHOT, fullPage: true });
  if (process.env.CONCIERGE_SHELL_LIGHT_SCREENSHOT) {
    await page.getByRole('button', { name: 'Switch appearance' }).click();
    await page.screenshot({ path: process.env.CONCIERGE_SHELL_LIGHT_SCREENSHOT, fullPage: true });
  }
  await page.locator('.nav button[data-view="library"]').click();
  await page.getByText('1 notes').waitFor();
  await page.getByText('1 projects').waitFor();
  await page.evaluate(() => Object.defineProperty(window, 'showSaveFilePicker',
    { value: undefined, configurable: true }));
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export your work' }).click();
  const download = await downloadPromise;
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  const backup = Buffer.concat(chunks);
  const exported = JSON.parse(backup.toString('utf8'));
  if (exported.notes?.[0]?.content !== 'Private meeting notes')
    throw new Error('Export did not contain the saved note.');
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import your work' }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: 'Concierge-backup.json', mimeType: 'application/json', buffer: backup });
  await page.getByText('2 notes').waitFor();
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
    throw new Error('Mobile layout overflows horizontally.');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('.nav button[data-view="home"]').click();
  await page.getByRole('heading', { name: 'What shall we make?' }).waitFor();
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
      || await page.locator('.cards .card').count() !== 4)
    throw new Error('Desktop Home did not fit the viewport or show four cards.');
  owner = '22222222-2222-4222-8222-222222222222';
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForURL('**/concierge/sign-in');
  owner = '11111111-1111-4111-8111-111111111111';
  await page.evaluate(key => sessionStorage.setItem(
    'concierge-web-key:11111111-1111-4111-8111-111111111111', key),
  Buffer.alloc(32, 7).toString('base64'));
  await page.goto(`http://127.0.0.1:${server.address().port}/concierge/`);
  await page.getByRole('heading', { name: 'What shall we make?' }).waitFor();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL('**/concierge/sign-in');
  signedIn = true;
  owner = '22222222-2222-4222-8222-222222222222';
  await page.goto(`http://127.0.0.1:${server.address().port}/concierge/`);
  await page.getByRole('heading', { name: 'Use a different browser profile.' }).waitFor();
  if (await page.getByText('Private meeting notes').count())
    throw new Error('Another account saw the previous account’s note.');
  owner = '11111111-1111-4111-8111-111111111111';
  await page.goto(`http://127.0.0.1:${server.address().port}/concierge/sign-in`);
  await page.evaluate(key => sessionStorage.setItem(
    'concierge-web-key:11111111-1111-4111-8111-111111111111', key),
  Buffer.alloc(32, 7).toString('base64'));
  await page.goto(`http://127.0.0.1:${server.address().port}/concierge/`);
  await page.getByRole('heading', { name: 'What shall we make?' }).waitFor();
  signedIn = false;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForURL('**/concierge/sign-in');
  if (await page.evaluate(() => sessionStorage.getItem(
    'concierge-web-key:11111111-1111-4111-8111-111111111111')) !== null)
    throw new Error('Revoked phone session left the browser key available.');
  if (posts.some(url => url !== '/concierge/auth/signout'))
    throw new Error(`Personal content left the browser: ${JSON.stringify(posts)}`);
  console.log(JSON.stringify({ notes: true, projects: true, persisted: true,
    mobileLayout: true, desktopLayout: true, signedOut: true, newTabNeedsPhoneKey: true, accountSwitchBlocked: true,
    activeAccountSwitchBlocked: true, phoneRevocationObserved: true, exportImport: true, contentStayedLocal: true }));
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
