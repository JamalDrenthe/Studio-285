import type { Session } from './model';
import type { Library } from './audio';

const KEY = 'jd-studio285:hub-launch:v1';
const MAX_AGE = 5 * 60 * 1000;
export type HubLaunch = { nonce:string; uid:string; id:string; kind:'session'|'preset'; mode:'vocal'|'production'; createdAt:number };
export type HubLaunchInput = { request:HubLaunch } | { error:string } | null;

// Consume exactly once. Generic workspace links, copied URLs, expired requests
// and URL edits cannot open a cloud document for another account.
export function consumeHubLaunch(url:URL, storage:Pick<Storage,'getItem'|'removeItem'>, now=Date.now()):HubLaunchInput {
  const hasSelection=url.searchParams.has('hubLaunch')||url.searchParams.has('hubProject');
  let raw:string|null=null;
  try { raw=storage.getItem(KEY);storage.removeItem(KEY); } catch { /* fail closed */ }
  if(!hasSelection)return null;
  try {
    const r=JSON.parse(raw??'null') as HubLaunch;
    const mode=url.searchParams.has('production')?'production':'vocal';
    if(!r||typeof r.uid!=='string'||!r.uid||r.uid.length>128||
      !/^[a-zA-Z0-9]{20}$/.test(r.id)||!/^[-a-f0-9]{36}$/.test(r.nonce)||
      r.id!==url.searchParams.get('hubProject')||r.nonce!==url.searchParams.get('hubLaunch')||
      url.searchParams.getAll('hubProject').length!==1||url.searchParams.getAll('hubLaunch').length!==1||
      r.mode!==mode||!['session','preset'].includes(r.kind)||(r.kind==='preset'&&mode!=='vocal')||
      !Number.isFinite(r.createdAt)||r.createdAt>now+1000||now-r.createdAt>MAX_AGE)throw Error();
    return {request:r};
  }catch{return {error:'This project link has expired or is incomplete. Select the project again in Member Hub.'};}
}
export function takeHubLaunch():HubLaunchInput {
  const url=new URL(location.href);
  const blockedStorage={getItem:()=>null,removeItem:()=>{}};
  let storage:Pick<Storage,'getItem'|'removeItem'>=blockedStorage;
  try{storage=window.sessionStorage;}catch{/* fail closed */}
  const input=consumeHubLaunch(url,storage);
  if(url.searchParams.has('hubProject')||url.searchParams.has('hubLaunch')){
    url.searchParams.delete('hubProject');url.searchParams.delete('hubLaunch');
    history.replaceState(history.state,'',url.pathname+url.search+url.hash);
  }
  return input;
}

export type PreparedHubSession={session:Session;library:Library};
export async function prepareHubSession(request:HubLaunch,signal:AbortSignal):Promise<PreparedHubSession>{
  if(Date.now()-request.createdAt>MAX_AGE)throw Error('This project link has expired. Select it again in Member Hub.');
  const cloud=await import('../firebase/studioCloud');
  const {session,validPreset}=await import('./model');
  const {recall,restore,checkSession}=await import('./storage');
  const assertCurrent=()=>{
    if(signal.aborted)throw Error('Project opening was cancelled.');
    cloud.assertStudioAccount(request.uid);
  };
  await cloud.waitForStudioAccount(request.uid);
  assertCurrent();
  const item=await cloud.getVocalDocument(request.uid,request.id);
  assertCurrent();
  if(item.kind!==request.kind)throw Error('The selected project type is no longer available.');
  const payload=JSON.parse(item.payload);
  if(item.kind==='preset'){
    if(request.mode!=='vocal'||!validPreset(payload))throw Error('This preset is not compatible with Vocal Studio.');
    const next=session();
    next.name=('Preset: '+item.name).slice(0,64);
    next.tracks[0]={...next.tracks[0],mix:payload};
    checkSession(next);
    assertCurrent();
    return {session:next,library:new Map()};
  }
  if(!payload||!payload.p||!Array.isArray(payload.files))throw Error('The project backup is incomplete.');
  const next=await recall(payload,request.uid,new OfflineAudioContext(1,1,48000));
  assertCurrent();
  checkSession(next);
  const library=await restore(next);
  assertCurrent();
  if(next.clips.some(c=>!library.has(c.asset)))throw Error('The project audio could not be restored completely.');
  return {session:next,library};
}
