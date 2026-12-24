import {init,chroma} from '@libraz/libsonare';
import wasm from '@libraz/libsonare/wasm?url';
import {estimateKey,noteHistogram,normalize} from './estimate';
import type {KeyEvidence} from './estimate';
type Window={samples:Float32Array;rate:number};
self.onmessage=async({data}:{data:{windows:Window[];midi:number[];fingerprint:string;missing:number}})=>{
 try{
  const harmonic=noteHistogram();
  let count=0;
  if(data.windows.length)await init({locateFile:()=>wasm});
  for(const {samples,rate} of data.windows){
    let squares=0;for(const x of samples)squares+=x*x;
    if(samples.length<rate*.25||squares/samples.length<1e-7)continue;
    const h=normalize(chroma(samples,rate,{nFft:8192,hopLength:2048}).meanEnergy);
    // Flat noise and broadband percussion are not a tonal vote. Remove a
    // uniform floor while keeping several independent note classes.
    const floor=[...h].sort((a,b)=>a-b)[3];
    const tonal=normalize(h.map(x=>Math.max(0,x-floor)));
    if(Math.max(...h)<.115||Math.max(...h)-Math.min(...h)<.045)continue;
    tonal.forEach((v,i)=>harmonic[i]+=v);count++;
  }
  const m=normalize(data.midi),hasMidi=m.some(x=>x>0);
  const a=normalize(harmonic),hasAudio=count>0;
  const histogram=noteHistogram().map((_,i)=>(hasAudio?a[i]:0)+(hasMidi?m[i]:0));
  const evidence:KeyEvidence={histogram,sources:count+(hasMidi?1:0),missing:data.missing,audio:hasAudio,midi:hasMidi};
  self.postMessage({key:estimateKey(evidence,data.fingerprint)});
 }catch(e){self.postMessage({error:e instanceof Error?e.message:String(e)});}
};
