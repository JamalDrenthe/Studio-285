import {readMidi} from './midiImport';
import {buildMidiRows, captureMidiOverlays, matchMidiOverlays, type MidiOverlay} from './midiRows';
import {test} from 'node:test';
import assert from 'node:assert/strict';

test('MIDI reader honors tempo changes and skips malformed unrelated metadata',()=>{
 const track=[
  0,255,89,2,11,1,  // invalid music key is irrelevant to note decoding
  0,144,61,100, 0x83,0x60,255,81,3,15,66,64,
  0x83,0x60,128,61,64, 0,255,47,0
 ];
 const bytes=Uint8Array.from([77,84,104,100,0,0,0,6,0,0,0,1,1,224,77,84,114,107,0,0,0,track.length,...track]);
 assert.deepEqual(readMidi(bytes.buffer),[{pitch:61,channel:0,velocity:100/127,seconds:0,duration:1.5}]);
 assert.throws(()=>readMidi(bytes.slice(0,bytes.length-1).buffer),/truncated/);
});

test('one shot matching is role and pitch aware; private references and timestamps roundtrip',()=>{
 const overlay:MidiOverlay={name:'Bass',notes:[[34,0,92,184,484],[36,9,80,40,9]]};
 const catalog=[
  {id:'a'.repeat(64),path:'Pack/bass_loop_C2.wav',bytes:1000},
  {id:'b'.repeat(64),path:'Pack/808_bass_one_shot_C2.wav',bytes:1000},
  {id:'c'.repeat(64),path:'Pack/kick_one_shot.wav',bytes:1000},
 ];
 const [match]=matchMidiOverlays([overlay],catalog);
 assert.equal(match.sample?.id,'b'.repeat(64));
 assert.equal(match.sample?.root,36);
 assert.equal(match.drums?.[36]?.id,'c'.repeat(64));
 const s={bpm:128,playlistTracks:[],playlistClips:[],pianoRollNotes:[]};
 const built=buildMidiRows([match],s);
 assert.equal(built.tracks[0].muted,false);
 assert.equal(built.tracks[0].mixerInsert,9,'Legacy MIDI without an explicit route retains its original default');
 assert.deepEqual(captureMidiOverlays({bpm:s.bpm,playlistTracks:built.tracks,playlistClips:built.clips,pianoRollNotes:built.notes}),[{...match,mixerInsert:9,muted:false,startMs:0}]);
 const rerouted=buildMidiRows([{...match,mixerInsert:4}],s);
 assert.equal(rerouted.tracks[0].mixerInsert,4);
 assert.deepEqual(captureMidiOverlays({bpm:s.bpm,playlistTracks:rerouted.tracks,playlistClips:rerouted.clips,pianoRollNotes:rerouted.notes}),[{...match,mixerInsert:4,muted:false,startMs:0}]);
});

test('long imported MIDI keeps notes at late bars and rejects only beyond the 256-bar limit',()=>{
 const s={bpm:150,playlistTracks:[],playlistClips:[],pianoRollNotes:[]};
 const result=buildMidiRows([{name:'Long guide',notes:[[60,0,100,182400,1000]]}],s);
 assert.equal(result.notes[0].startStep,1824);
 assert.ok(result.clips[0].lengthBars>114);
 assert.throws(()=>buildMidiRows([{name:'Too long',notes:[[60,0,100,420000,1000]]}],s),/256 bar/);
});
