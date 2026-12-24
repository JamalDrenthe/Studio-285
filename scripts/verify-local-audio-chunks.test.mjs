import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('local audio storage preserves legacy stores, chunks large tracks and preserves atomic session imports', {timeout: 150_000}, async () => {
  const server = await createServer({server: {host: '127.0.0.1', port: 0}, plugins: [{name:'empty-storage-test-page', configureServer(s){s.middlewares.use('/_storage_test',(_req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>Local storage test</title>');});}}]});
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  let browser;
  try {
    browser = await pw.chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio']});
    const page = await browser.newPage();
    await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
    await page.goto(origin+'/_storage_test');
    const result = await page.evaluate(async () => {
      const open = version => new Promise((resolve,reject)=>{
        const request=indexedDB.open('Studio285-vocal',version);
        request.onerror=()=>reject(request.error);
        request.onupgradeneeded=()=>{for(const store of ['audio','sessions','presets']) request.result.createObjectStore(store);};
        request.onsuccess=()=>resolve(request.result);
      });
      const old=await open(1);
      await new Promise((resolve,reject)=>{
        const tx=old.transaction(['audio','sessions','presets'],'readwrite');
        tx.objectStore('audio').put({channels:[new Float32Array([0,.125,-.25])],rate:44100},'legacy-audio');
        tx.objectStore('sessions').put({name:'Existing session'},'legacy-session');
        tx.objectStore('presets').put({name:'Existing preset'},'legacy-preset');
        tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
      });
      old.close();
      const {storeAudio, readVocalAudio, readVocalSession, presets, savePass, pack, unpack, restore, sessions}=await import('/src/vocal/storage.ts');
      const {session}=await import('/src/vocal/model.ts');
      const legacy=await readVocalAudio('legacy-audio');
      if(legacy.length!==3||legacy.sampleRate!==44100||legacy.getChannelData(0)[2]!==-.25)throw Error('Legacy PCM changed');
      if((await readVocalSession('legacy-session')).name!=='Existing session'||(await presets())[0].name!=='Existing preset')throw Error('Legacy data changed');
      const frames=18_000_001, indices=[0,1_799_999,1_800_000,3_600_000,frames-1];
      let large=new AudioBuffer({length:frames,numberOfChannels:2,sampleRate:48000});
      for(let c=0;c<2;c++)indices.forEach((i,n)=>large.getChannelData(c)[i]=(c?1:-1)*(n+1)/16);
      await storeAudio('large-audio',large); large=null;
      let actual=await readVocalAudio('large-audio');
      if(actual.length!==frames||actual.sampleRate!==48000||actual.numberOfChannels!==2)throw Error('Long audio metadata changed');
      for(let c=0;c<2;c++){
        const x=actual.getChannelData(c);
        // Verify every float, including zero gaps and chunk boundaries.
        for(let i=0;i<frames;i++) {const n=indices.indexOf(i);const expected=n<0?0:(c?1:-1)*(n+1)/16;if(x[i]!==expected)throw Error('Long audio sample changed');}
      }
      const largeSession=session();largeSession.name='Large portable session';
      largeSession.clips=[{id:'large',track:largeSession.tracks[0].id,asset:'large-audio',name:'Large track',start:0,length:frames/48000,offset:0,trim:0,muted:false,fadeIn:0,fadeOut:0}];
      let portable=new File([pack(largeSession,new Map([['large-audio',actual]]))],'large.s285');
      actual=null;
      const imported=await unpack(portable);portable=null;
      let importedAudio=(await restore(imported)).get(imported.clips[0].asset);
      if(importedAudio.length!==frames||importedAudio.numberOfChannels!==2||importedAudio.sampleRate!==48000)throw Error('Large portable metadata changed');
      for(let c=0;c<2;c++){
        const x=importedAudio.getChannelData(c);
        for(let i=0;i<frames;i++){const n=indices.indexOf(i);const expected=n<0?0:(c?1:-1)*(n+1)/16;if(x[i]!==expected)throw Error('Large portable sample changed');}
      }
      importedAudio=null;
      const db=await open(1);
      const inspect = stores => new Promise((resolve,reject)=>{
        const tx=db.transaction(stores,'readonly');const audio=tx.objectStore('audio').getAllKeys();const chunks=tx.objectStore('audio').getAllKeys();const meta=tx.objectStore('audio').get('large-audio');
        tx.oncomplete=()=>resolve({audio:audio.result.filter(k=>typeof k==='string'),chunks:chunks.result.filter(Array.isArray),meta:meta.result});tx.onabort=()=>reject(tx.error);
      });
      const first=await inspect(['audio']);
      const largeParts=first.chunks.filter(k=>k[0]==='large-audio');
      if(largeParts.length!==22||first.meta.format!==2||first.meta.chunkFrames!==1_800_000)throw Error('Expected 22 bounded chunks');
      const small=new AudioBuffer({length:48000,numberOfChannels:1,sampleRate:48000});small.getChannelData(0)[47999]=.0625;
      const p=session();p.name='Saved pass';
      p.clips=[{id:'one',track:p.tracks[0].id,asset:'pass',name:'Pass',start:0,length:1,offset:0,trim:0,muted:false,fadeIn:0,fadeOut:0}];
      await savePass(p,'pass',small);
      if((await readVocalSession(p.id)).name!==p.name||(await readVocalAudio('pass')).getChannelData(0)[47999]!==.0625)throw Error('Atomic pass did not reopen');
      const copy=await unpack(new File([pack(p,new Map([['pass',small]]))],'valid.s285'));
      if((await restore(copy)).get(copy.clips[0].asset).getChannelData(0)[47999]!==.0625)throw Error('Portable session import failed');
      const malformed=session();malformed.clips=[{...p.clips[0],id:'first',track:malformed.tracks[0].id,asset:'first'},{...p.clips[0],id:'second',track:malformed.tracks[1].id,asset:'second'}];
      const bad=new AudioBuffer({length:48000,numberOfChannels:1,sampleRate:48000});bad.getChannelData(0)[47_999]=NaN;
      const before=await inspect(['audio']);let rejected=false;
      try{await unpack(new File([pack(malformed,new Map([['first',small],['second',bad]]))],'bad.s285'));}catch(e){rejected=String(e).includes('Invalid audio data');}
      const after=await inspect(['audio']);
      if(!rejected||JSON.stringify(before.audio)!==JSON.stringify(after.audio)||JSON.stringify(before.chunks)!==JSON.stringify(after.chunks))throw Error('Malformed portable import did not roll back staged assets');
      // Replacing an asset must delete only its old chunks.
      await storeAudio('large-audio',small);
      const replaced=await inspect(['audio']);
      if(replaced.chunks.filter(k=>k[0]==='large-audio').length!==0||(await readVocalAudio('large-audio')).length!==48000)throw Error('Stale chunks after replacement');
      const preserved=(await sessions()).some(s=>s.name==='Existing session');
      db.close();
      return {frames,bytes:frames*8,chunks:largeParts.length,preserved};
    });
    assert.deepEqual(result,{frames:18_000_001,bytes:144_000_008,chunks:22,preserved:true});
  } finally {await browser?.close();await server.close();}
});
