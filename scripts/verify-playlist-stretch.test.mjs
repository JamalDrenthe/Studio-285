import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');

test('Playlist edge gesture, shortcut, undo, redo, mode and reset', {timeout:60000},async()=>{
 const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
 let browser;
 try {
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio']});
  const page=await browser.newPage({viewport:{width:1600,height:900}});
  await page.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
  await page.goto(origin);
  await page.getByRole('button',{name:'Production',exact:true}).click();
  await page.evaluate(async()=>{
    const store=(await import('/src/store/useDawStore.ts')).useDawStore;
    const s=store.getState(), trackId=s.playlistTracks[0].id;
    store.setState({playlistClips:[{id:'stretch-test',trackId,type:'audio',name:'Synthetic.wav',startBar:2,lengthBars:2,color:'#5dc',sourceBpm:s.bpm,sourceDurationSeconds:480/s.bpm,stretchMode:'none'}]});
  });
  const button=page.getByRole('button',{name:'Stretch audio',exact:true});
  await button.click();
  const clip=page.locator('[data-playlist-clip="stretch-test"]');
  const edge=clip.getByTitle('Drag to stretch · Alt+right click to reset');
  const box=await edge.boundingBox(); assert.ok(box);
  const x=box.x+box.width/2,y=box.y+box.height/2;
  const snapshot=()=>page.evaluate(async()=>{
    const s=(await import('/src/store/useDawStore.ts')).useDawStore.getState();
    const c=s.playlistClips.find(c=>c.id==='stretch-test');
    return [c.lengthBars,c.stretchMode,s.tempoUndoCount];
  });
  const before=await snapshot();
  await page.mouse.move(x,y); await page.mouse.down();await page.mouse.move(x+72,y,{steps:6});
  const live=await snapshot(); assert.ok(live[0]>before[0]);assert.equal(live[1],'stretch');assert.equal(live[2],before[2]);
  await page.mouse.up();
  assert.equal((await snapshot())[2],before[2]+1);
  const edit=action=>page.evaluate(async action=>{(await import('/src/store/useDawStore.ts')).useDawStore.getState()[action]();},action);
  await edit('undoTempo');assert.deepEqual((await snapshot()).slice(0,2),before.slice(0,2));
  await edit('redoTempo');assert.deepEqual((await snapshot()).slice(0,2),live.slice(0,2));
  await edge.click({button:'right',modifiers:['Alt']});
  assert.equal((await snapshot())[1],'none');
  await clip.focus();
  await page.keyboard.press('Shift+M'); assert.equal(await button.getAttribute('aria-pressed'),'false');
  await page.keyboard.press('Shift+S'); assert.equal(await button.getAttribute('aria-pressed'),'false');
  assert.equal(await page.getByRole('button',{name:'Slide clip content'}).getAttribute('aria-pressed'),'true');
  await clip.getByRole('button',{name:'Tempo options for Synthetic.wav'}).click();
  await page.getByLabel('Audio source BPM').fill('140');
  await page.getByRole('button',{name:'Fit to tempo',exact:true}).click();
  assert.equal((await snapshot())[1],'stretch');
 } finally {await browser?.close();await server.close();}
});
