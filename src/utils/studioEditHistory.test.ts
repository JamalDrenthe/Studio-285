import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from 'zustand/vanilla';
import {useDawStore} from '../store/useDawStore';
import {createStudioEditHistory} from '../store/studioEditHistory';
import {editShortcut} from './studioShortcuts';

test('Ctrl+Z undoes and Ctrl+Y redoes, with macOS alternatives',()=>{
  const keys=(code:string,flags:Partial<Parameters<typeof editShortcut>[0]>={})=>editShortcut({code,ctrlKey:true,metaKey:false,altKey:false,shiftKey:false,...flags});
  assert.equal(keys('KeyZ'),'undo');assert.equal(keys('KeyY'),'redo');
  assert.equal(keys('KeyZ',{altKey:true}),'undo');assert.equal(keys('KeyZ',{ctrlKey:false,metaKey:true,shiftKey:true}),'redo');
  assert.equal(keys('KeyY',{altKey:true}),null);assert.equal(keys('KeyZ',{ctrlKey:false}),null);
});
test('global edit history undoes Rack, Mixer and tempo edits in order without touching playhead',()=>{
  const initial=useDawStore.getInitialState();
  const store=createStore(()=>initial);
  const history=createStudioEditHistory(store);
  const rows=initial.stepRows.map((r,i)=>i===0?{...r,muted:!r.muted}:r);
  store.setState({stepRows:rows});store.setState({bpm:170});store.setState({currentBar:20});store.setState({masterMuted:true});
  assert.equal(history.step(),true);assert.equal(store.getState().masterMuted,initial.masterMuted);
  assert.equal(history.step(),true);assert.equal(store.getState().bpm,initial.bpm);
  assert.equal(history.step(),true);assert.equal(store.getState().stepRows,initial.stepRows);
  assert.equal(store.getState().currentBar,20);
  assert.equal(history.step(true),true);assert.equal(store.getState().stepRows,rows);
  store.setState({historyEpoch:1});assert.equal(history.step(),false);assert.equal(history.step(true),false);
  history.stop();
});
test('live drag groups many updates and cancellation adds no entry',()=>{
  const initial=useDawStore.getInitialState();
  const store=createStore(()=>initial);
  const history=createStudioEditHistory(store);
  const gesture={bpm:initial.bpm,metronomeEnabled:initial.metronomeEnabled,timeSignature:initial.timeSignature,playlistClips:initial.playlistClips};
  store.setState({tempoGesture:gesture});store.setState({bpm:151});store.setState({bpm:154});
  store.setState({tempoGesture:null,bpm:initial.bpm});
  assert.equal(history.step(),false);
  store.setState({tempoGesture:gesture});store.setState({bpm:151});store.setState({bpm:156});
  store.setState({tempoGesture:null,tempoPast:[gesture]});
  assert.equal(history.step(),true);assert.equal(store.getState().bpm,initial.bpm);
  assert.equal(history.step(),false);assert.equal(history.step(true),true);assert.equal(store.getState().bpm,156);
  history.startPointer();store.setState({masterVolumeDb:-1});store.setState({masterVolumeDb:-5});history.endPointer();
  assert.equal(history.step(),true);assert.equal(store.getState().masterVolumeDb,initial.masterVolumeDb);
  history.stop();
});
