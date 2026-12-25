import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
test('Channel Rack → pattern → Playlist → chord → vocal backing track', { timeout: 60000 }, async () => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
  let browser;
  try {
    await server.listen();
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--mute-audio'] });
    const page = await browser.newPage({ viewport: { width: 1600, height: 960 } });
    page.setDefaultTimeout(7500);
    await page.route('**/*', (r) =>
      r.request().url().startsWith(origin) || r.request().url().startsWith('blob:')
        ? r.continue()
        : r.abort(),
    );
    await page.goto(origin);
    const btn = (name) => page.getByRole('button', { name, exact: true });
    const tab = (name) => page.getByRole('tab', { name });
    await btn('Production').click();
    assert.ok(
      await page.evaluate(
        async () =>
          (await import('/src/store/useDawStore.ts')).useDawStore.getState().createNewBlankProject('Backing')
            .ok,
      ),
    );
    await tab(/Channel Rack/).click();
    await page
      .getByLabel(/step 1$/)
      .first()
      .click();
    await page.getByLabel('Swing percentage').press('End');
    await page.getByLabel('Pattern name').fill('Pulse');
    await btn('Save pattern').click();
    const mode = btn('Toggle Pattern or Song mode');
    if ((await mode.innerText()).trim().toUpperCase() === 'SONG') await mode.click();
    for (const name of ['PAT', 'SONG']) {
      if (name === 'SONG') {
        await tab(/Playlist/).click();
        await btn('Place pattern Pulse at playhead').click();
        await mode.click();
      }
      assert.equal((await mode.innerText()).trim().toUpperCase(), name);
      await btn('Play arrangement').click();
      await page.evaluate(async () => {
        const store = (await import('/src/store/useDawStore.ts')).useDawStore;
        if (store.getState().currentStep >= 1) return;
        await new Promise((resolve) => {
          const off = store.subscribe((s) => {
            if (s.currentStep >= 1) {
              off();
              resolve();
            }
          });
        });
      });
      await btn('Stop playback').click();
    }
    await tab(/Piano Roll/).click();
    await page
      .getByRole('button', { name: /Insert chord/ })
      .first()
      .press('Enter');
    const result = await page.evaluate(async () => {
      const s = (await import('/src/store/useDawStore.ts')).useDawStore.getState();
      return {
        notes: s.pianoRollNotes.length,
        pattern: s.playlistClips[0].patternId === s.stepPatterns[0].id,
        hit: s.stepPatterns[0].rows[0].steps[0],
        swing: s.swing,
      };
    });
    assert.ok(result.notes >= 3 && result.pattern && result.hit && result.swing === 100);
    await btn('Vocal Studio').click();
    await btn('Midnight Session').click();
    await btn('Import Production playlist mix').click();
    const instrumental=page.locator('.v-track').nth(4);
    await instrumental.getByText('Production mix.wav',{exact:true}).waitFor();
    assert.match(await instrumental.innerText(),/Instrumental/);
    await instrumental.locator('.v-clip canvas').waitFor();
  } finally {
    await browser?.close();
    await server.close();
  }
});
