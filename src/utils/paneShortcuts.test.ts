import test from 'node:test';
import assert from 'node:assert/strict';
import { editSelectedNotes,paneCode,pianoCommand } from './paneShortcuts';
import type { PianoRollNote } from '../types/daw';

const note=(id:string,startStep:number,pitch=60,durationSteps=1):PianoRollNote=>({
  id,startStep,pitch,durationSteps,velocity:.8,pan:0,release:.5,pitchFine:0,cutoff:.8,resonance:.5,color:'#fff',
});
const just=new Set(['a']);
test('quantize snaps starts and preserves duration and unselected notes',()=>{
  const notes=[note('a',.6),note('b',1.31)];
  const result=editSelectedNotes(notes,just,'quantize',.25,4).notes;
  assert.equal(result[0].startStep,.5);
  assert.equal(result[0].durationSteps,1);
  assert.equal(result[1],notes[1]);
});
test('legato respects simultaneous chord notes and a different instrument',()=>{
  const notes=[note('a',0),note('b',0,64),{...note('c',1),voice:'sub' as const},note('d',2,62)];
  assert.equal(editSelectedNotes(notes,just,'legato',1,4).notes[0].durationSteps,2);
});
test('chop covers exact original duration, preserves properties and selects each cut',()=>{
  const notes=[{...note('a',0,60,2.25),slideTo:66},note('b',3)];
  let next=0;const r=editSelectedNotes(notes,just,'chop',1,4,()=>String(++next));
  assert.deepEqual(r.notes.map(n=>[n.startStep,n.durationSteps,n.slideTo]),[[0,1,undefined],[1,1,undefined],[2,.25,66],[3,1,undefined]]);
  assert.deepEqual([...r.selection],['a','1','2']);
});
test('transposition and time moves hold group spacing at range boundaries',()=>{
  const notes=[{...note('a',0,60),slideTo:122},note('b',3,126)];
  const ids=new Set(['a','b']);
  const r=editSelectedNotes(notes,ids,'octaveUp',1,4).notes;
  assert.deepEqual(r.map(n=>n.pitch),[61,127]);assert.equal(r[0].slideTo,123);
  assert.equal(editSelectedNotes(notes,ids,'left',1,4).notes,notes);
  assert.equal(editSelectedNotes(notes,ids,'right',1,4).notes,notes);
  assert.equal(editSelectedNotes(notes,just,'right',.25,4).notes[0].startStep,.25);
});
test('note mute and unmute are idempotent and explicit',()=>{
  const notes=[note('a',0)];const muted=editSelectedNotes(notes,just,'mute',1,4).notes;
  assert.equal(muted[0].muted,true);assert.equal(editSelectedNotes(muted,just,'mute',1,4).notes,muted);
  assert.equal(editSelectedNotes(muted,just,'unmute',1,4).notes[0].muted,false);
});
test('Cmd is a Ctrl equivalent, and physical digit position supports layout variants',()=>{
  assert.equal(pianoCommand(paneCode({key:'L',metaKey:true} as KeyboardEvent)),'legato');
  assert.equal(paneCode({key:'&',code:'Digit1',ctrlKey:true} as KeyboardEvent),'mod+1');
});
