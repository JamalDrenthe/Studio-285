import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'vite';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');

test('common mixer is heard in actual Vocal and Production export', {timeout:180000}, async()=>{
  const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false},plugins:[{name:'mixer-test-document',configureServer(server){server.middlewares.use('/__mixer_test',(_req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>Mixer DSP test</title>');});}}]});
  let browser;
  try{
    await server.listen();
    const origin='http://127.0.0.1:'+server.httpServer.address().port;
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio','--autoplay-policy=no-user-gesture-required']});
    const context=await browser.newContext({viewport:{width:1366,height:900},reducedMotion:'reduce'});
    const setup=async()=>{const page=await context.newPage();
    await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||r.request().url().startsWith('blob:')?r.continue():r.abort());
    page.setDefaultTimeout(15000);
    page.on('pageerror',error=>console.error('Page:',error.message));
    page.on('console',message=>{if(message.text().startsWith('Fixture '))console.log(message.text());});
    await page.goto(origin+'/__mixer_test');
    return page;};
    const values={}; let result;
    for(const mode of ['dry','insert','bypass','shared','master','mute','solo','unrouted']){
      const page=await setup();
      result=await page.evaluate(async(mode)=>{
      const {session,track}=await import('/src/vocal/model.ts');
      const {initSharedMixer,mixerFields}=await import('/src/audio/sharedMixerState.ts');
      const {VocalAudio}=await import('/src/vocal/audio.ts');
      const {vocalToProduction,productionToVocal}=await import('/src/vocal/sharedArrangement.ts');
      const {device,blank}=await import('/src/suite/spec.ts');
      const {dawAudioEngine}=await import('/src/audio/DawAudioEngine.ts');
      const {useDawStore}=await import('/src/store/useDawStore.ts');
      const {save,storeAudio}=await import('/src/vocal/storage.ts');
      const {encodeStereoWav}=await import('/src/audio/wavExport.ts');
      let p=session();p.name='Shared mixer fixture';p.bpm=120;p.master.level=-6;p.suite=blank();
      p.tracks=[track('Signal A',0,'Flat'),{...track('Signal B',1,'Flat'),volume:0}];
      p.clips=p.tracks.map((t,i)=>({id:'c'+i,asset:'fixture'+i,track:t.id,name:t.name,start:0,offset:0,length:1.6,trim:0,fadeIn:0,fadeOut:0,muted:false}));
      p=initSharedMixer(p);
      const audio=new VocalAudio();
      for(let j=0;j<2;j++){
        const buf=new AudioBuffer({numberOfChannels:2,length:76800,sampleRate:48000});
        // Only deterministic test signal, not music or user media.
        for(let i=0;i<buf.length;i++){const f=j===0?3000:1000,v=.1*Math.sin(2*Math.PI*f*i/48000);buf.getChannelData(0)[i]=v;buf.getChannelData(1)[i]=v;}
        audio.assets.set('fixture'+j,buf);

      }
      const a=p.tracks[0].mixerInsert,b=p.tracks[1].mixerInsert;
      const base=structuredClone(p);
      function amp(wav,f){
        const rate=wav.getUint32(24,true),lo=Math.floor(rate*.3),hi=Math.floor(rate*1.1);let x=0,y=0;
        for(let i=lo;i<hi;i++){const n=wav.getInt16(44+i*4,true)/32768;x+=n*Math.sin(2*Math.PI*f*i/rate);y+=n*Math.cos(2*Math.PI*f*i/rate);}
        return Math.hypot(x,y)*2/(hi-lo);
      }
      const saved=useDawStore.getState();
      try{
          console.log('Fixture '+mode+' begin');
          const next=structuredClone(base);
          const fx=device('jd-filter');fx.params.frequency=125;fx.params.mix=100;
          const c=next.sharedMixer.channels.find(c=>c.id===a);
          if(['insert','bypass','shared'].includes(mode))c.jdRack=[fx];
          if(mode==='bypass')c.jdBypass=true;
          if(mode==='shared')next.tracks[1].mixerInsert=a;
          if(mode==='master')next.sharedMixer.channels[0].jdSuite={...blank(),master:[fx]};
          if(mode==='mute')c.muted=true;
          if(mode==='solo')c.solo=true;
          if(mode==='unrouted')c.routedToMaster=false;
          const snap=vocalToProduction(next);
          const round=productionToVocal(JSON.parse(JSON.stringify(snap)),next);
          if(JSON.stringify(round.sharedMixer)!==JSON.stringify(next.sharedMixer))throw Error('Mixer changed in roundtrip '+mode);
          useDawStore.setState({...snap,playlistClips:snap.playlistClips.filter(c=>c.type==='audio'),stepRows:[],stepPatterns:[],isPlaying:false,transportMode:'song'});
          for(const clip of snap.playlistClips)dawAudioEngine.decodedAssets.set(clip.audioAssetId,audio.assets.get(next.clips.find(c=>c.id===clip.id).asset));
          const vocalWav=new DataView(await (await audio.export(round)).arrayBuffer());
          console.log('Fixture '+mode+' Vocal export');
          const prodWav=new DataView(await (await dawAudioEngine.exportArrangementWav()).arrayBuffer());
          console.log('Fixture '+mode+' Production export');
          const values=[[amp(vocalWav,3000),amp(vocalWav,1000)],[amp(prodWav,3000),amp(prodWav,1000)]];

          return {id:base.id,a,b,values};
      }finally{useDawStore.setState(saved,true)}
      },mode);
      values[mode]=result.values;
      await page.close();
    }
    result.values=values;
    const page=await setup();

    console.log(JSON.stringify(result.values));
    for(let i=0;i<2;i++){
      const d=result.values.dry[i];
      assert.ok(d.every(x=>x>.002));
      assert.ok(result.values.insert[i][0]<d[0]*.15);
      assert.ok(Math.abs(result.values.insert[i][1]/d[1]-1)<.15);
      assert.ok(result.values.bypass[i].every((v,j)=>Math.abs(v/d[j]-1)<.05));
      assert.ok(result.values.shared[i].every((v,j)=>v<d[j]*.35));
      assert.ok(result.values.master[i].every((v,j)=>v<d[j]*.35));
      assert.ok(result.values.mute[i][0]<d[0]*.02);
      assert.ok(result.values.solo[i][1]<d[1]*.02);
      assert.ok(result.values.unrouted[i][0]<d[0]*.02);
    }
    await page.close();
  }catch(error){console.error(error);throw error;}finally{await browser?.close();await server.close();}
});

test('same mixer console in Vocal and Production persists routes, effects and master settings across real switches', {timeout:120000}, async()=>{
  const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
  let browser;
  try{
    await server.listen();
    const origin='http://127.0.0.1:'+server.httpServer.address().port;
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio','--autoplay-policy=no-user-gesture-required']});
    const page=await browser.newPage({viewport:{width:1366,height:900},reducedMotion:'reduce'});
    await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||r.request().url().startsWith('blob:')?r.continue():r.abort());
    page.setDefaultTimeout(15000);
    page.on('pageerror',error=>console.error('Page:',error.message));
    await page.goto(origin+'/');
    await page.getByRole('button',{name:'Mixer',exact:true}).waitFor();
    await page.getByText('Saved locally',{exact:true}).waitFor();
    const result=await page.evaluate(async()=>{
      const {session,track}=await import('/src/vocal/model.ts');
      const {initSharedMixer}=await import('/src/audio/sharedMixerState.ts');
      const {save}=await import('/src/vocal/storage.ts');
      const p=session();p.name='Shared mixer fixture';p.master.level=-6;
      p.tracks=[track('Signal A',0,'Flat'),{...track('Signal B',1,'Flat'),volume:0}];p.midiOverlays=[];
      const next=initSharedMixer(p);
      await save(next);
      return {id:next.id,a:next.tracks[0].mixerInsert,b:next.tracks[1].mixerInsert};
    });
    await page.goto(origin+'/');
    // The toolbar renders before asynchronous IndexedDB session restoration completes.
    // The project button is enabled only after the Vocal editor leaves its busy state.
    const readyFixture=page.locator('.v-studio button.v-project:not(:disabled)').filter({hasText:'Shared mixer fixture'});
    await readyFixture.waitFor();
    console.log('Fixture UI loaded and ready');
    await page.getByRole('button',{name:'Mixer',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Shared mixer',exact:true});
    await dialog.waitFor();
    console.log('Fixture UI shared mixer shown');
    assert.equal(await dialog.locator('[data-jd-strip]').count(),20);
    const route=dialog.getByText('Track & instrument routing · Shared mixer',{exact:true});
    await route.click();
    await dialog.getByRole('combobox',{name:'Mixer insert for Signal B',exact:true}).selectOption(String(result.a));
    await dialog.getByRole('slider',{name:'Master Volume dB'}).press('ArrowLeft');
    // Open the same Master rack and launch the actual shared Studio Booth.
    await dialog.getByRole('button',{name:'Select Master effects'}).click();
    await dialog.getByRole('button',{name:'Studio Booth · Master'}).click();
    const booth=page.getByRole('dialog',{name:'Visual Studio Suite'});
    await booth.waitFor();
    console.log('Fixture UI Booth shown');
    assert.equal(await booth.getByRole('combobox',{name:'Mixer insert',exact:true}).locator('option:checked').innerText(),'Master · all inserts');
    await booth.getByRole('button',{name:/^28 Filter/}).click();
    await booth.getByRole('button',{name:'Add JD Filter',exact:true}).click();
    await booth.getByRole('button',{name:'Close Studio Booth'}).click();
    const master=await dialog.getByRole('slider',{name:'Master Volume dB'}).inputValue();
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:844});
      console.log('Fixture UI viewport '+width);
      const box=await dialog.boundingBox();assert.ok(box.width<=width&&box.x>=0);
      assert.ok(await dialog.getByRole('button',{name:'Close shared mixer'}).isVisible());
    }
    await page.setViewportSize({width:1366,height:900});
    await dialog.getByRole('button',{name:'Close shared mixer'}).click();
    await page.waitForFunction(async({id,a})=>{
      const {readVocalSession}=await import('/src/vocal/storage.ts');
      const p=await readVocalSession(id);
      return p?.tracks.every(t=>t.mixerInsert===a)&&p.sharedMixer.masterVolumeDb===-6.5&&p.sharedMixer.channels[0].jdSuite?.master.some(d=>d.id==='jd-filter');
    },result);
    await page.getByRole('button',{name:'Production',exact:true}).click();
    await page.locator('[data-studio-production]').waitFor();
    await page.getByRole('tab',{name:'Mixer',exact:true}).click();
    assert.equal(await page.locator('[data-jd-strip]').count(),20);
    assert.equal(await page.getByRole('slider',{name:'Master Volume dB'}).inputValue(),master);
    assert.ok(await page.evaluate(async()=>{const {useDawStore}=await import('/src/store/useDawStore.ts');return useDawStore.getState().mixerChannels[0].jdSuite.master.some(d=>d.id==='jd-filter');}));
    await page.getByRole('slider',{name:'Master Volume dB'}).press('ArrowLeft');
    await page.getByRole('button',{name:'Vocal Studio',exact:true}).click();
    // A Mixer button is already present while Vocal restores the project. A click
    // during busy state cannot open the rack of the not-yet-loaded session.
    // Wait for this exact fixture to be ready, not merely for the toolbar to exist.
    await page.locator('.v-studio').waitFor();
    console.log('Vocal remounted',await page.locator('.v-studio button.v-project').evaluate(button=>({name:button.textContent,disabled:button.disabled})));
    await readyFixture.waitFor();
    console.log('Vocal fixture restored and ready',await readyFixture.innerText());
    await page.locator('.v-studio').getByRole('button',{name:'Mixer',exact:true}).click();
    await dialog.waitFor();
    assert.equal(await dialog.getByRole('slider',{name:'Master Volume dB'}).inputValue(),'-7');
    await dialog.getByText('Track & instrument routing · Shared mixer',{exact:true}).click();
    assert.equal(await dialog.getByRole('combobox',{name:'Mixer insert for Signal B'}).inputValue(),String(result.a));
    await dialog.getByRole('button',{name:'Close shared mixer'}).click();
  }catch(error){console.error(error);throw error;}finally{await browser?.close();await server.close();}
});

test('Vocal realtime mixer parameter edits target the actual shared bus without touching the other insert', {timeout:60000},async()=>{
  const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false},plugins:[{name:'mixer-live-test',configureServer(server){server.middlewares.use('/__mixer_test',(_req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>Mixer DSP test</title>');});}}]});
  let browser;
  try{
    await server.listen();
    const origin='http://127.0.0.1:'+server.httpServer.address().port;
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio','--autoplay-policy=no-user-gesture-required']});
    const page=await browser.newPage();
    await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||r.request().url().startsWith('blob:')?r.continue():r.abort());
    await page.goto(origin+'/__mixer_test');
    const result=await page.evaluate(async()=>{
      const {session,track}=await import('/src/vocal/model.ts');
      const {initSharedMixer}=await import('/src/audio/sharedMixerState.ts');
      const {VocalAudio}=await import('/src/vocal/audio.ts');
      const {device,blank}=await import('/src/suite/spec.ts');
      const audio=new VocalAudio();
      let p=session();p.bpm=120;p.master.level=-6;p.suite=blank();
      p.tracks=[track('Live A',0,'Flat'),{...track('Live B',1,'Flat'),volume:0}];
      p.clips=p.tracks.map((t,i)=>({id:'c'+i,asset:'a'+i,track:t.id,name:t.name,start:0,offset:0,length:4,trim:0,fadeIn:0,fadeOut:0,muted:false}));
      p=initSharedMixer(p);
      const filter=device('jd-filter');filter.params.frequency=12000;filter.params.mix=100;
      p.sharedMixer.channels.find(c=>c.id===p.tracks[0].mixerInsert).jdRack=[filter];
      for(let j=0;j<2;j++){
        const buf=new AudioBuffer({numberOfChannels:2,length:192000,sampleRate:48000});
        for(let i=0;i<buf.length;i++){const f=j===0?3000:1000,v=.08*Math.sin(2*Math.PI*f*i/48000);buf.getChannelData(0)[i]=v;buf.getChannelData(1)[i]=v;}
        audio.assets.set('a'+j,buf);
      }
      try{
        await audio.play(p,0);
        const engine=audio.visualGraph.sharedMixer.engine,ctx=audio.ctx;
        const analyser=ctx.createAnalyser();analyser.fftSize=4096;analyser.smoothingTimeConstant=0;
        const other=ctx.createAnalyser();other.fftSize=4096;other.smoothingTimeConstant=0;
        const mute=ctx.createGain();mute.gain.value=0;
        engine.masterEdge.connect(analyser).connect(mute).connect(ctx.destination);
        engine.channels.get(p.tracks[1].mixerInsert).analyser.connect(other).connect(mute);
        const wait=async(seconds)=>{
          const until=ctx.currentTime+seconds,deadline=performance.now()+8000;
          while(ctx.currentTime<until){if(performance.now()>deadline)throw Error('Audio clock stalled');await new Promise(r=>setTimeout(r,20));}
        };
        function measure(){
          const values=new Float32Array(analyser.frequencyBinCount);
          const peak=(node,f)=>{node.getFloatFrequencyData(values);const bin=Math.round(f*node.fftSize/ctx.sampleRate);return Math.max(...values.slice(bin-2,bin+3));};
          // A at the master, B on its independent post-fader insert.
          return [peak(analyser,3000),peak(other,1000)];
        }
        await wait(.9);
        const before=measure();
        const next=structuredClone(p);next.sharedMixer.channels.find(c=>c.id===p.tracks[0].mixerInsert).jdRack[0].params.frequency=125;
        audio.sync(next);engine.updateSuiteControl(filter.uid,'frequency',125);
        await wait(.4);
        return {before,after:measure()};
      }finally{await audio.stop();await audio.ctx?.close();}
    });
    console.log(JSON.stringify(result));
    assert.ok(result.before.every(Number.isFinite));
    assert.ok(result.after[0]<result.before[0]-12,JSON.stringify(result));
    assert.ok(Math.abs(result.after[1]-result.before[1])<3,JSON.stringify(result));
  }catch(error){console.error(error);throw error;}finally{await browser?.close();await server.close();}
});
