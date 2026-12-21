import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
import { preview } from 'vite';
test('Freeze and bounce roundtrip', { timeout: 45000 }, async () => {
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--mute-audio'] });
    const page = await browser.newPage();
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    await page.route('**/*', (r) => (r.request().url().startsWith(origin) ? r.continue() : r.abort()));
    await page.goto(origin);
    page.setDefaultTimeout(7500);
    const bytes = Buffer.alloc(44 + 96000);
    bytes.write('RIFF');
    bytes.writeUInt32LE(bytes.length - 8, 4);
    bytes.write('WAVEfmt ', 8);
    bytes.writeUInt32LE(16, 16);
    bytes.writeUInt16LE(1, 20);
    bytes.writeUInt16LE(1, 22);
    bytes.writeUInt32LE(48000, 24);
    bytes.writeUInt32LE(96000, 28);
    bytes.writeUInt16LE(2, 32);
    bytes.writeUInt16LE(16, 34);
    bytes.write('data', 36);
    bytes.writeUInt32LE(96000, 40);
    for (let i = 0; i < 48000; i++)
      bytes.writeInt16LE(Math.round(10000 * Math.sin((i * Math.PI) / 24)), 44 + i * 2);
    await page
      .locator('.v-studio input[accept^="audio/"]')
      .first()
      .setInputFiles({ name: 'band.wav', mimeType: 'audio/wav', buffer: bytes });
    const click = (name) => page.getByRole('button', { name, exact: true }).click();
    const current = () =>
      page.evaluate(async () => {
        const get = (r) => new Promise((resolve) => (r.onsuccess = () => resolve(r.result)));
        const key = localStorage.getItem('vocal.last');
        if (!key) return [];
        const db = await get(indexedDB.open('Studio285-vocal'));
        try {
          const p = await get(db.transaction('sessions').objectStore('sessions').get(key));
          return p?.clips ?? [];
        } finally {
          db.close();
        }
      });
    async function read(count) {
      for (let i = 0; i < 80; i++) {
        const rows = await current();
        if (rows.length === count) return rows;
        await page.waitForTimeout(100);
      }
      throw Error('did not save ' + count);
    }
    const [source] = await read(1);
    async function run(label, id) {
      await click('Studio menu');
      await click('Session tools');
      await page.getByLabel('Target clip', { exact: true }).selectOption(id);
      await click(label);
      await page.getByLabel('Close session tools').waitFor({ state: 'detached' });
    }
    await run('Freeze clip', source.id);
    const [muted, frozen] = await read(2);
    assert.ok(muted.muted);
    assert.equal(frozen.frozenFrom, source.id);
    assert.equal(frozen.start, source.start);
    assert.notEqual(frozen.asset, source.asset);
    await page.reload();
    await run('Unfreeze', frozen.id);
    const [restored] = await read(1);
    assert.equal(restored.asset, source.asset);
    assert.ok(!restored.muted);
    await run('Bounce dry', source.id);
    const [, dry] = await read(2);
    assert.equal(dry.length, source.length);
    assert.notEqual(dry.asset, source.asset);
    await run('Bounce before mixer', source.id);
    const [original, , wet] = await read(3);
    assert.ok(!original.muted);
    assert.notEqual(wet.asset, dry.asset);
    assert.equal(wet.start, source.start);
  } finally {
    await browser?.close();
    server.httpServer.close();
  }
});
