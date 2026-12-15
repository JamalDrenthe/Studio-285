import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');

test('automation lane draws and edits normalized points, survives project reload', {timeout:60000},async()=>{
 const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
 let browser;
 try{
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio']});
  const page=await browser.newPage({viewport:{width:1600,height:950}});
  page.setDefaultTimeout(9000);
  await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  await page.goto(origin);
  await page.getByRole('button',{name:'Production',exact:true}).click();
  await page.evaluate(async()=>{
    const s=(await import('/src/store/useDawStore.ts')).useDawStore.getState();
    s.createNewBlankProject('Tempo regression');
    s.setBpm(120);
  });
  const control=page.getByRole('spinbutton',{name:'BPM',exact:true});
  await control.click({button:'right'});
  await page.getByRole('menuitem',{name:'Create automation clip'}).click();
  const lane=page.getByRole('group',{name:'Tempo automation clip',exact:true});
  await lane.waitFor();
  const min=page.getByLabel('Minimum automation BPM');
  await min.fill('100');await min.press('Enter');
  const max=page.getByLabel('Maximum automation BPM');
  await max.fill('160');await max.press('Enter');
  await lane.click({button:'right',position:{x:120,y:25}});
  const p=page.getByRole('slider',{name:'Tempo point 3',exact:true});
  const before=Number(await p.getAttribute('aria-valuenow'));
  await p.press('ArrowUp');
  assert.ok(Math.abs(Number(await p.getAttribute('aria-valuenow'))-before-1)<.02);
  await page.keyboard.press('Control+s');
  await page.waitForFunction(()=>{
    const library=JSON.parse(localStorage.getItem('flstudio50.saved_projects.v1')??'{}');
    return library.projects?.find(p=>p.id===library.activeProjectId)?.snapshot.tempoMap?.length===3;
  });
  const map = await page.evaluate(()=>{
    const library=JSON.parse(localStorage.getItem('flstudio50.saved_projects.v1')??'{}');
    return library.projects.find(p=>p.id===library.activeProjectId).snapshot.tempoMap;
  });
  assert.equal(map.length,3);
  assert.ok(map[1].startTick<map[2].startTick);
  await page.reload();
  await page.getByRole('button',{name:'Production',exact:true}).click();
  await lane.waitFor();
  assert.equal(await lane.getByRole('slider').count(),3);
  assert.equal(await min.inputValue(),'100');
  assert.equal(await max.inputValue(),'160');
 }finally{await browser?.close();await server.close();}
});

test('Web Audio live tempo changes keep musical position, change synced rates and leave free WAVs fixed', {timeout:60000},async()=>{
 const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
 let browser;
 try{
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio']});
  const page=await browser.newPage({viewport:{width:1600,height:950}});
  page.setDefaultTimeout(9000);
  await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  await page.goto(origin);
  await page.getByRole('button',{name:'Production',exact:true}).click();
  await page.evaluate(async()=>{
    const {useDawStore}=await import('/src/store/useDawStore.ts');
    const {dawAudioEngine}=await import('/src/audio/DawAudioEngine.ts');
    const s=useDawStore.getState();
    s.createNewBlankProject('Tempo sources');s.setBpm(120);s.setMetronomeEnabled(true);
    useDawStore.setState({loopEnabled:false});
    const rows=useDawStore.getState().playlistTracks;
    const context=dawAudioEngine.init();
    for(let i=0;i<2;i++){
      const data=context.createBuffer(1,context.sampleRate*8,context.sampleRate);
      const channel=data.getChannelData(0);
      for(let j=0;j<channel.length;j++)channel[j]=.12*Math.sin(2*Math.PI*440*j/context.sampleRate);
      dawAudioEngine.rackDecoded.set('tempo-'+i,data);
      useDawStore.getState().addPlaylistClip({id:'tempo-'+i,name:'Synthetic '+i,trackId:rows[i].id,type:'audio',
        startBar:1,lengthBars:4,color:'#44ffee',audioAssetId:'tempo-'+i,sourceBpm:120,sourceDurationSeconds:8,
        stretchMode:i?'resample':'none'});
    }
    const start=AudioBufferSourceNode.prototype.start;
    window.rates=[];
    AudioBufferSourceNode.prototype.start=function(...args){
      if(this.buffer?.duration===8)window.rates.push({source:this,at:args[0]});
      return start.apply(this,args);
    };
  });
  const waves=()=>page.locator('[data-playlist-clip="tempo-0"]').boundingBox();
  const width=(await waves()).width;
  await page.getByRole('button',{name:'Play arrangement',exact:true}).click();
  await page.waitForFunction(()=>window.rates?.length===2&&window.rates.every(e=>e.source.context.currentTime>e.at+.065));
  const cur=await page.evaluate(async()=> {
    const {useDawStore}=await import('/src/store/useDawStore.ts');
    const s=useDawStore.getState();const bar=s.currentBar;s.setBpm(240);
    return {before:bar,after:useDawStore.getState().currentBar,playing:useDawStore.getState().isPlaying};
  });
  assert.ok(cur.playing && Math.abs(cur.after-cur.before)<.1);
  await page.waitForFunction(()=>window.rates.some(n=>Math.abs(n.source.playbackRate.value-2)<.01));
  assert.deepEqual(await page.evaluate(()=>window.rates.map(n=>Math.round(n.source.playbackRate.value)).sort()),[1,2]);
  assert.ok((await waves()).width>=width*1.9);
  await page.getByRole('button',{name:'Stop playback',exact:true}).click();
  await page.locator('[data-playlist-clip="tempo-0"]').click({button:'right'});
  const dialog=page.getByRole('dialog',{name:'Audio clip tempo'});
  await dialog.getByLabel('Audio source BPM').fill('120');
  await dialog.getByRole('button',{name:'Fit to tempo',exact:true}).click();
  assert.equal(await page.locator('[data-playlist-clip="tempo-0"] [data-stretch-mode]').getAttribute('data-stretch-mode'),'stretch');
 }finally{await browser?.close();await server.close();}
});

test('Web Audio metronome schedules the first beat accent of every 3/8 measure', {timeout:60000},async()=>{
 const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
 let browser;
 try{
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio']});
  const page=await browser.newPage({viewport:{width:1600,height:950}});
  page.setDefaultTimeout(9000);
  await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  await page.addInitScript(()=>{
    window.metronomeHits=[];
    const start=OscillatorNode.prototype.start;
    OscillatorNode.prototype.start=function(at){
      if(this.frequency.value===1550||this.frequency.value===1040)window.metronomeHits.push([this.frequency.value,at]);
      return start.call(this,at);
    };
  });
  await page.goto(origin);
  await page.getByRole('button',{name:'Production',exact:true}).click();
  await page.evaluate(async()=>{
    const s=(await import('/src/store/useDawStore.ts')).useDawStore.getState();
    s.createNewBlankProject('Metronome regression');s.setBpm(240);
    s.setTimeSignature({numerator:3,denominator:8});s.setMetronomeEnabled(true);
  });
  await page.getByRole('button',{name:'Play arrangement',exact:true}).click();
  await page.waitForFunction(()=>window.metronomeHits.length>=7);
  const hits=await page.evaluate(()=>window.metronomeHits.slice(0,7));
  assert.deepEqual(hits.map(x=>x[0]),[1550,1040,1040,1550,1040,1040,1550]);
  for(let i=1;i<hits.length;i++)assert.ok(Math.abs(hits[i][1]-hits[i-1][1]-.125)<1e-8);
  await page.getByRole('button',{name:'Stop playback',exact:true}).click();
 }finally{await browser?.close();await server.close();}
});
