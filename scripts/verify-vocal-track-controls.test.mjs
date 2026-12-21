import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('Vocal track headers operate the mixer, arm the correct take, and route input without recording', { timeout: 60000 }, async () => {
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH,
      args: ['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--mute-audio'],
    });
    const page = await browser.newPage({ viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true });
    await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
    await page.addInitScript(() => {
      const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      // Simulate the OS suspending audio while permission is being granted.
      const resume = AudioContext.prototype.resume;
      AudioContext.prototype.resume = function () {
        window.captureContext = this;
        return resume.call(this);
      };
      window.micStreams = [];
      window.micRoutes = 0;
      navigator.mediaDevices.getUserMedia = async options => {
        const stream = await open(options);
        await window.captureContext.suspend();
        window.micStreams.push(stream);
        return stream;
      };
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (target, ...args) {
        if (this instanceof MediaStreamAudioSourceNode && target instanceof GainNode) window.micRoutes++;
        return connect.call(this, target, ...args);
      };
    });
    await page.goto(origin);
    await page.locator('footer').getByText('Ready', {exact:true}).waitFor();
    const button = name => page.getByRole('button',{name,exact:true});
    const slider = name => page.getByRole('slider',{name,exact:true});
    const arm = name => button('Record enable ' + name);
    const monitor = button('Input monitoring Double');
    const captureCount = () => page.evaluate(() => window.micStreams.length);
    for (const width of [390,320,1440]) {
      await page.setViewportSize({width,height:844});
      const header = page.getByRole('group',{name:'Double track controls'});
      const bounds = await header.boundingBox();
      const fader = await slider('Track volume: Double').boundingBox();
      const lane = await page.locator('.v-track').nth(1).locator('.v-lane').boundingBox();
      assert.ok(bounds && fader && lane && fader.width >= 24 && bounds.x + bounds.width < width);
      assert.ok(Math.abs(bounds.x + bounds.width - lane.x) < 2);

      // Sample all edges in one frame during the mobile to desktop breakpoint change.
      const {name,positions}=await header.evaluate(el=>{
        const box=node=>node.getBoundingClientRect().toJSON();
        return {name:box(el.querySelector('.v-track-select b')),positions:Array.from(el.querySelectorAll('.v-track-switches button'),box)};
      });
      const switches = header.locator('.v-track-switches button');
      assert.deepEqual(await switches.allTextContents(), ['M','S','I','R']);
      assert.ok(name && positions.every((box,i) => box && box.y >= name.y + name.height && (!i || box.x >= positions[i-1].x + positions[i-1].width)));
      assert.ok(Math.abs(name.x - positions[0].x) < 3);
    }
    await page.setViewportSize({width:390,height:844});
    assert.equal(await button('Mute Double').getAttribute('aria-pressed'),'false');
    assert.equal(await button('Solo Double').getAttribute('aria-pressed'),'false');
    await button('Mute Double').click();
    assert.equal(await button('Mute Double').getAttribute('aria-pressed'),'true');
    assert.equal(await button('Mute Lead Vocal').getAttribute('aria-pressed'),'false');
    await button('Mute Double').click();
    await button('Solo Double').click();
    assert.equal(await button('Solo Double').getAttribute('aria-pressed'),'true');
    await button('Solo Double').click();
    await slider('Track volume: Double').press('ArrowLeft');
    const level = await slider('Track volume: Double').inputValue();
    await button('Select Double').click();
    await button('Routing').click();
    assert.equal(await page.getByRole('slider',{name:'Double volume',exact:true}).count(),0);
    await slider('Track pan: Double').press('ArrowRight');
    assert.equal(await slider('Pan').inputValue(),'1');
    await slider('Track pan: Double').dblclick();
    assert.equal(await slider('Pan').inputValue(),'0');
    await arm('Lead Vocal').click();
    await arm('Double').tap();
    assert.equal(await arm('Double').getAttribute('aria-pressed'),'true');
    assert.equal(await arm('Lead Vocal').getAttribute('aria-pressed'),'false');
    await button('Select Lead Vocal').click();
    assert.equal(await captureCount(),0, 'Arming does not start the microphone');
    assert.equal(await monitor.getAttribute('aria-pressed'),'false');
    await monitor.tap();
    await page.locator('footer').getByText('Monitoring · Double · use headphones',{exact:true}).waitFor();
    const signal = () => page.locator('footer .v-meter span[title$=" dB"]').waitFor({timeout:6000});
    await signal();
    assert.equal(await page.evaluate(() => window.micRoutes),1);
    assert.equal(await monitor.getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('.v-clip').count(),0, 'Monitoring does not create a take');
    await monitor.click();
    assert.equal(await page.evaluate(() => window.micStreams[0].active),false);
    assert.equal(await monitor.getAttribute('aria-pressed'),'false');
    await monitor.tap();
    await page.locator('footer').getByText('Monitoring · Double · use headphones',{exact:true}).waitFor();
    await button('Record').click();
    await page.locator('footer').getByText('Recording · Double',{exact:true}).waitFor();
    await page.locator('.v-track').nth(1).locator('.v-recording').waitFor();
    assert.equal(await page.evaluate(() => window.micRoutes),3, 'Monitoring moves to the capture input');
    assert.equal(await page.evaluate(() => window.micStreams.filter(s => s.active).length),1);
    await signal();
    // Wait a short capture window beyond the scheduled recording start.
    await page.waitForFunction(() => Number.parseFloat(document.querySelector('.v-recording')?.style.width) > 8);
    await button('Stop take').click();
    await page.locator('.v-track').nth(1).locator('.v-clip').getByText('Double · 01',{exact:true}).waitFor();
    assert.equal(await page.locator('.v-track').first().locator('.v-clip').count(),0);
    assert.equal(await page.evaluate(() => window.micStreams.every(s => !s.active)),true);
    await page.reload();
    await page.locator('.v-track').nth(1).locator('.v-clip').getByText('Double · 01',{exact:true}).waitFor();
    assert.equal(await arm('Double').getAttribute('aria-pressed'),'false');
    assert.equal(await monitor.getAttribute('aria-pressed'),'false');
    assert.equal(await slider('Track volume: Double').inputValue(),level);
    await page.goto(origin+'/?production');
    await button('Studio menu').click();
    await button('Settings').click();
    await button('Mic check').click();
    await signal();
    assert.equal(await page.evaluate(() => window.micRoutes),0,'Check never monitors the input');
    await page.waitForFunction(()=>window.micStreams.length===1 && !window.micStreams[0].active);
    await page.locator('footer .v-meter').waitFor({state:'detached'});
  } finally { await browser?.close(); await new Promise(resolve => server.httpServer.close(resolve)); }
});
