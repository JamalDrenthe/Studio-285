import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,SignJWT} from 'jose';
import {createStudioAudioHandler,maximumAudioBytes} from '../functions/api/studio/_privateAudio.ts';
import {onRequest} from '../functions/api/studio/audio.ts';
import {onRequest as objectEntry} from '../functions/api/studio/audio/[id].ts';
const jwks=await generateKeyPair('RS256');
const issuer='https://securetoken.google.com/jd-studio-285';
const now=Math.floor(Date.now()/1000);
const url='https://studio.jamaldrenthe.com/api/studio/audio';
const token=(uid='owner',email='info@jamaldrenthe.com',override={})=>new SignJWT({
 email,email_verified:true,firebase:{sign_in_provider:'google.com'},auth_time:now-1,...override
}).setProtectedHeader({alg:'RS256'}).setIssuedAt(now).setExpirationTime(now+300).setSubject(uid)
 .setIssuer(issuer).setAudience('jd-studio-285').sign(jwks.privateKey);
const owner=await token();
const other=await token('other','other@example.test');
const wav=new Uint8Array(64);
const view=new DataView(wav.buffer);
const chars=(i,text)=>{for(const ch of text)wav[i++]=ch.charCodeAt(0);};
chars(0,'RIFF');view.setUint32(4,56,true);chars(8,'WAVEfmt ');view.setUint32(16,16,true);
view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,8000,true);view.setUint32(28,16000,true);
view.setUint16(32,2,true);view.setUint16(34,16,true);chars(36,'data');view.setUint32(40,20,true);wav[46]=5;
const env=()=>{
 const objects=new Map();
 return {objects,STUDIO_AUDIO_ENABLED:'true',STUDIO_AUDIO:{
  list:async({prefix})=>({objects:[...objects.values()].filter(x=>x.key.startsWith(prefix)),truncated:false}),
  put:async(key,bytes,{httpMetadata})=>{objects.set(key,{key,bytes:bytes.slice(),size:bytes.length,httpMetadata,uploaded:new Date()});},
  get:async(key)=>{const item=objects.get(key);return item?{...item,body:new Blob([item.bytes]).stream()}:null;},
  head:async(key)=>objects.get(key)??null,
  delete:async(key)=>{objects.delete(key);},
 }};
};
const request=(t=owner,path='',method='GET',body,headers={})=>{const h={...headers};if(t)h.Authorization='Bearer '+t;return new Request(url+path,{method,headers:h,body});};
const upload=(h,e,t=owner,blob=wav,header={})=>h(request(t,'','POST',blob,{'X-Studio-Own-Audio':'yes','Content-Type':'audio/wav',...header}),e);
const handle=createStudioAudioHandler(async()=>jwks.publicKey);

test('Pages includes collection and object routes with no owner/UID parameters',async()=>{
 assert.equal(onRequest,objectEntry);
 const routes=JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../public/_routes.json',import.meta.url)));
 assert.deepEqual(routes.include,['/api/studio/admin','/api/studio/handoff','/api/studio/audio','/api/studio/audio/*','/api/studio/samples','/api/studio/mix', '/api/studio/copilot']);
 assert.equal((await onRequest({request:request(null),env:env()})).status,401);
});
test('anonymous and unapproved Google identities never access the bucket',async()=>{
 const e=env();
 assert.equal((await handle(request(null),e)).status,401);
 assert.equal((await handle(request(other),e)).status,403);
 assert.equal((await upload(handle,e,other)).status,403);
 assert.equal((await handle(request(await token('owner','info@jamaldrenthe.com',{email_verified:false})),e)).status,403);
 assert.equal((await handle(request(await token('owner','info@jamaldrenthe.com',{firebase:{sign_in_provider:'password'}})),e)).status,403);
 assert.equal(e.objects.size,0);
});
test('invalid signatures and wrong Firebase projects are rejected',async()=>{
 const bad=await generateKeyPair('RS256');
 const forged=await new SignJWT({}).setProtectedHeader({alg:'RS256'}).setSubject('owner')
  .setIssuedAt().setExpirationTime('5m').setIssuer(issuer).setAudience('another-project').sign(bad.privateKey);
 assert.equal((await handle(request(forged),env())).status,401);
 assert.equal((await handle(request(),{...env(),STUDIO_AUDIO_ENABLED:'false'})).status,503);
});
test('private upload then byte exact retrieval and confirmed deletion',async()=>{
 const e=env();const up=await upload(handle,e);
 assert.equal(up.status,201);const {id}=await up.json();
 assert.deepEqual(await (await handle(request(),e)).json(),{ids:[id]});
 const result=await handle(request(owner,'/'+id),e);
 assert.equal(result.status,200);assert.equal(result.headers.get('Cache-Control'),'private, no-store');
 assert.equal(result.headers.get('X-Content-Type-Options'),'nosniff');assert.equal(result.headers.get('Content-Type'),'audio/wav');
 assert.deepEqual(new Uint8Array(await result.arrayBuffer()),wav);
 assert.equal((await handle(request(owner,'/'+id,'DELETE'),e)).status,204);
 assert.equal((await handle(request(owner,'/'+id),e)).status,404);
 assert.equal(e.objects.size,0);
});
test('even two admitted users have disjoint namespaces',async()=>{
 const observe=createStudioAudioHandler(async()=>jwks.publicKey,()=>true),e=env();
 const {id}=await (await upload(observe,e)).json();
 assert.deepEqual(await (await observe(request(other),e)).json(),{ids:[]});
 assert.equal((await observe(request(other,'/'+id),e)).status,404);
 assert.equal((await observe(request(other,'/'+id,'DELETE'),e)).status,404);
 assert.equal((await observe(request(owner,'/'+id),e)).status,200);
 assert.equal((await observe(request(other,'/../'+id),e)).status,404);
 assert.equal((await observe(request(other,'?uid=owner'),e)).status,200);
 assert.deepEqual(await (await observe(request(other,'?uid=owner'),e)).json(),{ids:[]});
});
test('unknown content, unverifiable file and oversized write are blocked',async()=>{
 const e=env();
 assert.equal((await upload(handle,e,owner,wav,{'X-Studio-Own-Audio':'no'})).status,400);
 assert.equal((await upload(handle,e,owner,wav,{'Content-Type':'text/html'})).status,415);
 assert.equal((await upload(handle,e,owner,Buffer.from('<html>not an audio file</html>'))).status,415);
 assert.equal((await upload(handle,e,owner,wav,{'Content-Length':String(maximumAudioBytes+1)})).status,413);
 assert.equal((await upload(handle,e,owner,new Uint8Array(maximumAudioBytes+1))).status,413);
 assert.equal(e.objects.size,0);
});
test('cloud failure cannot be reported as successful deletion',async()=>{
 const e=env(); const {id}=await (await upload(handle,e)).json();
 e.STUDIO_AUDIO.delete=async()=>{};
 assert.equal((await handle(request(owner,'/'+id,'DELETE'),e)).status,503);
 assert.equal(e.objects.size,1);
});
