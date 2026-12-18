import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

function tone() {
  const size=48000, b=Buffer.alloc(44+size*2);
  b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);
  b.writeUInt32LE(48000,24);b.writeUInt32LE(96000,28);b.writeUInt16LE(2,32);
  b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(size*2,40);
  for(let i=0;i<size;i++) b.writeInt16LE(Math.round(18000*Math.sin(i*.89)+9400*Math.sin(i*.073)),44+2*i);
  return b;
}
const pcmPeak=(b,begin,end)=>{
  let peak=0;
  for(let i=44+begin*4;i+1<Math.min(44+end*4,b.length);i+=2)peak=Math.max(peak,Math.abs(b.readInt16LE(i)));
  return peak;
};

const pcmDifference=(a,b)=>{
  assert.deepEqual(a.subarray(0,44),b.subarray(0,44));
  assert.equal(a.length,b.length);
  let peak=0,sum=0;
  for(let i=44;i+1<a.length;i+=2){
    const delta=Math.abs(a.readInt16LE(i)-b.readInt16LE(i));
    peak=Math.max(peak,delta);sum+=delta*delta;
  }
  return {peak,rms:Math.sqrt(sum/((a.length-44)/2))};
};

test('Three plugins coexist on one Vocal Studio track and retain separate state and audio processing', { timeout: 90000 }, async () => {
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,args:['--mute-audio'] });
    for (const width of [320,390,1440]) {
      const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: width < 500, hasTouch: width < 500,acceptDownloads:true });
      await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
      await page.goto(origin);
      await page.locator('footer').getByText('Ready',{exact:true}).waitFor();
      const button = name => page.getByRole('button',{name,exact:true});
      const picker = page.getByRole('dialog',{name:'Plug-ins'});
      const mixer = page.getByRole('region',{name:'Mixer rack',exact:true});
      const rack = page.getByRole('region',{name:'Spoorplugins',exact:true});
      const effect = name => rack.getByRole('region',{name,exact:true});
      const launch = async () => {
        await button('Studio menu').click();
        await button('Plug-ins').click();
        await picker.waitFor();
      };
      const add = name => picker.getByRole('button',{name,exact:true}).click();
      await button('Select Lead Vocal').click();
      await launch();
      assert.equal(await picker.locator('.v-plugin-choice').count(),8);
      for (const name of ['Tune to Beat','Edit Pitch','JD Real-TimeFX']) {
        assert.equal(await picker.getByRole('button',{name,exact:true}).isDisabled(),true);
        assert.equal(await page.locator('.v-tools').getByRole('button',{name,exact:true}).count(),0);
      }
      const bounds = await picker.boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width + 1);
      await page.keyboard.press('Escape');
      await picker.waitFor({state:'hidden'});
      await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Studio menu');

      const before=await mixer.getByRole('slider',{name:'De-ess dB',exact:true}).inputValue();
      await launch();
      await add('De-esser');
      const control=effect('De-esser').getByRole('slider',{name:'De-ess dB',exact:true});
      await control.waitFor();
      await page.waitForFunction(()=>document.activeElement?.id==='v-track-plugin-vocal-de-esser');
      assert.equal(await control.inputValue(),before);
      await control.press('ArrowRight');
      const ds=await control.inputValue();
      assert.notEqual(ds,before);
      assert.equal(ds,await mixer.getByRole('slider',{name:'De-ess dB',exact:true}).inputValue());
      await button('Plug-ins toevoegen').click();
      await add('Room & Delay');
      await page.waitForFunction(()=>document.activeElement?.id==='v-track-plugin-room-and-delay');
      const echo=effect('Room & Delay').getByRole('slider',{name:'Delay %',exact:true});
      await echo.press('ArrowRight');
      const delay=await echo.inputValue();
      assert.equal(await mixer.getByRole('slider',{name:'Delay %',exact:true}).inputValue(),delay);
      assert.equal(await control.inputValue(),ds);
      await launch();
      await add('Glue & Limiter');
      await page.waitForFunction(()=>document.activeElement?.id==='v-track-plugin-glue-limiter');
      const limit=effect('Glue & Limiter').getByRole('slider',{name:'Spoorlimiet dBFS',exact:true});
      await limit.press('Home');
      await page.waitForFunction(()=>document.querySelector('input[aria-label="Spoorlimiet dBFS"]')?.value==='-20');
      const slots=rack.locator('.v-track-plugin-slot');
      assert.equal(await slots.count(),3);
      for (const name of ['De-esser','Room & Delay','Glue & Limiter']) {
        assert.equal(await effect(name).getByRole('button',{name:name+' ingeschakeld'}).getAttribute('aria-pressed'),'true');
      }
      await launch();
      await add('De-esser');
      assert.equal(await slots.count(),3,'No duplicate processors are created');
      await button('Master').click();
      const master=page.getByRole('region',{name:'Master · Glue & Limiter',exact:true});
      assert.equal(await master.getByRole('slider',{name:'Ceiling dBFS',exact:true}).inputValue(),'-1');
      await button('Hide Master controls').click();
      await button('Select Double').click();
      await rack.waitFor({state:'hidden'});
      await button('Select Lead Vocal').click();
      await rack.waitFor();

      if(width===1440){
        await page.locator('.v-tools input[type=file]').setInputFiles({name:'Chain test.wav',mimeType:'audio/wav',buffer:tone()});
        await page.getByText('Chain test.wav',{exact:true}).waitFor();
        for (const name of ['Tune to Beat','Edit Pitch','JD Real-TimeFX']) {
          await launch();
          await add(name);
          await picker.waitFor({state:'hidden'});
          const close = button(name === 'JD Real-TimeFX' ? 'Close FX' : 'Close pitch');
          await close.waitFor();
          assert.equal(await page.locator('dialog[open]').count(),1);
          await close.click();
          await close.waitFor({state:'hidden'});
        }
        const render=async()=>{
          await button('Studio menu').click();
          const [dl]=await Promise.all([page.waitForEvent('download'),button('Export WAV').click()]);
          return readFile(await dl.path());
        };
        const all=await render();
        assert.ok(pcmPeak(all,50000,77000)>0,'Reverb and delay still work with the limiter active');
        const glue=effect('Glue & Limiter').getByRole('button',{name:'Glue & Limiter ingeschakeld'});
        await glue.click();
        const withoutGlue=await render();
        assert.ok(pcmPeak(withoutGlue,4800,40000)>1.25*pcmPeak(all,4800,40000),'Track limiter reduces peaks independently');
        await glue.click();
        const deess=effect('De-esser').getByRole('button',{name:'De-esser ingeschakeld'});
        await deess.click();
        assert.ok(pcmDifference(await render(),all).rms>3,'De-esser has an independent audio effect');
        await deess.click();
        const ambience=effect('Room & Delay').getByRole('button',{name:'Room & Delay ingeschakeld'});
        await ambience.click();
        assert.equal(pcmPeak(await render(),53000,77000),0,'Ambience bypass does not bypass the limiter');
        await ambience.click();
        await button('Spoorplugins verbergen').click();
        // Web Audio convolution can vary by one PCM rounding unit between offline renders.
        const difference=pcmDifference(await render(),all);
        assert.ok(difference.peak<=2 && difference.rms<0.25, JSON.stringify(difference));
      }
      await page.reload();
      await page.locator('footer').getByText('Ready',{exact:true}).waitFor();
      await rack.waitFor();
      assert.equal(await slots.count(),3);
      assert.equal(await limit.inputValue(),'-20');
      assert.equal(await echo.inputValue(),delay);
      assert.equal(await control.inputValue(),ds);
      await page.close();
    }
  } finally { await browser?.close(); await new Promise(resolve=>server.httpServer.close(resolve)); }
});
