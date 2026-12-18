import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('private starter loads four editable tracks, leaves guest demo and saved work intact', {timeout: 120000}, async () => {
  const server = await createServer({server:{host:'127.0.0.1',port:0,hmr:false},plugins:[{
    name:'private-starter-test-fixture',
    enforce:'pre',
    transform(code, id) {
      if (!id.endsWith('/src/firebase/studioCloud.ts')) return;
      return code.replace('const auth = getAuth(app);', `
        import {session, track, id} from '../vocal/model';
        const owner=localStorage.getItem('fixtureOwner');
        const fixture=owner?{uid:'fixture-user',emailVerified:true,email:'info@jamaldrenthe.com',getIdToken:async()=>'fixture-token'}:null;
        const auth={currentUser:fixture};
      `)
      .replace(/onAuthStateChanged\(auth,\s*cb\)/g,'(queueMicrotask(()=>cb(fixture)),()=>{})')
      .replace(' const snaps = await getDocs(query(documents(expected), where(\'name\', \'==\', name), limit(25)));', `
        const p=session();
        p.name=name; p.bpm=92;
        const roles=['drums','keys','sub','percussion'];
        const files=roles.map((role,i)=>{
          const tr=track(role,i,'Flat'); p.tracks.push(tr);
          const asset='fixture-asset-'+i;
          p.clips.push({id:id(),asset,track:tr.id,name:String(i+1).padStart(2,'0')+' Low Light '+role+'.wav',
            start:0,offset:0,length:41.739,trim:0,fadeIn:0,fadeOut:0,muted:false});
          return {asset,parts:[0,1].map(n=>'1234567890123-00000000-0000-0000-0000-0000000000'+i+n+'.wav')};
        });
        return [{id:'test-document',name,kind:'session',payload:JSON.stringify({p,files})}];
      `);
    },
  }]});
  let browser;
  try {
    await server.listen();
    const origin='http://127.0.0.1:'+server.httpServer.address().port;
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
    const owner=await browser.newPage({viewport:{width:390,height:844}});
    owner.setDefaultTimeout(8000);
    await owner.addInitScript(()=>localStorage.setItem('fixtureOwner','yes'));
    let requests=0;
    const makeWav=frames=>{
      const wave=Buffer.alloc(44+frames*4);
      wave.write('RIFF'); wave.writeUInt32LE(wave.length-8,4); wave.write('WAVEfmt ',8);
      wave.writeUInt32LE(16,16); wave.writeUInt16LE(3,20); wave.writeUInt16LE(1,22);
      wave.writeUInt32LE(48000,24); wave.writeUInt32LE(192000,28); wave.writeUInt16LE(4,32);
      wave.writeUInt16LE(32,34); wave.write('data',36); wave.writeUInt32LE(frames*4,40);
      for(let i=0;i<frames;i++) wave.writeFloatLE(.025*Math.sin(i*.07),44+4*i);
      return wave;
    };
    const waves=[makeWav(1800000),makeWav(203520)];
    await owner.route('**/api/studio/audio/*', route=>{
      assert.equal(route.request().headers().authorization,'Bearer fixture-token');
      requests++; return route.fulfill({contentType:'audio/wav',body:waves[Number(route.request().url().slice(-5,-4))]});
    });
    await owner.goto(origin);
    await owner.getByRole('button',{name:'Low Light 92',exact:true}).waitFor();
    assert.equal(await owner.locator('.v-clip').count(),4);
    assert.equal(await owner.getByRole('spinbutton',{name:'BPM'}).inputValue(),'92');
    await owner.getByRole('button',{name:'Production',exact:true}).click();
    await owner.getByRole('group',{name:'Low Light weergave'}).waitFor({timeout:15000});
    assert.equal(await owner.locator('[data-playlist-clip^="low-light-original"]').count(),4);
    assert.equal(await owner.locator('[data-playlist-clip^="low-light-native-drums"]').count(),8);
    assert.equal(await owner.locator('[data-playlist-clip^="low-light-native-keys"]').count(),4);
    const audio = async () => owner.evaluate(async()=>{
      const {useDawStore}=await import('/src/store/useDawStore.ts');
      const {dawAudioEngine,lowLightClipInSource}=await import('/src/audio/DawAudioEngine.ts');
      const s=useDawStore.getState();
      const names=s.playlistClips.filter(c=>lowLightClipInSource(c,s.lowLightSource)).map(c=>c.name);
      const wav=await dawAudioEngine.exportArrangementWav();
      const samples=new Int16Array(await wav.slice(44).arrayBuffer());
      let peak=0; for(const sample of samples) peak=Math.max(peak,Math.abs(sample));
      return { names, peak, bpm:s.bpm, waveform:s.playlistClips.filter(c=>c.lowLightOriginal).every(c=>c.waveformPeaks.some(n=>n>0)) };
    });
    const editable = await audio();
    assert.equal(editable.bpm,92);
    assert.equal(editable.waveform,true);
    assert.equal(editable.names.length,12);
    assert.ok(editable.peak>100 && editable.peak<32767);
    await owner.getByRole('button',{name:'Originele stems',exact:true}).click();
    const original = await audio();
    assert.deepEqual(original.names,['Original · Drums','Original · Keys','Original · Sub Bass','Original · Percussion']);
    assert.ok(original.peak>100 && original.peak<32767);
    await owner.getByRole('button',{name:'Beide',exact:true}).click();
    assert.equal(await owner.getByRole('button',{name:'Beide',exact:true}).getAttribute('aria-pressed'),'true');
    const both = await owner.evaluate(async()=>{
      const {useDawStore}=await import('/src/store/useDawStore.ts');
      const {dawAudioEngine,lowLightClipInSource}=await import('/src/audio/DawAudioEngine.ts');
      const s=useDawStore.getState();
      const names=s.playlistClips.filter(c=>lowLightClipInSource(c,s.lowLightSource)).map(c=>c.name);
      const random=Math.random;
      const render=async()=>{
        // Use the same reverb impulse for each render, so differences come from the actual layers.
        let seed=52;
        Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
        const wav=await dawAudioEngine.exportArrangementWav();
        return new Int16Array(await wav.slice(44,44+44100*4).arrayBuffer());
      };
      try {
        const mixed=await render();
        useDawStore.setState({playlistClips:s.playlistClips.map(c=>c.lowLightOriginal ? {...c,muted:true} : c)});
        const withoutStems=await render();
        useDawStore.setState({playlistClips:s.playlistClips.map(c=>c.type==='pattern' ? {...c,muted:true} : c)});
        const withoutPatterns=await render();
        let deltaStems=0,deltaPatterns=0,peak=0;
        for(let i=0;i<mixed.length;i++){
          deltaStems+=Math.abs(mixed[i]-withoutStems[i]);
          deltaPatterns+=Math.abs(mixed[i]-withoutPatterns[i]);
          peak=Math.max(peak,Math.abs(mixed[i]));
        }
        return {names,deltaStems,deltaPatterns,peak,masterVolumeDb:s.masterVolumeDb};
      } finally {
        Math.random=random;
        useDawStore.setState({playlistClips:s.playlistClips});
      }
    });
    assert.equal(both.names.length,16);
    assert.ok(both.deltaStems>10000 && both.deltaPatterns>10000 && both.peak>100 && both.peak<32767);
    assert.equal(both.masterVolumeDb,-3);
    await owner.getByRole('button',{name:'Bewerkbare versie',exact:true}).click();
    // Simulate an existing saved copy from the preceding deployment, with a custom note adjustment.
    const legacyId=await owner.evaluate(async()=>{
      const {useDawStore}=await import('/src/store/useDawStore.ts');
      const s=useDawStore.getState();
      const stems=s.playlistClips.filter(c=>c.lowLightOriginal);
      useDawStore.setState({
        playlistClips:stems.map((c,i)=>({...c,id:'low-light-private-'+i,lowLightOriginal:undefined,startBar:i===0?2:1})),
        lowLightSource:undefined,pianoRollNotes:[],stepPatterns:[],
      });
      const oldId=s.saveCurrentProject('Low Light 92',true).project.id;
      useDawStore.setState({
        playlistClips:s.playlistClips.filter(c=>!c.lowLightOriginal),stepPatterns:s.stepPatterns,
        playlistTracks:s.playlistTracks.filter(t=>!t.name.startsWith('Original ·')),
        lowLightSource:undefined,
        pianoRollNotes:s.pianoRollNotes.map((n,i)=>i===0?{...n,velocity:.41}:n),
      });
      return {id:s.saveCurrentProject('Low Light 92 Editable',true).project.id,oldId};
    });
    await owner.goto(origin+'/?production');
    await owner.getByRole('button',{name:/Open Project Manager.*Low Light 92\.flp/}).waitFor({timeout:15000});
    await owner.getByRole('group',{name:'Low Light weergave'}).waitFor({timeout:15000});
    const migrated=await owner.evaluate(async()=>{
      const {useDawStore}=await import('/src/store/useDawStore.ts');
      const s=useDawStore.getState();
      return {id:s.activeProjectId,velocity:s.pianoRollNotes[0].velocity,count:s.savedProjects.length,originalBar:s.playlistClips.find(c=>c.id==='low-light-original-0').startBar,archive:s.savedProjects[0].sourceArchives[0].id};
    });
    assert.deepEqual(migrated,{id:legacyId.id,velocity:.41,count:1,originalBar:2,archive:legacyId.oldId});
    assert.equal(requests,8);
    const cutoff=owner.getByRole('slider',{name:'Filter Cutoff point 2',exact:true});
    const oldCutoff=Number(await cutoff.getAttribute('aria-valuenow'));
    await cutoff.focus();
    await owner.keyboard.press('ArrowDown');
    assert.equal(Number(await cutoff.getAttribute('aria-valuenow')), oldCutoff-5);
    await owner.keyboard.press('F7');
    await owner.getByLabel('Piano Roll instrument').selectOption('sub');
    assert.ok(await owner.locator('[data-piano-note]').count()>28);
    await owner.keyboard.press('F6');
    await owner.getByRole('button',{name:'Open pad settings for Kick',exact:true}).click();
    await owner.getByRole('button',{name:'Open pad settings for Snare',exact:true}).click();
    assert.equal(await owner.getByRole('region',{name:/Pad editor/}).count(),2);
    await owner.getByRole('slider',{name:'Kick pad volume',exact:true}).fill('0.61');
    await owner.getByRole('button',{name:'Close pad editor Kick',exact:true}).click();
    assert.equal(await owner.getByRole('region',{name:'Pad editor Snare',exact:true}).count(),1);
    await owner.getByRole('textbox',{name:'Pattern name',exact:true}).fill('iPhone Pocket');
    await owner.getByRole('button',{name:'Send to Playlist',exact:true}).click();
    await owner.getByText('iPhone Pocket',{exact:true}).waitFor();
    const native=await owner.evaluate(async()=>{
      const {useDawStore}=await import('/src/store/useDawStore.ts');
      const {dawAudioEngine}=await import('/src/audio/DawAudioEngine.ts');
      const s=useDawStore.getState();
      const clip=s.playlistClips.find(c=>c.name==='iPhone Pocket');
      const notes=s.pianoRollNotes;
      const wav=await dawAudioEngine.exportArrangementWav();
      const samples=new Int16Array(await wav.slice(44).arrayBuffer());
      let peak=0; for(const sample of samples) peak=Math.max(peak,Math.abs(sample));
      // Audible difference from removing the MIDI and silencing a portion of the filter curve.
      useDawStore.setState({pianoRollNotes:notes.map(n=>({...n,muted:true})),
        playlistTracks:s.playlistTracks.map(t=>t.automationTarget==='cutoff'?{...t,automationPoints:[{bar:1,value:.08},{bar:19,value:.08}]}:t)});
      const altered=await dawAudioEngine.exportArrangementWav();
      const faded=new Int16Array(await altered.slice(44).arrayBuffer());
      const delta=samples.slice(0,44100).reduce((sum,a,i)=>sum+Math.abs(a-faded[i]),0);
      useDawStore.setState({pianoRollNotes:notes,playlistTracks:s.playlistTracks});
      s.saveCurrentProject(s.activeProjectName,false);
      return { bar:clip.startBar, linked:s.stepPatterns.some(p=>p.id===clip.patternId), peak, delta,
        oldSaved:s.savedProjects.some(p=>p.name==='Low Light 92') && !s.savedProjects.some(p=>p.name==='Low Light 92 Editable')};
    });
    assert.ok(native.linked && native.bar>=17 && native.peak>100 && native.peak<32767 && native.delta>10000 && native.oldSaved);
    await owner.reload();
    await owner.getByRole('button',{name:/Open Project Manager.*Low Light 92\.flp/}).waitFor();
    await owner.getByText('iPhone Pocket',{exact:true}).waitFor();
    const guest=await browser.newPage();
    await guest.route('**/api/studio/audio/**', route=>{assert.fail('Guest requested private audio: '+route.request().url());});
    await guest.goto(origin+'/?production');
    assert.equal(await guest.evaluate(async()=>{
      const {useDawStore}=await import('/src/store/useDawStore.ts');
      return useDawStore.getState().playlistClips.length;
    }),1);
  } finally { await browser?.close(); await server.close(); }
});
