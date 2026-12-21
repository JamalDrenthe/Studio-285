import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('Mobile recording can cancel pending permission and recover samples when capture stops responding', {timeout: 45000}, async()=>{
  const server = await preview({preview:{host:'127.0.0.1',port:0}});
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
      args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--mute-audio']});
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    page.setDefaultTimeout(7500);
    await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
    await page.addInitScript(()=>{
      window.streams=[];
      const open=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia=async options=>{
        const stream=await open(options);
        window.streams.push(stream);
        if(!sessionStorage.getItem('delayedOnce')) {
          sessionStorage.setItem('delayedOnce','1');
          await new Promise(resolve=>{window.allow=resolve;});
        }
        return stream;
      };
      // Drop the stop request to model a stalled audio thread. No synthetic buffer or UI result.
      const post=MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage=function(data,...args) {
        if (window.stalled && data==='stop') { window.stalled=false; return; }
        return post.call(this,data,...args);
      };
    });
    const button=name=>page.getByRole('button',{name,exact:true});
    await page.goto(origin);
    await page.locator('footer').getByText('Ready',{exact:true}).waitFor();
    await button('Record').tap();
    await page.waitForFunction(()=>!!window.allow);
    assert.ok(await button('Stop').isEnabled(),'Stop stays available during permission');
    await button('Stop').tap();
    await page.locator('footer').getByText('Recording arm cancelled',{exact:true}).waitFor();
    await page.evaluate(()=>window.allow());
    await page.waitForFunction(()=>!window.streams[0].active);
    assert.equal(await page.locator('.v-clip').count(),0);
    await button('Record').tap();
    await page.locator('footer .v-meter span[title$=" dB"]').waitFor();
    await page.waitForFunction(()=>document.querySelector('.v-time').innerText.startsWith('00:01'));
    await page.evaluate(()=>{window.stalled=true;});
    const stoppedAt = await page.locator('.v-time').innerText();
    await button('Stop take').tap();
    await page.locator('footer').getByText(/Partial take recovered/).waitFor();
    await page.locator('.v-clip').first().waitFor();
    assert.ok(await page.evaluate(()=>window.streams.every(s=>!s.active)));
    await page.reload();
    await page.locator('.v-clip').first().waitFor();
    const result=await page.evaluate(async()=>{
      const read=req=>new Promise((resolve,reject)=>{
        req.onsuccess=()=>resolve(req.result);
        req.onerror=()=>reject(req.error);
      });
      const db=await read(indexedDB.open('Studio285-vocal'));
      const p=await read(db.transaction('sessions').objectStore('sessions').get(localStorage.getItem('vocal.last')));
      const wave=await read(db.transaction('audio').objectStore('audio').get(p.clips[0].asset));
      db.close();
      return {rate:wave.rate, frames:wave.channels[0].length,peak:wave.channels[0].reduce((a,b)=>Math.max(a,Math.abs(b)),0)};
    });
    console.log('Recovered microphone input',result);
    assert.equal(result.rate,48000);
    assert.ok(result.frames < (Number(stoppedAt.slice(3))+.65)*result.rate, 'Recovery must not append the timeout as silence');
    assert.ok(result.frames>24000 && result.peak>.001);
    await button('Record').tap();
    await page.waitForFunction(()=>document.querySelector('.v-time').innerText.startsWith('00:01'));
    await button('Stop take').tap();
    await page.locator('footer').getByText(/Trim/).waitFor();
    assert.doesNotMatch(await page.locator('footer').innerText(),/Partial take/);
  } finally {
    await browser?.close();
    await new Promise(resolve=>server.httpServer.close(resolve));
  }
});
