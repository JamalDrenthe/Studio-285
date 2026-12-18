import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { preview } from 'vite';
const { chromium }=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('Studio menus align on phone and desktop and route actions in both directions',{timeout:45000},async()=>{
  const server=await preview({preview:{host:'127.0.0.1',port:0}});
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--mute-audio']});
    const origin='http://127.0.0.1:'+server.httpServer.address().port;
    const page=await browser.newPage({viewport:{width:375,height:760}});
    page.setDefaultTimeout(7500);
    await page.route('**/*',r=>r.request().url().startsWith(origin)||r.request().url().startsWith('blob:')?r.continue():r.abort());
    await page.addInitScript(()=>{window.menuChatRequests=0;window.addEventListener('jd-studio:open-chat',()=>window.menuChatRequests++);});
    await page.goto(origin);
    const button=name=>page.getByRole('button',{name,exact:true});
    const open=()=>button('Studio menu').click();
    const menu=()=>page.locator('#v-studio-menu:visible, #production-more-tools:visible');
    const items=()=>menu().locator(':scope > button').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('aria-label')||el.textContent.trim()));
    const settings=()=>button('Instellingen').click();
    for(const width of [375,1366]){
      await page.setViewportSize({width,height:760});
      const toggle=await button('Studio menu').boundingBox();
      const prod=await button('Production').boundingBox();
      assert.ok(toggle&&prod&&toggle.x>=prod.x+prod.width&&toggle.x+toggle.width<=width);
    }
    await open();const vocal=await items();
    await menu().getByLabel('Input device').waitFor();
    await button('Open private audio').click();
    await page.getByRole('dialog',{name:'Private audio',exact:true}).getByRole('button',{name:'Close',exact:true}).click();
    await settings();await button('Mic check').waitFor();await button('Monitor').waitFor();
    await button('Connections').click();
    await page.getByText('Suno Samples en Verbindingen',{exact:true}).waitFor();
    await button('Close modal').click();
    await open();await button('Co-Pilot chat').click();
    assert.equal(await page.evaluate(()=>window.menuChatRequests),1);
    await page.getByRole('region',{name:'Studio Co-Pilot chat'}).waitFor();
    await open();
    await settings(); // The expanded menu must remain clickable while the chat is open.
    await page.keyboard.press('Escape');
    await button('Sluit Co-Pilot chat').click();
    await button('Production').click();
    await open();assert.deepEqual(await items(),vocal);
    await menu().getByLabel('Input device').waitFor();
    const count=button('Count-in'),before=await count.getAttribute('aria-pressed');
    await count.click();assert.notEqual(await count.getAttribute('aria-pressed'),before);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+p');
    await open();assert.equal(await count.getAttribute('aria-pressed'),before);
    await settings();await button('Mic check').waitFor();await button('Monitor').waitFor();
    await button('Co-Pilot chat').click();
    assert.equal(await page.evaluate(()=>window.menuChatRequests),2);
    await page.getByRole('region',{name:'Studio Co-Pilot chat'}).waitFor();
    await button('Sluit Co-Pilot chat').click();
    await open();await button('Plug-ins').click();
    await page.getByRole('dialog',{name:'Plug-ins',exact:true}).waitFor();
    await button('Plug-ins sluiten').click();
    await button('Production').click();
    await open();await button('Session tools').click();
    await page.locator('dialog[open]').getByText('Session tools',{exact:true}).waitFor();
    await button('Close session tools').click();
    await button('Production').click();
    await open();await settings();await button('Mic check').click();
    await page.locator('footer').getByText(/Mic check.*Peak/).waitFor();
    await open();await settings();await button('End check').click();
    await page.keyboard.press('Escape');
    await button('Production').click();
    await open();await settings();await button('Monitor').click();
    await page.locator('footer').getByText(/Monitoring.*use headphones/).waitFor();
    await open();await settings();await button('Monitor on').click();
    await page.locator('footer').getByText('Monitoring off',{exact:true}).waitFor();
  }finally{await browser?.close();await new Promise(r=>server.httpServer.close(r));}
});
