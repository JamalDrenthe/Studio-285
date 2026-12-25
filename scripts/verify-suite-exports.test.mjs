import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test(
  'Vocal and Production export a synthetic linked session with a compensated insert and master',
  { timeout: 90000 },
  async () => {
    const server = await createServer({
      configFile: false,
      plugins: [
        {
          name: 'fixture-ui',
          resolveId(id) {
            if (id === '/fixture-ui.js') return id;
          },
          load(id) {
            if (id === '/fixture-ui.js')
              return "export {unzipSync} from 'fflate';export {createElement} from 'react';export {createRoot} from 'react-dom/client'";
          },
        },
      ],
      server: { host: '127.0.0.1', port: 0, hmr: false },
      optimizeDeps: {
        include: ['react', 'react-dom/client', 'react/jsx-runtime', '@audio/dynamics-limiter','@breezystack/lamejs','fflate'],
        entries: [
          'src/suite/Editor.tsx',
          'src/vocal/audio.ts',
          'src/audio/DawAudioEngine.ts',
          'src/suite/ProductionRack.tsx',
        ],
      },
    });
    let browser;
    try {
      await server.listen();
      const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
      browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH,
        args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'],
      });
      const page = await browser.newPage();
      await page.route('**/*', (route) => {
        const url = route.request().url();
        if (url === origin + '/fixture')
          return route.fulfill({ contentType: 'text/html', body: '<main></main>' });
        return url.startsWith(origin + '/') || url.startsWith('blob:') ? route.continue() : route.abort();
      });
      await page.goto(origin + '/fixture');
      const windows=await page.evaluate(async()=>{
        const {device}=await import('/src/suite/spec.ts');
        const {suiteGraph,prepareSuite}=await import('/src/suite/graph.ts');
        const {TempoMap}=await import('/src/tempo/tempoMap.ts');
        const comp=device('jd-compressor');
        Object.assign(comp.params,{threshold:-36,ratio:1,attack:1,mix:100,out:0});
        comp.automation={ratio:{shape:'step',points:[[0,1],[480,10]]}};
        const ctx=new OfflineAudioContext(2,48000,48000);
        const routing={tempo:{bpm:120},tracks:[[comp]],aux:[{}]};
        await prepareSuite(ctx,routing);
        const rack=suiteGraph(ctx,routing,0,.3);
        const input=ctx.createConstantSource();input.offset.value=.5;
        rack.insert(input,0).connect(ctx.destination);input.start();
        // Seek past tick 480, wrap to zero at 100 ms and again at 500 ms.
        const port=rack.controls.get(comp.uid).port;
        const queued=new Promise((resolve,reject)=>{
          const timeout=setTimeout(()=>reject(Error('Worklet clock was not queued')),3000);
          port.onmessage=({data})=>{if(data.scheduledFrame===24000){clearTimeout(timeout);resolve()}};
        });
        rack.reposition(.1,0);
        rack.reposition(.5,0,new TempoMap(60));
        const paused=ctx.suspend(.02),rendered=ctx.startRendering();
        await paused;await queued;await ctx.resume();
        const samples=(await rendered).getChannelData(0);
        rack.close();
        return [.08,.17,.32,.4,.48,.56,.81,.97].map(at=>samples[Math.round(at*48000)]);
      });
      for(const [i,x] of windows.entries())
        assert.ok([0,3,4].includes(i)?x>0&&x<.05:Math.abs(x-.5)<.001,JSON.stringify(windows));
      const routeCheck = await page.evaluate(async () => {
        const { device } = await import('/src/suite/spec.ts');
        const { prepareSuite, suiteGraph } = await import('/src/suite/graph.ts');
        const room=device('jd-space'),comp=device('jd-compressor');
        comp.sidechain='lead';
        async function render(pre, detector) {
          const ctx=new OfflineAudioContext(2,48000,48000);
          const routing={tempo:{bpm:120},sources:['lead','music'],tracks:[[],[comp]],
            suite:{v:1,master:[],returns:detector?[]:[room]},aux:[{[room.uid]:40},{}],preAux:[pre?[room.uid]:[],[]]};
          await prepareSuite(ctx,routing);
          const graph=suiteGraph(ctx,routing,0,0);
          const lead=ctx.createOscillator(),music=ctx.createOscillator();
          const source=graph.insert(lead,0),post=ctx.createGain();
          post.gain.value=0;
          source.connect(post);
          graph.send(post,0,source);
          graph.returns(ctx.destination);
          if(detector){
            const level=ctx.createGain();level.gain.value=0.01;
            music.connect(level);graph.insert(level,1).connect(ctx.destination);music.start();
          }
          if(detector!==2)lead.start();
          const data=(await ctx.startRendering()).getChannelData(0);
          graph.close();
          return data.slice(12000).reduce((a,v)=>a+v*v,0);
        }
        return [await render(false,0),await render(true,0),await render(false,1),await render(false,2)];
      });
      assert.equal(routeCheck[0],0);
      assert.ok(routeCheck[1]>0 && routeCheck[2]<routeCheck[3]*.9,JSON.stringify(routeCheck));
      const measured = await page.evaluate(async () => {
        const { device } = await import('/src/suite/spec.ts');
        const { Processor } = await import('/src/suite/dsp.ts');
        const { TempoMap } = await import('/src/tempo/tempoMap.ts');
        const { default: url } = await import('/src/suite/suite.worklet.ts?worker&url');

        const results = [];
        for (const sr of [24000, 44100, 48000, 96000]) {
          const n = sr * 2;
          const ctx = new OfflineAudioContext(2, n, sr);
          await ctx.audioWorklet.addModule(url);
          const src = ctx.createBufferSource(),
            buf = ctx.createBuffer(2, n, sr);
          src.buffer = buf;
          const l = buf.getChannelData(0),
            r = buf.getChannelData(1);
          for (let i = 0; i < n; i++) {
            l[i] =
              Math.max(-0.95, Math.min(0.95, 1.1 * Math.sin((i * 2 * Math.PI * 997) / sr))) *
              Math.exp((-2 * i) / sr);
            r[i] = 0.6 * l[i] + 0.16 * Math.sin((i * 2 * Math.PI * 71) / sr);
          }
          const chain = ['jd-declip', 'jd-dereverb', 'jd-balance', 'jd-auto-master'].map((id) => device(id));
          let last = src;
          for (const d of chain) {
            const node = new AudioWorkletNode(ctx, 'jd-suite-v1', {
              outputChannelCount: [2],
              processorOptions: { d, bpm: 120, origin: 0 },
            });
            last.connect(node);
            last = node;
          }
          last.connect(ctx.destination);
          const a = l.slice(),
            b = r.slice();
          for (const d of chain) {
            const fx = new Processor(d, sr, new TempoMap(120));
            for (let i = 0; i < n; i++) {
              fx.run(a[i], b[i], i / sr);
              a[i] = fx.l;
              b[i] = fx.r;
            }
          }
          src.start(0);
          const rendered = await ctx.startRendering();
          const left = rendered.getChannelData(0),
            right = rendered.getChannelData(1);
          let peak = 0,
            error = 0;
          for (let i = 0; i < n; i++) {
            peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
            error = Math.max(error, Math.abs(left[i] - a[i]), Math.abs(right[i] - b[i]));
          }
          results.push({ sr, n, peak, error });
        }

        return results;
      });
      assert.equal(measured.length, 4);
      for (const row of measured) {
        assert.ok(row.error < 1e-6, JSON.stringify(row));
        assert.ok(Math.abs(row.peak - 10 ** (-1 / 20)) < 1e-6, JSON.stringify(row));
      }

      page.setDefaultTimeout(10000);
      const output = await page.evaluate(async () => {
        const { VocalAudio } = await import('/src/vocal/audio.ts');
        const { session, track } = await import('/src/vocal/model.ts');
        const { vocalToProduction } = await import('/src/vocal/sharedArrangement.ts');
        const { device } = await import('/src/suite/spec.ts');
        const { useDawStore } = await import('/src/store/useDawStore.ts');
        const { dawAudioEngine } = await import('/src/audio/DawAudioEngine.ts');
        const { encodeStereoWav } = await import('/src/audio/wavExport.ts');
        const audio = new VocalAudio(),
          p = session();
        const t = track('Synthetic', 0, 'Flat');
        p.tracks = [t];
        p.bpm = 120;
        p.clips = [
          {
            id: 'sample1',
            asset: 'fixture',
            track: t.id,
            name: 'Fixture',
            start: 0,
            offset: 0,
            length: 0.5,
            fadeIn: 0,
            fadeOut: 0,
            trim: 0,
            muted: false,
          },
        ];
        const buffer = new AudioBuffer({ numberOfChannels: 2, length: 24000, sampleRate: 48000 });
        for (let i = 0; i < 24000; i++) {
          buffer.getChannelData(0)[i] = 0.22 * Math.sin((2 * Math.PI * 880 * i) / 48000);
          buffer.getChannelData(1)[i] = 0.14 * Math.sin((2 * Math.PI * 660 * i) / 48000);
        }
        audio.assets.set('fixture', buffer);
        const result = [];
        for (const enabled of [false, true]) {
          const filter = device('jd-filter');
          filter.params.frequency = 125;
          filter.enabled = enabled;
          const eq = device('jd-linear-eq');
          eq.enabled = enabled;
          t.plugins = [filter];
          p.suite = { v: 1, master: [eq], returns: [] };
          const snapshot = vocalToProduction(p);
          useDawStore.setState(snapshot);
          dawAudioEngine.decodedAssets.set(snapshot.playlistClips[0].audioAssetId, buffer);
          const vocal = encodeStereoWav(await audio.renderMix(p, 0));
          const production = await dawAudioEngine.exportArrangementWav();
          for (const blob of [vocal, production]) {
            const v = new DataView(await blob.arrayBuffer());
            let power = 0;
            for (let i = 44; i < v.byteLength; i += 2) power += v.getInt16(i, true) ** 2;
            result.push({ rate: v.getUint32(24, true), channels: v.getUint16(22, true), power });
          }
        }
        window.fixture = { p, audio, useDawStore };
        return result;
      });
      assert.deepEqual(
        output.map((x) => x.rate),
        [48000, 44100, 48000, 44100],
      );
      assert.ok(output.every((x) => x.channels === 2 && x.power > 0));
      const decoded=await page.evaluate(async()=>{
        const {audio,p}=window.fixture;
        const {encodeStudioMp3}=await import('/src/utils/studioFileExport.ts');
        const {dawAudioEngine}=await import('/src/audio/DawAudioEngine.ts');
        const output=[];
        for(const wav of [await audio.export(p),await dawAudioEngine.exportArrangementWav()]){
          const mp3=await encodeStudioMp3(wav);
          const decoder=new OfflineAudioContext(2,1,48000);
          const a=await decoder.decodeAudioData(await wav.arrayBuffer()),b=await decoder.decodeAudioData(await mp3.arrayBuffer());
          const rms=x=>Math.sqrt(x.getChannelData(0).reduce((s,v)=>s+v*v,0)/x.length);
          output.push([a.numberOfChannels,b.numberOfChannels,a.duration,b.duration,rms(a),rms(b)])
        }
        return output
      });
      for(const [a,b,t,u,x,y] of decoded){
        assert.ok(a===2&&b===2&&Math.abs(t-u)<.1&&x>0&&y>0&&Math.abs(20*Math.log10(x/y))<3,JSON.stringify(decoded))
      }
      await page.evaluate(async()=>{
        const {p,useDawStore}=window.fixture;
        const {device}=await import('/src/suite/spec.ts');
        const {vocalToProduction,productionToVocal}=await import('/src/vocal/sharedArrangement.ts');
        const {anchorBlock,placeBlock,readBlock}=await import('/src/suite/effectBlock.ts');
        const {followVocalClips}=await import('/src/vocal/anchors.ts');
        const slot=anchorBlock(placeBlock(device('jd-compressor'),{start:120,end:640,rise:36,fall:36,mix:80}),p.clips[0].id);
        const saved=useDawStore.getState();
        const session={...p,tracks:[{...p.tracks[0],plugins:[slot]}]};
        try{
          const snapshot=vocalToProduction(session);
          const clip=snapshot.playlistClips.find(c=>c.id===p.clips[0].id);
          useDawStore.setState(snapshot);
          useDawStore.getState().movePlaylistClip(clip.id,clip.trackId,3);
          const returned=productionToVocal(JSON.parse(JSON.stringify(useDawStore.getState())),session);
          const start=s=>readBlock(s.tracks[0].plugins[0].automation.mix).start;
          if(start(returned)!==7800)throw Error('Playlist anchor did not follow clip');
          const moved=followVocalClips(returned,{...returned,clips:returned.clips.map(c=>({...c,start:1}))});
          if(start(moved)!==2040||start(returned)!==7800)throw Error('Vocal clip offset lost');
        }finally{useDawStore.setState(saved,true)}
      });
      const blockLevels=await page.evaluate(async()=>{
        const {audio,p,useDawStore}=window.fixture;
        const {device}=await import('/src/suite/spec.ts');
        const {placeBlock}=await import('/src/suite/effectBlock.ts');
        const {vocalToProduction}=await import('/src/vocal/sharedArrangement.ts');
        const {dawAudioEngine}=await import('/src/audio/DawAudioEngine.ts');
        const {encodeStereoWav}=await import('/src/audio/wavExport.ts');
        const saved=useDawStore.getState(),levels=[];
        try{
          const effects=[0,160].map(shift=>{
            const d=device('jd-compressor');
            Object.assign(d.params,{ratio:1,out:-6});
            return placeBlock(d,{start:180+shift,end:630+shift,rise:48,fall:48,mix:100});
          });
          for(const enabled of [false,true]){
            const session={...p,suite:undefined,tracks:[{...p.tracks[0],plugins:effects.map(d=>({...d,enabled}))}]};
            const snapshot=JSON.parse(JSON.stringify(vocalToProduction(session)));
            useDawStore.setState(snapshot);
            for(const wav of [encodeStereoWav(await audio.renderMix(session,0)),await dawAudioEngine.exportArrangementWav()]){
              const view=new DataView(await wav.arrayBuffer()),rate=view.getUint32(24,true);
              levels.push([.045,.24,.455].map(at=>{
                let sum=0;
                for(let i=Math.round(rate*at);i<Math.round(rate*(at+.022));i++)sum+=view.getInt16(44+4*i,true)**2;
                return sum;
              }));
            }
          }
        }finally{useDawStore.setState(saved)}
        return levels;
      });
      for(const i of [0,1])for(const [k,target] of [0,-12,0].entries()){
        const measured=10*Math.log10(blockLevels[i+2][k]/blockLevels[i][k]);
        assert.ok(Math.abs(measured-target)<.2,JSON.stringify(blockLevels));
      }
      const stems=await page.evaluate(async()=>{
        const {audio,p,useDawStore}=window.fixture;
        const {unzipSync}=await import('/fixture-ui.js');
        const {stemArchive}=await import('/src/vocal/stems.ts');
        const {vocalToProduction}=await import('/src/vocal/sharedArrangement.ts');
        const {dawAudioEngine}=await import('/src/audio/DawAudioEngine.ts');
        const {track}=await import('/src/vocal/model.ts');
        const saved=useDawStore.getState();
        const tracks=['Early','Late'].map((name,i)=>({...track(name,i,'Flat'),volume:-12}));
        const clips=tracks.map((t,i)=>({...p.clips[0],track:t.id,id:'stem'+i,start:i*.75}));
        const session={...p,tracks,clips,suite:undefined};
        const before=JSON.stringify(session);
        const snapshot=vocalToProduction(session);
        const ids=snapshot.playlistTracks.filter(row=>row.vocalTrackId).map(row=>row.mixerInsert);
        const results=[];
        try{
          useDawStore.setState(snapshot);
          for(const clip of snapshot.playlistClips)dawAudioEngine.decodedAssets.set(clip.audioAssetId,audio.assets.get('fixture'));
          for(const vocal of [true,false]){
            const render=(signal,notify)=>vocal?stemArchive(session,audio,.25,notify,signal):dawAudioEngine.exportMixerStems(ids,signal,notify);
            const ctl=new AbortController();
            let stopped=false,count=0;
            try{await render(ctl.signal,()=>{if(++count===2)ctl.abort()})}
            catch(e){if(e.name!=='AbortError')throw e;stopped=true}
            if(!stopped||count!==2)throw Error('Partial archive returned on cancel');
            const zip=await render(new AbortController().signal,()=>{});
            const data=unzipSync(new Uint8Array(await zip.arrayBuffer()));
            const decoder=new OfflineAudioContext(2,1,vocal?48000:44100);
            const files=[];
            for(const [name,bytes] of Object.entries(data)){
              const wave=await decoder.decodeAudioData(bytes.slice().buffer);
              const x=wave.getChannelData(0),rate=wave.sampleRate;
              const energy=at=>x.slice(Math.round(at*rate),Math.round((at+.15)*rate)).reduce((a,v)=>a+v*v,0);
              files.push({name,rate,length:wave.length,early:energy(.1),late:energy(.85)});
            }
            results.push(files);
          }
          if(JSON.stringify(session)!==before||useDawStore.getState().mixerChannels!==snapshot.mixerChannels)
            throw Error('Stem export changed project');
        }finally{useDawStore.setState(saved)}
        return results;
      });
      for(const [i,files] of stems.entries()){
        assert.equal(files.length,2);
        const early=files.find(f=>f.name.includes('Early')),late=files.find(f=>f.name.includes('Late'));
        assert.equal(early.length,late.length);
        assert.equal(early.rate,i?44100:48000);
        assert.ok(i?early.length>=5.25*44100:early.length===72000,JSON.stringify(files));
        assert.ok(early.early>0&&late.late>0&&late.early===0,JSON.stringify(files));
      }
      const stacks=await page.evaluate(async()=>{
        const {audio,p,useDawStore}=window.fixture;
        const {track}=await import('/src/vocal/model.ts');
        const {vocalToProduction,productionToVocal}=await import('/src/vocal/sharedArrangement.ts');
        const {dawAudioEngine}=await import('/src/audio/DawAudioEngine.ts');
        const {encodeStereoWav}=await import('/src/audio/wavExport.ts');
        const tracks=[0,1,2].map(i=>({...track('Drum '+i,i,'Flat'),bus:'Music',volume:-18}));
        const clips=tracks.map((t,i)=>({...p.clips[0],track:t.id,id:'drum'+i}));
        const saved=useDawStore.getState();
        const results=[];
        try{
        for(const kind of ['folder','sum']){
          const group={kind,id:'kit',members:tracks.map(t=>t.id),db:-12,name:'Drums',mute:false};
          const session={...p,tracks,clips,suite:{v:1,master:[],returns:[],stacks:[group]}};
          const snapshot=JSON.parse(JSON.stringify(vocalToProduction(session)));
          if(productionToVocal(snapshot,session).suite.stacks[0].members.join()!==group.members.join())throw Error('Stack lost');
          const native=structuredClone(snapshot);
          const inserts=native.playlistTracks.filter(row=>row.vocalTrackId).map(row=>row.mixerInsert);
          const strips=inserts.map(id=>native.mixerChannels.find(ch=>ch.id===id));
          for(const row of native.playlistTracks)delete row.vocalTrackId;
          for(const ch of strips)delete ch.jdSourceId;
          native.mixerChannels[0].jdSuite.stacks[0].members=inserts.map(id=>'insert:'+id);
          const {device}=await import('/src/suite/spec.ts');
          strips[1].jdRack=[{...device('jd-compressor'),sidechain:'insert:'+strips[0].id}];
          const mapped=productionToVocal(native,session);
          const restored=productionToVocal(JSON.parse(JSON.stringify(vocalToProduction(mapped))),mapped);
          if(restored.suite.stacks[0].members.join()!==inserts.map(id=>'insert:'+id).join()||
            restored.sharedMixer.channels.find(c=>c.id===inserts[1]).jdRack[0].sidechain!=='insert:'+inserts[0])throw Error('Native insert addresses lost');
          useDawStore.setState(snapshot);
          for(const clip of snapshot.playlistClips)dawAudioEngine.decodedAssets.set(clip.audioAssetId,audio.assets.get('fixture'));
          for(const wav of [encodeStereoWav(await audio.renderMix(session,0)),await dawAudioEngine.exportArrangementWav()]){
            const data=new DataView(await wav.arrayBuffer());let sum=0;
            for(let i=44;i<data.byteLength;i+=2)sum+=data.getInt16(i,true)**2;
            results.push(sum)
          }
        }
        }finally{useDawStore.setState(saved,true)}
        return results
      });
      for(const i of [0,1])assert.ok(stacks[i]>0&&Math.abs(10*Math.log10(stacks[i+2]/stacks[i])+12)<.2,JSON.stringify(stacks));
      const vocalProof=await page.evaluate(async()=>{
        const {p,audio}=window.fixture;
        const {shapeVoice,voicePair}=await import('/src/booth/VocalChain.tsx');
        const {preset,session,track}=await import('/src/vocal/model.ts');
        const {captureTake,swipe,activeComp,renderComp,recipe}=await import('/src/vocal/takes.ts');
        const {vocalToProduction,productionToVocal}=await import('/src/vocal/sharedArrangement.ts');
        const original=JSON.stringify(p);
        const shaped=shapeVoice(p.tracks[0],preset('Clean Lead'),9,15);
        const pair=await voicePair(p,p.clips[0],shaped,audio);
        function energy({buffer,level}){
          let sum=0;
          for(let c=0;c<buffer.numberOfChannels;c++)for(const x of buffer.getChannelData(c))sum+=(x*level)**2;
          return Math.sqrt(sum/(buffer.numberOfChannels*buffer.length))
        }
        let project=session();
        const lead=track('Cycle fixture',0,'Flat');
        project.tracks=[lead];project.clips=[];
        const waves=new Map();
        for(let i=1;i<=3;i++){
          const wave=new AudioBuffer({length:48000,numberOfChannels:1,sampleRate:48000});
          wave.getChannelData(0).fill(i/10);
          const {take,next}=captureTake(project,lead,{start:0,end:1},wave,{runId:'test',folderId:'three',preserve:true,markers:[],partial:false,shiftMs:0,recordedAt:i});
          waves.set(take.asset,wave);project=next;
        }
        let f=project.takeFolders[0];
        f=swipe(f,f.takes[1],16000,32000);
        f=swipe(f,f.takes[2],32000,48000);
        project.takeFolders=[f];
        const mixed=await renderComp(recipe(f),async k=>waves.get(k),true);
        const restored=productionToVocal(JSON.parse(JSON.stringify(vocalToProduction(project))),project);
        const folder=restored.takeFolders[0];
        return {same:original===JSON.stringify(p),energy:pair.map(energy),diff:pair[0].buffer.getChannelData(0).some((x,i)=>Math.abs(x-pair[1].buffer.getChannelData(0)[i])>.0001),
        order:activeComp(folder).segments.map(s=>f.takes.findIndex(t=>t.id===s.takeId)),id:folder.id,count:restored.clips.length,
        samples:[8000,24000,40000].map(i=>Math.round(mixed.getChannelData(0)[i]*10))};
      });
      assert.ok(vocalProof.same&&vocalProof.diff&&vocalProof.energy[0]>0);
      assert.ok(Math.abs(vocalProof.energy[0]-vocalProof.energy[1])<1e-6);
      assert.equal(vocalProof.count,1);assert.equal(vocalProof.id,'three');
      assert.deepEqual(vocalProof.order,[0,1,2]);assert.deepEqual(vocalProof.samples,[1,2,3]);
      for (const i of [0, 1]) assert.ok(output[i + 2].power < output[i].power * 0.5, JSON.stringify(output));
      await page.evaluate(async () => {
        window.cc = new EventTarget();
        window.cc.id = 'fixture';
        Object.defineProperty(navigator, 'requestMIDIAccess', {
          value: async () => ({ inputs: new Map([['fixture', window.cc]]) }),
        });
        const { ProductionRack } = await import('/src/suite/ProductionRack.tsx');
        const { Editor } = await import('/src/suite/Editor.tsx');
        const { createElement, createRoot } = await import('/fixture-ui.js');
        const { p, audio, useDawStore } = window.fixture;
        const root = createRoot(document.querySelector('main'));
        const channelId = useDawStore.getState().playlistTracks[0].mixerInsert;
        root.render(createElement(ProductionRack, { channelId }));
        window.showVocal = () =>
          root.render(
            createElement(Editor, {
              p,
              t: p.tracks[0],
              audio,
              c: p.clips[0],
              request: { id: 'jd-breath' },
              close: () => root.unmount(),
              apply: () => {},
              seek: () => {},
            }),
          );
      });
      const live = await page.evaluate(async () => {
        const { suiteGraph, prepareSuite } = await import('/src/suite/graph.ts');
        const { device } = await import('/src/suite/spec.ts');
        const fx = device('jd-filter');
        fx.params.frequency = 125;
        const routing = { tracks: [[fx]], aux: [{}], tempo: { bpm: 120 } };
        const ctx = new AudioContext({ sampleRate: 48000 });
        try {
          await ctx.resume();
          await prepareSuite(ctx, routing);
          const graph = suiteGraph(ctx, routing, 0, 0);
          const source = ctx.createOscillator(),
            meter = ctx.createAnalyser();
          source.frequency.value = 1500;
          const mute = ctx.createGain();
          mute.gain.value = 0;
          graph.insert(source, 0).connect(meter).connect(mute).connect(ctx.destination);
          source.start();
          async function read() {
            const time = ctx.currentTime + 0.2;
            for (let i = 0; i < 100 && ctx.currentTime < time; i++)
              await new Promise((r) => setTimeout(r, 20));
            const data = new Float32Array(meter.fftSize);
            meter.getFloatTimeDomainData(data);
            return Math.max(...data);
          }
          const wet = await read();
          fx.params.mix = 0;
          graph.syncParameters(routing);
          const dry = await read();
          source.stop();
          graph.close();
          return { wet, dry };
        } finally {
          await ctx.close();
        }
      });
      assert.ok(live.wet > 0.06 && live.wet < 0.11 && live.dry > 0.97, JSON.stringify(live));
      const response = await page.evaluate(async () => {
        const { suiteGraph, prepareSuite } = await import('/src/suite/graph.ts');
        const { device } = await import('/src/suite/spec.ts');
        const compressor = device('jd-compressor');
        compressor.sidechain = 'key';
        Object.assign(compressor.params, { threshold: -36, ratio: 8, attack: 1 });
        const routing = {
          tracks: [[compressor], []],
          sources: ['signal', 'key'],
          aux: [{}, {}],
          tempo: { bpm: 120 },
        };
        const ctx = new OfflineAudioContext(2, 48000, 48000);
        await prepareSuite(ctx, routing);
        const graph = suiteGraph(ctx, routing, 0, 0);
        const src = ctx.createConstantSource(),
          key = ctx.createConstantSource();
        src.offset.value = 0.1;
        key.offset.value = 1;
        graph.insert(src, 0).connect(ctx.destination);
        graph.insert(key, 1);
        src.start();
        key.start();
        const paused = ctx.suspend(0.4),
          render = ctx.startRendering();
        await paused;
        compressor.params.mix = 0;
        graph.syncParameters(routing);
        await ctx.resume();
        const buffer = await render;
        graph.close();
        return [buffer.getChannelData(0)[12000], buffer.getChannelData(0)[42000]];
      });
      assert.ok(
        response[0] > 0 && response[0] < 0.01 && Math.abs(response[1] - 0.1) < 1e-5,
        JSON.stringify(response),
      );
      await page.setViewportSize({ width: 320, height: 560 });
      await page.locator('.jd-rack > summary').press('Enter');
      await page.getByLabel('Add JD effect').selectOption('jd-chorus');
      await page.locator('.jd-rack summary').filter({ hasText: 'JD Chorus' }).click();
      {
        const panel = page.getByRole('region', { name: 'JD Chorus test response' });
        await panel.scrollIntoViewIfNeeded();
        await panel.locator('.jd-trace-stats').waitFor();
        for (const mode of ['Spectrum', 'Stereo', 'Envelope']) {
          await panel.getByLabel('Response view').selectOption(mode);
          await panel.getByRole('img', { name: new RegExp(mode) }).waitFor();
          assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        }
      }
      await page.getByLabel('MIDI parameter').last().selectOption('depth');
      await page.getByRole('button', { name: 'Learn', exact: true }).last().click();
      await page.getByText('Stop · Move a controller', { exact: true }).waitFor();
      await page.evaluate(() => {
        for (const [cc, v] of [
          [11, 127],
          [12, 0],
        ]) {
          const e = new Event('midimessage');
          e.data = new Uint8Array([176, cc, v]);
          window.cc.dispatchEvent(e);
        }
      });
      await page.getByText('Stop · CC 11', { exact: true }).click();
      assert.equal(
        await page.evaluate(
          () =>
            window.fixture.useDawStore
              .getState()
              .mixerChannels.flatMap((c) => c.jdRack ?? [])
              .find((d) => d.id === 'jd-chorus').params.depth,
        ),
        100,
      );
      await page.getByRole('button', { name: 'Automate Mix %', exact: true }).last().click();
      await page.getByRole('button', { name: 'Add point', exact: true }).click();
      await page.getByLabel('Mix % · project ticks value').press('ArrowLeft');
      const lane = await page.evaluate(
        () =>
          window.fixture.useDawStore
            .getState()
            .mixerChannels.flatMap((c) => c.jdRack ?? [])
            .find((d) => d.id === 'jd-chorus').automation.mix,
      );
      assert.equal(lane.points.length, 1);
      assert.ok(lane.points[0][1] < 100);
      await page.getByRole('button', { name: 'Bypass', exact: true }).last().click();
      assert.match(
        await page.locator('.jd-rack summary').filter({ hasText: 'JD Chorus' }).innerText(),
        /Off/,
      );
      await page.getByLabel('Add JD effect').selectOption('jd-vocal-align');
      await page.locator('.jd-rack summary').filter({ hasText: 'JD Vocal Align' }).click();
      await page.getByLabel('Route', { exact: true }).selectOption('master');
      await page.getByLabel('Add JD effect').selectOption('jd-dither');
      await page.getByLabel('Route', { exact: true }).selectOption('insert');
      await page.locator('.jd-rack summary').filter({ hasText: 'JD Vocal Align' }).waitFor();
      await page.getByText('Offline repair & stems', { exact: true }).click();
      const fixture = await page.evaluate(async () => {
        const { encodeStereoWav } = await import('/src/audio/wavExport.ts');
        return Array.from(
          new Uint8Array(await encodeStereoWav(window.fixture.audio.assets.get('fixture')).arrayBuffer()),
        );
      });
      const file = { name: 'fixture.wav', mimeType: 'audio/wav', buffer: Buffer.from(fixture) };
      async function checkViews(root) {
        const select = root.getByLabel('Analysis view');
        const options = await select.locator('option').allTextContents();
        assert.equal(options.length, 10);
        for (const mode of options) {
          await select.selectOption(mode);
          if (mode === 'Reference') {
            await root.locator('details.jd-analysis:has(figure) input[type=file]').setInputFiles(file);
            await root.getByText(/Reference offset/).waitFor();
          }
          await page.evaluate(
            () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
          );
          const caption = await root.locator('.jd-analysis figcaption').innerText();
          const canvas = root.locator('canvas[aria-label="' + mode + '"]');
          await canvas.waitFor();
          const pixels = await canvas.evaluate(
            (el) =>
              new Uint32Array(el.getContext('2d').getImageData(0, 0, 480, 180).data.buffer).filter((v) => v)
                .length,
          );
          assert.ok(pixels > 0, mode);
          if (mode === 'Tuner') assert.match(caption, /A5 · 880\.0 Hz · 0 ct/);
          assert.doesNotMatch(caption, /NaN|Infinity|undefined/);
        }
        await select.selectOption('Spectrum');
      }
      await page.getByText('Analysis · Spectrum', { exact: true }).click();
      await page.getByRole('button', { name: /Analyze mix/ }).click();
      await page.locator('.jd-analysis figcaption').waitFor();
      await checkViews(page);
      const amount = page.getByRole('slider', { name: /Noise reduction mix/ });
      assert.equal(await amount.inputValue(), '25');
      await amount.press('ArrowRight');
      assert.equal(await amount.inputValue(), '26');
      await page.getByLabel('Process local audio').setInputFiles(file);
      const main = page.getByRole('link', { name: 'Main WAV' });
      await main.waitFor();
      const size = await main.evaluate(async (link) => (await (await fetch(link.href)).blob()).size);
      assert.equal(size, 44 + 24000 * 4);
      await page.getByLabel('Offline processing').selectOption('harmonic');
      await page.getByLabel('Process local audio').setInputFiles(file);
      await page.locator('a[download="harmonic.wav"]').waitFor();
      for (const mode of ['center', 'backing']) {
        await page.getByLabel('Offline processing').selectOption(mode);
        if (mode === 'backing') await page.getByLabel('Matching instrumental').setInputFiles(file);
        await page.getByLabel('Process local audio').setInputFiles(file);
        const link = page.locator('a[download="' + mode + '.wav"]');
        await link.waitFor();
        const pcm = await link.evaluate(async (el) => {
          const bytes = await (await fetch(el.href)).arrayBuffer();
          return new Int16Array(bytes, 44).some((v) => Math.abs(v) > 1);
        });
        assert.equal(pcm, mode === 'center');
      }
      await page.evaluate(() => window.showVocal());
      const dialog = page.getByRole('dialog', { name: 'JD Suite' });
      await dialog.waitFor();
      await dialog.locator('.jd-device-choice').filter({ hasText: 'JD DeClick' }).press('Enter');
      await dialog.getByRole('heading', { name: 'JD DeClick' }).waitFor();
      {
        const panel = dialog.getByRole('region', { name: 'JD DeClick test response' });
        await panel.scrollIntoViewIfNeeded();
        await panel.locator('.jd-trace-stats').waitFor();
        for (const mode of ['Spectrum', 'Stereo', 'Envelope']) {
          await panel.getByLabel('Response view').selectOption(mode);
          await panel.getByRole('img', { name: new RegExp(mode) }).waitFor();
          assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        }
      }
      await dialog.getByText('Analysis · Spectrum', { exact: true }).click();
      await dialog.getByRole('button', { name: /Analyze source/ }).click();
      await dialog.locator('.jd-analysis figcaption').waitFor();
      await checkViews(dialog);
      await dialog.getByLabel('Analysis view').selectOption('Sample Match');
      await dialog.getByLabel(/Rank samples/).setInputFiles([file]);
      await dialog.getByText('fixture.wav · 100.0%').waitFor();
      await dialog.getByText('AI Mix · local balance').click();
      await dialog.getByRole('button', { name: 'Review balance' }).click();
      await dialog.getByRole('button', { name: 'Apply faders only' }).waitFor();
      await dialog.getByRole('button', { name: 'Analyze processed mix' }).click();
      await dialog.getByText('Last capture · Processed mix').waitFor();
      for (const width of [320, 768, 1440]) {
        await page.evaluate((w) => {
          document.documentElement.style.fontSize = w === 320 ? '200%' : '';
        }, width);
        await page.setViewportSize({ width, height: 700 });
        assert.ok(
          await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          'dialog overflow ' + width,
        );
      }
    } finally {
      await browser?.close();
      await server.close();
    }
  },
);
