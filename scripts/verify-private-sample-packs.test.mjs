import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createPrivateSampleHandler} from '../functions/api/studio/_privateSamples.ts';
import {onRequest} from '../functions/api/studio/samples.ts';

const url='https://studio.jamaldrenthe.com/api/studio/samples';
const hash=x=>createHash('sha256').update(x).digest('hex');
const wav=Buffer.alloc(64);wav.write('RIFF');wav.write('WAVE',8);
const audio=Buffer.alloc(72);audio.write('FORM');audio.write('AIFF',8);
const row=(path,body,format)=>({id:hash(path+'\0'+hash(body)),sha256:hash(body),path,pack:path.split('/')[0],bytes:body.length,format});
function catalog(entries){return {version:1,totalBytes:entries.reduce((a,x)=>a+x.bytes,0),files:entries.length,packs:new Set(entries.map(x=>x.pack)).size,entries};}
function fixture(){
 const m=new Map();let writes=0;
 const read=(key)=>{
  const o=m.get(key);
  return o?{size:o.value.length,customMetadata:o.metadata,body:new Response(o.value).body,text:async()=>o.value.toString('utf8')}:null;
 };
 const env={STUDIO_SAMPLE_PACKS_ENABLED:'true',STUDIO_AUDIO:{
  get:async k=>read(k),head:async k=>read(k),
  async put(k,body,opt){
   if(m.has(k)&&opt.onlyIf.get('If-None-Match')==='*')return null;
   const value=typeof body==='string'?Buffer.from(body):Buffer.from(await new Response(body).arrayBuffer());
   if(opt.sha256&&hash(value)!==opt.sha256)throw Error('checksum failed');
   writes++;m.set(k,{value,metadata:opt.customMetadata});
   return read(k);
  },
 }};
 const handler=createPrivateSampleHandler(async req=>{
  switch(req.headers.get('Authorization')){
   case 'a':return 'test-a';
   case 'b':return 'test-b';
   case 'outsider':return new Response(null,{status:403});
   default:return new Response(null,{status:401});
  }
 });
 async function req(method,{token='a',body,id,bytes}={}){
  const headers={};if(token)headers.Authorization=token;if(bytes!==undefined)headers['Content-Length']=String(bytes);
  return handler(new Request(url+(id?'?id='+id:''),{method,headers,body}),env);
 }
 return {req,m,env,writes:()=>writes};
}

test('live handler rejects missing identity before storage, flag is off by default',async()=>{
 const status=await onRequest({request:new Request(url),env:{}});
 assert.equal(status.status,401);
 const f=fixture();f.env.STUDIO_SAMPLE_PACKS_ENABLED='false';
 assert.equal((await f.req('GET')).status,503);
 assert.equal(f.writes(),0);
});
test('catalog is owner scoped and immutably idempotent',async()=>{
 const f=fixture(), item=row('Pack/Naam.wav',wav,'wav');
 const body=JSON.stringify(catalog([item]));
 assert.equal((await f.req('PUT',{token:'',body})).status,401);
 assert.equal((await f.req('PUT',{token:'outsider',body})).status,403);
 assert.equal((await f.req('PUT',{body})).status,201);
 assert.equal((await f.req('PUT',{body})).status,200);
 assert.equal((await f.req('GET',{token:'b'})).status,404);
 assert.equal((await f.req('PUT',{body:JSON.stringify(catalog([row('Pack/Other.aif',audio,'aiff')]))})).status,409);
 assert.equal(f.writes(),1);
});
test('sequential retry resumes without duplicate writes, original WAV and AIFF bytes persist',async()=>{
 const f=fixture(), a=row('Eén/Audio.wav',wav,'wav'),b=row('Twee/Audio.aiff',audio,'aiff');
 await f.req('PUT',{body:JSON.stringify(catalog([a,b]))});
 for(const [item,body] of [[a,wav],[b,audio]]){
  assert.equal((await f.req('HEAD',{id:item.id})).status,404);
  assert.equal((await f.req('PUT',{id:item.id,body,bytes:body.length})).status,201);
  assert.equal((await f.req('HEAD',{id:item.id})).status,200);
  assert.equal((await f.req('PUT',{id:item.id,body,bytes:body.length})).status,200);
  assert.equal((await f.req('GET',{id:item.id,token:'b'})).status,404);
  const out=await f.req('GET',{id:item.id});
  assert.equal(out.headers.get('Cache-Control'),'private, no-store');
  assert.deepEqual(Buffer.from(await out.arrayBuffer()),body);
 }
 assert.equal(f.writes(),3);
});
test('fails closed on wrong size or checksum and refuses traversal',async()=>{
 const f=fixture(),good=row('Pack/Audio.wav',wav,'wav');
 const bad=row('Pack/../Audio.wav',wav,'wav');
 assert.equal((await f.req('PUT',{body:JSON.stringify(catalog([bad]))})).status,400);
 await f.req('PUT',{body:JSON.stringify(catalog([good]))});
 assert.equal((await f.req('PUT',{id:good.id,body:wav,bytes:1})).status,400);
 assert.equal((await f.req('PUT',{id:good.id,body:Buffer.alloc(64),bytes:64})).status,503);
 assert.equal((await f.req('HEAD',{id:good.id})).status,404);
 assert.equal(f.writes(),1);
});

test('sample import accepts a larger original without increasing the recording limit',async()=>{
 const f=fixture(), big=Buffer.alloc(17*1024*1024);
 big.write('RIFF',0);big.write('WAVE',8);
 const item=row('Pack/Long.wav',big,'wav');
 assert.equal((await f.req('PUT',{body:JSON.stringify(catalog([item]))})).status,201);
 assert.equal((await f.req('PUT',{id:item.id,body:big,bytes:big.length})).status,201);
 const saved=await f.req('GET',{id:item.id});
 assert.equal(saved.headers.get('Content-Length'),String(big.length));
 assert.equal(hash(Buffer.from(await saved.arrayBuffer())),item.sha256);
});
