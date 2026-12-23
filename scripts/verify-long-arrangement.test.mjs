import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'vite';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');

test('Production plays a real signal and exports a passage after bar 90 without tempo or time loss', {timeout:120000}, async()=>{
 const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
 let browser;
 try {
  await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio','--autoplay-policy=no-user-gesture-required']});
  const page=await browser.newPage({viewport:{width:1366,height:900},reducedMotion:'reduce'});
  await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||r.request().url().startsWith('blob:')?r.continue():r.abort());
  await page.goto(origin+'/?production');await page.getByRole('button',{name:'Studio menu'}).waitFor();
  const result=await page.evaluate(async()=>{
   const {session,track}=await import('/src/vocal/model.ts');
   const {vocalToProduction,productionToVocal}=await import('/src/vocal/sharedArrangement.ts');
   const {useDawStore}=await import('/src/store/useDawStore.ts');
   const {dawAudioEngine:e}=await import('/src/audio/DawAudioEngine.ts');
   const {blank}=await import('/src/suite/spec.ts');
   const p=session(),a=track('Synthetic late audio',0,'Flat');p.tracks=[a];p.bpm=150;p.master.level=-6;p.suite=blank();
   p.clips=[{id:'late-clip',asset:'late-fixture',track:a.id,name:a.name,start:176,offset:0,length:1.6,trim:0,fadeIn:0,fadeOut:0,muted:false}];
   const snap=vocalToProduction(p), restored=productionToVocal(snap,p), clip=snap.playlistClips.find(c=>c.id==='late-clip');
   const buf=new AudioBuffer({numberOfChannels:2,length:76800,sampleRate:48000});
   for(let i=0;i<buf.length;i++){const v=.1*Math.sin(2*Math.PI*1000*i/48000);buf.getChannelData(0)[i]=v;buf.getChannelData(1)[i]=v;}
   e.decodedAssets.set(clip.audioAssetId,buf);
   useDawStore.setState({...snap,playlistClips:[clip],stepPatterns:[],stepRows:[],pianoRollNotes:[],legacyRackInSong:false,transportMode:'song',timeSignature:{numerator:4,denominator:4},activeView:'playlist',currentBar:111,loopEnabled:false,isPlaying:false});
   const ctx=e.init();await ctx.resume();const probe=ctx.createAnalyser(),mute=ctx.createGain();probe.fftSize=4096;probe.smoothingTimeConstant=0;mute.gain.value=0;e.masterEdge.connect(probe).connect(mute).connect(ctx.destination);
   e.start();for(let i=0;i<200&&!e.transport.running;i++)await new Promise(r=>setTimeout(r,10));
   if(!e.transport.running)throw Error('Transport not started: '+useDawStore.getState().samplePlaybackWarning);
   const t=ctx.currentTime;for(let i=0;i<300&&ctx.currentTime<t+.4;i++)await new Promise(r=>setTimeout(r,10));
   const spectrum=new Float32Array(probe.frequencyBinCount);probe.getFloatFrequencyData(spectrum);
   const bin=Math.round(1000*probe.fftSize/ctx.sampleRate),peak=Math.max(...spectrum.slice(bin-2,bin+3));
   const current=useDawStore.getState().currentBar;e.stop();
   const file=await e.renderMixExcerpt(useDawStore.getState(),111),wav=new DataView(await file.arrayBuffer());let max=0;
   for(let i=44;i+1<wav.byteLength;i+=2)max=Math.max(max,Math.abs(wav.getInt16(i,true)));
   return {bpm:snap.bpm,start:restored.clips[0].start,duration:restored.clips[0].length,peak,current,excerptMax:max};
  });
  assert.equal(result.bpm,150);assert.ok(Math.abs(result.start-176)<1e-8);assert.ok(Math.abs(result.duration-1.6)<1e-8);
  assert.ok(result.current>111&&result.current<112,JSON.stringify(result));assert.ok(Number.isFinite(result.peak)&&result.peak>-75,JSON.stringify(result));assert.ok(result.excerptMax>500,JSON.stringify(result));
  await page.getByText('Bars 1 to 128',{exact:true}).waitFor();console.log(JSON.stringify(result));
 }finally{await browser?.close();await server.close();}
});
