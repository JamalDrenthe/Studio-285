export const maxMixWavBytes=44+8*24000*4;
export const maxMixExcerptChars=Math.ceil(maxMixWavBytes/3)*4;
export const maxMixRequestBytes=maxMixExcerptChars+8192;
export function isMixExcerpt(value:unknown):value is string {
  if(typeof value!=='string'||value.length>maxMixExcerptChars||value.length<64||value.length%4!==0||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value))return false;
  try {
    const bytes=atob(value.slice(0,60));
    const actual=value.length/4*3-(value.endsWith('==')?2:value.endsWith('=')?1:0);
    const view=new DataView(Uint8Array.from(bytes,c=>c.charCodeAt(0)).buffer);
    return bytes.slice(0,4)==='RIFF'&&bytes.slice(8,16)==='WAVEfmt '&&bytes.slice(36,40)==='data'&&
      view.getUint32(16,true)===16&&view.getUint16(20,true)===1&&view.getUint16(22,true)===2&&
      view.getUint32(24,true)===24000&&view.getUint32(28,true)===96000&&
      view.getUint16(32,true)===4&&view.getUint16(34,true)===16&&
      actual>=44+24000&&actual<=maxMixWavBytes&&(actual-44)%4===0&&
      view.getUint32(4,true)===actual-8&&view.getUint32(40,true)===actual-44;
  }catch{return false;}
}
export async function encodeMixExcerpt(blob:Blob):Promise<string>{
  if(blob.type!=='audio/wav'||blob.size>maxMixWavBytes)throw Error('De passage is te groot voor AI Mix.');
  const bytes=new Uint8Array(await blob.arrayBuffer());
  let raw='';
  for(let i=0;i<bytes.length;i+=0x6000)raw+=String.fromCharCode(...bytes.subarray(i,i+0x6000));
  const result=btoa(raw);
  if(!isMixExcerpt(result))throw Error('Ongeldig audiofragment voor AI Mix.');
  return result;
}
