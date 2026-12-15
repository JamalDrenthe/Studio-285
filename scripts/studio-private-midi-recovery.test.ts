import { test } from 'node:test';
import assert from 'node:assert/strict';
import { session, type Session } from '../src/vocal/model';
// The helper only validates metadata, but importing storage initializes IndexedDB.
Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:{open:()=>({})}});
const {midiBackupName,recoverMidiMetadata}=await import('../src/vocal/privateMidiRecovery');
Reflect.deleteProperty(globalThis,'indexedDB');

const fixture = () => {
  const local = session();
  local.name='Recording';
  local.clips = [{id:'clip-one',asset:'restored-source',track:local.tracks[0].id,
    name:'Lead.wav',start:5,offset:1,length:3,fadeIn:0,fadeOut:0,trim:2,muted:true}];
  const backup:Session = {...local,id:'original-session',bpm:108,clips:[{...local.clips[0],asset:'original-source',start:0,trim:0}],
    midiOverlays:[{name:'Bass',notes:[[36,0,85,200,500]]}]};
  const doc = (p:Session=backup) => ({id:'private',kind:'session' as const,name:midiBackupName(local.name),
    payload:JSON.stringify({p,files:[{asset:'original-source',parts:['private-part']}]})});
  return {local,backup,doc};
};

test('a metadata-only recovery keeps edited local WAV clips, settings and identity',()=>{
  const {local,backup,doc}=fixture();
  const recovered=recoverMidiMetadata(local,[doc()]);
  assert.deepEqual(recovered?.midiOverlays,backup.midiOverlays);
  assert.equal(recovered?.clips,local.clips);
  assert.equal(recovered?.master,local.master);
  assert.equal(recovered?.id,local.id);
  assert.equal(recovered?.bpm,local.bpm);
  assert.equal(local.midiOverlays,undefined);
});

test('same-name unrelated recordings, ambiguous backups and intentional MIDI edits stay untouched',()=>{
  const {local,backup,doc}=fixture();
  assert.equal(recoverMidiMetadata(local,[doc({...backup,clips:[{...backup.clips[0],id:'other'}]})]),null);
  assert.equal(recoverMidiMetadata(local,[doc({...backup,clips:[{...backup.clips[0],name:'different.wav'}]})]),null);
  assert.equal(recoverMidiMetadata(local,[doc(),doc({...backup,midiOverlays:[{name:'Different',notes:[[64,0,80,0,100]]}]})]),null);
  assert.equal(recoverMidiMetadata({...local,midiOverlays:[]},[doc()]),null);
  assert.equal(recoverMidiMetadata({...local,midiOverlays:backup.midiOverlays},[doc()]),null);
  assert.equal(recoverMidiMetadata(local,[{...doc(),payload:'broken'}]),null);
});
