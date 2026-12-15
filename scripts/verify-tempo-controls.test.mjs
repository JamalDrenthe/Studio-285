import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('Studio transport supports direct BPM, drag undo, accessible automation and metronome controls', { timeout: 60000 }, async () => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
  let browser;
  try {
    await server.listen();
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--mute-audio'] });
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
    await page.goto(origin);
    await page.getByRole('button', { name: 'Production', exact: true }).click();
    const bpm = page.getByRole('spinbutton', { name: 'BPM', exact: true });
    const exact = page.getByRole('textbox', { name: 'Exact BPM', exact: true });
    await bpm.waitFor();
    await bpm.dblclick();
    await exact.fill('130.375');
    await exact.press('Enter');
    assert.equal(await bpm.getAttribute('aria-valuenow'), '130.375');
    await bpm.dblclick();
    await exact.fill('');
    await exact.press('Enter');
    assert.equal(await bpm.getAttribute('aria-valuenow'), '130.375');
    await bpm.press('Shift+ArrowUp');
    assert.equal(await bpm.getAttribute('aria-valuenow'), '140.375');
    await page.getByRole('button', { name: 'Decrease BPM', exact: true }).click();
    assert.equal(await bpm.getAttribute('aria-valuenow'), '139.375');
    await bpm.hover();
    await page.mouse.wheel(0, -60);
    await page.waitForFunction(() => document.querySelector('[aria-label="BPM"][role="spinbutton"]')?.getAttribute('aria-valuenow') === '140.375');

    const rect = await bpm.boundingBox();
    assert.ok(rect);
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down();
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2 + 20, { steps: 5 });
    await page.mouse.up();
    assert.equal(await bpm.getAttribute('aria-valuenow'), '135.375');
    await bpm.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Undo tempo change' }).click();
    assert.equal(await bpm.getAttribute('aria-valuenow'), '140.375');
    await bpm.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Redo tempo change' }).click();
    assert.equal(await bpm.getAttribute('aria-valuenow'), '135.375');

    await bpm.dblclick();
    await exact.fill('10000');
    await exact.press('Enter');
    assert.equal(await bpm.getAttribute('aria-valuenow'), '522');
    await bpm.press('Home');
    assert.equal(await bpm.getAttribute('aria-valuenow'), '10');
    const metronome = page.getByRole('button', { name: 'Metronome', exact: true });
    await metronome.press('Space');
    assert.equal(await metronome.getAttribute('aria-pressed'), 'true');
    await page.getByLabel('Beats per measure', { exact: true }).selectOption('7');
    await page.getByLabel('Beat unit', { exact: true }).selectOption('8');
    assert.equal(await page.getByLabel('Beats per measure', { exact: true }).inputValue(), '7');
    assert.equal(await page.getByLabel('Beat unit', { exact: true }).inputValue(), '8');
    await bpm.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Create automation clip' }).click();
    const state = await page.evaluate(async () => (await import('/src/store/useDawStore.ts')).useDawStore.getState().tempoAutomation);
    assert.ok(state);
    await page.setViewportSize({width:390,height:844});
    const mobileBpm=await bpm.boundingBox();
    assert.ok(mobileBpm && mobileBpm.x>=0 && mobileBpm.x+mobileBpm.width<=390);
    await page.getByRole('button',{name:'Tempo options',exact:true}).click();
    await page.getByRole('menuitem',{name:'Create automation clip'}).waitFor();
  } finally {
    await browser?.close();
    await server.close();
  }
});
