import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
test('JD instruments can be selected and record MIDI in Vocal Studio and Production', { timeout: 90000 }, async () => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
  let browser;
  try {
    await server.listen();
    const origin='http://127.0.0.1:'+server.httpServer.address().port;
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio']});
    const page=await browser.newPage({viewport:{width:1440,height:900}});
    page.setDefaultTimeout(7500);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>r.request().url().startsWith(origin)||r.request().url().startsWith('blob:')?r.continue():r.abort());
    await page.goto(origin);
    const btn=(name)=>page.getByRole('button',{name,exact:typeof name==='string'});
    const dialog=page.getByRole('dialog',{name:'JD Instrumenten'});
    async function recordOne({groove=false}={}){
      await dialog.getByRole('button',{name:'Opnemen naar MIDI',exact:true}).click();
      const title=dialog.getByRole('heading').first();
      await title.click();
      await page.keyboard.press('a',{delay:85});
      await dialog.getByRole('button',{name:/Stop Opname/}).click();
      await dialog.getByText('1 MIDI-no(o)t(en) opgenomen in het project & Piano Roll.',{exact:true}).waitFor();
      if(groove) await dialog.getByRole('button',{name:'Schrijf Groove → MIDI'}).click();
      await dialog.getByRole('button',{name:'Sluit instrumentvenster'}).click();
      await dialog.waitFor({state:'hidden'});
    }
    await btn('+ JD Instrument').click();
    await dialog.getByRole('heading',{name:'JD Electrik Keys'}).waitFor();
    await recordOne();
    await page.locator('.v-midi-row .v-midi-clip').filter({hasText:/1 noten/}).waitFor();
    await btn('Production').click();
    await page.evaluate(async()=>{(await import('/src/store/useDawStore.ts')).useDawStore.getState().createNewBlankProject('JD instrument fixture');});
    await page.getByRole('tab',{name:/Channel Rack/}).click();
    await btn('+ JD ChiptuneSynth').click();
    await dialog.getByRole('heading',{name:'JD ChiptuneSynth'}).waitFor();
    for(const width of [1440,768,390,320]){
      await page.setViewportSize({width,height:844});
      await dialog.waitFor();
      const b=await dialog.boundingBox();
      assert.ok(b&&b.x>=-1&&b.x+b.width<=width+1,'instrument dialog fits '+width);
    }
    await page.setViewportSize({width:1440,height:900});
    await recordOne({groove:true});
    const state=await page.evaluate(async()=>{
      const store=(await import('/src/store/useDawStore.ts')).useDawStore.getState();
      const chips=store.playlistClips.filter(c=>c.midi?.jdInstrument?.id==='jd-chiptune').map(c=>c.id);
      return chips.flatMap(id=>store.pianoRollNotes.filter(n=>n.midiClipId===id));
    });
    assert.ok(state.some(n=>n.midiChannel===9),'Groove records actual percussion MIDI');
    assert.ok(state.some(n=>n.pitch===60&&n.velocity===.85&&n.midiChannel===0),'Groove leaves the original recorded note intact');
    const wave=await page.evaluate(async()=>{
      const {dawAudioEngine}=await import('/src/audio/DawAudioEngine.ts');
      const b=await dawAudioEngine.exportArrangementWav();
      const a=await b.arrayBuffer(),dv=new DataView(a);
      let peak=0; for(let i=44;i+1<a.byteLength;i+=2)peak=Math.max(peak,Math.abs(dv.getInt16(i,true)));
      return {type:b.type,peak};
    });
    assert.equal(wave.type,'audio/wav');
    assert.ok(wave.peak>60,'instrument is audible in offline WAV');
    const transfer=await page.evaluate(async()=>{
      const [storage,local,cat,audio,rows,midi,tempo]=await Promise.all([
        import('/src/vocal/storage.ts'),import('/src/audio/localRackSamples.ts'),import('/src/instruments/catalog.ts'),
        import('/src/audio/DawAudioEngine.ts'),import('/src/utils/midiRows.ts'),import('/src/vocal/midiPlayback.ts'),
        import('/src/tempo/tempoMap.ts')
      ]);
      const test=new AudioBuffer({length:2400,numberOfChannels:1,sampleRate:48000});
      for(let i=0;i<test.length;i++) test.getChannelData(0)[i]=.2*Math.sin(i/8);
      const fromVocal='pad-vocal-fixture', fromDaw='rack-fixture';
      await storage.storeAudio(fromVocal,test);
      await local.writeRackSample(fromDaw,new File([storage.floatWav(test)],'sample.wav',{type:'audio/wav'}));
      const inst=cat.createInstrumentInstance('jd-pad-sampler');
      inst.pads[0]={...inst.pads[0],sampleAssetId:fromDaw};
      inst.pads[1]={...inst.pads[1],sampleAssetId:fromVocal};
      const notes=[[48,0,108,0,100],[49,0,108,400,100]];
      const overlay={name:'Samplertest',instrument:inst,notes};
      const arrangement=rows.buildMidiRows([overlay],{bpm:120,playlistClips:[],playlistTracks:[],pianoRollNotes:[]});
      const back=rows.captureMidiOverlays({bpm:120,playlistClips:arrangement.clips,playlistTracks:arrangement.tracks,pianoRollNotes:arrangement.notes});
      const library=await storage.restore({clips:[],midiOverlays:[overlay]});
      await audio.dawAudioEngine.getInstrumentHost(9,[fromVocal,fromDaw],[]);
      const dsp=audio.dawAudioEngine.getSampleBuffer(fromVocal);
      const at=.06, offline=new OfflineAudioContext(1,12000,48000);
      const bus=offline.createGain();bus.connect(offline.destination);
      const handle=midi.prepareMidiPlayback(offline,[overlay],library,[bus],at,0,true,
        {map:new tempo.TempoMap(120),gridBpm:120,signature:tempo.DEFAULT_TIME_SIGNATURE,click:false});
      handle.stop();
      const cut=(await offline.startRendering()).getChannelData(0).every(v=>Math.abs(v)<.00001);
      return {vocalsShowsRack:library.has(fromDaw),productionShowsVocal:!!dsp&&dsp.length===2400,
        preservesInstrument:back[0].instrument.uid===inst.uid&&back[0].notes.length===2,cut};
    });
    assert.deepEqual(transfer,{vocalsShowsRack:true,productionShowsVocal:true,preservesInstrument:true,cut:true});
    await page.evaluate(()=>{
      window.fixtureTracksStopped=0;
      navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>{
        window.finishFixtureMic=()=>resolve({getTracks:()=>[{stop:()=>window.fixtureTracksStopped++}]});
      });
    });
    await btn('Tuner').click();
    const tools=page.getByRole('dialog',{name:'JD Analyse en Hulpmiddelen'});
    await tools.getByRole('button',{name:'Start Microfoon',exact:true}).click();
    await tools.getByRole('button',{name:'Wacht op microfoon'}).waitFor();
    await tools.getByRole('button',{name:'Sluit hulpmiddelen'}).click();
    await tools.waitFor({state:'hidden'});
    await page.evaluate(()=>window.finishFixtureMic());
    await page.waitForFunction(()=>window.fixtureTracksStopped===1);
    await page.setViewportSize({width:320,height:780});
    await btn('Circle of fifths').click();
    const wheel=tools.getByRole('group',{name:'Circle of fifths with 12 keys'});
    await wheel.waitFor();
    const widths=await tools.evaluate(el=>({visible:el.clientWidth,content:el.scrollWidth}));
    assert.ok(widths.content<=widths.visible+1,'harmony tools fit handheld screens');
    await wheel.getByRole('button',{name:/G Major/}).focus();
    await page.keyboard.press('Enter');
    await tools.getByRole('heading',{name:/Circle of fifths.*G Major/}).waitFor();
    assert.deepEqual(errors,[]);
  } finally {await browser?.close();await server.close();}
});
