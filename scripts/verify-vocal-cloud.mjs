import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:[0-9]+$/);
test(
  'local V2 Firebase recall, Spliced desktop and touch drops, private sample to vocal, float R2 audio round trip',
  { timeout: 75000 },
  async () => {
    // Only this test server substitutes identity. The real Firebase client writes to local rules.
    const server = await createServer({
      server: { host: '127.0.0.1', port: 0, hmr: false },
      plugins: [
        {
          name: 'studio-cloud-fixture',
          enforce: 'pre',
          transform(code, id) {
            if (!id.endsWith('/src/firebase/studioCloud.ts')) return;
            return code
              .replaceAll('jd-studio-285', 'demo-studio285')
              .replace(
                'const auth = getAuth(app);',
                `
    import {connectFirestoreEmulator} from 'firebase/firestore/lite'
    const fixture={uid:'alice',email:'info@jamaldrenthe.com',emailVerified:true,getIdToken:async()=>'fixture'}
    const auth={currentUser:fixture}`,
              )
              .replace(/onAuthStateChanged\(auth,\s*cb\)/g, '(cb(fixture),()=>{})')
              .replace(
                'const db = getFirestore(app);',
                `
    const db = getFirestore(app)
    connectFirestoreEmulator(db,'127.0.0.1',${host.split(':')[1]},{mockUserToken:{sub:'alice',email:'info@jamaldrenthe.com',email_verified:true,firebase:{sign_in_provider:'google.com'}}})`,
              );
          },
        },
      ],
    });
    let browser, page;
    try {
      await server.listen();
      const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
      browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
      page = await browser.newPage();
      page.setDefaultTimeout(7500);
      const files = new Map();
      const sample = Buffer.alloc(96044);
      sample.write('RIFF');
      sample.writeUInt32LE(sample.length - 8, 4);
      sample.write('WAVEfmt ', 8);
      sample.writeUInt32LE(16, 16);
      sample.writeUInt16LE(1, 20);
      sample.writeUInt16LE(1, 22);
      sample.writeUInt32LE(48000, 24);
      sample.writeUInt32LE(96000, 28);
      sample.writeUInt16LE(2, 32);
      sample.writeUInt16LE(16, 34);
      sample.write('data', 36);
      sample.writeUInt32LE(96000, 40);
      for (let i = 0; i < 48000; i++) sample.writeInt16LE(6700 * Math.sin(i * 0.07), 44 + 2 * i);
      await page.route('**/*', (r) => {
        const req = r.request(),
          url = new URL(req.url());
        if (url.origin === 'http://' + host || url.protocol === 'blob:') return r.continue();
        if (url.origin !== origin) return r.abort();
        if (!url.pathname.startsWith('/api/studio/')) return r.continue();
        if (req.headers().authorization !== 'Bearer fixture') return r.fulfill({ status: 401 });
        if (url.pathname === '/api/studio/samples') {
          if (url.search) return r.fulfill({ contentType: 'audio/wav', body: sample });
          return r.fulfill({
            json: {
              version: 1,
              files: 1,
              packs: 1,
              entries: [{ id: 'a'.repeat(64), path: 'Test/Tone.wav', bytes: sample.length }],
            },
          });
        }
        if (url.pathname === '/api/studio/audio' && req.method() === 'GET') {
          return r.fulfill({ json: {ids:[...files.keys()]} });
        }
        if (req.method() === 'DELETE') {
          const id=url.pathname.split('/').pop();
          if(!files.delete(id))return r.fulfill({status:404});
          return r.fulfill({status:204});
        }
        if (req.method() === 'POST') {
          const id = Date.now() + '-' + crypto.randomUUID() + '.wav';
          files.set(id, req.postDataBuffer());
          return r.fulfill({ json: { id } });
        }
        return r.fulfill({ contentType: 'audio/wav', body: files.get(url.pathname.split('/').pop()) });
      });
      await page.goto(origin);
      const btn = (name) => page.getByRole('button', { name, exact: true });
      const status = (text) => page.locator('footer').getByText(text, { exact: true }).waitFor();
      const sampleTo = async (target) => {
        await btn('Spliced').click();
        const dialog = page.getByRole('dialog', { name: 'Spliced', exact: true });
        await dialog.getByRole('button', { name: 'Test/Tone.wav', exact: true }).click();
        await dialog.getByRole('button', { name: target, exact: true }).click();
      };
      await status('Ready');
      await page.getByLabel('Mix preset').selectOption('JD Legacy Vocal');
      await btn('Midnight Session').click();
      await sampleTo('Vocal Playlist');
      await page.locator('.v-clip').waitFor();
      await btn('Midnight Session').click();
      await btn('Save to Firebase').click();
      await status('Preset synced');
      await page.locator('.v-files input[type=checkbox]').check();
      assert.equal(files.size,0,'Checking consent must not upload audio');
      await btn('Back up session').click();
      await status('Session backed up');
      assert.equal(await page.locator('.v-files input[type=checkbox]').isChecked(),false,'Consent is per backup');
      assert.equal(files.size, 1);
      await btn('New session').click();
      await btn('Midnight Session').click();
      await btn('Load cloud library').click();
      await btn('preset · My vocal').click();
      assert.equal(await page.getByLabel('Mix preset').inputValue(), 'JD Legacy Vocal');
      await btn('Midnight Session').click();
      await btn('session · Midnight Session').click();
      await page.locator('.v-clip canvas').waitFor();
      await btn('Clip').click();
      const [wav] = await Promise.all([page.waitForEvent('download'), btn('Dry WAV').click()]);
      const { readFile } = await import('node:fs/promises');
      assert.deepEqual(await readFile(await wav.path()), [...files.values()][0]);
      // Direct Hub launch uses an offline 48 kHz context before any audio
      // gesture. Native-rate recordings must still restore their exact PCM.
      const legacyId=Date.now()+'-'+crypto.randomUUID()+'.wav';
      files.set(legacyId,sample);
      const integrity=await page.evaluate(async (legacyId)=>{
        const storage=await import('/src/vocal/storage.ts');
        const {session,id}=await import('/src/vocal/model.ts');
        const {uploadRecording}=await import('/src/firebase/studioRecordings.ts');
        const {vocalDocuments}=await import('/src/firebase/studioCloud.ts');
        const ctx=new OfflineAudioContext(1,1,48000);
        const result=[];
        for(const rate of [44100,48000]){
          const project=session();project.name='PCM integrity '+rate;const asset=id();
          const source=new AudioBuffer({length:rate,sampleRate:rate,numberOfChannels:1});
          source.getChannelData(0)[0]=.125;source.getChannelData(0)[123]=-.25;source.getChannelData(0)[rate-1]=.375;
          project.clips=[{id:id(),asset,track:project.tracks[0].id,name:'PCM fixture',start:0,offset:0,length:1,fadeIn:0,fadeOut:0,trim:0,muted:false}];
          await storage.backup(project,new Map([[asset,source]]),'alice');
          const doc=(await vocalDocuments('alice')).find(d=>d.name===project.name);
          const recalled=await storage.recall(JSON.parse(doc.payload),'alice',ctx);
          const restored=await storage.readVocalAudio(recalled.clips[0].asset);
          result.push({rate:restored.sampleRate,frames:restored.length,duration:restored.duration,identical:restored.getChannelData(0).every((v,i)=>v===source.getChannelData(0)[i])});
        }
        const fixture=session(),asset=id();
        fixture.clips=[{id:id(),asset,track:fixture.tracks[0].id,name:'PCM fixture',start:0,offset:0,length:.001,fadeIn:0,fadeOut:0,trim:0,muted:false}];
        const part=async(rate,channels)=>uploadRecording('alice',storage.floatWav(new AudioBuffer({sampleRate:rate,numberOfChannels:channels,length:128})));
        const mono44=await part(44100,1),mono48=await part(48000,1),stereo44=await part(44100,2);
        const rejected=async(parts)=>{
          try{await storage.recall({p:fixture,files:[{asset,parts}]},'alice',ctx);return false;}
          catch(e){return String(e).includes('incompatible formats');}
        };
        const legacy=await storage.recall({p:fixture,files:[{asset,parts:[legacyId]}]},'alice',ctx);
        const encoded=await storage.readVocalAudio(legacy.clips[0].asset);
        return {result,mixedRate:await rejected([mono44,mono48]),mixedChannels:await rejected([mono44,stereo44]),
          legacy:{rate:encoded.sampleRate,frames:encoded.length,duration:encoded.duration,hasSignal:encoded.getChannelData(0).some(v=>v!==0)}};
      },legacyId);
      assert.deepEqual(integrity.result,[
        {rate:44100,frames:44100,duration:1,identical:true},
        {rate:48000,frames:48000,duration:1,identical:true},
      ]);
      assert.equal(integrity.mixedRate,true);
      assert.equal(integrity.mixedChannels,true);
      assert.deepEqual(integrity.legacy,{rate:48000,frames:48000,duration:1,hasSignal:true});

      if (process.env.STUDIO_VISUAL_PATH) {
        await page.setViewportSize({ width: 390, height: 844 });
        assert.ok(await page.locator('.v-studio').evaluate((x) => x.scrollWidth <= x.clientWidth + 2));
        await page.screenshot({path: process.env.STUDIO_VISUAL_PATH + '/vocal-390.png'});
      }
      await page.setViewportSize({width: 1440, height: 900});
      await btn('Production').click();
      const picker = page.getByRole('complementary', {name:'Panel Picker'});
      await picker.getByRole('button',{name:'Spliced',exact:true}).waitFor();
      assert.deepEqual((await picker.locator('button[aria-pressed]').allTextContents()).slice(-2), ['Spatial 3D','Spliced']);
      await picker.getByRole('button',{name:'Spliced',exact:true}).click();
      const row = picker.getByRole('button',{name:'Test/Tone.wav',exact:true});
      const search = picker.getByRole('searchbox',{name:'Zoek samples'});
      await search.fill('not found');
      await picker.getByText('Geen samples voor deze zoekopdracht.').waitFor();
      await search.fill('tone');
      await row.click();
      assert.equal(await row.getAttribute('aria-pressed'),'true');
      if (process.env.STUDIO_VISUAL_PATH) await page.screenshot({path:process.env.STUDIO_VISUAL_PATH + '/spliced-1440.png'});
      const lane1 = page.locator('[data-spliced-lane="1"]');
      const lane2 = page.locator('[data-spliced-lane="2"]');
      const grip = picker.getByRole('button',{name:'Sleep Tone.wav'});
      const at = async (lane, bar) => {
        const box = await lane.boundingBox();
        return {x:Math.round(box.x + (bar-1) * 13 + 6),y:Math.round(box.y+box.height/2)};
      };
      const assertPlaced = async (trackId, bar) => {
        await page.waitForFunction(async ([trackId,bar]) => {
          const { useDawStore } = await import('/src/store/useDawStore.ts');
          return useDawStore.getState().playlistClips.some((c) =>
            c.name==='Tone.wav' && c.trackId===trackId && c.startBar===bar && c.audioAssetId?.startsWith('playlist:') && c.waveformPeaks?.some(x=>x>0));
        },[trackId,bar]);
      };
      const rect = await grip.boundingBox();
      const dest = await at(lane1, 4);
      await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);
      await page.mouse.down();
      await page.mouse.move(dest.x,dest.y,{steps:10});
      await page.mouse.up();
      await assertPlaced(1,4);

      await page.setViewportSize({width:390,height:844});
      await picker.getByRole('button',{name:'Spliced',exact:true}).waitFor();
      const small = await grip.boundingBox();
      const to = await at(lane2, 3);
      assert.ok(to.x < 390 && small.x < 390);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setTouchEmulationEnabled', {enabled:true, maxTouchPoints:1});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:Math.round(small.x+small.width/2),y:Math.round(small.y+small.height/2)}]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[to]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await assertPlaced(2,3);
      if (process.env.STUDIO_VISUAL_PATH) await page.screenshot({path:process.env.STUDIO_VISUAL_PATH + '/spliced-390.png'});
      await cdp.detach();
      await row.click();
      await picker.getByRole('button',{name:'Luister',exact:true}).click();
      await picker.getByLabel('Sample afspelen').waitFor();
      await picker.getByRole('button',{name:'Place at playhead'}).click();
      await picker.getByRole('status').filter({hasText:'maat 1'}).waitFor();
      await picker.getByRole('button',{name:'Channel Rack',exact:true}).click();
      await page.locator('[data-active-view=channelRack]').waitFor();
      await page.getByRole('tab',{name:'Playlist',exact:true}).click();
      await page.locator('[data-active-view=playlist]').waitFor();
      const saved = await page.evaluate(async () => {
        const { useDawStore } = await import('/src/store/useDawStore.ts');
        const s = useDawStore.getState();
        const row = s.stepRows.find((r) => r.audioAssetId),
          clip = s.playlistClips.find((c) => c.name === 'Tone.wav');
        if (!row || !clip?.audioAssetId) return false;
        return s.saveCurrentProject('R2 test', true).ok;
      });
      assert.ok(saved);
      await page.goto(origin + '/?production');
      await page.locator('[data-active-view]').waitFor();
      const peaks = await page.evaluate(async () => {
        const { useDawStore } = await import('/src/store/useDawStore.ts');
        const { dawAudioEngine } = await import('/src/audio/DawAudioEngine.ts');
        const s = useDawStore.getState();
        const clip = s.playlistClips.find((c) => c.name === 'Tone.wav');
        if (!clip || !s.stepRows.some((r) => r.audioAssetId)) return 0;
        useDawStore.setState({
          playlistClips: [{ ...clip, startBar: 1 }],
          legacyRackInSong: false,
          pianoRollNotes: [],
        });
        const wav = await dawAudioEngine.exportArrangementWav();
        return new Int16Array(await wav.arrayBuffer(), 44).reduce((a, b) => Math.max(a, Math.abs(b)), 0);
      });
      assert.ok(peaks > 0);
    } catch (e) {
      if (page)
        console.log(
          await page
            .locator('footer')
            .innerText({ timeout: 500 })
            .catch(() => ''),
        );
      throw e;
    } finally {
      await browser?.close();
      await server.close();
    }
  },
);
