import test from 'node:test';
import assert from 'node:assert/strict';
const host=process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:[0-9]+$/, 'Use local Firestore emulator only');
const project='demo-studio285';
const prefix='projects/'+project+'/databases/(default)/documents';
const root='http://'+host+'/v1/'+prefix;
const b64=data=>Buffer.from(JSON.stringify(data)).toString('base64url');
function jwt(uid,overrides={}){
  const n=Math.floor(Date.now()/1000);
  const {provider='google.com',omitEmail=false,omitVerified=false,email=uid+'@example.test',email_verified=true}=overrides;
  const payload={sub:uid,user_id:uid,aud:project,iss:'https://securetoken.google.com/'+project,iat:n,exp:n+3600,
    ...(!omitEmail?{email}:{}),...(!omitVerified?{email_verified}:{}),
    ...(provider===null?{}:{firebase:{sign_in_provider:provider}})};
  return b64({alg:'none',typ:'JWT'})+'.'+b64(payload)+'.';
}
const call=(path,{uid,auth,admin,method='GET',body}={})=>fetch(root+path,{method,headers:{
  'Content-Type':'application/json',...(uid||admin?{Authorization:'Bearer '+(admin?'owner':jwt(uid,auth))}:{})},
  ...(body?{body:JSON.stringify(body)}:{})
});
const fieldValue=v=>{
  if(v===null)return {nullValue:null};
  if(v instanceof Date)return {timestampValue:v.toISOString()};
  if(typeof v==='boolean')return {booleanValue:v};
  if(Number.isInteger(v))return {integerValue:String(v)};
  if(typeof v==='number')return {doubleValue:v};
  if(Array.isArray(v))return {arrayValue:{values:v.map(fieldValue)}};
  if(typeof v==='object')return {mapValue:{fields:fields(v)}};
  return {stringValue:String(v)};
};
const fields=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,fieldValue(v)]));
const write=(path,data,times=[],mask=null)=>({update:{name:prefix+'/'+path,fields:fields(data)},
  ...(mask?{updateMask:{fieldPaths:mask}}:{}),
  ...(times.length?{updateTransforms:times.map(fieldPath=>({fieldPath,setToServerValue:'REQUEST_TIME'}))}:{})});
const commit=(uid,writes,admin=false,auth={})=>call(':commit',{method:'POST',uid,auth,admin,body:{writes}});
const want=async(response,code)=>assert.equal(response.status,code,await response.text());
const ownerAuth={email:'info@jamaldrenthe.com',provider:'google.com',email_verified:true};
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
const feed=(uid,limit,auth={})=>call(':runQuery',{uid,auth,method:'POST',body:{structuredQuery:{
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

test('Regular users can edit allowed profile fields only, preserving registration fields and legacy docs',async()=>{
  const uid='member-one',username='member-one';
  const auth={email:username+'@users.studio285.app',provider:'password',email_verified:false};
  const accountPath='studioUsers/'+uid+'/profile/account';
  const usernamePath='usernames/'+username;
  const registration={
    username,firstName:'Luna',lastName:'Solis',artistName:'Luna',email:'luna@example.test',
    phone:'+31600000001',plan:'starter',billingType:'personal',country:'NL',role:'vocalist',
    genre:'rnb',focus:['vocal'],goal:'regular',experience:'intermediate',notes:'Initial',updatesOptIn:false,
  };
  // Missing companion doc in registration batch is cleanly rejected (existsAfter guard)
  await want(await commit(uid,[write(usernamePath,{uid},['createdAt'])],false,auth),403);
  await want(await commit(uid,[write(accountPath,registration,['createdAt','updatedAt'])],false,auth),403);
  // Atomic registration succeeds
  await want(await commit(uid,[
    write(usernamePath,{uid},['createdAt']),
    write(accountPath,registration,['createdAt','updatedAt']),
  ],false,auth),200);
  await want(await call('/'+accountPath,{uid,auth}),200);
  // Allowed profile update (matches JD-Studio-285 account.js)
  await want(await commit(uid,[
    write(accountPath,{firstName:'Luna-May',lastName:'Solis',artistName:'Luna S',phone:'+31600000002'},['updatedAt'],
      ['firstName','lastName','artistName','phone']),
  ],false,auth),200);
  const updated=await (await call('/'+accountPath,{uid,auth})).json();
  assert.equal(updated.fields.firstName.stringValue,'Luna-May');
  assert.equal(updated.fields.artistName.stringValue,'Luna S');
  assert.equal(updated.fields.plan.stringValue,'starter');
  assert.equal(updated.fields.role.stringValue,'vocalist');
  assert.equal(updated.fields.email.stringValue,'luna@example.test');
  // Disallowed mutations: registration fields, roles, approval, subscription, owner identity, invalid values
  for(const [patch,mask] of [
    [{plan:'studio'},['plan']],
    [{role:'studio'},['role']],
    [{email:'info@jamaldrenthe.com'},['email']],
    [{username:'other-name'},['username']],
    [{billingType:'business'},['billingType']],
    [{country:'BE'},['country']],
    [{notes:'Escalated'},['notes']],
    [{decision:'approved'},['decision']],
    [{subscription:'active'},['subscription']],
    [{isOwner:true},['isOwner']],
    [{firstName:''},['firstName']],
    [{firstName:'a'.repeat(81)},['firstName']],
  ]){
    await want(await commit(uid,[write(accountPath,patch,['updatedAt'],mask)],false,auth),403);
  }
  // Regular user cannot self-approve membership
  const auditId='00000000000000000091';
  const selfMember={decision:'approved',plan:'studio',subscription:'active',expiresAt:new Date(Date.now()+86400000),updatedBy:uid,auditId};
  await want(await commit(uid,[
    write('studioUsers/'+uid+'/access/membership',selfMember,['updatedAt']),
    write('studioUsers/'+uid+'/membershipHistory/'+auditId,selfMember,['updatedAt']),
  ],false,auth),403);
  // Existing legacy document with extra historical field remains editable on allowed fields only
  const legacyUid='legacy-member',legacyUser='legacy-member';
  const legacyAuth={email:legacyUser+'@users.studio285.app',provider:'password',email_verified:false};
  const legacyPath='studioUsers/'+legacyUid+'/profile/account';
  await want(await commit(null,[
    write('usernames/'+legacyUser,{uid:legacyUid,createdAt:new Date()}),
    write(legacyPath,{username:legacyUser,firstName:'Legacy',lastName:'Artist',plan:'pro',legacySource:'v0',createdAt:new Date(),updatedAt:new Date()}),
  ],true),200);
  await want(await commit(legacyUid,[
    write(legacyPath,{firstName:'Legacy Updated',lastName:'Artist',artistName:'LA',phone:''},['updatedAt'],
      ['firstName','lastName','artistName','phone']),
  ],false,legacyAuth),200);
  await want(await commit(legacyUid,[write(legacyPath,{legacySource:'tampered'},['updatedAt'],['legacySource'])],false,legacyAuth),403);
  await want(await commit(legacyUid,[write(legacyPath,{plan:'studio'},['updatedAt'],['plan'])],false,legacyAuth),403);
});

test('Missing-document guards handle absent usernames, memberships, profiles, and alias owners safely',async()=>{
  // Password user with missing /usernames/{name} doc gets clean 403 (never 500)
  const orphanAuth={email:'orphan-user@users.studio285.app',provider:'password',email_verified:false};
  await want(await commit(null,[write('studioUsers/orphan-user/profile/account',{
    username:'orphan-user',firstName:'Orphan',lastName:'User',email:'o@example.test',plan:'starter',createdAt:new Date(),updatedAt:new Date(),
  })],true),200);
  await want(await call('/studioUsers/orphan-user/access/membership',{uid:'orphan-user',auth:orphanAuth}),403);
  await want(await call('/studioUsers/orphan-user/musicDrive/library',{uid:'orphan-user',auth:orphanAuth}),403);
  await want(await commit('orphan-user',[
    write('studioUsers/orphan-user/profile/account',{firstName:'New',lastName:'Name'},['updatedAt'],['firstName','lastName']),
  ],false,orphanAuth),403);
  // Token missing email / email_verified claims gets clean 403
  const minimalAuth={provider:'custom',omitEmail:true,omitVerified:true};
  await want(await call('/studioUsers/orphan-user/access/membership',{uid:'minimal',auth:minimalAuth}),403);
  // Incomplete membership document (missing plan/expiresAt) fails closed cleanly
  await want(await commit(null,[write('studioUsers/broken-mem/access/membership',{decision:'approved',subscription:'active'})],true),200);
  await want(await commit('broken-mem',[write('studioUsers/broken-mem/musicDrive/library',{schema:1,revision:1,payload:'[]'},['updatedAt'])]),403);
  // Owner membership writes require existing profile/account and atomic companion doc
  const auditMissing='00000000000000000092';
  const entry={decision:'approved',plan:'pro',subscription:'active',expiresAt:new Date(Date.now()+86400000),updatedBy:'owner-uid',auditId:auditMissing};
  await want(await commit('owner-uid',[
    write('studioUsers/no-such-user/access/membership',entry,['updatedAt']),
    write('studioUsers/no-such-user/membershipHistory/'+auditMissing,entry,['updatedAt']),
  ],false,ownerAuth),403);
  await want(await commit('owner-uid',[write('studioUsers/member-one/access/membership',entry,['updatedAt'])],false,ownerAuth),403);
  await want(await commit('owner-uid',[write('studioUsers/member-one/membershipHistory/'+auditMissing,entry,['updatedAt'])],false,ownerAuth),403);
  // Artist network with missing artistNetworkOwners/{alias}: non-owner gets 403, verified Google owner can still moderate
  const orphanAlias='eeeeeeeeeeeeeeeeeeee',orphanPost='ffffffffffffffffffff',orphanComment='gggggggggggggggggggg';
  const orphanPostPath='artistNetworkPosts/'+orphanPost;
  const orphanCommentPath=orphanPostPath+'/comments/'+orphanComment;
  const orphanLikePath=orphanPostPath+'/likes/'+orphanAlias;
  await want(await commit(null,[
    write(orphanPostPath,{alias:orphanAlias,displayName:'Ghost',body:'Orphan post',createdAt:new Date()}),
    write(orphanCommentPath,{alias:orphanAlias,displayName:'Ghost',body:'Orphan comment',createdAt:new Date()}),
    write(orphanLikePath,{createdAt:new Date()}),
  ],true),200);
  await want(await commit('art-alice',[write('artistNetworkPosts/hhhhhhhhhhhhhhhhhhhh',msg(orphanAlias,'Ghost','Spoof'),['createdAt'])]),403);
  await want(await call('/'+orphanPostPath,{uid:'art-alice',method:'DELETE'}),403);
  await want(await call('/'+orphanCommentPath,{uid:'art-alice',method:'DELETE'}),403);
  await want(await call('/'+orphanLikePath,{uid:'art-alice',method:'DELETE'}),403);
  await want(await call('/'+orphanLikePath,{uid:'owner-uid',auth:ownerAuth,method:'DELETE'}),200);
  await want(await call('/'+orphanCommentPath,{uid:'owner-uid',auth:ownerAuth,method:'DELETE'}),200);
  await want(await call('/'+orphanPostPath,{uid:'owner-uid',auth:ownerAuth,method:'DELETE'}),200);
});

test('Verified Google owner vs alternate/multiple owners, isolation, and paid tier gates',async()=>{
  const audit1='00000000000000000101',audit2='00000000000000000102',audit3='00000000000000000103';
  const memberAuth={email:'member-one@users.studio285.app',provider:'password',email_verified:false};
  const future=new Date(Date.now()+86400000);
  const makeAudit=(id,uid,updatedBy,plan,subscription)=>([
    write('studioUsers/'+uid+'/access/membership',{decision:'approved',plan,subscription,expiresAt:future,updatedBy,auditId:id},['updatedAt']),
    write('studioUsers/'+uid+'/membershipHistory/'+id,{decision:'approved',plan,subscription,expiresAt:future,updatedBy,auditId:id},['updatedAt']),
  ]);
  const alternateOwners=[
    ['second-google',{email:'second-owner@jamaldrenthe.com',provider:'google.com',email_verified:true}],
    ['other-google',{email:'other-admin@example.test',provider:'google.com',email_verified:true}],
    ['password-spoof',{email:'info@jamaldrenthe.com',provider:'password',email_verified:true}],
    ['custom-spoof',{email:'info@jamaldrenthe.com',provider:'custom',email_verified:true}],
    ['unverified-google',{email:'info@jamaldrenthe.com',provider:'google.com',email_verified:false}],
  ];
  // Seed a post by art-alice to verify moderation is restricted to the single verified Google owner
  const modPost='artistNetworkPosts/mmmmmmmmmmmmmmmmmmmm';
  await want(await commit('art-alice',[write(modPost,msg(aliasA,'Synth A','Needs review'),['createdAt'])]),200);
  for(const [uid,auth] of alternateOwners){
    await want(await commit(uid,makeAudit(audit1,'member-one',uid,'pro','active'),false,auth),403);
    await want(await call('/studioUsers/member-one/access/membership',{uid,auth}),403);
    await want(await call('/'+modPost,{uid,auth,method:'DELETE'}),403);
  }
  // Verified Google owner approves Starter -> session & Music Drive allowed, presets blocked
  await want(await commit('owner-uid',makeAudit(audit1,'member-one','owner-uid','starter','active'),false,ownerAuth),200);
  await want(await call('/studioUsers/member-one/access/membership',{uid:'owner-uid',auth:ownerAuth}),200);
  await want(await call('/studioUsers/member-one/access/membership',{uid:'member-one',auth:memberAuth}),200);
  const v2Session='studioUsers/member-one/vocalV2/SessionDoc0000000001';
  const v2Preset='studioUsers/member-one/vocalV2/PresetDoc00000000001';
  const mixPreset='studioUsers/member-one/mixPresets/MixPreset00000000001';
  await want(await commit('member-one',[write(v2Session,{schema:2,kind:'session',name:'Take 1',payload:'{}'},['createdAt'])],false,memberAuth),200);
  await want(await commit('member-one',[write(v2Preset,{schema:2,kind:'preset',name:'Chain 1',payload:'{}'},['createdAt'])],false,memberAuth),403);
  await want(await commit('member-one',[write(mixPreset,{schema:1,name:'Master',kind:'master',values:{masterDb:-3}},['createdAt'])],false,memberAuth),403);
  await want(await commit('member-one',[write('studioUsers/member-one/musicDrive/library',{schema:1,revision:1,payload:'[]'},['updatedAt'])],false,memberAuth),200);
  // Upgrade to Pro -> vocalV2 presets and mixPresets allowed
  await want(await commit('owner-uid',makeAudit(audit2,'member-one','owner-uid','pro','active'),false,ownerAuth),200);
  await want(await commit('member-one',[write(v2Preset,{schema:2,kind:'preset',name:'Chain 1',payload:'{}'},['createdAt'])],false,memberAuth),200);
  await want(await commit('member-one',[write(mixPreset,{schema:1,name:'Master',kind:'master',values:{masterDb:-3}},['createdAt'])],false,memberAuth),200);
  // Suspend -> new paid writes blocked, existing private reads/deletes remain intact
  await want(await commit('owner-uid',makeAudit(audit3,'member-one','owner-uid','pro','suspended'),false,ownerAuth),200);
  await want(await commit('member-one',[write('studioUsers/member-one/vocalV2/SessionDoc0000000002',{schema:2,kind:'session',name:'Take 2',payload:'{}'},['createdAt'])],false,memberAuth),403);
  await want(await commit('member-one',[write('studioUsers/member-one/mixPresets/MixPreset00000000002',{schema:1,name:'Master 2',kind:'master',values:{masterDb:-2}},['createdAt'])],false,memberAuth),403);
  await want(await call('/'+v2Session,{uid:'member-one',auth:memberAuth}),200);
  await want(await call('/'+mixPreset,{uid:'member-one',auth:memberAuth}),200);
  await want(await call('/'+mixPreset,{uid:'member-one',auth:memberAuth,method:'DELETE'}),200);
  // Cross-user & owner privacy: owner and other users cannot read/write member-one's private Music Drive or vocalV2
  await want(await call('/studioUsers/member-one/musicDrive/library',{uid:'owner-uid',auth:ownerAuth}),403);
  await want(await call('/'+v2Session,{uid:'owner-uid',auth:ownerAuth}),403);
  await want(await call('/studioUsers/member-one/profile/account',{uid:'legacy-member',auth:{email:'legacy-member@users.studio285.app',provider:'password',email_verified:false}}),403);
  // Owner can moderate art-alice's post and inspect bounded membershipHistory
  await want(await call('/'+modPost,{uid:'owner-uid',auth:ownerAuth,method:'DELETE'}),200);
  const historyQuery=(uid,auth,limit)=>call('/studioUsers/member-one:runQuery',{uid,auth,method:'POST',body:{structuredQuery:{
    from:[{collectionId:'membershipHistory'}],orderBy:[{field:{fieldPath:'updatedAt'},direction:'DESCENDING'}],...(limit?{limit}:{})
  }}});
  await want(await historyQuery('owner-uid',ownerAuth,15),200);
  await want(await historyQuery('owner-uid',ownerAuth,16),403);
  await want(await historyQuery('owner-uid',ownerAuth),403);
  await want(await historyQuery('member-one',memberAuth,15),403);
});

test('Beheer collectionGroup(profile) query supports bounded __name__ pagination for verified Google owner only',async()=>{
  // Seed 22 synthetic profiles to exercise 20-item page size + startAfter cursor pagination
  const seeded=[];
  for(let i=1;i<=22;i++){
    const id='beheer-'+String(i).padStart(2,'0');
    seeded.push(write('studioUsers/'+id+'/profile/account',{
      username:id,firstName:'User',lastName:String(i),email:id+'@example.test',plan:'starter',createdAt:new Date(),updatedAt:new Date(),
    }));
  }
  await want(await commit(null,seeded,true),200);
  const beheerQuery=(uid,auth,{limit,after}={})=>call(':runQuery',{uid,auth,method:'POST',body:{structuredQuery:{
    from:[{collectionId:'profile',allDescendants:true}],
    orderBy:[{field:{fieldPath:'__name__'},direction:'ASCENDING'}],
    ...(after?{startAt:{values:[{referenceValue:after}],before:false}}:{}),
    ...(limit!==undefined?{limit}:{}),
  }}});
  // Verified Google owner: page 1 (limit 20) and page 2 (startAfter last doc, limit 20)
  const page1Res=await beheerQuery('owner-uid',ownerAuth,{limit:20});
  assert.equal(page1Res.status,200);
  const page1Docs=(await page1Res.json()).filter(r=>r.document).map(r=>r.document.name);
  assert.equal(page1Docs.length,20);
  assert.deepEqual([...page1Docs].sort(),page1Docs);
  const page2Res=await beheerQuery('owner-uid',ownerAuth,{limit:20,after:page1Docs.at(-1)});
  assert.equal(page2Res.status,200);
  const page2Docs=(await page2Res.json()).filter(r=>r.document).map(r=>r.document.name);
  assert.ok(page2Docs.length>=2,'Expected remaining seeded profiles on page 2');
  assert.ok(page2Docs[0]>page1Docs.at(-1),'Page 2 must start strictly after page 1 cursor');
  assert.equal(page1Docs.filter(n=>page2Docs.includes(n)).length,0);
  // Limit enforcement for owner
  await want(await beheerQuery('owner-uid',ownerAuth,{}),403);
  await want(await beheerQuery('owner-uid',ownerAuth,{limit:21}),403);
  // Non-owners and alternate owners cannot run Beheer query
  await want(await beheerQuery(null,{},{limit:20}),403);
  await want(await beheerQuery('member-one',{email:'member-one@users.studio285.app',provider:'password',email_verified:false},{limit:20}),403);
  await want(await beheerQuery('second-google',{email:'second-owner@jamaldrenthe.com',provider:'google.com',email_verified:true},{limit:20}),403);
  await want(await beheerQuery('unverified',{email:'info@jamaldrenthe.com',provider:'google.com',email_verified:false},{limit:20}),403);
  await want(await beheerQuery('password-spoof',{email:'info@jamaldrenthe.com',provider:'password',email_verified:true},{limit:20}),403);
});
