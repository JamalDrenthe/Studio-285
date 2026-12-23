import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {generateKeyPair,SignJWT} from 'jose';
import {createStudioAudioHandler} from '../functions/api/studio/_privateAudio.ts';
import {readBackupAccess} from '../functions/api/studio/_memberBackup.ts';
const key=await generateKeyPair('RS256'),now=Math.floor(Date.now()/1000);
const url='https://studio.jamaldrenthe.com/api/studio/audio';
async function token(uid,provider='password'){
 return new SignJWT({email:uid+'@users.studio285.app',email_verified:false,firebase:{sign_in_provider:provider},auth_time:now-1})
 .setProtectedHeader({alg:'RS256'}).setIssuedAt(now).setExpirationTime(now+300).setSubject(uid).setIssuer('https://securetoken.google.com/jd-studio-285').setAudience('jd-studio-285').sign(key.privateKey);
}
const alpha=await token('alpha'),beta=await token('beta'),fake=await token('fake','anonymous');
const wav=new Uint8Array(64);wav.set(new TextEncoder().encode('RIFF'),0);wav.set(new TextEncoder().encode('WAVE'),8);
const request=(t,path='',method='GET',body)=>new Request(url+path,{method,headers:{Authorization:'Bearer '+t,...(body?{'Content-Type':'audio/wav','X-Studio-Own-Audio':'yes'}:{})},body});
function environment(cap=192){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec(readFileSync(new URL('../migrations/studio-member-backups.sql',import.meta.url),'utf8'));
 const sql={prepare(query){return {bind(...values){return {
  async run(){const result=sqlite.prepare(query).run(...values);return {success:true,meta:{changes:Number(result.changes)}};},
  async first(){return sqlite.prepare(query).get(...values)??null;}
 }}}}};
 const objects=new Map();
 const e={STUDIO_AUDIO_ENABLED:'true',STUDIO_MEMBER_BACKUPS_ENABLED:'true',STUDIO_MEMBER_BACKUP_MAX_BYTES:String(cap),STUDIO_MIX_BUDGET:sql,
 STUDIO_AUDIO:{
  list:async({prefix})=>({objects:[...objects.values()].filter(x=>x.key.startsWith(prefix)),truncated:false}),
  put:async(k,b,o)=>{objects.set(k,{key:k,size:b.length,bytes:b.slice(),httpMetadata:o.httpMetadata,uploaded:new Date()});},
  get:async k=>{const x=objects.get(k);return x?{...x,body:new Blob([x.bytes]).stream()}:null;},
  head:async k=>objects.get(k)??null,delete:async k=>{objects.delete(k);}
 },objects,sqlite};return e;
}
const post=(handle,e,t)=>handle(request(t,'','POST',wav),e);
test('member backup is disabled by default, requires actual verified identity, active membership and backup addon',async()=>{
 const e=environment();
 const off=createStudioAudioHandler(async()=>key.publicKey,undefined,async()=>({active:true,quota:64}));
 delete e.STUDIO_MEMBER_BACKUPS_ENABLED;
 assert.equal((await post(off,e,alpha)).status,403);
 e.STUDIO_MEMBER_BACKUPS_ENABLED='true';
 assert.equal((await post(off,e,fake)).status,403);
 const noAddon=createStudioAudioHandler(async()=>key.publicKey,undefined,async()=>({active:true,quota:0}));
 const inactive=createStudioAudioHandler(async()=>key.publicKey,undefined,async()=>({active:false,quota:64}));
 assert.equal((await post(noAddon,e,alpha)).status,403);
 assert.equal((await post(inactive,e,alpha)).status,403);
 assert.equal(e.objects.size,0);
});
test('atomic SQLite reservation limits both account and global cap; separate UID prefixes; exact bytes restored and capacity released after verified deletion',async()=>{
 const e=environment(192);
 const handle=createStudioAudioHandler(async()=>key.publicKey,undefined,async()=>({active:true,quota:128}));
 const responses=await Promise.all([post(handle,e,alpha),post(handle,e,alpha),post(handle,e,alpha)]);
 assert.deepEqual(responses.map(r=>r.status).sort(),[201,201,409]);
 const a=(await responses.find(r=>r.status===201).json()).id;
 const b=await post(handle,e,beta);assert.equal(b.status,201);
 assert.equal((await post(handle,e,beta)).status,409);
 assert.equal((await handle(request(beta,'/'+a),e)).status,404);
 assert.equal((await handle(request(beta,'/'+a,'DELETE'),e)).status,404);
 const bytes=new Uint8Array(await (await handle(request(alpha,'/'+a),e)).arrayBuffer());assert.deepEqual(bytes,wav);
 const list=await (await handle(request(alpha),e)).json();
 assert.equal(list.usedBytes,128);assert.equal(list.quotaBytes,128);assert.equal(list.ids.length,2);
 assert.equal((await handle(request(alpha,'/'+a,'DELETE'),e)).status,204);
 assert.equal((await post(handle,e,beta)).status,201);
 assert.equal(e.objects.size,3);
 e.sqlite.close();
});
test('R2 failure releases only confirmed absent reservation; fail-closed when destination uncertain',async()=>{
 const e=environment(64);const h=createStudioAudioHandler(async()=>key.publicKey,undefined,async()=>({active:true,quota:64}));
 e.STUDIO_AUDIO.put=async()=>{throw Error('before write')};
 assert.equal((await post(h,e,alpha)).status,503);
 assert.equal(e.sqlite.prepare('select count(*) as n from studio_member_backup_objects').get().n,0);
 e.STUDIO_AUDIO.head=async()=>{throw Error('uncertain')};
 assert.equal((await post(h,e,alpha)).status,503);
 assert.equal(e.sqlite.prepare('select count(*) as n from studio_member_backup_objects').get().n,1);
 assert.equal((await post(h,e,alpha)).status,409);
});
test('member REST entitlement reader accesses only own documents, uses bearer, validates real plan, expiry and addon schema',async()=>{
 const paths=[];
 const mock=async(u,init)=>{paths.push(u);assert.equal(init.headers.Authorization,'Bearer test');assert.ok(u.includes('/studioUsers/alpha/access/'));
 return Response.json({fields:u.endsWith('/membership')?{
 decision:{stringValue:'approved'},subscription:{stringValue:'active'},plan:{stringValue:'pro'},expiresAt:{timestampValue:'2031-12-01T00:00:00Z'}
 }:{schema:{integerValue:'1'},backupBytes:{integerValue:'5000000000'}}});};
 assert.deepEqual(await readBackupAccess('alpha','Bearer test',mock),{active:true,quota:5000000000});assert.equal(paths.length,2);
 assert.deepEqual(await readBackupAccess('alpha','Bearer test',async()=>new Response('',{status:403})),{active:false,quota:0});
 await assert.rejects(readBackupAccess('../beta','Bearer test',mock));
});
