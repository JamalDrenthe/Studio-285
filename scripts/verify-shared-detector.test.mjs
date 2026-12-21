import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('A shared Production detector sums both inputs once and survives a linked save', {timeout: 60000}, async () => {
  const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
  let browser;
  try {
    await vite.listen();
    const origin='http://127.0.0.1:'+vite.httpServer.address().port;
    browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH, args:['--mute-audio']});
    const page = await browser.newPage();
    await page.route('**/*', r=>r.request().url().startsWith(origin) ? r.continue() : r.abort());
    await page.goto(origin);
    await page.locator('.v-track, [aria-label="Vocal transport"]').first().waitFor();
    const data = await page.evaluate(async () => {
      const { session, track } = await import('/src/vocal/model.ts');
      const { productionToVocal, vocalToProduction } = await import('/src/vocal/sharedArrangement.ts');
      const { save, readVocalSession, checkSession } = await import('/src/vocal/storage.ts');
      const { device, blank } = await import('/src/suite/spec.ts');
      const { prepareSuite, suiteGraph, vocalRouting, dawRouting } = await import('/src/suite/graph.ts');
      const p=session();
      p.tracks=['Lead A','Lead B','Music'].map((name,i)=>track(name,i,'Flat'));
      const original=vocalToProduction(p);
      const [a,b,music]=original.playlistTracks;
      b.mixerInsert=a.mixerInsert;
      const key=original.mixerChannels.find(ch=>ch.id===a.mixerInsert);
      delete key.jdSourceId;
      const address='insert:'+key.id;
      const comp=device('jd-compressor');
      Object.assign(comp.params,{threshold:-36,ratio:8,attack:1,mix:100,out:0});
      comp.sidechain=address;
      original.mixerChannels.find(ch=>ch.id===music.mixerInsert).jdRack=[comp];
      original.mixerChannels[0].jdSuite={...blank(), stacks:[{id:'one',name:'Vocals',kind:'sum',members:[address],db:0,mute:false}]};
      const next=productionToVocal(original,p);
      checkSession(next);
      await save(next);
      const linked=await readVocalSession(p.id);
      const reopened=vocalToProduction(linked,original);
      const route=vocalRouting(linked), returned=dawRouting(reopened.mixerChannels,reopened);
      async function energy(routing, inputs, target, amplitude=.01) {
        const ctx=new OfflineAudioContext(2,24000,48000);
        await prepareSuite(ctx,routing);
        const graph=suiteGraph(ctx,routing,0,0);
        const constant=value=>{
          const src=ctx.createConstantSource();
          src.offset.value=value;
          src.start();
          return src;
        };
        for(const [index,value,muted] of inputs) {
          if (index >= routing.tracks.length) graph.connectDetector(constant(value),index);
          else graph.insert(constant(value),index);
          if (muted) graph.setDetectorActive(index,false);
        }
        graph.insert(constant(amplitude),target).connect(ctx.destination);
        const wave=(await ctx.startRendering()).getChannelData(0);
        graph.close();
        return wave.slice(12000).reduce((sum,x)=>sum+x*x,0);
      }
      const main=reopened.mixerChannels.findIndex(ch=>ch.id===a.mixerInsert);
      const target=reopened.mixerChannels.findIndex(ch=>ch.id===music.mixerInsert);
      return {
        dry:await energy(route,[],2),
        a:await energy(route,[[0,.3]],2),
        b:await energy(route,[[1,.3]],2),
        sum:await energy(route,[[0,.15],[1,.15]],2),
        cancel:await energy(route,[[0,.3],[1,-.3]],2),
        muted:await energy(route,[[0,.3,true]],2),
        oneMuted:await energy(route,[[0,.3,true],[1,.3]],2),
        midi:await energy({...route,midiSources:[address]},[[3,.3]],2),
        leak:await energy(route,[[0,.3],[1,.3]],2,0),
        back:await energy(returned,[[main,.3]],target),
        group:returned.suite.stacks[0].members,
        key:returned.sources[main],
      };
    });
    console.log('Shared detector energy',data);
    assert.ok(data.dry>0 && data.a<data.dry*.5,JSON.stringify(data));
    for (const other of [data.b,data.sum,data.back,data.oneMuted,data.midi]) assert.ok(Math.abs(other-data.a)<1e-6);
    assert.ok(Math.abs(data.cancel-data.dry)<1e-6);
    assert.equal(data.leak,0);
    assert.equal(data.muted,data.dry);
    assert.deepEqual(data.group,[data.key]);
  } finally {
    await browser?.close();
    await vite.close();
  }
});
