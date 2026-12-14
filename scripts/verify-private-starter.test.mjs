import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('private starter loads four editable tracks, leaves guest demo and saved work intact', {timeout: 60000}, async () => {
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
      .replaceAll('onAuthStateChanged(auth, cb)','(queueMicrotask(()=>cb(fixture)),()=>{})')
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
    await owner.getByText('Percussion',{exact:true}).first().waitFor({timeout:15000});
    const result=await owner.evaluate(async()=>{
      const {useDawStore}=await import('/src/store/useDawStore.ts');
      const s=useDawStore.getState();
      const {dawAudioEngine}=await import('/src/audio/DawAudioEngine.ts');
      const wav=await dawAudioEngine.exportArrangementWav();
      const samples=new Int16Array(await wav.slice(44).arrayBuffer());
      let peak=0; for(const sample of samples) peak=Math.max(peak,Math.abs(sample));
      s.createNewBlankProject('Keep my arrangement');
      return { peak, names:s.playlistClips.map(c=>c.name), bpm:s.bpm, waveform:s.playlistClips.every(c=>c.waveformPeaks.some(n=>n>0)) };
    });
    assert.ok(result.peak > 100 && result.peak < 32767);
    assert.deepEqual(result.names,['Drums','Keys','Sub Bass','Percussion']);
    assert.equal(result.bpm,92);
    assert.equal(result.waveform,true);
    await owner.goto(origin+'/?production');
    await owner.getByRole('button',{name:/Open Project Manager.*Keep my arrangement/}).waitFor();
    assert.equal(requests,8);
    const guest=await browser.newPage();
    await guest.route('**/api/studio/audio/**', route=>{assert.fail('Guest requested private audio: '+route.request().url());});
    await guest.goto(origin+'/?production');
    assert.equal(await guest.evaluate(async()=>{
      const {useDawStore}=await import('/src/store/useDawStore.ts');
      return useDawStore.getState().playlistClips.length;
    }),1);
  } finally { await browser?.close(); await server.close(); }
});
