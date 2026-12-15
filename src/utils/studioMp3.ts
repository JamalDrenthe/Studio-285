import { Mp3Encoder } from '@breezystack/lamejs';

export function encodeStudioMp3(buffer:ArrayBuffer):Blob {
 const d=new DataView(buffer);
 const tag=(i:number)=>String.fromCharCode(...new Uint8Array(buffer,i,4));
 if(d.byteLength<44||tag(0)!=='RIFF'||tag(8)!=='WAVE')throw Error('The rendered file is not a PCM WAV.');
 let channels=0, rate=0, start=0, size=0;
 for(let i=12;i+8<=d.byteLength;){
  const length=d.getUint32(i+4,true);if(length>d.byteLength-i-8)throw Error('Invalid WAV chunk length.');
  if(tag(i)==='fmt '&&length>=16){
   if(d.getUint16(i+8,true)!==1||d.getUint16(i+22,true)!==16)throw Error('Expected 16-bit PCM.');
   channels=d.getUint16(i+10,true);rate=d.getUint32(i+12,true);
  }
  if(tag(i)==='data'){start=i+8;size=length;}
  i+=8+length+(length&1);
 }
 if((channels!==1&&channels!==2)||![32000,44100,48000].includes(rate)||!size||size%(channels*2))
  throw Error('Unsupported WAV format for MP3 export.');
 const encoder=new Mp3Encoder(channels,rate,192);
 const blocks:ArrayBuffer[]=[];
 const push=(bytes:Int8Array|Uint8Array)=>{if(bytes.length)blocks.push(new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength).slice().buffer);};
 const frames=size/channels/2;
 for(let i=0;i<frames;i+=1152){
  const count=Math.min(1152,frames-i),left=new Int16Array(count),right=new Int16Array(count);
  for(let j=0;j<count;j++){
   const at=start+(i+j)*channels*2;
   left[j]=d.getInt16(at,true);
   if(channels===2)right[j]=d.getInt16(at+2,true);
  }
  push(encoder.encodeBuffer(left,right));
 }
 push(encoder.flush());
 return new Blob(blocks,{type:'audio/mpeg'});
}
