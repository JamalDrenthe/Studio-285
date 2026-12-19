import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { preview } from 'vite';
const { chromium }=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('Echo and Delay show four original WebGL views, measured signal and an accessible fallback', {timeout:90000}, async()=>{
  const server=await preview({preview:{host:'127.0.0.1',port:0}});
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
    args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio']});
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];
    page.on('pageerror',err=>errors.push(String(err)));
    page.setDefaultTimeout(12000);
    await page.route('**/*',r=>r.request().url().startsWith(origin)||r.request().url().startsWith('blob:')?r.continue():r.abort());
    await page.goto(origin,{waitUntil:'domcontentloaded'});
    const button=(name)=>page.getByRole('button',{name,exact:typeof name==='string'});
    const open=async()=>{
      await button('Studio menu').click();
      await button('Plug-ins').click();
      await button(/JD Echo/).click();
      await page.locator('[data-jd3d-kind="delay"]').waitFor();
    };
    const host=page.locator('[data-jd3d-kind="delay"]');
    const select=page.getByLabel('Echo weergave',{exact:true});
    const canvas=host.locator('canvas[data-jd3d-scene="delay"]');
    const modes=[['corridor','Echo Corridor'],['waves','In Waves'],['fluid','Fluid Field'],['spin','Echo Spin']];
    const verifyModes=async(w)=>{
      const hashes=new Set();
      for(const [key,name] of modes){
        await select.selectOption(key);
        await canvas.waitFor();
        await host.scrollIntoViewIfNeeded();
        await page.evaluate(()=>new Promise(res=>requestAnimationFrame(()=>requestAnimationFrame(res))));
        assert.match((await host.getAttribute('aria-label'))||'',new RegExp(name));
        const bounds=await canvas.boundingBox();
        assert.ok(bounds && bounds.x>=-1 && bounds.x+bounds.width<=w+1, name+' fits width '+w);
        assert.equal(await page.locator('canvas[data-jd3d-scene]').count(),1);
        hashes.add(createHash('sha256').update(await canvas.screenshot()).digest('hex'));
      }
      assert.equal(hashes.size,4,'each selection renders a visually different canvas');
    };
    await open();
    await verifyModes(390);
    assert.match(await host.locator('.jd3d-signal-chip').innerText(),/Geen signaal/i);
    assert.ok(!(await host.locator('.jd3d-signal-chip').getAttribute('class')).includes('is-live'));
    await host.getByRole('button',{name:'Schakel naar toegankelijke 2D weergave'}).click();
    assert.equal(await host.getAttribute('data-jd3d-mode'),'2d');
    await page.keyboard.press('Escape');
    await canvas.waitFor({state:'detached'});
    await open();
    assert.equal(await select.inputValue(),'spin','visual preference survives closing the effect');
    await page.keyboard.press('Escape');
    await canvas.waitFor({state:'detached'});
    await page.setViewportSize({width:1366,height:900});
    const tone=Buffer.alloc(44+48000*2*3);
    tone.write('RIFF');tone.writeUInt32LE(tone.length-8,4);tone.write('WAVEfmt ',8);
    tone.writeUInt32LE(16,16);tone.writeUInt16LE(1,20);tone.writeUInt16LE(1,22);
    tone.writeUInt32LE(48000,24);tone.writeUInt32LE(96000,28);tone.writeUInt16LE(2,32);
    tone.writeUInt16LE(16,34);tone.write('data',36);tone.writeUInt32LE(tone.length-44,40);
    for(let i=0;i<144000;i++) tone.writeInt16LE(Math.round(6000*Math.sin(i*Math.PI*880/48000)),44+i*2);
    await page.locator('.v-tools input[type=file]').setInputFiles({name:'Local-Tone.wav',mimeType:'audio/wav',buffer:tone});
    await page.locator('.v-clip').first().waitFor();
    await open();
    await select.selectOption('waves');
    await button('B · Preview').click();
    await page.waitForFunction(()=>/Wet L -?\d+|Wet L −\d+/.test(document.querySelector('[data-jd3d-kind=delay] .jd3d-signal-chip')?.textContent || ''),{},{timeout:13000});
    await page.keyboard.press('Escape');
    await canvas.waitFor({state:'detached'});
    await page.goto(origin+'/?production',{waitUntil:'domcontentloaded',timeout:20000});
    await page.getByRole('tab',{name:/Mixer/}).click();
    await page.getByRole('button',{name:/^7.*Fruity Delay/i}).click();
    await verifyModes(1366);
    await page.setViewportSize({width:768,height:1024});
    await verifyModes(768);
    await page.emulateMedia({reducedMotion:'reduce'});
    await canvas.waitFor({state:'detached'});
    assert.equal(await host.getAttribute('data-jd3d-mode'),'2d');
    assert.match(await host.locator('.jd3d-signal-chip').innerText(),/Gedeelde return|BYPASS/i);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();server.httpServer.closeAllConnections();server.httpServer.close();}
});
