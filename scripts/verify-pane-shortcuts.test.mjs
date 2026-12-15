import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('Piano Roll, rack and Mixer bind their commands to the focused pane, not form controls', {timeout:45_000},async()=>{
  const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
  let browser;
  try {
    await server.listen();
    const origin='http://127.0.0.1:'+server.httpServer.address().port;
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio']});
    const page=await browser.newPage({viewport:{width:1600,height:960}});
    await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
    await page.goto(origin+'/?production');
    await page.getByRole('tab',{name:/Piano Roll/}).click();
    await page.evaluate(async()=>{
      const {useDawStore}=await import('/src/store/useDawStore.ts');
      useDawStore.setState({selectedMidiClipId:'native',pianoRollNotes:[]});
      useDawStore.getState().togglePianoRollNote(60,0,2);
    });
    const pane=page.getByLabel('Piano Roll editor',{exact:true});
    await pane.focus();
    await page.keyboard.press('Control+a');await page.keyboard.press('Shift+ArrowUp');
    const notes=()=>page.evaluate(async()=>(await import('/src/store/useDawStore.ts')).useDawStore.getState().pianoRollNotes);
    const transposed=(await notes())[0];
    assert.equal(transposed.pitch,61);
    await page.keyboard.press('Alt+m');assert.equal((await notes())[0].muted,true);
    await page.keyboard.press('Alt+Shift+m');assert.equal((await notes())[0].muted,false);
    await page.getByLabel('Snap grid resolution').selectOption('1 step');await pane.focus();
    await page.keyboard.press('Control+u');
    assert.deepEqual((await notes()).map(n=>n.durationSteps),[1,1]);
    await page.getByRole('tab',{name:/Channel Rack/}).click();
    const rack=page.getByLabel('Channel Rack editor',{exact:true});
    const rows=()=>page.evaluate(async()=>(await import('/src/store/useDawStore.ts')).useDawStore.getState().stepRows);
    const first=(await rows())[0];
    await rack.focus();await page.keyboard.press('1');assert.equal((await rows())[0].muted,!first.muted);
    await page.keyboard.press('Control+1');assert.equal((await rows())[0].solo,true);
    await page.getByLabel('Pattern name',{exact:true}).focus();await page.keyboard.press('1');
    assert.equal((await rows())[0].muted,!first.muted);
    await rack.focus();
    await page.keyboard.press('Alt+c');
    assert.equal((await rows())[1].name,first.name+' Copy');
    await page.keyboard.press('Alt+Delete');assert.equal((await rows())[0].id,first.id);assert.notEqual((await rows())[1].name,first.name+' Copy');
    await page.getByRole('tab',{name:/Mixer/}).click();
    const mixer=page.getByLabel('Mixer editor',{exact:true});await mixer.focus();
    const channel=()=>page.evaluate(async()=>(await import('/src/store/useDawStore.ts')).useDawStore.getState().mixerChannels.find(ch=>ch.id===10));
    const before=await channel();
    await page.keyboard.press('0');assert.equal((await channel()).muted,!before.muted);
  } finally {await browser?.close();await server.close();}
});
