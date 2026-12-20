import { dawAudioEngine } from '../audio/DawAudioEngine';
import { useDawStore } from '../store/useDawStore';
import { buildStudioMidi } from './studioMidiExport';

export function download(data:Blob,name:string,extension:string) {
 const file=(name||'Studio 285').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').replace(/\.flp$/i,'');
 const url=URL.createObjectURL(data), anchor=document.createElement('a');
 anchor.href=url;anchor.download=file+'.'+extension;
 document.body.append(anchor);anchor.click();anchor.remove();
 setTimeout(()=>URL.revokeObjectURL(url),30_000);
}
export async function exportStudioWav() {
 const name=useDawStore.getState().activeProjectName;
 download(await dawAudioEngine.exportArrangementWav(),name,'wav');
}
export async function encodeStudioMp3(wav:Blob) {
 const pcm=await wav.arrayBuffer();
 const worker=new Worker(new URL('./studioMp3.worker.ts',import.meta.url),{type:'module'});
 try{
  return await new Promise<Blob>((resolve,reject)=>{
   worker.onmessage=({data})=> data?.mp3 instanceof Blob?resolve(data.mp3):reject(Error(data?.error??'MP3 encoding failed.'));
   worker.onerror=()=>reject(Error('MP3 encoding worker could not run.'));
   worker.onmessageerror=()=>reject(Error('MP3 encoding worker returned invalid audio.'));
   worker.postMessage(pcm,[pcm]);
  });
 }finally{worker.terminate();}
}
export async function exportStudioMp3() {
 const name=useDawStore.getState().activeProjectName;
 download(await encodeStudioMp3(await dawAudioEngine.exportArrangementWav()),name,'mp3');
}
export async function exportStudioMidi() {
 const state=useDawStore.getState();
 const data=buildStudioMidi(state,state.transportMode==='pat');
 download(new Blob([data],{type:'audio/midi'}),state.activeProjectName,'mid');
}
