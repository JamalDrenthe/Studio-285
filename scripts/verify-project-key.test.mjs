import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'vite';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');
test('real local spectral analysis refuses noise and silence and uses multiple independent tone fixtures', {timeout:90000},async()=>{
 const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
 let browser;
 try{
  await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio']});
  const page=await browser.newPage();await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());await page.goto(origin);
  const result=await page.evaluate(async()=>{
   const {analyzeProject}=await import('/src/audio/projectKey/project.ts');
   const {noteHistogram}=await import('/src/audio/projectKey/estimate.ts');
   const library=new Map(),notes=[60,60,60,60,64,64,67,67,67,62,65,69,71];
   for(const [i,pitch] of notes.entries()){
    const b=new AudioBuffer({length:96000,sampleRate:48000,numberOfChannels:1}),x=b.getChannelData(0),f=440*2**((pitch-69)/12);
    for(let n=0;n<x.length;n++)x[n]=.09*Math.sin(n*2*Math.PI*f/b.sampleRate);
    library.set(String(i),b);
   }
   const signal=new AbortController().signal;
   const source=id=>({id,offset:0,length:2,gain:1});
   const resolve=async id=>library.get(id);
   const known=await analyzeProject({sources:[...library.keys()].map(source),midi:noteHistogram()},resolve,signal);
   const silent=new AudioBuffer({length:96000,sampleRate:48000,numberOfChannels:1}),noise=new AudioBuffer({length:96000,sampleRate:48000,numberOfChannels:1});
   let seed=5;const x=noise.getChannelData(0);for(let n=0;n<x.length;n++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;x[n]=.1*(seed/2147483648-1);}
   library.set('silence',silent);library.set('noise',noise);
   const unknown=await analyzeProject({sources:[source('silence'),source('noise')],midi:noteHistogram()},resolve,signal);
   const one=await analyzeProject({sources:[source('0')],midi:noteHistogram()},resolve,signal);
   return {known,unknown,one};
  });
  console.log(result);
  assert.equal(result.known.root,0);
  assert.equal(result.known.mode,'major');
  assert.equal(result.known.analysis.kind,'audio');
  assert.ok(result.known.analysis.sources>3);
  assert.equal(result.unknown.mode,'chromatic');
  assert.equal(result.one.mode,'chromatic');
 }finally{await browser?.close();await server.close();}
});
test('key beside BPM and Mixer/Master beside Help work in both views; manual key syncs and survives reload',{timeout:90000},async()=>{
 const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});let browser;
 try{
  await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio']});
  const page=await browser.newPage({viewport:{width:1440,height:900}});await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  await page.goto(origin);await page.locator('footer').getByText('Ready',{exact:true}).waitFor();
  const btn=n=>page.getByRole('button',{name:n,exact:true});
  async function checkLayout(){
    for(const width of [320,390,768,1440]){
     await page.setViewportSize({width,height:900});
     // Compact views can scroll the studio shell when Playwright clicks a
     // control. Closing the dialog and resizing retains that scroll position,
     // so a raw viewport hit test may measure a point above the viewport.
     // Start each width at the same top-of-workspace position, then measure
     // the actual visible rectangle and hit target (not a synthetic click).
     const inherited=await page.evaluate(()=>{
      const key=document.querySelector('.jd-project-key');
      const nodes=[document.scrollingElement,...document.querySelectorAll('.v-studio,.studio-production')].filter(Boolean);
      return {keyTop:key?.getBoundingClientRect().top,scroll:nodes.map(n=>({className:n.className,top:n.scrollTop,left:n.scrollLeft}))};
     });
     await page.evaluate(async()=>{
      const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
      await frame();await frame();
      for(const node of [document.scrollingElement,...document.querySelectorAll('.v-studio,.studio-production')])
       if(node)node.scrollTo({top:0,left:0,behavior:'instant'});
      await frame();await frame();
     });
     const result=await page.evaluate(()=>{
      const keys=document.querySelectorAll('.jd-project-key'),menu=document.querySelector('.jd-command');
      const [m,x]=Array.from(menu.querySelectorAll('.jd-mixer-menu'));
      const help=menu.querySelector('.jd-help-menu');
      const signatures=[help,m,x].map(e=>{const s=getComputedStyle(e),b=e.getBoundingClientRect();return {size:s.fontSize,line:s.lineHeight,left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height};});
      const b=keys[0].getBoundingClientRect();
      const hit=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
      return {keyCount:keys.length,key:[b.left,b.right,b.top,b.bottom,b.width,b.height],viewport:[innerWidth,innerHeight],hit:!!hit&&keys[0].contains(hit),signatures,order:help.nextElementSibling===m&&m.nextElementSibling===x,overflow:document.documentElement.scrollWidth>innerWidth};
     });
     console.log('Key layout at '+width,JSON.stringify({inherited,result}));
     assert.equal(result.keyCount,1);assert.ok(result.key[0]>=0&&result.key[1]<=width+1&&result.key[2]>=0&&result.key[3]<=result.viewport[1]+1&&result.key[4]>0&&result.key[5]>0,JSON.stringify({inherited,result}));assert.ok(result.order);assert.ok(result.hit,'Key pointer target is not covered at '+width+': '+JSON.stringify({inherited,result}));
     for(const s of result.signatures){assert.equal(s.size,result.signatures[0].size);assert.equal(s.line,result.signatures[0].line);assert.ok(s.left>=0&&s.right<=width+1&&s.top>=0&&s.bottom<=result.viewport[1]+1&&s.width>0&&s.height>0,JSON.stringify({inherited,result}));}
     assert.ok(!result.overflow,JSON.stringify(result));
     await btn('Project key').click();
     const open=page.getByRole('dialog',{name:'Project key settings'});
     await open.waitFor();
     await open.getByRole('button',{name:'Close project key settings'}).click();
    }
  }
  await checkLayout();
  await btn('Project key').click();const dialog=page.getByRole('dialog',{name:'Project key settings'});
  await dialog.getByLabel('Key root').selectOption('9');await dialog.getByLabel('Key scale').selectOption('minor');await dialog.getByRole('button',{name:'Set manual key'}).click();
  assert.match(await btn('Project key').innerText(),/A min/);
  await btn('Mixer').click();const shared=page.getByRole('dialog',{name:'Shared mixer'});await shared.waitFor();await shared.getByRole('button',{name:'Close shared mixer'}).click();
  await btn('Master').click();await shared.getByRole('complementary',{name:'Master mixer inspector'}).waitFor();await shared.getByRole('button',{name:'Close shared mixer'}).click();
  await btn('Production').click();await page.locator('[data-studio-production]').waitFor();assert.match(await btn('Project key').innerText(),/A min/);
  await checkLayout();
  await page.locator('.jd-command').getByRole('button',{name:'Master',exact:true}).click();
  await page.getByRole('complementary',{name:'Master mixer inspector'}).waitFor();
  await page.locator('.jd-command').getByRole('button',{name:'Mixer',exact:true}).click();
  assert.ok(await page.getByLabel('Mixer editor',{exact:true}).isVisible());
  await page.goto(origin+'/?production');await btn('Project key').getByText('A min',{exact:true}).waitFor();
  await btn('Vocal Studio').click();
  await page.locator('.v-studio').waitFor();await btn('Project key').getByText('A min',{exact:true}).waitFor();
  await page.goto(origin);await btn('Project key').getByText('A min',{exact:true}).waitFor();
  await btn('Production').click();await page.locator('[data-studio-production]').waitFor();
  // Pure MIDI metadata from a weighted isolated note-class fixture. The
  // strict manual override stays in place even as the project changes.
  await page.evaluate(async()=>{
    const store=(await import('/src/store/useDawStore.ts')).useDawStore;
    const weights=[10,0,3,0,6,3,0,8,0,3,0,2];
    store.setState({pianoRollNotes:weights.flatMap((weight,i)=>weight?[{id:'key-test-'+i,pitch:60+i,startStep:i,durationSteps:weight,velocity:1,pan:0,release:.5,pitchFine:0,cutoff:.8,resonance:0,color:'#fff'}]:[])});
  });
  assert.match(await btn('Project key').innerText(),/A min/);
  await btn('Project key').click();await dialog.getByRole('button',{name:'Use automatic analysis'}).click();await dialog.getByRole('button',{name:'Close project key settings'}).click();
  await btn('Project key').getByText('C maj',{exact:true}).waitFor();
  await page.evaluate(async()=>{const store=(await import('/src/store/useDawStore.ts')).useDawStore;store.setState({pianoRollNotes:store.getState().pianoRollNotes.map(n=>({...n,pitch:n.pitch+2}))});});
  await btn('Project key').getByText('D maj',{exact:true}).waitFor();
  await btn('Vocal Studio').click();await btn('Project key').getByText('D maj',{exact:true}).waitFor();
 }finally{await browser?.close();await server.close();}
});
