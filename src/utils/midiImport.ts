export interface MidiEventNote { pitch: number; channel: number; velocity: number; seconds: number; duration: number }

/** Import SMF formats 0/1 with the source tempo map. Unrelated metadata is skipped. */
export function parseMidi(bytes: ArrayBuffer): {notes:MidiEventNote[];bpm:number} {
 const d = new DataView(bytes);
 const err = () => new Error('Unsupported or truncated MIDI file.');
 if (d.byteLength < 14 || d.byteLength > 4_000_000 || d.getUint32(0) !== 0x4d546864) throw err();
 const count = d.getUint16(10), division = d.getUint16(12);
 if (!division || division > 32767 || !count || count > 128 || d.getUint16(8) > 1 || d.getUint32(4) < 6) throw err();
 let p = 8 + d.getUint32(4);
 let end = p;
 const read = () => { if (p >= end) throw err(); return d.getUint8(p++); };
 const varnum = () => {
  let n = 0;
  for (let i=0;i<4;i++) { const b=read(); n=n*128+(b&127); if (b<128) return n; }
  throw err();
 };
 const tempos = [{ tick:0, micros:500000 }];
 const notes: { pitch:number; channel:number; velocity:number; start:number; end:number }[]=[];
 for (let track=0;track<count;track++) {
  if (p+8>d.byteLength || d.getUint32(p)!==0x4d54726b) throw err();
  end=p+8+d.getUint32(p+4); p+=8;
  if(end>d.byteLength) throw err();
  let tick=0, status=0;
  const active=new Map<number, { start:number; velocity:number }[]>();
  while(p<end) {
   tick+=varnum();
   let cmd=read();
   if(cmd<128) { p--; if(!status) throw err(); cmd=status; }
   if(cmd===255) {
    status=0; const kind=read(), n=varnum();
    if(p+n>end) throw err();
    if(kind===81 && n===3) {
      const micros=d.getUint8(p)*65536+d.getUint16(p+1);
      if(micros) tempos.push({tick,micros});
    }
    p+=n; if(kind===47) break;
   } else if(cmd===240 || cmd===247) {
    status=0; const n=varnum(); p+=n; if(p>end) throw err();
   } else if(cmd<240) {
    status=cmd; const kind=cmd>>4, channel=cmd&15;
    const pitch=read(), speed=kind===12||kind===13 ? 0 : read();
    if(pitch>127||speed>127) throw err();
    if(kind!==8&&kind!==9) continue;
    const key=channel*128+pitch, list=active.get(key)??[];
    if(kind===9&&speed) { list.push({start:tick,velocity:speed/127}); active.set(key,list); }
    else {
      const hit=list.shift();
      if(hit&&tick>=hit.start) notes.push({pitch,channel,...hit,end:tick});
      if(!list.length) active.delete(key);
    }
   } else throw err();
  }
  p=end;
 }
 if(notes.length>20000||tempos.length>20000) throw new Error('This MIDI file contains too many events.');
 tempos.sort((a,b)=>a.tick-b.tick);
 let lastTick=0, previous=500000, seconds=0;
 const index=tempos.map(t=>{ seconds+=(t.tick-lastTick)*previous/division/1e6; lastTick=t.tick; previous=t.micros; return {...t,seconds}; });
 const at=(tick:number)=>{
  let low=0, high=index.length-1;
  while(low<high) { const mid=Math.ceil((low+high)/2); if(index[mid].tick<=tick) low=mid; else high=mid-1; }
  const t=index[low]; return t.seconds+(tick-t.tick)*t.micros/division/1e6;
 };
 const firstTempo=tempos.filter(e=>e.tick===0).at(-1)?.micros??500000;
 return {bpm:60000000/firstTempo,notes:notes.sort((a,b)=>a.start-b.start).map(n=>({
  pitch:n.pitch,channel:n.channel,velocity:n.velocity,seconds:at(n.start),duration:at(n.end)-at(n.start),
 }))};
}

export const readMidi=(bytes:ArrayBuffer)=>parseMidi(bytes).notes;
