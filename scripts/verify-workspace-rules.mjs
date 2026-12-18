import test from 'node:test';
import assert from 'node:assert/strict';
const host=process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:[0-9]+$/, 'Use local Firestore emulator only');
const project='demo-studio285';
const prefix='projects/'+project+'/databases/(default)/documents';
const root='http://'+host+'/v1/'+prefix;
const b64=data=>Buffer.from(JSON.stringify(data)).toString('base64url');
function jwt(uid){
  const n=Math.floor(Date.now()/1000);
  return b64({alg:'none',typ:'JWT'})+'.'+b64({sub:uid,user_id:uid,aud:project,
    iss:'https://securetoken.google.com/'+project,iat:n,exp:n+3600,email:uid+'@example.test',
    email_verified:true,firebase:{sign_in_provider:'google.com'}})+'.';
}
const call=(path,{uid,admin,method='GET',body}={})=>fetch(root+path,{method,headers:{
  'Content-Type':'application/json',...(uid||admin?{Authorization:'Bearer '+(admin?'owner':jwt(uid))}:{})},
  ...(body?{body:JSON.stringify(body)}:{})
});
const fields=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,v instanceof Date?{timestampValue:v.toISOString()}:Number.isInteger(v)?{integerValue:v}:{stringValue:v}]));
const write=(path,data,times=[])=>({update:{name:prefix+'/'+path,fields:fields(data)},
  ...(times.length?{updateTransforms:times.map(fieldPath=>({fieldPath,setToServerValue:'REQUEST_TIME'}))}:{})});
const commit=(uid,writes,admin=false)=>call(':commit',{method:'POST',uid,admin,body:{writes}});
const want=async(response,code)=>assert.equal(response.status,code,await response.text());
const aliasA='aaaaaaaaaaaaaaaaaaaa',aliasB='bbbbbbbbbbbbbbbbbbbb',post='cccccccccccccccccccc',comment='dddddddddddddddddddd';
const profile=uid=>'studioUsers/'+uid+'/artistNetwork/profile';
const artist=alias=>'artistNetworkArtists/'+alias;
const owner=alias=>'artistNetworkOwners/'+alias;
const postPath='artistNetworkPosts/'+post;
const commentPath=postPath+'/comments/'+comment;
const likePath=postPath+'/likes/'+aliasB;
const msg=(alias,name,body,extra={})=>({alias,displayName:name,body,...extra});
const createProfile=(uid,alias,displayName)=>[
  write(profile(uid),{alias}),write(owner(alias),{uid}),write(artist(alias),{displayName},['createdAt','updatedAt'])
];
const feed=(uid,limit)=>call(':runQuery',{uid,method:'POST',body:{structuredQuery:{
  from:[{collectionId:'artistNetworkPosts'}],orderBy:[{field:{fieldPath:'createdAt'},direction:'DESCENDING'}],...(limit?{limit}:{})
}}});
test('Artist feed approval, private alias ownership, and interaction rules',async()=>{
  for(const uid of ['art-alice','art-bob','art-expired']){
    await want(await commit(null,[write('studioUsers/'+uid+'/access/membership',{
      decision:'approved',plan:'starter',subscription:'active',
      expiresAt:new Date(Date.now()+(uid==='art-expired'?-86400000:86400000))
    })],true),200);
  }
  await want(await feed(null,25),403);
  await want(await feed('art-visitor',25),403);
  await want(await feed('art-expired',25),403);
  await want(await feed('art-alice'),403);
  await want(await feed('art-alice',26),403);
  await want(await feed('art-alice',25),200);
  await want(await commit('art-visitor',createProfile('art-visitor',aliasA,'Visitor')),403);
  await want(await commit('art-alice',[write(owner(aliasA),{uid:'art-alice'})]),403);
  await want(await commit('art-bob',createProfile('art-alice',aliasA,'Impersonation')),403);
  await want(await commit('art-alice',createProfile('art-alice',aliasA,'Synth A')),200);
  await want(await commit('art-bob',createProfile('art-bob',aliasA,'Hijack')),403);
  await want(await commit('art-bob',createProfile('art-bob',aliasB,'Synth B')),200);
  await want(await call('/'+owner(aliasA),{uid:'art-alice'}),403);
  await want(await call('/'+owner(aliasA),{uid:'art-bob'}),403);
  await want(await call('/'+profile('art-alice'),{uid:'art-bob'}),403);
  await want(await call('/'+artist(aliasA),{uid:'art-bob'}),200);
  await want(await call('/'+artist(aliasA),{uid:'art-visitor'}),403);
  await want(await commit('art-alice',[write(postPath,msg(aliasB,'Synth B','Forged'),['createdAt'])]),403);
  await want(await commit('art-alice',[write(postPath,msg(aliasA,'Forged','Extra'),['createdAt'])]),403);
  await want(await commit('art-alice',[write(postPath,msg(aliasA,'Synth A','   '),['createdAt'])]),403);
  await want(await commit('art-alice',[write(postPath,msg(aliasA,'Synth A','Hello',{uid:'art-alice'}),['createdAt'])]),403);
  await want(await commit('art-alice',[write(postPath,msg(aliasA,'Synth A','Hello'),['createdAt'])]),200);
  const own=await call('/'+postPath,{uid:'art-bob'});
  assert.equal(own.status,200);
  assert.deepEqual(Object.keys((await own.json()).fields).sort(),['alias','body','createdAt','displayName']);
  await want(await call('/'+postPath),403);
  await want(await commit('art-bob',[write(commentPath,msg(aliasB,'Synth B','I can help'),['createdAt'])]),200);
  await want(await commit('art-alice',[write(likePath,{},['createdAt'])]),403);
  await want(await commit('art-bob',[write(likePath,{uid:'art-bob'},['createdAt'])]),403);
  await want(await commit('art-bob',[write(likePath,{},['createdAt'])]),200);
  await want(await call('/'+postPath,{uid:'art-bob',method:'DELETE'}),403);
  await want(await call('/'+commentPath,{uid:'art-alice',method:'DELETE'}),403);
  await want(await call('/'+postPath,{uid:'art-alice',method:'DELETE'}),200);
  await want(await call('/'+commentPath,{uid:'art-bob'}),403);
  await want(await call('/'+likePath,{uid:'art-bob'}),403);
  await want(await call('/'+commentPath,{uid:'art-bob',method:'DELETE'}),200);
});

test('Music Drive is private to the account, with paid writes and atomic revisions',async()=>{
  const uid='drive-alice', path='studioUsers/'+uid+'/musicDrive/library', other='studioUsers/drive-bob/musicDrive/library';
  const base={schema:1,revision:1,payload:'{"items":[]}'};
  await want(await commit(uid,[write(path,base,['updatedAt'])]),403);
  await want(await commit(null,[write('studioUsers/'+uid+'/access/membership',{
    decision:'approved',plan:'starter',subscription:'active',expiresAt:new Date(Date.now()+86400000),
  })],true),200);
  await want(await commit(uid,[write(other,base,['updatedAt'])]),403);
  await want(await commit(uid,[write(path,{...base,extra:'private'},['updatedAt'])]),403);
  await want(await commit(uid,[write(path,{...base,revision:2},['updatedAt'])]),403);
  await want(await commit(uid,[write(path,base,['updatedAt'])]),200);
  await want(await call('/'+path),403);
  await want(await call('/'+path,{uid:'drive-bob'}),403);
  await want(await call('/'+path,{uid}),200);
  await want(await commit(uid,[write(path,base,['updatedAt'])]),403);
  await want(await commit(uid,[write(path,{...base,revision:2},['updatedAt'])]),200);
  await want(await call('/'+path,{uid,method:'DELETE'}),403);
});
