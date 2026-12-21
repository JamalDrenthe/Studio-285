import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
import { preview } from 'vite';
test(
  'Node Matrix opens the selected duplicate instance in each native editor',
  { timeout: 60000 },
  async () => {
    const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
    let browser;
    try {
      browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--mute-audio'] });
      const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
      for (const vocal of [true, false]) {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        await page.route('**/*', (r) => (r.request().url().startsWith(origin) ? r.continue() : r.abort()));
        await page.goto(origin + (vocal ? '/' : '/?production'));
        page.setDefaultTimeout(6000);
        await page.getByRole('button', { name: 'Studio menu', exact: true }).waitFor();
        await page.keyboard.press('Control+k');
        const search = page.getByRole('dialog', { name: 'Studio commands' }).getByRole('searchbox');
        await search.fill('Cymatics');
        await search.press('Enter');
        const booth = page.locator('dialog.jb');
        const hit = (name) => booth.getByRole('button', { name, exact: true }).click();
        await hit('Studio Booth');
        for (const [name, label] of [
          ['JD DeClick', 'Spike level'],
          ['JD Vocoder', 'Carrier Hz'],
          ['JD Vocal Align', 'Offset ms'],
          ['JD Dither', 'Target'],
          ['JD Auto Master · RMS', 'Mix %'],
          ['JD Smart Dynamics', 'Mix %'],
          ['JD Legacy Vocal Rack ≈', 'Strength %'],
        ]) {
          await booth.getByLabel('Search FX').fill(name);
          await booth.locator('.jb-list button').first().click();
          await hit('Add ' + name);
          const knob = booth.locator('.jb-dials').getByRole('slider', { name: label, exact: true });
          const old = await knob.inputValue();
          await knob.press(label === 'Mix %' ? 'ArrowLeft' : 'ArrowRight');
          assert.notEqual(await knob.inputValue(), old);
          if (label === 'Target') assert.equal(await knob.getAttribute('aria-valuetext'), '20 bit');
          await booth.getByText('Rack parameters', { exact: true }).click();
          const control = booth
            .locator('details[open] label')
            .filter({ hasText: label })
            .locator('input[type=range]')
            .first();
          assert.equal(await control.inputValue(), await knob.inputValue());
          await booth.getByText('Rack parameters', { exact: true }).click();
          await hit('Remove');
        }
        await booth.getByLabel('Search FX').fill('Cymatics');
        await booth.locator('.jb-list button').first().click();
        await hit('Node Matrix · 63');
        await hit('Radial');
        const graph = booth.locator('.jb-map-frame');
        const selected = graph.locator('circle[aria-pressed=true]');
        assert.equal(await graph.locator('circle[role=button]').count(), 63);
        assert.equal(await selected.getAttribute('aria-label'), 'Cymatic Engine');
        await hit('Zoom in graph');
        await selected.press('ArrowRight');
        assert.notEqual(await selected.getAttribute('aria-label'), 'Cymatic Engine');
        await hit('Mesh');
        await selected.press('ArrowLeft');
        assert.equal(await selected.getAttribute('aria-label'), 'Cymatic Engine');
        await hit('Fit · 200%');
        await selected.press('Enter');
        await booth.locator('.jb-stage').waitFor();
        await hit('Node Matrix · 63');
        await booth.getByLabel('Search FX').fill('Cymatics');
        assert.match(await booth.locator('.jb-list').innerText(), /Cymatic Engine/);
        await booth.getByLabel('Search FX').fill('Compressor');
        await booth.locator('.jb-list button').first().click();
        await hit('Add JD Compressor');
        await hit('Add JD Compressor');
        await hit('Active in project');
        await hit('Flow');
        const chain = booth.locator('.jb-flow button').filter({ hasText: 'JD Compressor' });
        assert.ok((await chain.count()) >= 2);
        await chain.nth(1).click();
        const instance = booth.getByLabel('Instance', { exact: true });
        const uid = await instance.inputValue();
        assert.equal(await instance.evaluate((el) => el.selectedIndex), 1);
        const curve = booth.locator('svg[aria-label="Compressor static transfer"] polyline');
        const points = await curve.getAttribute('points');
        await booth.getByRole('slider', { name: 'Threshold dB', exact: true }).first().press('ArrowLeft');
        assert.notEqual(await curve.getAttribute('points'), points);
        await booth.locator('.jd-block summary').click();
        await hit('Create block');
        await hit('Duplicate block');
        assert.equal(await instance.locator('option').count(), 3);
        assert.equal(await instance.inputValue(), uid);
        await hit('Whole track');
        await hit('Output scope');
        await booth.locator('canvas[data-drawn="silent"]').waitFor();
        assert.match(await booth.locator('.jb-stage output').innerText(), /No signal/);
        await hit('Design');
        await booth.locator('canvas[data-drawn="compressor"]').waitFor();
        assert.equal(await instance.inputValue(), uid);
        await hit('Open in Studio');
        const editor = page.locator(
          vocal ? 'dialog.js-editor[open]' : 'details.jd-rack[open] details[data-slot-uid][open]',
        );
        await editor.waitFor();
        assert.equal(await editor.getAttribute('data-slot-uid'), uid);
        if (!vocal) {
          await page.getByRole('tab', { name: 'Playlist', exact: true }).click();
          await page.locator('.jd-block-list summary').click();
          const block = page.getByRole('button', { name: 'Edit JD Compressor block' });
          const rect = await block.boundingBox();
          const before = await block.innerText();
          await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
          await page.mouse.down();
          await page.mouse.move(rect.x + rect.width / 2 + 80, rect.y + rect.height / 2, { steps: 5 });
          await page.mouse.up();
          assert.notEqual(await block.innerText(), before);
          await page.keyboard.press('Control+z');
          assert.equal(await block.innerText(), before);
          await block.click({ button: 'right' });
          const actions = page.getByRole('dialog', { name: 'Effect block actions' });
          await actions.getByRole('button', { name: 'Copy block' }).click();
          assert.equal(await block.count(), 2);
          await page.keyboard.press('Control+z');
          assert.equal(await block.count(), 1);
        }
        await page.close();
      }
    } finally {
      await browser?.close();
      await server.close();
    }
  },
);
