import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {preview} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');

test('JD Tune X close is visible in narrow layouts, preserves settings, and still supports Escape',{timeout:45000},async()=>{
  const server=await preview({preview:{host:'127.0.0.1',port:0}});
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio']});
    const origin='http://127.0.0.1:'+server.httpServer.address().port;
    const page=await browser.newPage({viewport:{width:1366,height:800}});
    await page.route('**/*',r=>r.request().url().startsWith(origin)||r.request().url().startsWith('blob:')?r.continue():r.abort());
    await page.goto(origin);
    const open=async()=>{
      await page.getByRole('button',{name:'Studio menu',exact:true}).click();
      await page.getByRole('button',{name:'Plug-ins',exact:true}).click();
      await page.getByRole('button',{name:'JD Tune X',exact:true}).click();
      return page.getByRole('dialog',{name:'JD Tune X zangplug-in'});
    };
    for(const viewport of [{width:1366,height:800},{width:320,height:640},{width:667,height:375}]){
      await page.setViewportSize(viewport);
      const dialog=await open();
      if(viewport.width===667)await dialog.getByRole('button',{name:'Vergroten',exact:true}).click();
      const close=dialog.getByRole('button',{name:'Close',exact:true});
      const box=await close.boundingBox();
      assert.ok(box&&box.height>=44&&box.width>=44&&box.x>=0&&box.y>=0&&box.x+box.width<=viewport.width&&box.y+box.height<=viewport.height);
      const preset=dialog.getByRole('combobox',{name:'Preset',exact:true});
      const initial=await preset.inputValue();
      await close.click();
      await dialog.waitFor({state:'hidden'});
      const reopened=await open();
      assert.ok(await reopened.evaluate(el=>el.open&&el.contains(document.activeElement)), 'Tune X opens with keyboard focus');
      assert.equal(await reopened.getByRole('combobox',{name:'Preset',exact:true}).inputValue(),initial);
      await page.keyboard.press('Escape');
      await reopened.waitFor({state:'hidden'});
    }
  }finally{await browser?.close();await new Promise(r=>server.httpServer.close(r));}
});
