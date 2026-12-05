import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createPublicKey, generateKeyPairSync, diffieHellman, createHash,
  createCipheriv, randomBytes } from 'node:crypto';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { chromium } = require(path.join(root, 'tests/browser/node_modules/playwright-core'));
const pageHtml = fs.readFileSync(path.join(root, 'Concierge.Web/wwwroot/qr-signin.html'));
const pageCss = fs.readFileSync(path.join(root, 'Concierge.Web/wwwroot/qr-signin.css'));
const pageScript = fs.readFileSync(path.join(root, 'Concierge.Web/wwwroot/qr-signin.mjs'));
const tokenCss = fs.readFileSync(path.join(root,
  'Concierge.Shared.Components/wwwroot/lib/circlemetro/tokens.css'));
let polls = 0;
let scenario = 'approve';
let browserPublicKey;
const ownerId = '11111111-1111-4111-8111-111111111111';
const requestId = 'qR3nh6Vj7o4FfKxY9b6Q_w';
function keyEnvelope() {
  const phone = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const browser = createPublicKey({ key: Buffer.from(browserPublicKey, 'base64'),
    format: 'der', type: 'spki' });
  const wrapKey = createHash('sha256').update(diffieHellman({
    privateKey: phone.privateKey, publicKey: browser })).digest();
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', wrapKey, nonce);
  cipher.setAAD(Buffer.from(`${requestId}:${ownerId}`));
  const ciphertext = Buffer.concat([cipher.update(Buffer.alloc(32, 7)), cipher.final()]);
  return { phonePublicKey: phone.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    nonce: nonce.toString('base64'), ciphertext: ciphertext.toString('base64'),
    tag: cipher.getAuthTag().toString('base64') };
}
const server = http.createServer((req, res) => {
  const route = new URL(req.url, 'http://localhost').pathname;
  if (route === '/concierge/sign-in') {
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(pageHtml);
  } else if (route === '/concierge/qr-signin.css') {
    res.writeHead(200, { 'Content-Type': 'text/css' }); res.end(pageCss);
  } else if (route === '/concierge/qr-signin.mjs') {
    res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(pageScript);
  } else if (route.endsWith('/tokens.css')) {
    res.writeHead(200, { 'Content-Type': 'text/css' }); res.end(tokenCss);
  } else if (route === '/concierge/auth/qr/start' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      browserPublicKey = JSON.parse(body).browserPublicKey;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ requestId,
        link: `https://studio.circleos.co.za/concierge/pair/${requestId}`,
        displayCode: '483921' }));
    });
  } else if (route.startsWith('/concierge/auth/qr/image/')) {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
    res.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>');
  } else if (route.startsWith('/concierge/auth/qr/status/')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    const status = scenario === 'reject' ? 'rejected' : ++polls < 2 ? 'pending' : 'approved';
    const envelope = status === 'approved' ? keyEnvelope() : null;
    if (scenario === 'tamper' && envelope) envelope.tag = Buffer.alloc(16).toString('base64');
    res.end(JSON.stringify(status === 'approved'
      ? { status, ownerId, keyEnvelope: envelope } : { status }));
  } else if (route === '/concierge/auth/signout' && req.method === 'POST') {
    res.writeHead(204); res.end();
  } else if (route === '/concierge/') {
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>Workspace</title><main>Signed in</main>');
  } else { res.writeHead(404); res.end(); }
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({
    ...(process.env.CONCIERGE_CHROME_PATH ? { executablePath: process.env.CONCIERGE_CHROME_PATH } : {}),
    headless: true,
  });
  const page = await browser.newPage({ colorScheme: 'dark' });
  await page.goto(`http://127.0.0.1:${server.address().port}/concierge/sign-in`);
  await page.getByRole('heading', { name: 'Concierge' }).waitFor();
  if (await page.locator('html').getAttribute('data-theme') !== 'dark')
    throw new Error('Dark appearance did not activate.');
  await page.locator('#qr img').waitFor();
  if (process.env.CONCIERGE_QR_SCREENSHOT)
    await page.screenshot({ path: process.env.CONCIERGE_QR_SCREENSHOT, fullPage: true });
  if (await page.locator('#code').textContent() !== '483921')
    throw new Error('The browser did not display the phone confirmation code.');
  if (!(await page.locator('#qr img').getAttribute('src'))?.startsWith('./auth/qr/image/'))
    throw new Error('QR image did not use the app path base.');
  await page.getByText('Signed in').waitFor({ timeout: 12000 });
  if (!page.url().endsWith('/concierge/')) throw new Error(`Wrong sign-in destination: ${page.url()}`);
  if (await page.evaluate(id => sessionStorage.getItem(`concierge-web-key:${id}`), ownerId)
      !== Buffer.alloc(32, 7).toString('base64'))
    throw new Error('The phone key was not unwrapped in this browser session.');
  const lightPage = await browser.newPage({ colorScheme: 'light' });
  await lightPage.goto(`http://127.0.0.1:${server.address().port}/concierge/sign-in`);
  await lightPage.locator('#qr img').waitFor();
  if (process.env.CONCIERGE_QR_LIGHT_SCREENSHOT)
    await lightPage.screenshot({ path: process.env.CONCIERGE_QR_LIGHT_SCREENSHOT, fullPage: true });
  if (await lightPage.locator('html').getAttribute('data-theme') !== 'light')
    throw new Error('Light appearance did not activate.');
  const mobilePage = await browser.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'light' });
  await mobilePage.goto(`http://127.0.0.1:${server.address().port}/concierge/sign-in`);
  await mobilePage.locator('#qr img').waitFor();
  const mobileLayout = await mobilePage.evaluate(() => ({
    contentWidth: document.documentElement.scrollWidth,
    viewportWidth: innerWidth,
    qrVisible: document.querySelector('#qr').getBoundingClientRect().width > 200,
  }));
  if (mobileLayout.contentWidth > mobileLayout.viewportWidth || !mobileLayout.qrVisible)
    throw new Error(`Mobile QR layout overflowed or hid the code: ${JSON.stringify(mobileLayout)}`);
  scenario = 'reject';
  const rejectedPage = await browser.newPage({ colorScheme: 'dark' });
  await rejectedPage.goto(`http://127.0.0.1:${server.address().port}/concierge/sign-in`);
  await rejectedPage.getByText('Sign-in declined on your phone.').waitFor({ timeout: 8000 });
  if (!(await rejectedPage.locator('#again').isVisible()) || !rejectedPage.url().endsWith('/sign-in'))
    throw new Error('Rejected approval did not remain on the sign-in page with a retry.');
  scenario = 'approve';
  await rejectedPage.locator('#again').click();
  await rejectedPage.getByText('Signed in').waitFor({ timeout: 12000 });
  scenario = 'tamper';
  const tamperedPage = await browser.newPage({ colorScheme: 'dark' });
  await tamperedPage.goto(`http://127.0.0.1:${server.address().port}/concierge/sign-in`);
  await tamperedPage.getByText('The phone could not unlock this browser. Get a new code.').waitFor({ timeout: 12000 });
  if (!tamperedPage.url().endsWith('/sign-in'))
    throw new Error('A tampered phone envelope opened a browser session.');
  console.log(JSON.stringify({ qrVisible: true, keyUnwrapped: true, approvalPolled: polls,
    lightAndDark: true, mobileLayout: true, rejectionAndRetry: true,
    tamperedKeyDenied: true, redirectedToWorkspace: true }));
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
