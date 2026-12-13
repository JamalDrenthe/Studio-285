// Run after npm run build. Requires playwright-core and an installed Chromium binary.
// PLAYWRIGHT_CORE may point to a compatible separately installed package.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, extname, sep } from 'node:path';
import { once } from 'node:events';
import { test } from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const root = resolve('dist');
const types = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html' };

function fixtureWav() {
  const frames = 800, rate = 8000, data = Buffer.alloc(44 + 2 * frames);
  data.write('RIFF', 0); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24); data.writeUInt32LE(rate * 2, 28); data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(2 * frames, 40);
  for (let i = 0; i < frames; i++) data.writeInt16LE(Math.round(6000 * Math.sin(i * 2 * Math.PI * 440 / rate)), 44 + 2 * i);
  return data;
}

test('private sample library keeps exact bytes and pack filters across reload, isolates profiles and clears on request', { timeout: 45000 }, async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'studio-splice-e2e-'));
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
      if (!path.startsWith(root + sep)) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream' }).end(await readFile(path));
    } catch { if (!res.headersSent) res.writeHead(404).end(); else res.end(); }
  });
  let browser;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const directory = join(tmp, 'Splice');
    const pack1 = join(directory, 'Sounds', 'Pack 2');
    const pack2 = join(directory, 'Sounds', 'Pack 10');
    await mkdir(pack1, { recursive: true }); await mkdir(pack2, { recursive: true });
    const wav = fixtureWav();
    const item = 'kick_loop_120bpm_F#_minor.wav';
    await writeFile(join(pack1, item), wav);
    for (let i = 0; i < 36; i++) await writeFile(join(pack2, 'beat_' + i + '.wav'), wav);
    await writeFile(join(pack1, 'license.txt'), 'Not audio');
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    const page = await context.newPage();
    await page.goto(origin+'/?production');
    await page.getByRole('button', { name: 'Splice library' }).click();
    await page.getByText('0 of 0 samples').waitFor();
    let network = [];
    page.on('request', request => network.push(request.method() + ' ' + request.url()));
    await page.locator('input[webkitdirectory]:enabled').waitFor();
    await page.getByLabel('Select your Splice folder').setInputFiles(directory);
    await page.getByText('37 added, 0 already saved.').waitFor();
    await page.getByText('37 of 37 samples').waitFor();
    await page.getByLabel('Pack', { exact: true }).selectOption('Pack 2');
    await page.getByText('1 of 37 samples').waitFor();
    await page.getByRole('button', { name: new RegExp(item.replace('#', '\\#')) }).click();
    const audio = page.getByLabel('Sample preview');
    await audio.waitFor();
    await page.waitForFunction(() => document.querySelector('audio[aria-label="Sample preview"]')?.readyState >= 1);
    // Compare the actual persisted blob using the browser IDB API, not an uploaded file.
    const peek = await page.evaluate(async () => {
      const db = await new Promise((ok, no) => {
        const request = indexedDB.open('studio285-private-splice');
        request.onsuccess = () => ok(request.result); request.onerror = () => no(request.error);
      });
      const tx = db.transaction(['catalog', 'audio'], 'readonly');
      const unwrap = request => new Promise((ok, no) => {
        request.onsuccess = () => ok(request.result); request.onerror = () => no(request.error);
      });
      const path = 'Splice/Sounds/Pack 2/kick_loop_120bpm_F#_minor.wav';
      const [metadata, blob] = await Promise.all([unwrap(tx.objectStore('catalog').get(path)), unwrap(tx.objectStore('audio').get(path))]);
      db.close();
      return { metadata, data: Array.from(new Uint8Array(await blob.arrayBuffer())) };
    });
    assert.equal(peek.metadata.pack, 'Pack 2');
    assert.equal(peek.metadata.bpm, 120);
    assert.equal(peek.metadata.key, 'F# minor');
    assert.equal(Object.hasOwn(peek.metadata, 'file'), false);
    assert.deepEqual(Buffer.from(peek.data), wav);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await audio.waitFor({ state: 'detached' });
    assert.deepEqual(network.filter(x => !x.startsWith('GET blob:')), []);
    await page.reload();
    await page.getByRole('button', { name: 'Splice library' }).click();
    await page.getByText('37 of 37 samples').waitFor();
    await page.locator('input[webkitdirectory]:enabled').waitFor();
    await page.getByLabel('Select your Splice folder').setInputFiles(directory);
    await page.getByText('0 added, 37 already saved.').waitFor();
    const other = await browser.newContext();
    await other.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    const isolated = await other.newPage();
    await isolated.goto(origin+'/?production');
    await isolated.getByRole('button', { name: 'Splice library' }).click();
    await isolated.getByText('0 of 0 samples').waitFor();
    await other.close();
    await page.getByRole('button', { name: new RegExp(item.replace('#', '\\#')) }).click();
    await page.getByRole('button', { name: 'Add to Channel Rack', exact: true }).click();
    await page.getByRole('button', { name: 'kick_loop_120bpm_F#_minor step 1', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Splice library' }).click();
    await page.getByRole('button', { name: 'Clear local library' }).click();
    await page.getByRole('button', { name: 'Remove local copies' }).click();
    await page.getByText('Library removed from this browser.', { exact: false }).waitFor();
    await page.reload();
    await page.getByRole('button', { name: 'Splice library' }).click();
    await page.getByText('0 of 0 samples').waitFor();
    assert.equal((await readFile(join(pack1, item))).compare(wav), 0);
  } finally {
    await browser?.close();
    server.close();
    await rm(tmp, { recursive: true, force: true });
  }
});
