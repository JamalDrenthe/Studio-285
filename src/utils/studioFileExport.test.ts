import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStudioMidi } from './studioMidiExport';
import { parseMidi } from './midiImport';
import { encodeStudioMp3 } from './studioMp3';
import { createDemoArrangementSnapshot } from './projectStorage';

test('MIDI file includes tempo, measured clip position, velocity and original MIDI channel',()=>{
 const p=createDemoArrangementSnapshot();
 const track={...p.playlistTracks[0],muted:false,solo:false};
 const clip={id:'fixture',trackId:track.id,name:'MIDI test',type:'pattern' as const,color:'#fff',startBar:2,lengthBars:1,midi:{},patternOffsetSteps:1};
 const positioned={id:'1',pitch:72,startStep:3,durationSteps:4,velocity:.8,pan:0,release:.5,pitchFine:0,cutoff:.5,resonance:0,color:'#fff',midiClipId:clip.id,midiChannel:3};
 const f=buildStudioMidi({...p,bpm:120,tempoMap:[{startTick:3840,bpm:60}],playlistTracks:[track],playlistClips:[clip],stepPatterns:[],stepRows:[],legacyRackInSong:false,pianoRollNotes:[positioned,{...positioned,id:'2',muted:true}]});
 const {notes}=parseMidi(f.buffer);
 assert.equal(notes.length,1);assert.deepEqual(notes[0],{pitch:72,channel:3,velocity:102/127,seconds:2.5,duration:1});
});
test('MIDI Pattern mode contains GM percussion with original grid steps',()=>{
 const p=createDemoArrangementSnapshot(), row={...p.stepRows[0],category:'drums' as const,synthType:'kick' as const,muted:false,steps:[false,true],velocities:[0,1]};
 const file=buildStudioMidi({...p,bpm:120,stepRows:[row],pianoRollNotes:[]},true);
 const {notes,bpm}=parseMidi(file.buffer);
 assert.equal(bpm,120);assert.equal(notes[0].channel,9);assert.equal(notes[0].pitch,36);assert.equal(notes[0].seconds,.125);
});
test('MP3 encodes actual PCM into MPEG-1 Layer III frames',async()=>{
 const rate=44100,frames=22050,n=frames*4,pcm=new ArrayBuffer(44+n),d=new DataView(pcm);
 const ascii=(offset:number,s:string)=>new Uint8Array(pcm,offset,s.length).set(new TextEncoder().encode(s));
 ascii(0,'RIFF');d.setUint32(4,36+n,true);ascii(8,'WAVEfmt ');d.setUint32(16,16,true);
 d.setUint16(20,1,true);d.setUint16(22,2,true);d.setUint32(24,rate,true);
 d.setUint32(28,rate*4,true);d.setUint16(32,4,true);d.setUint16(34,16,true);
 ascii(36,'data');d.setUint32(40,n,true);
 for(let i=0;i<frames;i++)for(let ch=0;ch<2;ch++)d.setInt16(44+4*i+ch*2,Math.round(10000*Math.sin(i*Math.PI*880/rate)),true);
 const blob=encodeStudioMp3(pcm),bytes=new Uint8Array(await blob.arrayBuffer());
 assert.equal(blob.type,'audio/mpeg');assert.equal(bytes[0],0xff);assert.equal(bytes[1],0xfb);
 assert.ok(bytes.length>10000&&bytes.length<15000);
 if(process.env.STUDIO_MP3_FIXTURE)await (await import('node:fs/promises')).writeFile(process.env.STUDIO_MP3_FIXTURE,bytes);
 assert.throws(()=>encodeStudioMp3(new ArrayBuffer(44)));
});
