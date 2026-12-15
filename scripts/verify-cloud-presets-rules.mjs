import assert from 'node:assert/strict';
import test from 'node:test';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:[0-9]+$/, 'Use a local Firestore emulator only');
const project = 'demo-studio285';
const root = `http://${host}/v1/projects/${project}/databases/(default)/documents`;
const id = 'TestPresetFixture001';
const path = `studioUsers/alice/mixPresets/${id}`;
const jwt = (uid, provider='google.com', overrides={}) => {
  const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${b64({alg:'none',typ:'JWT'})}.${b64({sub:uid,user_id:uid,aud:project,iss:'https://securetoken.google.com/'+project,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600,email:uid==='alice'?'info@jamaldrenthe.com':uid+'@example.test',email_verified:true,...overrides,firebase:{sign_in_provider:provider}})}.`;
};
const execute = (suffix,{uid,provider,claims,method='GET',body}={}) => fetch(root+suffix,{
  method,headers:{'Content-Type':'application/json',...(uid?{Authorization:'Bearer '+jwt(uid,provider,claims)}:{})},...(body?{body:JSON.stringify(body)}:{})
});
const fields = {
  schema:{integerValue:'1'}, name:{stringValue:'Synthetic preset'}, kind:{stringValue:'master'},
  values:{mapValue:{fields:{masterDb:{doubleValue:-6}}}}
};
function create(fieldsArg=fields) {
  return {writes:[{update:{name:`projects/${project}/databases/(default)/documents/${path}`,fields:fieldsArg},
    currentDocument:{exists:false},updateTransforms:[{fieldPath:'createdAt',setToServerValue:'REQUEST_TIME'}]}]};
}
function list(limit) {
  return {structuredQuery:{from:[{collectionId:'mixPresets'}],orderBy:[{field:{fieldPath:'createdAt'},direction:'DESCENDING'}],...(limit?{limit}:{})}};
}
async function status(r,wanted) {assert.equal(r.status,wanted,await r.text());}
test('The verified Google Studio owner may create and manage bounded presets', async () => {
  await status(await execute(':commit',{uid:'bob',method:'POST',body:create()}),403);
  await status(await execute(':commit',{uid:'alice',provider:'password',method:'POST',body:create()}),403);
  await status(await execute(':commit',{uid:'alice',claims:{email_verified:false},method:'POST',body:create()}),403);
  await status(await execute(':commit',{uid:'alice',claims:{email:'alice@example.test'},method:'POST',body:create()}),403);
  await status(await execute(':commit',{uid:'alice',method:'POST',body:create({...fields,script:{stringValue:'untrusted code'}})}),403);
  await status(await execute(':commit',{uid:'alice',method:'POST',body:create({...fields,values:{mapValue:{fields:{masterDb:{doubleValue:900}}}}})}),403);
  await status(await execute(':commit',{uid:'alice',method:'POST',body:create()}),200);
  const own=await execute('/'+path,{uid:'alice'});
  assert.equal(own.status,200);
  assert.equal((await own.json()).fields.values.mapValue.fields.masterDb.doubleValue,-6);
  await status(await execute('/'+path),403);
  await status(await execute('/'+path,{uid:'bob'}),403);
  await status(await execute('/studioUsers/alice:runQuery',{uid:'alice',method:'POST',body:list(25)}),200);
  await status(await execute('/studioUsers/alice:runQuery',{uid:'alice',method:'POST',body:list(26)}),403);
  await status(await execute('/studioUsers/alice:runQuery',{uid:'bob',method:'POST',body:list(25)}),403);
  await status(await execute('/'+path,{uid:'bob',method:'DELETE'}),403);
  await status(await execute('/'+path,{uid:'alice',method:'DELETE'}),200);
  const vocal = Object.fromEntries(Object.entries({volumeDb:-10,pan:.1,lowDb:-2,midDb:1,highDb:2,threshold:-20,ratio:4,attack:.01,release:.1,reverb:.2,delay:.1}).map(([key,n])=>[key,{doubleValue:n}]));
  await status(await execute(':commit',{uid:'alice',method:'POST',body:create({...fields,kind:{stringValue:'vocal'},values:{mapValue:{fields:vocal}}})}),200);
  const loaded=await execute('/'+path,{uid:'alice'});
  assert.equal(loaded.status,200);
  assert.deepEqual((await loaded.json()).fields.values.mapValue.fields,vocal);
  await status(await execute('/'+path,{uid:'alice',method:'DELETE'}),200);
});

test('private V2 documents support ordered effects and reject other users and invalid schema',async()=>{
 const v2path=path.replace('mixPresets','vocalV2')
 const commit=(user,overrides={})=>{
  const data=create({schema:{integerValue:'2'},name:{stringValue:'Lead'},kind:{stringValue:'preset'},payload:{stringValue:JSON.stringify({slots:[{index:4,values:[0,1]}]})},...overrides})
  data.writes[0].update.name=data.writes[0].update.name.replace('mixPresets','vocalV2')
  return execute(':commit',{uid:user,method:'POST',body:data})
 }
 await status(await commit('bob'),403)
 await status(await commit('alice',{schema:{integerValue:'1'}}),403)
 await status(await commit('alice',{kind:{stringValue:'other'}}),403)
 await status(await commit('alice'),200)
 await status(await execute('/'+v2path,{uid:'alice'}),200)
 await status(await execute('/'+v2path,{uid:'bob'}),403)
 await status(await execute('/'+v2path),403)
 await status(await execute('/'+v2path,{uid:'alice',method:'DELETE'}),200)
})
