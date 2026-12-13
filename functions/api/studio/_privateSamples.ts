import {verifiedStudioOwner} from './_privateAudio';

const endpoint='/api/studio/samples';
const ceiling=7_000_000_000, maxObject=64*1024*1024, maxCatalog=3*1024*1024;
const hashPattern=/^[0-9a-f]{64}$/;
const noStore={'Cache-Control':'private, no-store',Vary:'Authorization','X-Content-Type-Options':'nosniff'};
const json=(status:number,data:unknown)=>Response.json(data,{status,headers:noStore});
const hex=(input:ArrayBuffer)=>Array.from(new Uint8Array(input),b=>b.toString(16).padStart(2,'0')).join('');
const digest=async(text:string)=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)));
type Row={id:string;sha256:string;path:string;pack:string;bytes:number;format:'wav'|'aiff'};
type Catalog={version:1;totalBytes:number;files:number;packs:number;entries:Row[]};
type ObjectRef={size:number;body?:ReadableStream;customMetadata?:Record<string,string>;text?:()=>Promise<string>};
type SampleBucket={
  get(key:string):Promise<ObjectRef|null>;
  head(key:string):Promise<ObjectRef|null>;
  put(key:string,body:string|ReadableStream,options:{onlyIf:Headers;sha256?:string;customMetadata?:Record<string,string>;httpMetadata?:{contentType:string}}):Promise<ObjectRef|null>;
};
export type SampleEnv={STUDIO_SAMPLE_PACKS_ENABLED?:string;STUDIO_AUDIO?:SampleBucket};
async function validateCatalog(input:unknown):Promise<Catalog|null>{
  if(!input||typeof input!=='object')return null;
  const c=input as Catalog;
  if(c.version!==1||!Array.isArray(c.entries)||c.entries.length<1||c.entries.length>3000||c.files!==c.entries.length)return null;
  const ids=new Set<string>(),paths=new Set<string>(),packs=new Set<string>();
  const entries:Row[]=[];
  let total=0;
  for(const entry of c.entries) {
    if(!entry||typeof entry.path!=='string'||entry.path.length<1||entry.path.length>500||
      /[\\\u0000-\u001f\u007f]/u.test(entry.path)||entry.path.split('/').some(s=>!s||s==='.'||s==='..')||
      !hashPattern.test(entry.id)||typeof entry.id!=='string'||typeof entry.sha256!=='string'||!hashPattern.test(entry.sha256)||
      !Number.isSafeInteger(entry.bytes)||entry.bytes<44||entry.bytes>maxObject||
      !['wav','aiff'].includes(entry.format)||
      (entry.format==='wav'?!/\.wav$/i.test(entry.path):!/\.aiff?$/i.test(entry.path))) return null;
    const expectedPack=entry.path.includes('/')?entry.path.split('/')[0]:'Unsorted';
    if(entry.pack!==expectedPack||paths.has(entry.path)||ids.has(entry.id)||await digest(entry.path+'\0'+entry.sha256)!==entry.id) return null;
    total+=entry.bytes;
    if(total>ceiling)return null;
    paths.add(entry.path);ids.add(entry.id);packs.add(entry.pack);
    entries.push({path:entry.path,pack:entry.pack,id:entry.id,sha256:entry.sha256,bytes:entry.bytes,format:entry.format});
  }
  if(total!==c.totalBytes||packs.size!==c.packs)return null;
  entries.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  return {version:1,files:entries.length,packs:packs.size,totalBytes:total,entries};
}
export function createPrivateSampleHandler(verify:(req:Request)=>Promise<string|Response>=verifiedStudioOwner){
 return async function(request:Request,env:SampleEnv){
  const url=new URL(request.url);
  if(url.pathname!==endpoint)return json(404,{error:'not-found'});
  const id=url.searchParams.get('id');
  if(id!==null&&!hashPattern.test(id))return json(404,{error:'not-found'});
  if(id?!['PUT','HEAD','GET'].includes(request.method):!['GET','PUT'].includes(request.method))return json(405,{error:'method-not-allowed'});
  const auth=await verify(request);
  if(typeof auth!=='string')return auth;
  const b=env.STUDIO_AUDIO;
  if(!b||env.STUDIO_SAMPLE_PACKS_ENABLED!=='true')return json(503,{error:'catalog-disabled'});
  const prefix='sample-packs/v1/'+await digest(auth)+'/';
  const catalogKey=prefix+'manifest.json';
  try {
    if(!id&&request.method==='PUT'){
      if(!request.body)return json(400,{error:'catalog-missing'});
      const reader=request.body.getReader(), chunks:Uint8Array[]=[];let size=0;
      try{
        for(;;){
          const chunk=await reader.read();if(chunk.done)break;
          size+=chunk.value.byteLength;if(size>maxCatalog){await reader.cancel();return json(413,{error:'catalog-too-large'});}
          chunks.push(chunk.value);
        }
      }finally{reader.releaseLock();}
      const all=new Uint8Array(size);let offset=0;
      for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.length;}
      let decoded:unknown;
      try{decoded=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all));}catch{return json(400,{error:'invalid-catalog'});}
      const catalog=await validateCatalog(decoded);
      if(!catalog)return json(400,{error:'invalid-catalog'});
      const data=JSON.stringify(catalog);
      const existing=await b.get(catalogKey);
      if(existing)return json(await existing.text?.()===data?200:409,{files:catalog.files});
      const saved=await b.put(catalogKey,data,{onlyIf:new Headers({'If-None-Match':'*'}),httpMetadata:{contentType:'application/json'}});
      if(!saved){
        const winner=await b.get(catalogKey);
        return json(await winner?.text?.()===data?200:409,{files:catalog.files});
      }
      return json(201,{files:catalog.files});
    }
    const manifest=await b.get(catalogKey);
    if(!manifest?.text)return json(404,{error:'catalog-not-found'});
    const content=await manifest.text();
    if(!id)return new Response(content,{headers:{...noStore,'Content-Type':'application/json'}});
    const row=(JSON.parse(content) as Catalog).entries.find(entry=>entry.id===id);
    if(!row)return json(404,{error:'sample-not-in-catalog'});
    const mime=row.format==='wav'?'audio/wav':'audio/aiff';
    const key=prefix+'objects/'+row.id;
    const valid=(item:ObjectRef|null)=>Boolean(item&&item.size===row.bytes&&item.customMetadata?.sha256===row.sha256);
    if(request.method==='HEAD'){
      const item=await b.head(key);
      return new Response(null,{status:valid(item)?200:item?409:404,headers:noStore});
    }
    if(request.method==='GET'){
      const item=await b.get(key);
      if(!item?.body||!valid(item))return json(item?409:404,{error:'sample-not-available'});
      return new Response(item.body,{headers:{...noStore,'Content-Type':mime,'Content-Length':String(row.bytes),'Content-Security-Policy':"default-src 'none'; sandbox",'Content-Disposition':'attachment'}});
    }
    const original=await b.head(key);
    if(original)return json(valid(original)?200:409,{id:row.id});
    if(!request.body||request.headers.get('Content-Length')!==String(row.bytes))return json(400,{error:'invalid-content-length'});
    const saved=await b.put(key,request.body,{onlyIf:new Headers({'If-None-Match':'*'}),sha256:row.sha256,customMetadata:{sha256:row.sha256},httpMetadata:{contentType:mime}});
    if(!saved)return json(valid(await b.head(key))?200:409,{id:row.id});
    if(!valid(saved))return json(503,{error:'storage-not-confirmed'});
    return json(201,{id:row.id});
  }catch{return json(503,{error:'storage-unavailable'});}
 };
}
