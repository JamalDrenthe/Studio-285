import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {reserveMix} from '../server-support/studioMixBudget';
import {createMixHandler} from '../functions/api/studio/mix';
const payload={goal:'Vocal vooraan',channels:[{id:7,role:'vocal',rms:-18,peak:-6,fader:0}]};
const request=(content:unknown=payload)=>new Request('https://studio.example/api/studio/mix',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(content)});
const sqliteBudget=()=>{
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../cloudflare/studio-mix-budget/0001_usage.sql',import.meta.url),'utf8'));
  return {prepare:(sql:string)=>({bind:(...args:(string|number)[])=>({run:async()=>({
    success:true,meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}
  })})})};
};
const env={STUDIO_AI_MIX_ENABLED:'true',STUDIO_GEMINI_MIX_KEY:'test-placeholder',
  STUDIO_MIX_MONTHLY_CENTS:'500',STUDIO_MIX_BUDGET:sqliteBudget()};
const result={summary:'Vocal staat iets vooraan',edits:[{id:7,level:2,low:-1,mid:0,high:0,threshold:-19,ratio:2,reverb:0,delay:0}]};
test('plan usage is gated by account access and explicit server enablement',async()=>{
  const fail=async()=>{throw Error('must not fetch')};
  assert.equal((await createMixHandler(async()=>401,fail)(request(),env)).status,401);
  assert.equal((await createMixHandler(async()=>403,fail)(request(),env)).status,403);
  assert.equal((await createMixHandler(async()=>200,fail)(request(),{})).status,503);
  assert.equal((await createMixHandler(async()=>200,fail)(request({...payload,audio:'no'}),env)).status,400);
});
test('Gemini receives only metrics and a goal; malformed or out-of-range settings are rejected',async()=>{
  const handle=createMixHandler(async()=>200,async(url,params)=>{
    assert.match(String(url),/gemini-4-hydrogen:generateContent$/);
    const outgoing=JSON.parse(String(params?.body));
    assert.deepEqual(JSON.parse(outgoing.contents[0].parts[0].text),payload);
    assert.equal(outgoing.generationConfig.responseMimeType,'application/json');
    return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(result)}]}}]});
  });
  const reply=await handle(request(),env);
  assert.equal(reply.status,200);
  assert.deepEqual(await reply.json(),result);
  const bad=createMixHandler(async()=>200,async()=>Response.json({candidates:[{content:{parts:[{text:JSON.stringify({...result,edits:[{...result.edits[0],id:99}]})}]}}]}));
  assert.equal((await bad(request(),env)).status,502);
});

test('listening forwards only a verified bounded WAV after explicit client inclusion',async()=>{
  const length=24000;
  const bytes=Buffer.alloc(44+length*4);
  bytes.write('RIFF',0);bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);
  bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(2,22);
  bytes.writeUInt32LE(24000,24);bytes.writeUInt32LE(96000,28);bytes.writeUInt16LE(4,32);bytes.writeUInt16LE(16,34);
  bytes.write('data',36);bytes.writeUInt32LE(length*4,40);
  const audioWav=bytes.toString('base64');
  let calls=0;
  const handle=createMixHandler(async()=>200,async(_url,params)=>{
    calls++;
    const out=JSON.parse(String(params?.body));
    const parts=out.contents[0].parts;
    assert.deepEqual(JSON.parse(parts[0].text),payload);
    assert.deepEqual(parts[2],{inlineData:{mimeType:'audio/wav',data:audioWav}});
    return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(result)}]}}]});
  });
  assert.equal((await handle(request({...payload,audioWav}),env)).status,200);
  assert.equal((await handle(request({...payload,audioWav:'not audio'}),env)).status,400);
  assert.equal((await handle(request({...payload,audioWav:'Y'.repeat(1_100_000)}),env)).status,413);
  assert.equal(calls,1);
});

test('the actual SQL admits 40 requests across concurrent calls, then blocks until the Amsterdam month rolls over',async()=>{
  const db=sqliteBudget();
  const last=new Date('2026-12-31T22:59:59Z');
  const results=await Promise.all(Array.from({length:48},()=>reserveMix(db,'500',last)));
  assert.equal(results.filter(x=>x==='allowed').length,40);
  assert.equal(results.filter(x=>x==='exhausted').length,8);
  assert.equal(await reserveMix(db,'500',new Date('2026-12-31T23:00:00Z')),'allowed');
  assert.equal(await reserveMix(db,'501',last),'unavailable');
  assert.equal(await reserveMix(db,'0',last),'exhausted');
});

test('missing budget storage, insufficient balance, and a failed provider cannot bypass the cap',async()=>{
  let calls=0;
  const handle=createMixHandler(async()=>200,async()=>{calls++;return new Response(null,{status:500})});
  assert.equal((await handle(request(),{...env,STUDIO_MIX_BUDGET:undefined})).status,503);
  assert.equal((await handle(request(),{...env,STUDIO_MIX_BUDGET:{prepare(){throw new Error('D1 unavailable')}}})).status,503);
  const single={...env,STUDIO_MIX_MONTHLY_CENTS:'110',STUDIO_MIX_BUDGET:sqliteBudget()};
  assert.equal((await handle(request(),single)).status,502);
  assert.equal((await handle(request(),single)).status,429);
  assert.equal(calls,1);
});

test('Cloudflare dispatches the mix endpoint to a Pages Function',async()=>{
  const {readFile}=await import('node:fs/promises');
  const routes=JSON.parse(await readFile(new URL('../public/_routes.json',import.meta.url),'utf8'));
  assert.ok(routes.include.includes('/api/studio/mix'));
  assert.ok(!routes.exclude.includes('/api/studio/mix'));
});
