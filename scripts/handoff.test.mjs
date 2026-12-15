import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,SignJWT} from 'jose';
import {createHandoffHandler} from '../functions/api/studio/handoff.ts';
import {createAdminHandler} from '../functions/api/studio/admin.ts';
import {exchange} from '../ops/handoff/server.mjs';

const studio='https://studio.jamaldrenthe.com', landing='https://studio285.jamaldrenthe.com';
const url=studio+'/api/studio/handoff';
const {privateKey,publicKey}=await generateKeyPair('RS256');
const keys=async()=>publicKey;
const now=Math.floor(Date.now()/1000);
const id=async (patch={})=>new SignJWT({
  sub:'tester',iat:now,auth_time:now,exp:now+300,iss:'https://securetoken.google.com/jd-studio-285',
  aud:'jd-studio-285',email:'qa285@users.studio285.app',firebase:{sign_in_provider:'password'},...patch,
}).setProtectedHeader({alg:'RS256'}).sign(privateKey);
const req=(origin,headers={},method='POST')=>new Request(url,{method,headers:{Origin:origin,...headers}});
const token=await id();
const auth={Authorization:'Bearer '+token};
const handle=createHandoffHandler(keys,async()=>Response.json({customToken:'fake.signed.token'}));
test('exact CORS, host and method',async()=>{
  const pre=await handle(req(landing,{},'OPTIONS'));
  assert.equal(pre.status,204);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'),landing);
  assert.equal((await handle(req(landing,{},'GET'))).status,405);
  assert.equal((await handle(req(landing))).status,401);
  assert.equal((await handle(req(landing+'.invalid',auth))).status,403);
  assert.equal((await handle(new Request('https://example.org/',req(landing,auth)))).status,403);
});
test('nonce alone cannot log in, matched cookie is cleared and custom token is never in the landing response',async()=>{
  const r=await handle(req(landing,{...auth,'X-Studio-Remember':'1'}));
  const {code,...rest}=await r.json();
  assert.match(code,/^[a-f0-9]{64}$/);assert.deepEqual(rest,{});
  const cookie=r.headers.get('set-cookie');
  assert.match(cookie,/^__Host-studio285=.*; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=60$/);
  const proof={'X-Studio-Handoff':code};
  assert.equal((await handle(req(studio,proof))).status,401);
  const Cookie=cookie.split(';')[0];
  assert.equal((await handle(req(studio,{Cookie,'X-Studio-Handoff':'incorrect'}))).status,401);
  const ok=await handle(req(studio,{Cookie,...proof}));
  assert.match(ok.headers.get('set-cookie'),/Max-Age=0$/);
  assert.deepEqual(await ok.json(),{customToken:'fake.signed.token',remember:true});
});
test('wrong provider, project, time, identity and signature fail closed in both services',async()=>{
  for(const jwt of [token+'.invalid',await id({aud:'different'}),await id({iss:'https://example.org'}),
    await id({auth_time:now-600}),await id({exp:now-5}),await id({email:'info@jamaldrenthe.com'}),
    await id({firebase:{sign_in_provider:'custom'}}),await id({firebase:{sign_in_provider:'google.com'}})]){
    assert.ok([401,403].includes((await handle(req(landing,{Authorization:'Bearer '+jwt}))).status));
    assert.equal(await exchange(jwt,keys,async()=>assert.fail()),null);
  }
  const offline=createHandoffHandler(keys,async()=>new Response(null,{status:503}));
  assert.equal((await offline(req(landing,auth))).status,503);
});
test('signer binds current account, alias, UID and expiry, never grants admin',async()=>{
  let mapped='different';
  const upstream=async (url,options)=>{
    if(url.includes('accounts:lookup'))return {users:[{localId:'tester',email:'qa285@users.studio285.app',validSince:now}]};
    if(url.endsWith('/usernames/qa285'))return {fields:{uid:{stringValue:mapped}}};
    if(url.includes('metadata.google.internal'))return {access_token:'test'};
    assert.ok(url.endsWith(':signJwt'));
    const p=JSON.parse(JSON.parse(options.body).payload);
    assert.equal(p.uid,'tester');assert.equal(p.exp-p.iat,60);assert.equal(p.claims,undefined);
    return {signedJwt:'fake.signed.token'};
  };
  assert.equal(await exchange(token,keys,upstream),null);
  mapped='tester';
  assert.equal(await exchange(token,keys,upstream),'fake.signed.token');
  for(const provider of ['password','custom','google.com']){
    const jwt=await id({email:'info@jamaldrenthe.com',email_verified:true,firebase:{sign_in_provider:provider}});
    const r=await createAdminHandler(keys)(new Request(studio+'/api/studio/admin',{headers:{Authorization:'Bearer '+jwt}}));
    assert.equal(r.status,provider==='google.com'?200:403);
  }
});
