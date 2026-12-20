import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
test('Cymatics WebGL2 renders, survives context loss and exports PNG', { timeout: 60000 }, async (t) => {
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    const page = await browser.newPage({ viewport: { width: 1250, height: 910 }, reducedMotion: 'reduce' });
    await page.route('**/*', (r) => (r.request().url().startsWith(origin) ? r.continue() : r.abort()));
    await page.goto(origin);
    await page.getByRole('button', { name: 'Studio menu' }).click();
    await page.getByRole('button', { name: 'Studio Booth' }).click();
    const dialog = page.locator('dialog.jb');
    await dialog.getByLabel('Input', { exact: true }).selectOption('Design preview');
    const layer = dialog.locator('.jb-stage canvas').first();
    if (!(await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2')))) {
      t.skip('WebGL2 unavailable');
      return;
    }
    const ready = async (backend) =>
      dialog.locator('canvas[data-backend="' + backend + '"]').waitFor({ timeout: 8000 });
    await ready('webgl');
    for (const name of ['2D', '3D', '4D']) {
      await dialog.getByRole('button', { name, exact: true }).click();
      await page.waitForFunction(
        (mode) => document.querySelector('.jb-stage canvas[data-drawn]')?.dataset.dimension === mode,
        name.toLowerCase(),
        { timeout: 8000 },
      );
      assert.ok(
        await layer.evaluate((c) => {
          const gl = c.getContext('webgl2'),
            pixels = new Uint8Array(c.width * c.height * 4);
          gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          return gl.getError() === gl.NO_ERROR && pixels.some((v, i) => i % 4 === 1 && v > 45);
        }),
        name + ' visible field',
      );
    }
    const toggle = async (name) => dialog.getByRole('button', { name, exact: true }).click();
    await toggle('Fold scene');
    await layer.waitFor({state:'hidden',timeout:3000});
    await toggle('Expand scene');
    await layer.waitFor();
    await toggle('Visual bypass');
    await layer.waitFor({state:'hidden',timeout:3000});
    await toggle('Visual bypass');
    await layer.waitFor();
    const download = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'PNG', exact: true }).click();
    const file = await download;
    const bytes = await (await import('node:fs/promises')).readFile(await file.path());
    assert.deepEqual([...bytes.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.ok(bytes.length > 10000);
    if (
      await layer.evaluate((c) => {
        const ext = c.getContext('webgl2').getExtension('WEBGL_lose_context');
        if (!ext) return false;
        window.recover = () => ext.restoreContext();
        ext.loseContext();
        return true;
      })
    ) {
      await ready('canvas');
      await page.evaluate(() => window.recover());
      await ready('webgl');
    } else t.diagnostic('Context loss extension absent');
  } finally {
    await browser?.close();
    await server.close();
  }
});
