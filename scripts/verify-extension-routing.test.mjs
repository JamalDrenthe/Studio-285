import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { device, validRack } from '../src/suite/spec.ts';
import { session, track } from '../src/vocal/model.ts';
import { vocalToProduction, productionToVocal } from '../src/vocal/sharedArrangement.ts';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const banks = [
  ['jd-breath', 'jd-declick', 'jd-deplosive', 'jd-vocoder', 'jd-vocal-align', 'jd-vocal-exciter'],
  [
    'jd-chorus',
    'jd-flanger',
    'jd-phaser',
    'jd-vibrato',
    'jd-distortion',
    'jd-crusher',
    'jd-filter',
    'jd-ring',
    'jd-shift',
    'jd-granular',
    'jd-shimmer',
    'jd-resonator',
    'jd-lofi',
  ],
  [
    'jd-master-eq',
    'jd-linear-eq',
    'jd-master-comp',
    'jd-maximizer',
    'jd-band-width',
    'jd-harmonics',
    'jd-dither',
  ],
  [
    'jd-auto-master',
    'jd-center-split',
    'jd-restore',
    'jd-dereverb',
    'jd-declip',
    'jd-balance',
    'jd-isolate',
    'jd-smart',
    'jd-legacy',
  ],
];

test(
  'linked racks survive serialization and yield identical browser WAV via both routing adapters',
  { timeout: 90000 },
  async () => {
    const bundle = async (options) =>
      (await build({ ...options, bundle: true, write: false, format: 'esm', platform: 'browser' }))
        .outputFiles[0].text;
    const worklet = await bundle({ entryPoints: ['src/suite/suite.worklet.ts'] });
    const app = await bundle({
      stdin: {
        resolveDir: process.cwd(),
        contents: `
    import {vocalRouting,dawRouting,plan,prepareSuite,suiteGraph,trimLatency} from './src/suite/graph';
    import {encodeStereoWav} from './src/audio/wavExport';
    window.render=async (project,index,measure=false)=>{
      const rate=48000;
      const routing=index<0?vocalRouting(project):dawRouting(project.mixerChannels,project);
      const config=plan(routing,rate);
      const ctx=new OfflineAudioContext(2,32768+config.total,rate);
      await prepareSuite(ctx,routing);
      const graph=suiteGraph(ctx,routing,0,0,measure);
      const src=ctx.createBufferSource(), buffer=ctx.createBuffer(2,32768,rate);
      for(let i=0;i<24000;i++){
        buffer.getChannelData(0)[i]=0.28*Math.sin(i*0.06)+0.04*Math.sin(i*0.6);
        buffer.getChannelData(1)[i]=0.21*Math.sin(i*0.035);
      }
      src.buffer=buffer;
      const bus=ctx.createGain();
      graph.insert(src,Math.max(index,0)).connect(bus);
      graph.master(bus).connect(ctx.destination);src.start();
      const out=trimLatency(await ctx.startRendering(),config.total);
      if(measure){
        const id=routing.tracks[Math.max(index,0)][0].uid;
        for(let i=0;i<50&&!graph.reductions.has(id);i++)await new Promise(r=>setTimeout(r,5));
        const frame=graph.reductions.get(id);
        if(!frame||!(frame.reductionDb>1)||graph.reductions.size>2)throw Error('Missing or unbounded compressor meter '+JSON.stringify(frame));
      }
      graph.close();
      for(let ch=0;ch<2;ch++){
        const samples=out.getChannelData(ch);
        if(!samples.every(Number.isFinite)||!samples.some(v=>Math.abs(v)>0.0001))throw Error('invalid audio '+ch);
      }
      return new Uint8Array(await encodeStereoWav(out).arrayBuffer());
    }`,
      },
      plugins: [
        {
          name: 'test-worklet-url',
          setup(b) {
            b.onResolve({ filter: /suite\.worklet\.ts\?worker&url$/ }, () => ({
              path: 'test',
              namespace: 'fixture',
            }));
            b.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
              contents:
                'export default URL.createObjectURL(new Blob([' +
                JSON.stringify(worklet) +
                "],{type:'text/javascript'}))",
            }));
          },
        },
      ],
    });
    const browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH,
      args: ['--mute-audio'],
    });
    try {
      const page = await browser.newPage();
      await page.route('http://localhost/**', (route) => {
        const url = route.request().url();
        return route.fulfill(
          url.endsWith('.js')
            ? { contentType: 'text/javascript', body: app }
            : { contentType: 'text/html', body: '<script type="module" src="/app.js"></script>' },
        );
      });
      await page.goto('http://localhost/');
      const measured = session(),
        comp = device('jd-compressor');
      Object.assign(comp.params, { threshold: -50, ratio: 8, release: 900 });
      measured.tracks = [{ ...track('Compressor', 0, 'Flat'), plugins: [comp] }];
      measured.clips = [];
      assert.ok(
        await page.evaluate(async (p) => {
          const plain = await window.render(p, -1),
            observed = await window.render(p, -1, true);
          return plain.length === observed.length && plain.every((v, i) => v === observed[i]);
        }, measured),
        'compressor telemetry must preserve WAV bytes',
      );
      comp.automation={ratio:{shape:'step',points:[[0,1],[480,8]]}};
      for(const bpm of [90,150]){
        measured.bpm=bpm;
        const snapshot=JSON.parse(JSON.stringify(vocalToProduction(measured)));
        const index=snapshot.mixerChannels.findIndex(c=>c.jdRack?.length);
        const result=await page.evaluate(async({p,snapshot,index,bpm})=>{
          const a=await window.render(p,-1),b=await window.render(snapshot,index);
          const data=new DataView(a.buffer);
          const point=Math.round(48000*30/bpm);
          const energy=from=>{
            let total=0;
            for(let i=from;i<from+2400;i++)total+=data.getInt16(44+i*4,true)**2;
            return total
          };
          return {equal:a.length===b.length&&a.every((v,i)=>v===b[i]),before:energy(point-3000),after:energy(point+1000)};
        },{p:measured,snapshot,index,bpm});
        assert.ok(result.equal&&result.before>0&&result.after<result.before*.02,JSON.stringify(result))
      }
      for (const ids of banks) {
        const p = session();
        p.tracks = [track('Fixture', 0, 'Flat')];
        p.clips = [];
        const rack = ids.map((id) => device(id));
        assert.ok(validRack(rack));
        p.tracks[0].plugins = rack;
        p.suite = { v: 1, master: [device('jd-master-comp')], returns: [] };
        const snapshot = JSON.parse(JSON.stringify(vocalToProduction(p)));
        const index = snapshot.mixerChannels.findIndex((c) => c.jdRack?.length);
        assert.ok(index >= 0);
        const cleared = structuredClone(p);
        cleared.tracks[0].plugins = [];
        assert.deepEqual(productionToVocal(snapshot, cleared).tracks[0].plugins, rack);
        const same = await page.evaluate(
          async ({ p, snapshot, index }) => {
            const a = await window.render(p, -1),
              b = await window.render(snapshot, index);
            return a.length === 44 + 32768 * 4 && a.length === b.length && a.every((v, i) => v === b[i]);
          },
          { p, snapshot, index },
        );
        assert.ok(same, ids.join(','));
      }
    } finally {
      await browser.close();
    }
  },
);
