import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'vite';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');

test('focused Playlist supports grouped duplicate, cut/paste, track move and leaves other panes alone',{timeout:45000}, async()=>{
 const vite=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
 let browser;
 try {
   await vite.listen();
   const origin='http://127.0.0.1:'+vite.httpServer.address().port;
   browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--disable-gpu']});
   const page=await browser.newPage({viewport:{width:1440,height:900}});
   await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
   await page.goto(origin+'/?production');
   const pane=page.locator('[data-studio-shortcuts="playlist"]');
   await pane.waitFor();
   await page.evaluate(async()=>{
    const s=(await import('/src/store/useDawStore.ts')).useDawStore;
    const tracks=s.getState().playlistTracks;
    const c={trackId:tracks[0].id,type:'pattern',name:'Test clip',startBar:2,lengthBars:2,color:'#5dc'};
    s.setState({playlistClips:[{...c,id:'playlist-key-test'}],currentBar:12});
   });
   const clips=()=>page.evaluate(async()=>(await import('/src/store/useDawStore.ts')).useDawStore.getState().playlistClips.map(c=>[c.startBar,c.trackId]));
   const initial=(await clips())[0];
   await pane.focus();
   await page.keyboard.press('Control+a');await page.keyboard.press('Control+b');
   assert.deepEqual((await clips()).map(c=>c[0]),[2,4]);
   await page.keyboard.press('Shift+ArrowDown');
   assert.notEqual((await clips())[1][1],initial[1]);
   await page.keyboard.press('Control+x');assert.equal((await clips()).length,1);
   await page.keyboard.press('Control+v');assert.equal((await clips())[1][0],12);
   await page.evaluate(()=>{const input=document.createElement('input');document.body.append(input);input.focus();});
   await page.keyboard.press('Control+b');assert.equal((await clips()).length,2);
 } finally {await browser?.close();await vite.close();}
});
