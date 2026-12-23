import {studioAudioToken} from './studioCloud';

export const MAX_RECORDING_BYTES=16*1024*1024;
const endpoint='/api/studio/audio';
const idFormat=/^\d{13}-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(webm|ogg|m4a|wav)$/;
const wavTypes=new Set(['audio/wav','audio/x-wav','audio/wave','audio/vnd.wave']);
const types=new Set(['audio/wav','audio/webm','audio/ogg','audio/mp4']);
const objectPath=(id:string)=>{if(!idFormat.test(id))throw new Error('Invalid recording.');return '/'+id;};

async function audioRequest(uid:string,path='',init:RequestInit={}) {
  const bearer=await studioAudioToken(uid);
  const headers=new Headers(init.headers);
  headers.set('Authorization','Bearer '+bearer);
  const response=await fetch(endpoint+path,{...init,headers,cache:'no-store',redirect:'error'});
  if(!response.ok) {
    if(response.status===403) throw new Error('Private cloud audio requires an approved backup add-on and active Studio access.');
    if(response.status===409) throw new Error('Your private backup capacity or the service limit has been reached. Local audio is unchanged.');
    if(response.status===503) throw new Error('Private cloud storage is not available right now.');
    if(response.status===415) throw new Error('This audio format is not supported or the file is invalid.');
    if(response.status===413) throw new Error('This recording exceeds the upload limit.');
    if(response.status===404) throw new Error('This recording no longer exists online.');
    throw new Error('The cloud action failed. Your local take is unchanged.');
  }
  return response;
}
export async function uploadRecording(uid:string,blob:Blob) {
  const raw=blob.type.split(';',1)[0].toLowerCase();
  const mime=wavTypes.has(raw)?'audio/wav':raw;
  if(!types.has(mime)||!blob.size||blob.size>MAX_RECORDING_BYTES) throw new Error('Use WAV, WebM, Ogg or M4A, up to 16 MiB.');
  const response=await audioRequest(uid,'',{method:'POST',headers:{'Content-Type':mime,'X-Studio-Own-Audio':'yes'},body:blob});
  const result=await response.json() as {id:string};
  if(!idFormat.test(result.id))throw new Error('Private storage did not confirm the upload.');
  return result.id;
}
export async function listRecordings(uid:string,cursor?:string) {
  const response=await audioRequest(uid,cursor?'?cursor='+encodeURIComponent(cursor):'');
  return response.json() as Promise<{ids:string[];next?:string;usedBytes?:number;quotaBytes?:number;canUpload?:boolean}>;
}
export async function retrieveRecording(uid:string,id:string) {
  const response=await audioRequest(uid,objectPath(id));
  const blob=await response.blob();
  if(!types.has(blob.type)||!blob.size||blob.size>MAX_RECORDING_BYTES)throw new Error('Invalid recording returned by storage.');
  return blob;
}
export async function removeRecording(uid:string,id:string) {
  await audioRequest(uid,objectPath(id),{method:'DELETE'});
}
