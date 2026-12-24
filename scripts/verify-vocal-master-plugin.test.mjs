import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

function stereoWav() {
  const rate = 48000, frames = 2 * rate, data = Buffer.alloc(44 + 4 * frames);
  data.write('RIFF'); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(2, 22);
  data.writeUInt32LE(rate, 24); data.writeUInt32LE(rate * 4, 28);
  data.writeUInt16LE(4, 32); data.writeUInt16LE(16, 34); data.write('data', 36);
  data.writeUInt32LE(frames * 4, 40);
  for (let i=0; i<frames; i++) {
    data.writeInt16LE(Math.round(22500 * Math.sin(i * 0.06)), 44 + i*4);
    data.writeInt16LE(Math.round(4200 * Math.sin(i * 0.09)), 46 + i*4);
  }
  return data;
}
const stereoPeaks = b => {
  assert.equal(b.readUInt16LE(22),2);
  const peaks = [0,0];
  for(let i=44;i+3<b.length;i+=4)for (let c=0;c<2;c++)peaks[c]=Math.max(peaks[c],Math.abs(b.readInt16LE(i+2*c)));
  return peaks;
};

test('Master plugin shows actual separated output peaks and applies its limiter to exported WAV', {timeout: 60000}, async()=>{
  const server=await preview({preview:{host:'127.0.0.1',port:0}});
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio']});
    const p=await browser.newPage({acceptDownloads:true});
    await p.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
    await p.goto(origin);
    await p.locator('footer').getByText('Ready',{exact:true}).waitFor();
    const button=name=>p.getByRole('button',{name,exact:true});
    await button('Select Instrumental').click();
    await p.locator('.v-tools input[type=file]').setInputFiles({name:'Stereo test.wav',mimeType:'audio/wav',buffer:stereoWav()});
    await p.getByText('Stereo test.wav',{exact:true}).waitFor();
    await button('Track FX').click();
    await button('Master').click();
    await p.locator('.v-play').click();
    await p.waitForFunction(()=>document.querySelector('[aria-label="Left output peak"]').value > -30);
    const [left,right]=await p.locator('.v-master-meter meter').evaluateAll(nodes=>nodes.map(el=>el.value));
    assert.ok(left>right+5,{left,right});
    await p.locator('.v-play').click();
    const mixdown=async()=>{
      await button('Studio menu').click();
      const [dl]=await Promise.all([p.waitForEvent('download'),button('Export WAV').click()]);
      return readFile(await dl.path());
    };
    const original=await mixdown();
    await button('Hide Master controls').click();
    assert.deepEqual(await mixdown(),original,'Opening and closing the plugin does not change rendering');
    await button('Master').click();
    const limit=p.getByRole('slider',{name:'Ceiling dBFS',exact:true});
    await limit.press('Home');
    assert.equal(await limit.inputValue(),'-20');
    const [peak]=stereoPeaks(await mixdown()),[old]=stereoPeaks(original);
    assert.ok(peak > 400 && peak <= 3300 && old > peak*1.3, {peak,old});
    await p.reload();
    await p.getByText('Stereo test.wav',{exact:true}).waitFor();
    await button('Master').click();
    assert.equal(await limit.inputValue(),'-20');
  } finally { await browser?.close(); await new Promise(resolve=>server.httpServer.close(resolve)); }
});
