import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

const project = 'jd-studio-285';
const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const prefix = '/api/studio/audio';
export const maximumAudioBytes = 16 * 1024 * 1024;
const format = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/wav': 'wav' } as const;
const objectId = /^\d{13}-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(webm|ogg|m4a|wav)$/;
type Format = keyof typeof format;
type Stored = {key:string; size:number; uploaded:Date; httpMetadata?:{contentType?:string}; body?:ReadableStream};
export type AudioBucket = {
  list(options:{prefix:string; limit:number; cursor?:string}):Promise<{objects:Stored[]; truncated:boolean; cursor?:string}>;
  put(key:string, bytes:Uint8Array, opts:{httpMetadata:{contentType:string}}):Promise<unknown>;
  get(key:string):Promise<Stored|null>;
  delete(key:string):Promise<void>;
  head(key:string):Promise<Stored|null>;
};
export type AudioEnv = {STUDIO_AUDIO?:AudioBucket; STUDIO_AUDIO_ENABLED?:string};
const noStore = {'Cache-Control':'private, no-store', Vary:'Authorization', 'X-Content-Type-Options':'nosniff'};
const reply = (status:number, data:unknown) => Response.json(data,{status,headers:noStore});
const isFormat = (mime:string): mime is Format => Object.hasOwn(format,mime);

async function cappedBody(request:Request) {
  const size = request.headers.get('Content-Length');
  if (size && (!/^\d+$/.test(size) || Number(size)>maximumAudioBytes)) return null;
  const reader=request.body?.getReader();
  if (!reader) return null;
  const parts:Uint8Array[]=[];
  let length=0;
  try {
    for (;;) {
      const current=await reader.read();
      if (current.done) break;
      length+=current.value.byteLength;
      if (length>maximumAudioBytes) { await reader.cancel(); return null; }
      parts.push(current.value);
    }
  } finally { reader.releaseLock(); }
  if (length===0 || (size && length!==Number(size))) return null;
  const bytes=new Uint8Array(length);
  let offset=0;
  for (const part of parts) {bytes.set(part,offset);offset+=part.length;}
  return bytes;
}

function audioSignature(body:Uint8Array, type:Format) {
  const text=(from:number,to:number)=>String.fromCharCode(...body.slice(from,to));
  if (type==='audio/webm') return body.length>=12 && body[0]===0x1a && body[1]===0x45 && body[2]===0xdf && body[3]===0xa3;
  if (type==='audio/ogg') return body.length>=28 && text(0,4)==='OggS' && body[4]===0;
  if (type==='audio/mp4') return body.length>=16 && text(4,8)==='ftyp';
  return body.length>=44 && text(0,4)==='RIFF' && text(8,12)==='WAVE';
}

export async function verifiedStudioOwner(request:Request,jwks:JWTVerifyGetKey=keys,admits=(email:string|undefined)=>email==='info@jamaldrenthe.com'):Promise<string|Response> {
  const bearer=/^Bearer ([A-Za-z0-9._-]{1,8192})$/.exec(request.headers.get('Authorization') ?? '');
  if (!bearer) return reply(401,{error:'sign-in-required'});
  try {
    const {payload}=await jwtVerify(bearer[1],jwks,{issuer:'https://securetoken.google.com/'+project,audience:project,
      algorithms:['RS256'],requiredClaims:['iss','aud','sub','exp','iat','auth_time']});
    const now=Math.floor(Date.now()/1000);
    if (payload.aud!==project || !payload.sub || payload.sub.length>128 ||
        typeof payload.iat!=='number'||payload.iat>now||
        typeof payload.auth_time!=='number'||payload.auth_time<=0||payload.auth_time>payload.iat) return reply(401,{error:'invalid-session'});
    const provider=(payload.firebase as {sign_in_provider?:unknown}|undefined)?.sign_in_provider;
    if (provider!=='google.com'||payload.email_verified!==true||!admits(typeof payload.email==='string'?payload.email:undefined)) {
      return reply(403,{error:'private-pilot'});
    }
    return payload.sub;
  } catch (error) {
    const code=error && typeof error==='object' && 'code' in error ? error.code : null;
    if (code==='ERR_JWKS_TIMEOUT'||code==='ERR_JOSE_GENERIC'||error instanceof TypeError) return reply(503,{error:'verification-unavailable'});
    return reply(401,{error:'invalid-session'});
  }
}

export function createStudioAudioHandler(jwks:JWTVerifyGetKey=keys, admits=(email:string|undefined)=>email==='info@jamaldrenthe.com') {
  return async (request:Request,env:AudioEnv):Promise<Response> => {
    const url=new URL(request.url);
    const id=url.pathname===prefix ? '' : url.pathname.startsWith(prefix+'/') ? url.pathname.slice(prefix.length+1) : '/';
    if (id && !objectId.test(id)) return reply(404,{error:'not-found'});
    if (id ? !['GET','DELETE'].includes(request.method) : !['GET','POST'].includes(request.method)) return reply(405,{error:'method-not-allowed'});
    const session=await verifiedStudioOwner(request,jwks,admits);
    if(typeof session!=='string') return session;
    const uid=session;

    const bucket=env.STUDIO_AUDIO;
    if (env.STUDIO_AUDIO_ENABLED!=='true'||!bucket) return reply(503,{error:'cloud-disabled'});
    const accountDigest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(uid));
    const owner=Array.from(new Uint8Array(accountDigest),b=>b.toString(16).padStart(2,'0')).join('');
    const base='recordings/v1/'+owner+'/';
    try {
      if (!id && request.method==='GET') {
        const cursor=url.searchParams.get('cursor') ?? undefined;
        if (cursor && (cursor.length>2048 || !/^[A-Za-z0-9+/=_-]+$/.test(cursor))) return reply(400,{error:'invalid-cursor'});
        const page=await bucket.list({prefix:base,limit:25,cursor});
        return reply(200,{ids:page.objects.map(item=>item.key).filter(key=>key.startsWith(base)).map(key=>key.slice(base.length)).filter(key=>objectId.test(key)),next:page.truncated?page.cursor:undefined});
      }
      if (!id) {
        const type=(request.headers.get('Content-Type')??'').split(';',1)[0].toLowerCase();
        if (!isFormat(type)) return reply(415,{error:'invalid-audio-type'});
        if (request.headers.get('X-Studio-Own-Audio')!=='yes') return reply(400,{error:'ownership-acknowledgment-required'});
        const bytes=await cappedBody(request);
        if (!bytes) return reply(413,{error:'invalid-audio-size'});
        if (!audioSignature(bytes,type)) return reply(415,{error:'invalid-audio'});
        const key=(9999999999999-Date.now())+'-'+crypto.randomUUID()+'.'+format[type];
        await bucket.put(base+key,bytes,{httpMetadata:{contentType:type}});
        return reply(201,{id:key});
      }
      if (request.method==='DELETE') {
        if (!await bucket.head(base+id)) return reply(404,{error:'not-found'});
        await bucket.delete(base+id);
        if (await bucket.head(base+id)) return reply(503,{error:'deletion-not-confirmed'});
        return new Response(null,{status:204,headers:noStore});
      }
      const object=await bucket.get(base+id);
      if (!object?.body) return reply(404,{error:'not-found'});
      const type=object.httpMetadata?.contentType??'';
      if (!isFormat(type) || object.size>maximumAudioBytes || !id.endsWith('.'+format[type])) return reply(415,{error:'invalid-audio'});
      return new Response(object.body,{headers:{...noStore,'Content-Type':type,'Content-Length':String(object.size),
        'Content-Disposition':'attachment; filename="studio-recording.'+format[type]+'"',
        'Content-Security-Policy':"default-src 'none'; sandbox"}});
    } catch {
      return reply(503,{error:'storage-unavailable'});
    }
  };
}
