import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('exports placed local sample through Mixer, not dry bytes, and honors master mute', {timeout: 60000}, async () => {
  const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
  let browser;
  try {
    await vite.listen();
    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port;
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    const ctx = await browser.newContext({acceptDownloads: true, serviceWorkers: 'block'});
    await ctx.route('**/*', route => {
      const url = route.request().url();
      return url.startsWith(origin + '/') || url.startsWith('blob:') ? route.continue() : route.abort();
    });
    const page = await ctx.newPage();
    await page.goto(origin+'/?production');
    await page.getByRole('button', {name:'Export WAV'}).waitFor();
    await page.evaluate(async () => {
      const { useDawStore } = await import('/src/store/useDawStore.ts');
      const { dawAudioEngine } = await import('/src/audio/DawAudioEngine.ts');
      const rate = 8000, frames = 800, bytes = new ArrayBuffer(44 + 2 * frames);
      const view = new DataView(bytes);
      const label = (off, text) => [...text].forEach((ch, n) => view.setUint8(off + n, ch.charCodeAt(0)));
      label(0,'RIFF'); view.setUint32(4, bytes.byteLength - 8, true); label(8,'WAVEfmt ');
      view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
      view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
      view.setUint16(32, 2, true); view.setUint16(34, 16, true);
      label(36,'data'); view.setUint32(40, frames * 2, true);
      for (let i=0;i<frames;i++) view.setInt16(44 + i*2, 10000 * Math.sin(i*2*Math.PI*440/rate), true);
      const asset = await dawAudioEngine.importRackSample(new File([bytes], 'tone.wav', {type:'audio/wav'}));
      const state = useDawStore.getState();
      const track = state.playlistTracks[0];
      const row = {...state.stepRows[0], audioAssetId:asset, mixerInsert:1, muted:false, volume:1,pan:0,
        steps:Array.from({length:32},(_,i)=>i===4),velocities:Array(32).fill(1),pitches:Array(32).fill(0)};
      useDawStore.setState({
        bpm:120,swing:0,masterMuted:false,masterVolumeDb:0,loopEnabled:true,legacyRackInSong:false,
        pianoRollNotes:[],playlistTracks:[{...track,muted:false,solo:false}],
        playlistClips:[{id:'placed',type:'pattern',name:'Placed tone',trackId:track.id,startBar:1,lengthBars:1,color:'#fff',patternId:'test'}],
        stepPatterns:[{id:'test',name:'Placed tone',rows:[row]}],
        mixerChannels:state.mixerChannels.map(c=>({...c,solo:false,muted:false,volumeDb:0,pan:0,reverbWet:0,delayWet:0})),
      });
    });
    async function download() {
      const pending = page.waitForEvent('download');
      await page.getByRole('button', {name:'Export WAV'}).click();
      const result = await pending;
      assert.equal(result.suggestedFilename(),'Studio-285-Arrangement.wav');
      return readFile(await result.path());
    }
    const a=await download();
    assert.equal(a.toString('ascii',0,4),'RIFF');
    assert.equal(a.toString('ascii',8,12),'WAVE');
    assert.equal(a.readUInt16LE(22),2);
    assert.equal(a.readUInt32LE(24),44100);
    assert.equal(a.readUInt16LE(34),16);
    const peak = (wav, from, until) => {
      let result=0;
      for(let i=44+Math.round(from*44100)*4;i<Math.min(wav.length,44+Math.round(until*44100)*4);i+=2)
        result=Math.max(result,Math.abs(wav.readInt16LE(i)));
      return result;
    };
    assert.equal(peak(a,0,0.42),0);
    const normal=peak(a,0.50,0.72);
    assert.ok(normal>1000);
    await page.evaluate(async () => (await import('/src/store/useDawStore.ts')).useDawStore.setState({masterVolumeDb:-12}));
    const lowered=peak(await download(),0.50,0.72);
    assert.ok(lowered>100 && lowered<normal*0.5);
    await page.evaluate(async () => {
      const {useDawStore} = await import('/src/store/useDawStore.ts');
      const mixerChannels = useDawStore.getState().mixerChannels.map(c => c.id === 1 ? {...c,reverbWet:0.8} : c);
      useDawStore.setState({masterVolumeDb:0,mixerChannels});
    });
    const wet=await download();
    const dryTail=peak(a,0.8,1.8);
    const wetTail=peak(wet,0.8,1.8);
    assert.ok(wetTail>dryTail+10);
    await page.evaluate(async () => (await import('/src/store/useDawStore.ts')).useDawStore.setState({masterMuted:true}));
    assert.equal(peak(await download(),0,10),0);
    const transportRunning = await page.evaluate(async () => (await import('/src/store/useDawStore.ts')).useDawStore.getState().isPlaying);
    assert.equal(transportRunning,false);
    console.log(JSON.stringify({normal,lowered,dryTail,wetTail,length:a.length,toneAtSeconds:0.5}));
  } finally { await browser?.close(); await vite.close(); }
});
