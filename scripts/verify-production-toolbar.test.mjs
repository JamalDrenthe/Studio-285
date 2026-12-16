import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('one compact Production toolbar keeps primary controls accessible on desktop and phones', { timeout: 80000 }, async () => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
  let browser;
  try {
    await server.listen();
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--mute-audio'] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true });
    await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
    await page.goto(origin);
    await page.getByRole('button', { name: 'Production', exact: true }).click();
    const header = page.getByRole('banner', { name: 'Production toolbar', exact: true });
    await header.waitFor();
    assert.equal(await header.locator('.daw-panel').count(), 1);
    assert.doesNotMatch(await header.innerText(), /LOCAL AUDIO|Web Audio|Project:|NEURAL LOAD|CO PILOT: ACTIVE/);
    const tabs = header.getByRole('tablist', { name: 'DAW Workspaces' });
    const playlist = tabs.getByRole('tab', { name: 'Playlist', exact: true });
    await playlist.press('ArrowRight');
    assert.equal(await tabs.getByRole('tab', { name: 'Channel Rack' }).getAttribute('aria-selected'), 'true');
    await tabs.getByRole('tab', { name: 'Channel Rack' }).press('Home');
    assert.equal(await playlist.getAttribute('aria-selected'), 'true');

    const more = header.getByRole('button', { name: 'Studio menu' });
    const account = header.getByRole('button', { name: 'Accountcentrum', exact: true });
    assert.equal(await account.count(), 0);
    await more.click();
    await account.waitFor();
    await header.getByRole('button', { name: 'AI Copilot', exact: true }).waitFor();
    await account.press('Escape');
    assert.equal(await more.getAttribute('aria-expanded'), 'false');
    assert.equal(await more.evaluate(el => document.activeElement === el), true);

    for (const width of [1440, 900, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      for (const name of ['Vocal Studio','Play arrangement','Stop playback','Open vocal recorder','Metronome','Studio menu','AI Stem','Spatial 3D','Quantize','Neural Synth','Morph','Time Warp']) {
        const rect = await header.getByRole('button', { name, exact: true }).boundingBox();
        assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= width + 1, name + ' at ' + width);
      }
      await more.click();
      const accountBounds = await account.boundingBox();
      assert.ok(accountBounds && accountBounds.x >= 0 && accountBounds.x + accountBounds.width <= width + 1);
      await account.press('Escape');
      const bpm = await header.getByRole('spinbutton', { name: 'BPM', exact: true }).boundingBox();
      assert.ok(bpm && bpm.x >= 0 && bpm.x + bpm.width <= width);
      assert.equal(await header.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const bpm = header.getByRole('spinbutton', { name: 'BPM', exact: true });
    const previous = Number(await bpm.getAttribute('aria-valuenow'));
    await header.getByRole('button', { name: 'Increase BPM', exact: true }).tap();
    assert.equal(Number(await bpm.getAttribute('aria-valuenow')), previous + 1);
    await header.getByRole('button', { name: 'Tempo options', exact: true }).tap();
    await page.getByRole('menuitem', { name: 'Create automation clip' }).tap();
    await page.getByRole('group', { name: 'Tempo automation clip', exact: true }).waitFor();
    const groups = await header.locator('.production-transport').evaluate(el =>
      Array.from(el.children).map(child => ({x: child.getBoundingClientRect().x, y: child.getBoundingClientRect().y})));
    assert.ok(groups[0].x < groups[1].x && groups[1].x < groups[2].x);
    assert.equal(groups[0].y, groups[2].y);
    await more.tap();
    await header.getByRole('button', { name: 'Open private audio', exact: true }).tap();
    const recordingDialog = page.getByRole('dialog', { name: 'Private audio', exact: true });
    await recordingDialog.getByRole('button', { name: 'Close', exact: true }).tap();
    await header.getByRole('button', { name: 'Vocal Studio', exact: true }).tap();
    await page.getByRole('button', { name: 'Production', exact: true }).waitFor();
  } finally { await browser?.close(); await server.close(); }
});
