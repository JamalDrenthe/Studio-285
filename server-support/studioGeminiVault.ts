type Statement={bind(...args:(number|string)[]):Statement;first<T>():Promise<T|null>;run():Promise<{success:boolean;meta:{changes:number}}>};
export interface GeminiVault {prepare(sql:string):Statement}
export type GeminiEnv={STUDIO_PERSONAL_GEMINI?:string;STUDIO_GEMINI_VAULT?:GeminiVault;STUDIO_GEMINI_VAULT_KEY?:string};
const encode=(value:Uint8Array)=>btoa(String.fromCharCode(...value));
const decode=(value:string)=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
const utf8=new TextEncoder();
const context=(uid:string)=>utf8.encode('studio285:gemini:v1:'+uid);
export const personalModel='gemini-4-neon'; // Paid-only; no free fallback.
export async function cipher(secret:string|undefined){
  if(!secret)return null;
  try {const raw=decode(secret);return raw.length===32?await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']):null;}
  catch{return null;}
}
export async function seal(secret:CryptoKey,uid:string,key:string){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const result=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context(uid)},secret,utf8.encode(key));
  return 'v1.'+encode(iv)+'.'+encode(new Uint8Array(result));
}
export async function openKey(secret:CryptoKey,uid:string,blob:string){
  const [version,iv,value]=blob.split('.');
  if(version!=='v1'||!iv||!value)throw Error('Invalid vault entry');
  return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(iv),additionalData:context(uid)},secret,decode(value)));
}
export const isGeminiKey=(key:unknown):key is string=>typeof key==='string'&&/^(?:AQ\.[A-Za-z0-9_-]{20,220}|AIza[A-Za-z0-9_-]{35})$/.test(key);
export async function bodyJson(request:Request,maxBytes:number){
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')??''))return null;
  const reader=request.body?.getReader();
  if(!reader)return null;
  let bytes=0,text='';const decoder=new TextDecoder('utf-8',{fatal:true});
  try {while(true){const read=await reader.read();if(read.done)break;bytes+=read.value.length;
    if(bytes>maxBytes){await reader.cancel();return null;}text+=decoder.decode(read.value,{stream:true});}
    return JSON.parse(text+decoder.decode()) as unknown;
  }catch{return null;}finally{reader.releaseLock();}
}
export const personalReply=(status:number,body:object)=>Response.json(body,{status,headers:{
  'Cache-Control':'private, no-store',Vary:'Authorization','X-Content-Type-Options':'nosniff',
}});
export async function reservePersonal(db:GeminiVault,uid:string,now=Date.now()){
  const day=Math.floor(now/86400000),slot=Math.floor(now/20000);
  const r=await db.prepare(`INSERT INTO studio_gemini_usage(uid,day,used,slot) VALUES(?1,?2,1,?3)
  ON CONFLICT(uid) DO UPDATE SET day=excluded.day,used=CASE WHEN day=excluded.day THEN used+1 ELSE 1 END,slot=excluded.slot
  WHERE slot<excluded.slot AND (day<excluded.day OR (day=excluded.day AND used<30))`).bind(uid,day,slot).run();
  if(!r.success)throw Error('Usage ledger unavailable');
  return r.meta.changes===1;
}
export async function personalKey(env:GeminiEnv,uid:string){
  if(env.STUDIO_PERSONAL_GEMINI!=='true'||!env.STUDIO_GEMINI_VAULT)return null;
  const secret=await cipher(env.STUDIO_GEMINI_VAULT_KEY);
  if(!secret)return null;
  const entry=await env.STUDIO_GEMINI_VAULT.prepare('SELECT sealed FROM studio_gemini_keys WHERE uid=?').bind(uid).first<{sealed:string}>();
  return entry?openKey(secret,uid,entry.sealed):null;
}
