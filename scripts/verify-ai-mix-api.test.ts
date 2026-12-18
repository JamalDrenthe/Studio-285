import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMixHandler} from '../functions/api/studio/mix';
const payload={goal:'Vocal vooraan',channels:[{id:7,role:'vocal',rms:-18,peak:-6,fader:0}]};
const request=(content:unknown=payload)=>new Request('https://studio.example/api/studio/mix',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(content)});
const env={STUDIO_AI_MIX_ENABLED:'true',STUDIO_GEMINI_MIX_KEY:'test-placeholder'};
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
    assert.match(String(url),/gemini-3\.8-flash:generateContent$/);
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
