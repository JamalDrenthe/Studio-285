import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('Vocal toolbar fits mobile, preserves menu actions and toggles the Mixer and keeps Master accessible', { timeout: 60000 }, async () => {
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    for (const width of [1440,390,320]) {
      const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: width < 500, hasTouch: width < 500 });
      await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
      await page.goto(origin);
      const button = name => page.getByRole('button', { name, exact: true });
      const transport = page.getByRole('group',{name:'Vocal transport'});
      const bpm = transport.getByRole('spinbutton',{name:'BPM'});
      await button('Record').waitFor();
      for (const control of [button('Production'), button('Studio menu'), button('Record'), button('Master'), bpm]) {
        const rect = await control.boundingBox();
        assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= width + 1, JSON.stringify({ width, rect }));
      }
      const before = +await bpm.inputValue();
      await button('Increase BPM').click();
      assert.equal(+await bpm.inputValue(),before+1);
      await page.keyboard.press('Control+z');
      assert.equal(+await bpm.inputValue(),before);
      await page.keyboard.press('Control+y');
      assert.equal(+await bpm.inputValue(),before+1);
      await button('Decrease BPM').click();
      assert.equal(+await bpm.inputValue(),before);
      await button('Studio menu').press('Space');
      await button('Accountcentrum').waitFor();
      const count = button('Count-in');
      const old = await count.getAttribute('aria-pressed');
      await count.click();
      assert.notEqual(await count.getAttribute('aria-pressed'),old);
      await page.getByLabel('Input device').waitFor();
      await button('Export WAV').waitFor();
      await button('Instellingen').click();
      await button('Mic check').waitFor();
      await button('Monitor').waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await button('Studio menu').getAttribute('aria-expanded'),'false');
      const mixer = button('Mixer');
      const faders = page.locator('#v-mixer-panel .v-strips');
      const leadVolume = page.getByRole('slider',{name:'Lead Vocal volume'});
      assert.equal(await mixer.getAttribute('aria-expanded'),'true');
      await faders.waitFor();
      const laneHeight = (await page.locator('.v-lanes').boundingBox()).height;
      await leadVolume.focus();
      await leadVolume.press('ArrowLeft');
      const level = await leadVolume.inputValue();
      await mixer.press('Space');
      assert.equal(await mixer.getAttribute('aria-expanded'),'false');
      await faders.waitFor({state:'hidden'});
      assert.ok((await page.locator('.v-lanes').boundingBox()).height > laneHeight);
      await button('Master').click();
      await page.getByText('Master · Glue & peak limiter',{exact:true}).waitFor();
      assert.equal(await mixer.getAttribute('aria-expanded'),'false');
      await mixer.click();
      assert.equal(await mixer.getAttribute('aria-expanded'),'true');
      await faders.waitFor();
      assert.equal(await leadVolume.inputValue(),level);
      await page.close();
    }
  } finally { await browser?.close(); await new Promise(resolve=>server.httpServer.close(resolve)); }
});
