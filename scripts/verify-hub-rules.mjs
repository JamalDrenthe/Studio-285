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
const uidA='hub-alice',uidB='hub-bob',uidC='hub-cara',uidX='hub-expired';
const aliasA='A1234567890123456789',aliasB='B1234567890123456789',aliasC='C1234567890123456789',aliasX='X1234567890123456789';
const noteId='N1234567890123456789',vaultId='V1234567890123456789',messageId='M1234567890123456789',splitId='S1234567890123456789';
const threadId=aliasA+'_'+aliasB,thread='studioHubThreads/'+threadId,split='studioHubSplits/'+splitId;
const own=(uid,...p)=>'studioUsers/'+uid+'/'+p.join('/');
const query=(uid,collectionId,limit,contains)=>call(':runQuery',{uid,method:'POST',body:{structuredQuery:{
  from:[{collectionId}],...(limit!==null?{limit}:{}),...(contains?{where:{fieldFilter:{field:{fieldPath:'participants'},op:'ARRAY_CONTAINS',value:{stringValue:contains}}}}:{})
}}});
async function seed(){
  for(const [uid,alias,displayName] of [[uidA,aliasA,'Hub A'],[uidB,aliasB,'Hub B'],[uidC,aliasC,'Hub C'],[uidX,aliasX,'Hub X']]){
    await want(await commit(null,[
      write(own(uid,'access','membership'),{decision:'approved',plan:'starter',subscription:'active',expiresAt:new Date(Date.now()+(uid===uidX?-86400000:86400000))}),
      write(own(uid,'artistNetwork','profile'),{alias}),
      write('artistNetworkOwners/'+alias,{uid}),
      write('artistNetworkArtists/'+alias,{displayName},['createdAt','updatedAt']),
    ],true),200);
  }
}
test('Hub private notes and vault: membership, ownership, schema and immutable creation time',async()=>{
  await seed();
  const note=own(uidA,'hubNotes',noteId),vault=own(uidA,'hubVault',vaultId);
  const noteData={schema:1,title:'Hook idea',folder:'Writing',body:'Private notes',tags:'music'};
  const vaultData={schema:1,title:'Demo rights note',kind:'Beat',license:'Private',remixAllowed:false,description:'Metadata only'};
  await want(await commit(uidC,[write(note,noteData,['createdAt','updatedAt'])]),403);
  await want(await commit(uidX,[write(own(uidX,'hubNotes',noteId),noteData,['createdAt','updatedAt'])]),403);
  await want(await commit(uidA,[write(note,noteData,['createdAt','updatedAt'])]),200);
  await want(await call('/'+note,{uid:uidA}),200);
  await want(await call('/'+note,{uid:uidB}),403);
  await want(await call('/'+note),403);
  await want(await commit(uidA,[write(note,{title:'Edited'},['updatedAt'],['title','updatedAt'])]),200);
  await want(await commit(uidA,[write(note,{owner:uidA},['updatedAt'],['owner','updatedAt'])]),403);
  await want(await commit(uidA,[write(note,{title:'Edited'},['createdAt','updatedAt'],['title','createdAt','updatedAt'])]),403);
  await want(await commit(uidA,[write(vault,vaultData,['createdAt','updatedAt'])]),200);
  await want(await call('/'+vault,{uid:uidA}),200);
  await want(await call('/'+vault,{uid:uidB}),403);
  await want(await commit(uidA,[write(vault,{c2paCertified:true},['updatedAt'],['c2paCertified','updatedAt'])]),403);
  await want(await call('/'+vault,{uid:uidB,method:'DELETE'}),403);
  await want(await call('/'+vault,{uid:uidA,method:'DELETE'}),200);
});
test('Hub chat: alias ownership, participant query, nonparticipants, spoofing and membership',async()=>{
  const data={schema:1,participants:[aliasA,aliasB]};
  await want(await commit(uidC,[write(thread,data,['createdAt'])]),403);
  await want(await commit(uidA,[write(thread,data,['createdAt'])]),200);
  await want(await call('/'+thread,{uid:uidA}),200);
  await want(await call('/'+thread,{uid:uidB}),200);
  await want(await call('/'+thread,{uid:uidC}),403);
  await want(await call('/'+thread,{uid:uidX}),403);
  await want(await query(uidA,'studioHubThreads',25,aliasA),200);
  await want(await query(uidC,'studioHubThreads',25,aliasA),403);
  await want(await query(uidA,'studioHubThreads',25,null),403);
  await want(await query(uidA,'studioHubThreads',26,aliasA),403);
  const message=thread+'/messages/'+messageId;
  await want(await commit(uidB,[write(message,{alias:aliasA,body:'forged'},['createdAt'])]),403);
  await want(await commit(uidC,[write(message,{alias:aliasC,body:'outsider'},['createdAt'])]),403);
  await want(await commit(uidA,[write(message,{alias:aliasA,body:'Message'},['createdAt'])]),200);
  await want(await call('/'+message,{uid:uidB}),200);
  await want(await call('/'+message,{uid:uidC}),403);
  await want(await commit(uidA,[write(message,{body:'edited'},[],['body'])]),403);
});
test('Hub split sheet: percentages, participants and individual consent only',async()=>{
  const proposal={schema:1,title:'Demo song',license:'Demo terms',participants:[aliasA,aliasB,aliasC],shares:[50,30,20],createdBy:aliasA};
  await want(await commit(uidA,[write(split,{...proposal,shares:[60,30,20]},['createdAt'])]),403);
  await want(await commit(uidA,[write(split,{...proposal,participants:[aliasA,aliasA,aliasC]},['createdAt'])]),403);
  await want(await commit(uidC,[write(split,proposal,['createdAt'])]),403);
  await want(await commit(uidA,[write(split,proposal,['createdAt'])]),200);
  await want(await query(uidA,'studioHubSplits',25,aliasA),200);
  await want(await query(uidX,'studioHubSplits',25,aliasX),403);
  await want(await call('/'+split,{uid:uidB}),200);
  await want(await call('/'+split,{uid:uidX}),403);
  const consentA=split+'/consents/'+aliasA,consentB=split+'/consents/'+aliasB;
  await want(await commit(uidB,[write(consentA,{},['acceptedAt'])]),403);
  await want(await commit(uidA,[write(consentA,{},['acceptedAt'])]),200);
  await want(await commit(uidA,[write(consentA,{},['acceptedAt'])]),403);
  await want(await commit(uidB,[write(consentB,{},['acceptedAt'])]),200);
  await want(await commit(uidA,[write(split,{shares:[20,40,40]},[],['shares'])]),403);
  await want(await call('/'+consentB,{uid:uidC}),200);
  await want(await call('/'+consentB,{uid:uidX}),403);
});
test('Hub add-on requests: members request only, admin reviews atomically, quotas cannot be self-granted or repeated',async()=>{
  const id='R1234567890123456789',request=own(uidA,'hubAddonRequests',id),entitlement=own(uidA,'access','addons');
  const owner='hub-owner',ownerAuth={email:'info@jamaldrenthe.com',provider:'google.com',email_verified:true};
  const pending={schema:1,kind:'backup',gb:5,status:'pending',reviewedAt:null,reviewedBy:null};
  await want(await commit(uidA,[write(request,pending,['createdAt','updatedAt'])]),200);
  await want(await call('/'+request,{uid:uidB}),403);
  const grant={schema:1,storageBytes:0,backupBytes:5000000000,lastRequestId:id,updatedBy:owner};
  const approve=write(request,{status:'approved',reviewedBy:owner},['reviewedAt','updatedAt'],['status','reviewedBy','reviewedAt','updatedAt']);
  await want(await commit(uidA,[write(entitlement,{...grant,updatedBy:uidA},['updatedAt'])]),403);
  await want(await commit(owner,[approve],false,ownerAuth),403);
  await want(await commit(owner,[write(entitlement,{...grant,backupBytes:32000000000},['updatedAt']),approve],false,ownerAuth),403);
  await want(await commit(owner,[write(entitlement,grant,['updatedAt']),approve],false,ownerAuth),200);
  await want(await call('/'+entitlement,{uid:uidA}),200);
  await want(await call('/'+entitlement,{uid:uidB}),403);
  await want(await commit(owner,[write(entitlement,{...grant,backupBytes:10000000000},['updatedAt']),approve],false,ownerAuth),403);
});

test('Verified Google identity can request one canonical profile, but cannot spoof email, take username or self-approve',async()=>{
 const make=(uid,name,email)=>[
  write('usernames/'+name,{uid},['createdAt']),
  write(own(uid,'profile','account'),{username:name,firstName:'Google',lastName:'Fixture',artistName:'Google Fixture',email,plan:'pro'},['createdAt','updatedAt'])
 ];
 const uid='hub-google-new',email='google-fixture@example.test',auth={email,provider:'google.com',email_verified:true};
 await want(await commit(uid,make(uid,'google-fixture',email),false,{...auth,email_verified:false}),403);
 await want(await commit(uid,make(uid,'google-fixture','other@example.test'),false,auth),403);
 await want(await commit(uid,[write('usernames/google-fixture',{uid},['createdAt'])],false,auth),403);
 await want(await commit(uid,make(uid,'google-fixture',email),false,auth),200);
 const profile=await (await call('/'+own(uid,'profile','account'),{uid,auth})).json();
 assert.equal(profile.fields.email.stringValue,email);
 assert.equal(profile.fields.plan.stringValue,'pro');
 await want(await commit('hub-google-other',make('hub-google-other','google-fixture','other@example.test'),false,{provider:'google.com',email:'other@example.test',email_verified:true}),403);
 await want(await commit(uid,make(uid,'other-google-fixture',email),false,auth),403);
 await want(await call('/'+own(uid,'access','membership'),{uid,auth}),404);
 await want(await commit(uid,[write(own(uid,'access','membership'),{decision:'approved',plan:'pro',subscription:'active',expiresAt:new Date(Date.now()+86400000)})],false,auth),403);
});
