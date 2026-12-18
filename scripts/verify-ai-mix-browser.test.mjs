import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const require=createRequire(import.meta.url);
const { chromium }=require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

test('Production AI Mix and chat share a proposed mix, preview, accept and one-step undo', {timeout:30000}, async()=>{
  const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false},plugins:[{
    name:'studio-local-test-identity',enforce:'pre',transform(code,id){
      if(!id.endsWith('/src/firebase/studioCloud.ts'))return;
      return code.replace(/export async function studioMixToken\(\) \{[\s\S]*?\n\}/,
        'export async function studioMixToken() { return "local-browser-test"; }')
        .replace(/^export const watchStudioUser = .*$/m,'export const watchStudioUser = cb => { cb({uid:"browser-studio-user",email:null}); return ()=>{}; };');
    },
  }]});
  let browser;
  try {
    await server.listen();
    const origin='http://127.0.0.1:'+server.httpServer.address().port;
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--autoplay-policy=no-user-gesture-required','--mute-audio']});
    const page=await browser.newPage({viewport:{width:1366,height:900}});
    page.setDefaultTimeout(7500);
    const requests=[];
    await page.route('**/*',r=>r.request().url().startsWith(origin)||r.request().url().startsWith('blob:')?r.continue():r.abort());
    let configured=false;
    const fakeKey='AQ.'+'k'.repeat(30);
    await page.route('**/api/studio/copilot',async route=>{
      const method=route.request().method();
      if(method==='PUT'){assert.deepEqual(route.request().postDataJSON(),{key:fakeKey,paid:true});configured=true;}
      if(method==='DELETE')configured=false;
      if(method==='POST'){assert.deepEqual(route.request().postDataJSON(),{message:'Wat is een high pass?'});return route.fulfill({json:{text:'Een high pass laat hoge frequenties door.'}});}
      return route.fulfill({json:{configured}});
    });
    await page.route('**/api/studio/mix',async route=>{
      const data=route.request().postDataJSON();requests.push(data);
      assert.equal(data.channels.length,1);
      assert.equal(data.channels[0].role,'vocal');
      assert.ok(data.channels[0].rms>-30&&data.channels[0].rms<-5);
      assert.deepEqual(Object.keys(data.channels[0]).sort(),['fader','id','peak','rms','role']);
      await route.fulfill({json:{summary:'Lokale testmix',edits:[{id:data.channels[0].id,level:2,low:-1,mid:0,high:0,threshold:-18,ratio:2,reverb:.05,delay:0}]}});
    });
    await page.goto(origin);
    const button=name=>page.getByRole('button',{name,exact:true});
    await button('Production').click();
    const base=await page.evaluate(async()=>{
      const {useDawStore:store}=await import('/src/store/useDawStore.ts');
      const {dawAudioEngine:engine}=await import('/src/audio/DawAudioEngine.ts');
      store.getState().createNewBlankProject('Local AI Mix');
      const ctx=engine.init();
      const tone=ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate);
      for(let i=0;i<tone.length;i++)tone.getChannelData(0)[i]=.2*Math.sin(i/23);
      engine.retainLinkedVocalAudio(new Map([['playlist:vocal:local-test-mix',tone]]));
      const s=store.getState(), channel=s.mixerChannels[0];
      const track={...s.playlistTracks[0],name:'Not sent to Gemini',category:'vocal',muted:false,solo:false,mixerInsert:channel.id};
      store.setState({playlistTracks:[track],playlistClips:[{id:'one',name:'Private name',trackId:track.id,type:'audio',startBar:1,lengthBars:1,color:'#00ff00',audioAssetId:'playlist:vocal:local-test-mix'}]});
      return {id:channel.id,gain:channel.volumeDb};
    });
    const read=()=>page.evaluate(async id=>{
      const {useDawStore:store}=await import('/src/store/useDawStore.ts');
      const s=store.getState(), ch=s.mixerChannels.find(c=>c.id===id);
      return {level:ch.volumeDb,ratio:ch.compressor.ratio,clip:s.playlistClips[0].id};
    },base.id);
    await page.getByRole('tab',{name:/Mixer/}).click();
    const before=await read();
    await button('AI MIX CO PILOT').click();
    await button('B · Beluister voorstel').click();
    assert.deepEqual(await read(),before);
    await button('Verwerpen').click();
    assert.deepEqual(await read(),before);
    const goal=page.getByRole('textbox',{name:'Beschrijf je mixdoel'});
    await goal.fill('Mix mijn vocal vooraan');await button('Maak voorstel').click();
    await button('Accepteren').click();
    const after=await read();
    assert.equal(after.level,Math.min(10,base.gain+2));
    assert.equal(after.ratio,2);assert.equal(after.clip,before.clip);
    await button('Ongedaan maken').click();assert.deepEqual(await read(),before);
    assert.equal(requests.length,2);
    assert.match(requests[1].goal,/vocal vooraan/);
    assert.ok(requests.every(input=>!input.audioWav));
    await page.getByRole('checkbox',{name:/Stuur één stereofragment/}).check();
    await button('Maak mixvoorstel').click();
    await button('Verwerpen').click();
    const sent=Buffer.from(requests[2].audioWav,'base64');
    assert.equal(sent.toString('ascii',0,4),'RIFF');
    assert.equal(sent.readUInt32LE(24),24000);
    assert.ok(sent.length<=44+8*24000*4);
    await button('Auto Mix lokaal').click();
    await page.getByText('Lokale Auto Mix: faders gebalanceerd',{exact:false}).waitFor();
    assert.equal(requests.length,3);
    await button('Accepteren').click();
    assert.equal((await read()).ratio,before.ratio);
    await button('Ongedaan maken').click();
    assert.deepEqual(await read(),before);


    await button('Sluit AI Mix').click();
    await button('Open Co-Pilot chat').click();
    const chat=page.getByRole('region',{name:'Studio Co-Pilot chat'});
    await chat.waitFor();
    assert.equal(await chat.getAttribute('aria-modal'),null);
    const desk=await chat.boundingBox(); assert.ok(desk.x>900&&desk.y>100);
    await page.setViewportSize({width:390,height:844});
    const mobile=await chat.boundingBox(); assert.ok(mobile.x>=0&&mobile.x+mobile.width<=390);
    await button('Gemini instellingen').click();
    await page.getByLabel('Gemini API sleutel',{exact:true}).fill(fakeKey);
    await page.getByRole('checkbox',{name:/Facturering staat aan/}).check();
    await button('Gemini sleutel opslaan').click();
    await page.getByText('Sleutel versleuteld opgeslagen.',{exact:false}).waitFor();
    assert.equal(await page.getByLabel('Sleutel vervangen',{exact:true}).inputValue(),'');
    await button('Gemini instellingen').click();
    const question=page.getByRole('textbox',{name:'Vraag de Studio Co-Pilot'});
    await question.fill('Wat is een high pass?');await question.press('Enter');
    await page.getByText('Een high pass laat hoge frequenties door.',{exact:false}).waitFor();
    assert.equal(await page.locator('body').innerText().then(x=>x.includes(fakeKey)),false);
    await question.fill('Open Playlist');await button('Versturen').click();
    await page.locator('[data-active-view="playlist"]').waitFor();
    await button('Sluit Co-Pilot chat').click();await chat.waitFor({state:'hidden'});
    await button('Vocal Studio').click();
    await page.getByRole('banner',{name:'Vocal Studio project'}).waitFor();
    await button('Open Co-Pilot chat').click();
    await chat.getByText('Vocal Studio · Gemini Neon',{exact:true}).waitFor();
    await chat.getByText('Een high pass laat hoge frequenties door.',{exact:false}).waitFor();
    await button('Gemini instellingen').click();
    await button('Sleutel verwijderen').click();
    await page.getByText('De sleutel is uit Studio 285 verwijderd.',{exact:false}).waitFor();
  }finally{await browser?.close();await server.close();}
});
