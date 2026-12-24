import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capturePlaylist, movePlaylistSelection, pastePlaylist, slidePlaylistAudio } from './playlistKeys';
import type { PianoRollNote, PlaylistClip, PlaylistTrack, StepPattern } from '../types/daw';
const audio:PlaylistClip={id:'a',trackId:1,type:'audio',startBar:2,lengthBars:1,name:'take',color:'#abcdef',sourceBpm:120,sourceDurationSeconds:2,waveformSourceSeconds:5,sourceOffsetSeconds:1};
const midi:PlaylistClip={...audio,id:'m',trackId:8,startBar:4,type:'pattern',midi:{sampleId:'id'},patternId:'p'};
const note={id:'n',pitch:60,midiClipId:'m'} as PianoRollNote;
const pattern:StepPattern={id:'p',name:'original',rows:[]};
test('playlist clipboard remaps imported MIDI notes and independently clones patterns on demand',()=>{
 const data=capturePlaylist([audio,midi],[note],[pattern],new Set(['a','m']));
 const out=pastePlaylist(data,8,c=>c.lengthBars,true,(()=>{let i=0;return ()=>String(i++);})());
 assert.ok(out);assert.deepEqual(out.clips.map(c=>c.startBar),[8,10]);assert.equal(out.notes[0].midiClipId,out.clips[1].id);
 assert.equal(out.clips[1].patternId,out.patterns[0].id);assert.notEqual(out.patterns[0].id,pattern.id);
 assert.ok(pastePlaylist(data,120,c=>c.lengthBars));
 assert.equal(pastePlaylist(data,256,c=>c.lengthBars),null);
 assert.equal(pastePlaylist(data,3,c=>c.lengthBars)?.clips[1].patternId,pattern.id);
});
test('track move uses row order, rejects incompatible rows without partially moving',()=>{
 const tracks=[{id:1},{id:8},{id:11,isAutomation:true}] as PlaylistTrack[];
 assert.equal(movePlaylistSelection([audio,midi],tracks,new Set(['a']),1)?.[0].trackId,8);
 assert.equal(movePlaylistSelection([audio,midi],tracks,new Set(['a','m']),1),null);
});
test('sliding clamps the source window without changing clip position, length or mode',()=>{
 const updated=slidePlaylistAudio(audio,120,4);
 assert.equal(updated.sourceOffsetSeconds,3);assert.equal(updated.startBar,audio.startBar);assert.equal(updated.lengthBars,audio.lengthBars);
 assert.equal(slidePlaylistAudio(audio,120,-4).sourceOffsetSeconds,0);
 assert.equal(slidePlaylistAudio({...audio,waveformSourceSeconds:2},120,1).sourceOffsetSeconds,0);
});
