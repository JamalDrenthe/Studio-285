import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'vite';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');

test('Studio Booth keeps the selected insert, Master is separate, and the real playback and WAV graphs process the assigned signals', {timeout:120000}, async()=>{
  const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
  let browser;
  try{
    await server.listen();
    const origin='http://127.0.0.1:'+server.httpServer.address().port;
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio','--autoplay-policy=no-user-gesture-required']});
    const page=await browser.newPage({viewport:{width:1366,height:900},reducedMotion:'reduce'});
    await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||r.request().url().startsWith('blob:')?r.continue():r.abort());
    page.setDefaultTimeout(10000);
    page.on('pageerror',error=>console.error('Page:',error.message));
    await page.goto(origin+'/?production');
    await page.getByRole('button',{name:'Studio menu'}).waitFor();
    const ids=await page.evaluate(async()=>{
      const {session,track}=await import('/src/vocal/model.ts');
      const {vocalToProduction}=await import('/src/vocal/sharedArrangement.ts');
      const {device,blank}=await import('/src/suite/spec.ts');
      const {useDawStore}=await import('/src/store/useDawStore.ts');
      const {dawAudioEngine}=await import('/src/audio/DawAudioEngine.ts');
      const p=session();
      const a=track('Routing source A',0,'Flat'),b=track('Routing source B',1,'Flat');
      p.tracks=[a,b];p.bpm=120;p.master.level=-6;p.suite=blank();
      p.clips=[a,b].map((t,i)=>({id:'route-clip-'+i,asset:'routing-fixture-'+i,track:t.id,name:t.name,start:0,offset:0,length:1.6,fadeIn:0,fadeOut:0,trim:0,muted:false}));
      const snap=vocalToProduction(p);
      const real=snap.playlistClips.filter(c=>c.audioAssetId?.includes('routing-fixture-'));
      for(let j=0;j<2;j++){
        const buf=new AudioBuffer({numberOfChannels:2,length:76800,sampleRate:48000});
        for(let i=0;i<buf.length;i++){const f=j===0?3000:1000, v=.1*Math.sin(2*Math.PI*f*i/48000);buf.getChannelData(0)[i]=v;buf.getChannelData(1)[i]=v;}
        const clip=real.find(c=>c.audioAssetId.endsWith(String(j)));
        dawAudioEngine.decodedAssets.set(clip.audioAssetId,buf);
      }
      const ta=snap.playlistTracks.find(t=>t.name===a.name),tb=snap.playlistTracks.find(t=>t.name===b.name);
      const fx=device('jd-filter');fx.params.frequency=125;fx.params.mix=100;
      const channels=snap.mixerChannels.map(c=>({...c,jdRack:c.id===tb.mixerInsert?[fx]:[],jdBypass:false}));
      // Use synthetic tracks only; nothing is sent to any external service.
      useDawStore.setState({...snap,mixerChannels:channels,playlistTracks:[ta,tb],playlistClips:real,pianoRollNotes:[],stepRows:[],stepPatterns:[],legacyRackInSong:false,transportMode:'song',timeSignature:{numerator:4,denominator:4},activeView:'mixer',selectedMixerChannelId:ta.mixerInsert,isPlaying:false});
      window.routingFixture={p,snap,ta,tb,fx,useDawStore,dawAudioEngine,device,blank,base:structuredClone(channels)};
      return {a:ta.mixerInsert,b:tb.mixerInsert,other:fx.uid};
    });
    assert.notEqual(ids.a,ids.b);
    await page.getByRole('button',{name:'Select Master effects'}).waitFor();
    await page.getByRole('button',{name:'Studio menu'}).click();
    await page.getByRole('button',{name:'Studio Booth',exact:true}).click();
    const booth=page.getByRole('dialog',{name:'Visual Studio Suite'});
    await booth.waitFor();
    await booth.getByRole('combobox',{name:'Mixer insert',exact:true}).waitFor();
    assert.match(await booth.getByRole('combobox',{name:'Mixer insert',exact:true}).locator('option:checked').innerText(),new RegExp('^Insert '+ids.a+' ·'));
    await booth.getByRole('button',{name:/^28 Filter/}).click();
    await booth.getByRole('button',{name:'Add JD Filter',exact:true}).click();
    const result=await page.evaluate(({a,b,other})=>{
      const s=window.routingFixture.useDawStore.getState(),one=s.mixerChannels.find(c=>c.id===a),two=s.mixerChannels.find(c=>c.id===b);
      return {first:one.jdRack.map(d=>d.uid),second:two.jdRack.map(d=>d.uid),other};
    },ids);
    assert.equal(result.first.length,1);assert.deepEqual(result.second,[ids.other]);assert.notEqual(result.first[0],ids.other);
    await booth.getByRole('button',{name:/^49 Cymatic Engine/}).click();
    await booth.getByText('Analysis or design only. Does not process track audio.',{exact:true}).waitFor();
    assert.equal(await booth.getByRole('button',{name:/^Add JD/}).count(),0);
    await booth.getByRole('button',{name:'Close Studio Booth'}).click();
    await page.getByRole('button',{name:'Select Master effects'}).click();
    await page.getByRole('complementary',{name:'Master mixer inspector'}).waitFor();
    await page.getByRole('button',{name:'Studio Booth · Master'}).click();
    await booth.getByRole('combobox',{name:'Mixer insert',exact:true}).waitFor();
    assert.equal(await booth.getByRole('combobox',{name:'Mixer insert',exact:true}).locator('option:checked').innerText(),'Master · all inserts');
    await booth.getByRole('button',{name:/^28 Filter/}).click();
    await booth.getByRole('button',{name:'Add JD Filter',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.routingFixture.useDawStore.getState().mixerChannels.find(c=>c.jdSuite).jdSuite.master.length),1);
    assert.equal(await page.evaluate(a=>window.routingFixture.useDawStore.getState().mixerChannels.find(c=>c.id===a).jdRack.length,ids.a),1);
    await booth.getByRole('button',{name:'Open in Studio'}).click();
    assert.equal(await page.evaluate(()=>window.routingFixture.useDawStore.getState().selectedMixerChannelId),0);
    await page.getByRole('complementary',{name:'Master mixer inspector'}).waitFor();

    // Explicitly share B with A through the real playlist routing selector; do not copy any FX.
    await page.evaluate(()=>{
      const {useDawStore,ta,tb}=window.routingFixture;
      useDawStore.setState({playlistTracks:[ta,{...tb,vocalTrackId:undefined}],activeView:'playlist'});
    });
    await page.getByRole('button',{name:'Track actions Routing source B'}).click();
    const mixerChoice=page.getByRole('combobox',{name:'Mixer insert for Routing source B'});
    assert.equal(await mixerChoice.inputValue(),String(ids.b));
    await mixerChoice.selectOption(String(ids.a));
    assert.deepEqual(await page.evaluate(()=>window.routingFixture.useDawStore.getState().playlistTracks.map(t=>t.mixerInsert)),[ids.a,ids.a]);
    assert.equal(await page.evaluate(b=>window.routingFixture.useDawStore.getState().mixerChannels.find(c=>c.id===b).jdRack[0].uid,ids.b),ids.other);
    // Step row route is independently selectable and selects the corresponding FX rack.
    const otherInsert=ids.b===3?4:3;
    await page.evaluate(async({a,otherInsert})=>{
      const {useDawStore}=window.routingFixture;
      const {INITIAL_STEP_ROWS}=await import('/src/data/demoProject.ts');
      const row={...INITIAL_STEP_ROWS[0],name:'Routing test pad',mixerInsert:a};
      useDawStore.setState({stepRows:[row],stepPatterns:[{id:'route-pattern',name:'Saved routing pattern',rows:[{...row},{...INITIAL_STEP_ROWS[1],mixerInsert:otherInsert}]}],selectedStepRowId:row.id,stepFilterCategory:'all',activeView:'channelRack'});
    },{a:ids.a,otherInsert});
    await page.getByRole('combobox',{name:'Mixer insert for Routing test pad'}).selectOption(String(ids.b));
    assert.deepEqual(await page.evaluate(()=>{const s=window.routingFixture.useDawStore.getState();return [s.stepRows[0].mixerInsert,s.stepPatterns[0].rows[0].mixerInsert,s.stepPatterns[0].rows[1].mixerInsert,s.selectedMixerChannelId];}),[ids.b,ids.b,otherInsert,ids.b]);

    const dsp=await page.evaluate(async()=>{
      const {dawAudioEngine:e,useDawStore:store,ta,tb,device,blank,base}=window.routingFixture;
      const filter=()=>{const d=device('jd-filter');d.params.frequency=125;d.params.mix=100;return d;};
      function set(mode){
        const fx=filter();if(mode==='bypass')fx.enabled=false;
        const rows=base.map((c,i)=>({...c,jdRack:(mode==='insert'||mode==='bypass'||mode==='shared')&&c.id===ta.mixerInsert?[fx]:[],
          jdSuite:i===0?{...blank(),master:mode==='master'?[fx]:[]}:undefined,jdBypass:false}));
        store.setState({mixerChannels:rows,playlistTracks:[ta,mode==='shared'?{...tb,mixerInsert:ta.mixerInsert}:tb],stepRows:[],stepPatterns:[],isPlaying:false,currentBar:1});
      }
      function amplitude(wav,frequency){
        const rate=wav.getUint32(24,true),lo=Math.floor(rate*.3),hi=Math.floor(rate*1.1);
        let x=0,y=0;
        for(let i=lo;i<hi;i++){const n=wav.getInt16(44+i*4,true)/32768;x+=n*Math.sin(2*Math.PI*frequency*i/rate);y+=n*Math.cos(2*Math.PI*frequency*i/rate);}
        return Math.hypot(x,y)*2/(hi-lo);
      }
      const out={};
      for(const mode of ['dry','insert','bypass','master','shared']){
        set(mode);
        const wav=new DataView(await (await e.exportArrangementWav()).arrayBuffer());
        out[mode]=[amplitude(wav,3000),amplitude(wav,1000)];
      }
      // A stopped audition must use the same installed rack as transport.
      // Measure the actual master output of two sources sent through the public host API.
      const waitAudio=async(ctx,seconds)=>{
        const deadline=performance.now()+8000,target=ctx.currentTime+seconds;
        while(ctx.currentTime<target){
          if(performance.now()>deadline)throw Error(`Audio clock stalled: ${ctx.state}, ${ctx.currentTime} < ${target}`);
          await new Promise(r=>setTimeout(r,20));
        }
      };
      const connectProbe=(ctx)=>{
        const analyser=ctx.createAnalyser();analyser.fftSize=4096;analyser.smoothingTimeConstant=0;
        // Pull the diagnostic branch in headless Chromium without adding any audible output.
        const mute=ctx.createGain();mute.gain.value=0;
        e.masterEdge.connect(analyser).connect(mute).connect(ctx.destination);
        return analyser;
      };
      const probe=async(mode,transport)=>{
        e.panic();set(mode);
        // Await a running realtime AudioContext before scheduling a source.
        // OfflineAudioContext output is checked separately above.
        const ctx=e.init();await ctx.resume();
        const probe=connectProbe(ctx);
        if(transport){
          e.start();
          for(let i=0;i<200&&!e.transport.running;i++)await new Promise(r=>setTimeout(r,10));
          if(!e.transport.running)throw Error('Transport not started: '+store.getState().samplePlaybackWarning);
        }else{
          const a=await e.getChannelHost(ta.mixerInsert),b=await e.getChannelHost(tb.mixerInsert);
          for(const [f,dest] of [[3000,a.dest],[1000,b.dest]]){
            const o=ctx.createOscillator(),g=ctx.createGain();o.frequency.value=f;g.gain.value=.1;
            o.connect(g).connect(dest);o.start();o.stop(ctx.currentTime+1.5);
          }
        }
        await waitAudio(ctx,.35);
        const values=new Float32Array(probe.frequencyBinCount);probe.getFloatFrequencyData(values);
        const peak=f=>{const bin=Math.round(f*probe.fftSize/ctx.sampleRate);return Math.max(...values.slice(bin-2,bin+3));};
        const measured=[peak(3000),peak(1000)];
        e.panic();return measured;
      };
      for(const transport of [false,true]){
        const key=transport?'transport':'audition';
        out[key]={dry:await probe('dry',transport),insert:await probe('insert',transport)};
      }
      return out;
    });
    console.log(JSON.stringify(dsp));
    const {dry,insert,bypass,master,shared}=dsp;
    assert.ok(dry.every(x=>x>.002));
    assert.ok(insert[0]<dry[0]*.15,JSON.stringify(dsp));
    assert.ok(Math.abs(insert[1]/dry[1]-1)<.12,JSON.stringify(dsp));
    assert.ok(bypass.every((x,i)=>Math.abs(x/dry[i]-1)<.03),JSON.stringify(dsp));
    assert.ok(master.every((x,i)=>x<dry[i]*.3),JSON.stringify(dsp));
    assert.ok(shared.every((x,i)=>x<dry[i]*.3),JSON.stringify(dsp));
    for(const result of [dsp.transport,dsp.audition]){
      assert.ok(result.dry.every(Number.isFinite),JSON.stringify(result));
      assert.ok(result.insert[0]<result.dry[0]-12,JSON.stringify(result));
      assert.ok(Math.abs(result.insert[1]-result.dry[1])<3,JSON.stringify(result));
    }

    await page.evaluate(async()=>{
      const {dawAudioEngine:e,useDawStore:store,ta,tb,device,blank,base}=window.routingFixture;
      const d=device('jd-filter');d.params.frequency=12000;d.params.mix=100;
      store.setState({selectedMixerChannelId:ta.mixerInsert,activeView:'mixer',mixerChannels:base.map((c,i)=>({...c,jdRack:c.id===ta.mixerInsert?[d]:[],jdSuite:i===0?blank():undefined,jdBypass:false})),playlistTracks:[ta,tb],loopEnabled:true,loopStartBar:1,loopEndBar:2,currentBar:1});
      await e.init().resume();e.start();window.fixtureLive={d,probe:null};
    });
    await page.waitForFunction(()=>window.routingFixture.dawAudioEngine.transport.running && !!window.routingFixture.dawAudioEngine.insertOutput(window.fixtureLive.d.uid));
    const readLive=()=>page.evaluate(async(expected)=>{
      const e=window.routingFixture.dawAudioEngine,ctx=e.ctx;
      if(!window.fixtureLive.probe){const a=ctx.createAnalyser();a.fftSize=4096;a.smoothingTimeConstant=0;const mute=ctx.createGain();mute.gain.value=0;e.masterEdge.connect(a).connect(mute).connect(ctx.destination);window.fixtureLive.probe=a;}
      const probe=window.fixtureLive.probe,values=new Float32Array(probe.frequencyBinCount);
      for(let i=0;i<60;i++){
        probe.getFloatFrequencyData(values);const peak=f=>{const bin=Math.round(f*probe.fftSize/ctx.sampleRate);return Math.max(...values.slice(bin-2,bin+3));};
        const levels=[peak(3000),peak(1000)];
        // Compare settled actual signal windows, not the initial attack/loop tail.
        if(Math.abs(levels[1]-expected)<1)return levels;
        await new Promise(r=>setTimeout(r,60));
      }
      throw Error('No settled signal at the unrelated track frequency.');
    },dsp.transport.dry[1]);
    const high=await readLive();
    await page.evaluate(a=>window.dispatchEvent(new CustomEvent('jd-booth',{detail:{insertId:a,scene:27}})),ids.a);
    await booth.waitFor();
    const liveFrequency=booth.getByRole('slider',{name:'Frequency Hz',exact:true}).first();
    await liveFrequency.waitFor();assert.ok(await liveFrequency.isEnabled());
    await liveFrequency.press('Home');
    await page.waitForFunction(()=>window.routingFixture.useDawStore.getState().mixerChannels.some(c=>c.jdRack?.some(d=>d.uid===window.fixtureLive.d.uid&&d.params.frequency===40)));
    await page.waitForTimeout(140); // allow a render quantum and analyse a settled FFT window
    const low=await readLive();
    assert.ok(low[0]<high[0]-12,JSON.stringify({high,low}));
    assert.ok(Math.abs(low[1]-high[1])<3,JSON.stringify({high,low}));
    console.log(JSON.stringify({liveKnob:{before:high,after:low}}));
    await page.evaluate(()=>window.routingFixture.dawAudioEngine.panic());
  }finally{await browser?.close();await server.close();}
});
