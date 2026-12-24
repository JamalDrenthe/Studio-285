import test from 'node:test';
import assert from 'node:assert/strict';
import { consumeHubLaunch } from '../src/vocal/hubProjectLaunch';
const key='jd-studio285:hub-launch:v1';
const now=1000000, id='A1234567890123456789', nonce='12345678-1234-1234-1234-123456789abc';
const request={uid:'account-alpha',id,nonce,kind:'session',mode:'vocal',createdAt:now};
const link=(production=false)=>new URL('https://studio.example.test/?hubProject='+id+'&hubLaunch='+nonce+(production?'&production':''));
function storage(value:unknown){
  const m=new Map([[key,JSON.stringify(value)]]);
  return {getItem:(k:string)=>m.get(k)??null,removeItem:(k:string)=>{m.delete(k)}};
}
test('consumes only the exact fresh tab-bound request once',()=>{
 const s=storage(request);
 assert.deepEqual(consumeHubLaunch(link(),s,now),{request});
 assert.ok(consumeHubLaunch(link(),s,now)&&'error' in consumeHubLaunch(link(),s,now)!);
});
test('generic studio navigation discards old selections without opening them',()=>{
 const s=storage(request);
 assert.equal(consumeHubLaunch(new URL('https://studio.example.test/?production'),s,now),null);
 assert.equal(s.getItem(key),null);
});
test('expired or copied link, edited id, mode, token and type are rejected',()=>{
 for(const bad of [{...request,createdAt:now-300001},{...request,id:'B1234567890123456789'},{...request,nonce:'wrong'},{...request,uid:''},{...request,mode:'production'},{...request,kind:'invalid'}]){
  assert.ok('error' in consumeHubLaunch(link(),storage(bad),now)!);
 }
 assert.ok('error' in consumeHubLaunch(link(),storage(null),now)!);
 assert.ok('error' in consumeHubLaunch(link(true),storage({...request,mode:'production',kind:'preset'}),now)!);
 assert.ok('error' in consumeHubLaunch(new URL(link().href+'&hubProject='+id),storage(request),now)!);
 assert.deepEqual(consumeHubLaunch(link(true),storage({...request,mode:'production'}),now),{request:{...request,mode:'production'}});
});
