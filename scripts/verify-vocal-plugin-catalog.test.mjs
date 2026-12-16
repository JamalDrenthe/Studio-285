import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('Studio menu plugin catalog chooses actual master and track processors', { timeout: 60000 }, async () => {
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    for (const width of [320,390,1440]) {
      const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: width < 500, hasTouch: width < 500 });
      await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
      await page.goto(origin);
      await page.locator('footer').getByText('Ready',{exact:true}).waitFor();
      const button = name => page.getByRole('button',{name,exact:true});
      const picker = page.getByRole('dialog',{name:'Plug-ins'});
      const mixer = page.getByRole('region',{name:'Mixer rack',exact:true});
      const launch = async () => {
        await button('Studio menu').click();
        await button('Plug-ins').click();
        await picker.waitFor();
      };
      await launch();
      assert.equal(await picker.locator('.v-plugin-choice').count(),3);
      assert.equal(await button('Studio menu').getAttribute('aria-expanded'),'false');
      const bounds = await picker.boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width + 1);
      await page.keyboard.press('Escape');
      await picker.waitFor({state:'hidden'});
      await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Studio menu');

      await button('Select Double').click();
      const mixerDeEss=mixer.getByRole('slider',{name:'De-ess dB',exact:true});
      const before=await mixerDeEss.inputValue();
      await launch();
      await picker.getByRole('button',{name:'De-esser',exact:true}).click();
      const deesser=page.getByRole('region',{name:'De-esser',exact:true});
      await deesser.getByText('Effect op Double',{exact:true}).waitFor();
      await page.waitForFunction(()=>document.activeElement?.id==='v-track-plugin-title');
      const control=deesser.getByRole('slider',{name:'De-ess dB',exact:true});
      assert.equal(await control.inputValue(),before,'Opening does not change processing');
      await control.press('ArrowRight');
      assert.notEqual(await control.inputValue(),before);
      assert.equal(await control.inputValue(),await mixerDeEss.inputValue());
      await button('Spoorplugin sluiten').click();
      await deesser.waitFor({state:'hidden'});
      assert.equal(await button('Studio menu').evaluate(el=>document.activeElement===el),true);

      await launch();
      await picker.getByRole('button',{name:'Room & Delay',exact:true}).click();
      const room=page.getByRole('region',{name:'Room & Delay',exact:true});
      const roomSend=room.getByRole('slider',{name:'Room %',exact:true});
      const echo=room.getByRole('slider',{name:'Delay %',exact:true});
      await room.waitFor();
      await roomSend.press('Home');
      const beforeDelay = Number(await echo.inputValue());
      await echo.press('ArrowRight');
      await page.waitForFunction(before => Number(document.querySelector('#v-track-plugin input[aria-label="Delay %"]')?.value) === before + 1, beforeDelay);
      const changedDelay = await echo.inputValue();
      assert.equal(await mixer.getByRole('slider',{name:'Room %',exact:true}).inputValue(),'0');
      assert.equal(await mixer.getByRole('slider',{name:'Delay %',exact:true}).inputValue(),changedDelay);
      const fx = room.getByRole('button',{name:'FX sends',exact:true});
      const former = await fx.getAttribute('aria-pressed');
      await fx.click();
      assert.notEqual(await fx.getAttribute('aria-pressed'),former);
      assert.equal(await mixer.getByRole('button',{name:'FX sends',exact:true}).getAttribute('aria-pressed'),await fx.getAttribute('aria-pressed'));
      await launch();
      await picker.getByRole('button',{name:'Glue & Limiter',exact:true}).click();
      const master=page.getByRole('region',{name:'Master · Glue & Limiter',exact:true});
      await master.getByRole('slider',{name:'Ceiling dBFS',exact:true}).waitFor();
      await room.waitFor({state:'hidden'});
      await button('Hide Master controls').click();
      await master.waitFor({state:'hidden'});
      await page.reload();
      await page.locator('footer').getByText('Ready',{exact:true}).waitFor();
      await button('Select Double').click();
      assert.equal(await mixer.getByRole('slider',{name:'Delay %',exact:true}).inputValue(),changedDelay);
      await page.close();
    }
  } finally { await browser?.close(); await new Promise(resolve=>server.httpServer.close(resolve)); }
});
