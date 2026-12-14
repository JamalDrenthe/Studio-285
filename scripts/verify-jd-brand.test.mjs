import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('JD mark, sharing assets and Channel Rack keyboard action', { timeout: 60000 }, async () => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
  let browser;
  try {
    await server.listen();
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(10000);
    await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
    await page.goto(origin);
    const mark = page.getByRole('img', { name: 'Jamal Drenthe' });
    const dark = mark.locator('.jd-brand-mark-on-dark');
    const light = mark.locator('.jd-brand-mark-on-light');
    await dark.waitFor({ state: 'visible' });
    await dark.evaluate(image => image.decode());
    assert.equal(await dark.evaluate(image => image.naturalWidth), 256);
    assert.equal(await dark.evaluate(image => image.getBoundingClientRect().height), 24);
    assert.equal(await light.isVisible(), false);
    await page.evaluate(() => { document.documentElement.dataset.brandSurface = 'light'; });
    await light.waitFor({ state: 'visible' });
    await light.evaluate(image => image.decode());
    assert.equal(await light.evaluate(image => image.naturalHeight), 162);
    assert.equal(await light.evaluate(image => image.getBoundingClientRect().height), 24);
    assert.equal(await dark.isVisible(), false);
    await page.evaluate(() => { delete document.documentElement.dataset.brandSurface; });

    const manifest = await (await page.request.get(origin + '/site.webmanifest')).json();
    assert.equal(manifest.name, 'JD Studio 285');
    for (const [asset, width, height] of [
      ...manifest.icons.map(icon => [icon.src, ...icon.sizes.split('x').map(Number)]),
      ['/og-image.png', 1200, 630],
      ['/apple-touch-icon.png', 180, 180],
      ['/social-avatar.png', 1000, 1000],
    ]) {
      const pair = await page.evaluate(async src => {
        const image = new Image();
        image.src = src;
        await image.decode();
        return [image.naturalWidth, image.naturalHeight];
      }, asset);
      assert.deepEqual(pair, [width, height], asset);
    }
    const icon = await (await page.request.get(origin + '/favicon.ico')).body();
    assert.equal(icon.readUInt16LE(4), 3);
    const sizes = [6, 22, 38].map(i => icon[i]).sort((a, b) => a - b);
    assert.deepEqual(sizes, [16, 32, 48]);

    await page.setViewportSize({ width: 1500, height: 900 });
    await page.getByRole('button', { name: 'Production', exact: true }).click();
    await dark.waitFor({ state: 'visible' });
    assert.ok(await page.evaluate(async () =>
      (await import('/src/store/useDawStore.ts')).useDawStore.getState().createNewBlankProject('Brand smoke test').ok,
    ));
    await page.getByRole('tab', { name: /Channel Rack/ }).click();
    await page.getByLabel(/step 1$/).first().click();
    await page.getByLabel('Pattern name').fill('Brand smoke test');
    const send = page.getByRole('button', { name: 'Send to Playlist' });
    const duration = await send.evaluate(node => Number.parseFloat(getComputedStyle(node).transitionDuration));
    assert.ok(duration < 0.001);
    await send.press('Enter');
    await page.locator('[data-playlist-clip]').filter({ hasText: 'Brand smoke test' }).waitFor();
    await page.getByRole('button', { name: 'AI Generative Stems', exact: true }).waitFor();
  } finally {
    await browser?.close();
    await server.close();
  }
});
