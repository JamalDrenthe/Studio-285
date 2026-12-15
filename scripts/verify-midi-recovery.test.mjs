import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { session, track } from '../src/vocal/model.ts';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');

for (const scenario of ['normal','slow','offline','cancel']) test({
 normal:'An older local Vocal session recovers MIDI without changing WAV placement',
 slow:'Production keeps MIDI when private lookup takes longer than the old timeout',
 offline:'An explicit choice opens WAV-only Production if private MIDI is unavailable',
 cancel:'The user can cancel waiting without leaving Vocal Studio',
}[scenario], {timeout:60000},async()=>{
 const p=session();
 p.name='Recovery fixture';p.bpm=128;
 p.tracks=[track('Bass',0,'Flat')];
 p.clips=[{id:'identical-clip',asset:'backed-up-audio',track:p.tracks[0].id,name:'Bass',start:1,length:1,offset:0,trim:0,fadeIn:0,fadeOut:0,muted:false}];
 const midi=[{name:'Bass',sample:{id:'b'.repeat(64),name:'Bass one shot',root:36},notes:[[36,0,90,10,20]]}];
 const cached={id:'fixture',kind:'session',name:p.name+' · MIDI',
  payload:JSON.stringify({p:{...p,midiOverlays:midi},files:[{asset:p.clips[0].asset,parts:['not-downloaded']} ]})};
 const file=Buffer.from(JSON.stringify({p,files:[{asset:p.clips[0].asset,channels:1,rate:48000,frames:48000}]}));
 const header=Buffer.alloc(8);header.write('S285');header.writeUInt32LE(file.length,4);
 const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false},plugins:[{
  name:'synthetic-cloud-midi-recovery',enforce:'pre',transform(code,id){
    if(!id.endsWith('/src/firebase/studioCloud.ts'))return;
    return code.replace('export const watchStudioAccount =','const _realWatchStudioAccount =')
      .replace('export async function findPrivateStarter(', 'async function _realFindPrivateStarter(')
      +`\nexport const watchStudioAccount=cb=>{queueMicrotask(()=>cb({uid:'synthetic',email:'info@jamaldrenthe.com',emailVerified:true}));return ()=>{}};\n
         export const findPrivateStarter=async(uid,name)=>{if(name!==${JSON.stringify(cached.name)})return [];if(${scenario==="offline"})throw Error("synthetic offline");if(${scenario!=="normal"})await new Promise(r=>setTimeout(r,3700));return [${JSON.stringify(cached)}];};`;
  },
 }]});
 let browser;
 try {
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio']});
  const page=await browser.newPage({viewport:{width:1600,height:950}});
  page.setDefaultTimeout(9000);
  let downloads=0;
  await page.route('**/*',r=>{
    if(r.request().url().includes('/api/studio/audio'))downloads++;
    return r.request().url().startsWith(origin)?r.continue():r.abort();
  });
  const button=name=>page.getByRole('button',{name,exact:true});
  await page.goto(origin);
  await button('Midnight Session').click();
  await page.locator('input[accept=".s285"]').setInputFiles({name:'Test.s285',mimeType:'application/octet-stream',
    buffer:Buffer.concat([header,file,Buffer.alloc(48000*4)])});
  if(scenario==='normal') await page.locator('footer').getByText('MIDI recovered from private backup. Your WAV clips are unchanged.',{exact:true}).waitFor();
  await button('Production').click();
  if(scenario==='slow') await page.getByText('Looking for MIDI in your private backup…',{exact:true}).waitFor();
  if(scenario==='cancel') {
    await button('Stay in Vocal Studio').click();
    await button('Production').waitFor();
    assert.equal(await page.locator('.v-midi-switch').count(),0);
    assert.equal(downloads,0);
    return;
  }
  if(scenario==='offline') {
    await page.getByText('MIDI is not available yet. Your WAV clips are ready.',{exact:true}).waitFor();
    await button('Open Production without MIDI').click();
  }
  await page.locator('[data-audio-waveform]').waitFor();
  assert.equal(await page.locator('[data-playlist-clip]').count(),scenario==='offline'?1:2);
  assert.equal(downloads,0);
  const state=await page.evaluate(async()=>{
    const s=(await import('/src/store/useDawStore.ts')).useDawStore.getState();
    return {start:s.playlistClips.find(c=>c.type==='audio').startBar,notes:s.pianoRollNotes.length};
  });
  assert.equal(state.notes,scenario==='offline'?0:1);
  assert.ok(Math.abs((state.start-1)*240/128-1)<1e-8);
 }finally{await browser?.close();await server.close();}
});
