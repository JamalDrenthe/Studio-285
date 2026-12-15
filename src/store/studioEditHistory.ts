import {useDawStore} from './useDawStore';
type State=ReturnType<typeof useDawStore.getState>;
const keys=[
  'bpm','tempoAutomation','tempoMap','timeSignature','metronomeEnabled','swing','loopStartBar','loopEndBar',
  'quantumQuantizeActive','timeWarpRatio','masterVolumeDb','masterMuted','masterSolo','masterLoudnessTarget',
  'mixerChannels','playlistTracks','playlistClips','stepRows','stepPatterns','legacyRackInSong','lowLightSource',
  'pianoRollNotes','harmonizer3rd','harmonizer5th','harmonizer7th','strumAmount','humanizeAmount','morphContour',
  'tempoPast','tempoFuture','tempoUndoCount','tempoRedoCount',
] as const satisfies readonly (keyof State)[];
type Edit=Pick<State,typeof keys[number]>;
const snapshot=(s:State)=>Object.fromEntries(keys.map(k=>[k,s[k]])) as Edit;

export function createStudioEditHistory(store:Pick<typeof useDawStore,'subscribe'|'getState'|'setState'>=useDawStore) {
  let past:Edit[]=[],future:Edit[]=[],gesture:Edit|null=null,applying=false;
  let externalGesture:Edit|null=null, groupChanged=false;
  const clear=()=>{past=[];future=[];gesture=null;externalGesture=null;groupChanged=false;};
  const remember=(edit:Edit)=>{past=[...past.slice(-79),edit];future=[];};
  const stop=store.subscribe((next,previous)=>{
    if(applying)return;
    if(next.historyEpoch!==previous.historyEpoch || (next.activeProjectId!==previous.activeProjectId&&previous.activeProjectId!==null)){clear();return;}
    if(!previous.tempoGesture&&next.tempoGesture){gesture=snapshot(previous);return;}
    if(previous.tempoGesture){
      if(!next.tempoGesture){
        // No committed tempo history when a pointer gesture is cancelled or makes no change.
        if(gesture&&next.tempoPast!==previous.tempoPast)remember(gesture);
        gesture=null;
      }
      return;
    }
    const changed=keys.some(k=>k!=='tempoPast'&&k!=='tempoFuture'&&k!=='tempoUndoCount'&&k!=='tempoRedoCount'&&next[k]!==previous[k]);
    if(!changed)return;
    if(externalGesture)groupChanged=true;
    else remember(snapshot(previous));
  });
  const step=(redo=false)=>{
    if(store.getState().tempoGesture || externalGesture)return false;
    const from=redo?future:past,to=redo?past:future;
    const edit=from.pop();
    if(!edit)return false;
    const s=store.getState();
    to.push(snapshot(s));
    applying=true;
    try {
      const row=edit.stepRows.some(r=>r.id===s.selectedStepRowId)?s.selectedStepRowId:(edit.stepRows[0]?.id??'');
      store.setState({...edit,selectedStepRowId:row,selectedMidiClipId:edit.playlistClips.some(c=>c.id===s.selectedMidiClipId)?s.selectedMidiClipId:undefined,
        selectedMixerChannelId:edit.mixerChannels.some(c=>c.id===s.selectedMixerChannelId)?s.selectedMixerChannelId:0});
    } finally {applying=false;}
    return true;
  };
  return {
    step,
    startPointer:()=>{if(!externalGesture&&!store.getState().tempoGesture){externalGesture=snapshot(store.getState());groupChanged=false;}},
    endPointer:()=>{if(externalGesture&&groupChanged)remember(externalGesture);externalGesture=null;groupChanged=false;},
    stop,
  };
}
