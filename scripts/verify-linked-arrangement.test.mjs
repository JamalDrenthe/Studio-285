import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { session, track } from '../src/vocal/model.ts';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

function multitrack() {
  const p = session();
  p.name = 'Linked multitrack test';
  p.bpm = 128;
  p.tracks = Array.from({length:11}, (_, i) => track('Stem ' + (i+1), i, 'Flat'));
  p.clips = p.tracks.map((t,i) => ({id:'clip-'+i,asset:'tone-'+i, track:t.id,name:t.name,
    start:0,offset:0,length:5,fadeIn:0,fadeOut:0,trim:0,muted:false}));
  const rate=48000,frames=240000;
  const files=p.clips.map(c => ({asset:c.asset,channels:1,rate,frames}));
  const header=Buffer.alloc(8);
  const manifest=Buffer.from(JSON.stringify({p,files}));
  header.write('S285');header.writeUInt32LE(manifest.length,4);
  const waves=p.clips.map((_,t)=>{
    const b=Buffer.alloc(frames*4);
    for(let i=0;i<frames;i++) b.writeFloatLE(.025*Math.sin(i*(t+2)*.012),i*4);
    return b;
  });
  return Buffer.concat([header,manifest,...waves]);
}

test('Eleven linked audio tracks survive Production to Vocal Studio and back', {timeout:60000}, async()=>{
  const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
  let browser;
  try {
    await server.listen();
    const origin='http://127.0.0.1:'+server.httpServer.address().port;
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio']});
    const page=await browser.newPage({viewport:{width:1600,height:960}});
    page.setDefaultTimeout(11000);
    await page.route('**/*',r=>r.request().url().startsWith(origin) ? r.continue() : r.abort());
    await page.addInitScript(()=>{
      window.linkedStarts=0;
      const start=AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start=function(...args){
        if(this.buffer?.length>=240000 && this.context instanceof AudioContext) window.linkedStarts++;
        return start.apply(this,args);
      };
    });
    await page.goto(origin);
    const button=name=>page.getByRole('button',{name,exact:true});
    await button('Midnight Session').click();
    await page.locator('input[accept=".s285"]').setInputFiles({
      name:'linked.s285',mimeType:'application/octet-stream',buffer:multitrack(),
    });
    await page.waitForFunction(()=>document.querySelectorAll('.v-clip').length===11);
    await button('Production').click();
    await page.waitForFunction(()=>document.querySelectorAll('[data-playlist-clip]').length===11);
    assert.equal(await page.locator('[data-audio-waveform]').count(), 11);
    assert.ok((await page.locator('[data-audio-waveform] path').first().getAttribute('d')).includes(' V'));
    await button('Play arrangement').click();
    await page.waitForFunction(()=>window.linkedStarts>=11);
    await page.evaluate(async () => {
      const { dawAudioEngine } = await import('/src/audio/DawAudioEngine.ts');
      const { useDawStore } = await import('/src/store/useDawStore.ts');
      window.stemLevel = i => {
        const id = useDawStore.getState().playlistTracks[i].mixerInsert;
        const engine = dawAudioEngine;
        const ch = engine.channels.get(id);
        const data = new Float32Array(ch.analyser.fftSize);
        ch.analyser.getFloatTimeDomainData(data);
        return Math.max(...data.map(Math.abs));
      };
    });
    await page.waitForFunction(() => window.stemLevel(0) > .003 && window.stemLevel(1) > .003);
    await button('Mute Stem 1').click();
    assert.equal(await button('Mute Stem 1').getAttribute('aria-pressed'), 'true');
    await page.waitForFunction(() => window.stemLevel(0) < .0002 && window.stemLevel(1) > .003);
    await button('Mute Stem 1').click();
    await page.waitForFunction(() => window.stemLevel(0) > .003 && window.linkedStarts === 11);
    await button('Mute clip').click();
    await page.locator('[data-playlist-clip="clip-0"]').click();
    await page.waitForFunction(() => window.stemLevel(0) < .0002 && window.stemLevel(1) > .003);
    await page.locator('[data-playlist-clip="clip-0"]').click();
    await page.waitForFunction(() => window.stemLevel(0) > .003 && window.linkedStarts === 11);
    await button('Stop playback').click();
    await button('Increase BPM').click();
    await button('Mute Stem 1').click();
    await button('Vocal Studio').click();
    await page.waitForFunction(()=>document.querySelectorAll('.v-clip').length===11);
    const bpm = page.getByRole('spinbutton',{name:'BPM',exact:true});
    assert.equal(await bpm.inputValue(),'129');
    await bpm.fill('131');
    await page.locator('.v-track').filter({hasText:'Stem 2'}).getByRole('button',{name:'Mute Stem 2',exact:true}).click();
    await button('Production').click();
    await page.waitForFunction(()=>document.querySelectorAll('[data-playlist-clip]').length===11);
    const state=await page.evaluate(async()=>{
      const s=(await import('/src/store/useDawStore.ts')).useDawStore.getState();
      return {bpm:s.bpm,first:s.playlistTracks[0].muted,second:s.playlistTracks[1].muted};
    });
    assert.deepEqual(state,{bpm:131,first:true,second:true});
  } finally {
    await browser?.close();
    await server.close();
  }
});
