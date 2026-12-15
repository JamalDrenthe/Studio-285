import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deflateRawSync, crc32 } from 'node:zlib';
import { createServer } from 'vite';
import { inspectStudioZip } from '../src/utils/studioZip.ts';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const sample='a'.repeat(64);

function wav(frames, frequency) {
  const b=Buffer.alloc(44+2*frames);
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);
  b.writeUInt32LE(48000,24);b.writeUInt32LE(96000,28);b.writeUInt16LE(2,32);
  b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(frames*2,40);
  for(let i=0;i<frames;i++) b.writeInt16LE(Math.floor(3600*Math.sin(i/48000*2*Math.PI*frequency)),44+2*i);
  return b;
}
function midi(){
  const data=Buffer.from([0,144,36,110,0x83,0x60,128,36,64,0,144,40,90,0x83,0x60,128,40,64,0,255,47,0]);
  const head=Buffer.from([77,84,104,100,0,0,0,6,0,0,0,1,1,224,77,84,114,107,0,0,0,data.length]);
  return Buffer.concat([head,data]);
}
function zip(entries, badCrc=false){
  const files=[],central=[];
  let offset=0;
  for(const [name,bytes] of entries){
    const filename=Buffer.from(name), packed=deflateRawSync(bytes), crc=crc32(bytes)^(badCrc?1:0);
    const local=Buffer.alloc(30),record=Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(8,8);
    local.writeUInt32LE(crc>>>0,14);local.writeUInt32LE(packed.length,18);local.writeUInt32LE(bytes.length,22);
    local.writeUInt16LE(filename.length,26);
    record.writeUInt32LE(0x02014b50);record.writeUInt16LE(20,4);record.writeUInt16LE(20,6);record.writeUInt16LE(8,10);
    record.writeUInt32LE(crc>>>0,16);record.writeUInt32LE(packed.length,20);record.writeUInt32LE(bytes.length,24);
    record.writeUInt16LE(filename.length,28);record.writeUInt32LE(offset,42);
    offset+=local.length+filename.length+packed.length;
    files.push(local,filename,packed); central.push(record,filename);
  }
  const end=Buffer.alloc(22),directory=Buffer.concat(central);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);
  end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...files,directory,end]);
}

test('ZIP extraction verifies CRC and rejects traversal', async()=>{
  const entries=[['stems/Bass.wav',wav(512,80)]];
  const [stem]=await inspectStudioZip(new Blob([zip(entries)]));
  assert.equal(stem.name,'Bass.wav');
  assert.equal(Buffer.from(await (await stem.read()).arrayBuffer()).compare(entries[0][1]),0);
  const [broken]=await inspectStudioZip(new Blob([zip(entries,true)]));
  await assert.rejects(broken.read(),/CRC/);
  await assert.rejects(inspectStudioZip(new Blob([zip([['../Bass.wav',wav(512,80)]])])),/path/);
});

test('ZIP produces WAV waves and Spliced MIDI in Playlist, Rack, Piano Roll and Vocal Studio', {timeout:60000}, async()=>{
  // Replace only the private catalog/sample boundary. All import, matching, state and audio code is real.
  const buffer=JSON.stringify([...wav(9600,110)]);
  const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false},plugins:[{
    name:'synthetic-spliced-catalog',
    enforce:'pre',
    transform(code,id){
      if(!id.endsWith('/src/firebase/studioCloud.ts'))return;
      return code.replace('export async function fetchPrivateMidiSample(', 'async function _realFetchPrivateMidiSample(')
        .replace('export const canUsePrivateMidiSample =','const _realCanUsePrivateMidiSample =')
        .replace('export async function privateMidiCatalog(', 'async function _realPrivateMidiCatalog(')
        + `\nexport const canUsePrivateMidiSample=()=>true;
          export async function fetchPrivateMidiSample(id) {
            if(id!==${JSON.stringify(sample)}) throw Error('Wrong sample selected');
            return Uint8Array.from(${buffer}).buffer;
          }
          export async function privateMidiCatalog(){
            return [{id:${JSON.stringify(sample)},path:'Pack/Bass_one_shot_C2.wav',bytes:19244}];
          }`;
    },
  }]});
  let browser;
  try {
    await server.listen();
    const origin='http://127.0.0.1:'+server.httpServer.address().port;
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--mute-audio']});
    const page=await browser.newPage({viewport:{width:1600,height:960}});
    await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
    await page.addInitScript(()=>{
      window.testMidiStarts=0;
      const start=AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start=function(...args){
        if(this.buffer?.duration>.19&&this.buffer.duration<.21) window.testMidiStarts++;
        return start.apply(this,args);
      };
    });
    const button=name=>page.getByRole('button',{name,exact:true});
    await page.goto(origin);
    await button('Midnight Session').click();
    await page.locator('input[accept=".zip,application/zip"]').setInputFiles({
      name:'ZIP Test.zip',mimeType:'application/zip',buffer:zip([
        ['Bass.wav',wav(96000,220)],['Bass.mid',midi()],['Vocals.wav',wav(96000,440)],
      ]),
    });
    await page.locator('[data-vocal-midi="Bass"]').waitFor();
    assert.equal(await page.locator('.v-clip:not(.v-midi-clip)').count(),2);
    assert.equal(await button('Mute MIDI Bass').getAttribute('aria-pressed'),'false');
    await button('Production').click();
    await page.waitForFunction(()=>document.querySelectorAll('[data-audio-waveform]').length===2);
    assert.equal(await page.locator('[data-playlist-clip]').count(),3);
    await page.keyboard.press('F6');
    await page.getByText('Bass_one_shot_C2.wav',{exact:true}).waitFor();
    await button('Mute Bass MIDI').click();
    await button('Unmute Bass MIDI').click();
    await button('Piano Roll Bass').click();
    assert.equal(await page.getByLabel('MIDI pattern').locator('option:checked').innerText(),'Bass');
    await page.getByText(/2 Notes.*Bass_one_shot_C2/).waitFor();
    await button('Play arrangement').click();
    await page.waitForFunction(()=>window.testMidiStarts>=1);
    await button('Stop playback').click();
    await button('← Vocal Studio').click();
    await page.locator('[data-vocal-midi="Bass"]').waitFor();
    assert.equal(await button('Mute MIDI Bass').getAttribute('aria-pressed'),'false');
    const before=await page.evaluate(()=>window.testMidiStarts);
    await page.getByTitle('Play / pause · Space',{exact:true}).click();
    await page.waitForFunction(n=>window.testMidiStarts>n,before);
  } finally{
    await browser?.close();
    await server.close();
  }
});
