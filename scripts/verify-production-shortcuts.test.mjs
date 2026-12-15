import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'vite';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');
test('global shortcuts route without overriding text and restore work across Production panes',{timeout:60000},async()=>{
 const vite=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
 let browser;
 try{
  await vite.listen();const origin='http://127.0.0.1:'+vite.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio']});
  const page=await browser.newPage({viewport:{width:1250,height:840}});
  await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  await page.goto(origin+'/?production');
  const root=page.locator('[data-studio-production]');
  await root.waitFor();
  await page.keyboard.press('F6');assert.equal(await root.getAttribute('data-active-view'),'channelRack');
  const first=await page.evaluate(async()=>{const {useDawStore}=await import('/src/store/useDawStore.ts');return useDawStore.getState().stepRows[0].muted;});
  await page.evaluate(async()=>{const {useDawStore}=await import('/src/store/useDawStore.ts');const s=useDawStore.getState();s.toggleStepRowMute(s.stepRows[0].id);});
  await page.keyboard.press('F9');assert.equal(await root.getAttribute('data-active-view'),'mixer');
  const mute=()=>page.evaluate(async()=>{const {useDawStore}=await import('/src/store/useDawStore.ts');return useDawStore.getState().stepRows[0].muted;});
  await page.keyboard.press('Control+z');assert.equal(await mute(),first);
  await page.keyboard.press('Control+y');assert.equal(await mute(),!first);
  await page.keyboard.press('F10');await page.getByRole('heading',{name:'MIDI-instellingen'}).waitFor();
  await page.getByRole('button',{name:'Sluiten',exact:true}).click();
  await page.keyboard.press('F11');await page.getByRole('heading',{name:'Song-informatie'}).waitFor();
  await page.getByRole('button',{name:'Sluiten',exact:true}).click();
  await page.keyboard.press('F8');await page.getByRole('complementary',{name:'Panel Picker'}).waitFor();
  await root.focus();await page.keyboard.press('Enter');
  assert.equal(await root.getAttribute('data-timeline-layout'),'focus');
  await page.keyboard.press('Control+Shift+h');await page.getByRole('complementary',{name:'Panel Picker'}).waitFor();
  await page.keyboard.press('Control+Shift+s');
  const name=page.getByLabel('Arrangement Name');await name.waitFor();
  await name.fill('Untouched typing');await name.press('Control+z');
  assert.equal(await mute(),!first);
  await page.keyboard.press('Escape');
 }finally{await browser?.close();await vite.close();}
});

test('Ctrl+Alt+C prints only chosen audio to a reusable clip and Ctrl+Z restores originals',{timeout:60000},async()=>{
 const vite=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
 let browser;
 try{
  await vite.listen();const origin='http://127.0.0.1:'+vite.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio']});
  const page=await browser.newPage({viewport:{width:1250,height:840}});
  await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  await page.goto(origin+'/?production');
  const pane=page.locator('[data-studio-shortcuts="playlist"]');
  await pane.waitFor();
  await page.evaluate(async()=>{
    const {useDawStore}=await import('/src/store/useDawStore.ts');
    const {dawAudioEngine}=await import('/src/audio/DawAudioEngine.ts');
    const {encodeStereoWav}=await import('/src/audio/wavExport.ts');
    const s=useDawStore.getState(),track=s.playlistTracks.find(t=>!t.isAutomation);
    const rate=44100,frames=22050;
    const wave=Float32Array.from({length:frames},(_,i)=>.2*Math.sin(i*2*Math.PI*440/rate));
    const source=await dawAudioEngine.importPlaylistSample(new File([encodeStereoWav({length:frames,sampleRate:rate,getChannelData:()=>wave})],'tone.wav',{type:'audio/wav'}));
    const clip={type:'audio',color:'#16b9bb',audioAssetId:source.id,trackId:track.id,lengthBars:.25,stretchMode:'none',sourceDurationSeconds:.5};
    useDawStore.setState({historyEpoch:s.historyEpoch+1,bpm:120,tempoMap:undefined,tempoAutomation:undefined,lowLightSource:undefined,
      playlistTracks:[{...track,muted:false,solo:false}],playlistClips:[{...clip,id:'take-a',name:'Take A',startBar:1},{...clip,id:'take-b',name:'Take B',startBar:1.5}]});
  });
  await pane.focus();await page.keyboard.press('Control+a');await page.keyboard.press('Control+Alt+c');
  await page.getByText('Selected audio consolidated before mixer effects. Ctrl+Z restores the sources.',{exact:true}).waitFor();
  const printed=await page.evaluate(async()=>{
    const {useDawStore}=await import('/src/store/useDawStore.ts');
    const {readRackSample}=await import('/src/audio/localRackSamples.ts');
    const clips=useDawStore.getState().playlistClips;
    const wave=await readRackSample(clips[0].audioAssetId);
    return {count:clips.length,size:wave.size,length:clips[0].sourceDurationSeconds,peak:Math.max(...clips[0].waveformPeaks)};
  });
  assert.equal(printed.count,1);assert.ok(printed.size>200000);assert.equal(printed.length,1.5);assert.ok(printed.peak>.16);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await page.evaluate(async()=>{const {useDawStore}=await import('/src/store/useDawStore.ts');return useDawStore.getState().playlistClips.map(c=>c.id);}),['take-a','take-b']);
 }finally{await browser?.close();await vite.close();}
});
