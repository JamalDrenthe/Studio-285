import { buildMidiRows, captureMidiOverlays } from '../utils/midiRows';
import { dawAudioEngine } from '../audio/DawAudioEngine';
import { useDawStore } from '../store/useDawStore';
import { saveProjectToLibrary } from '../utils/projectStorage';
import { checkSession, readVocalSession, save } from './storage';
import { attachVocalTrackIds, productionToVocal, vocalToProduction } from './sharedArrangement';
import { sourceWaveformPeaks } from '../audio/waveformPeaks';
import { session, type Session } from './model';

export function openLinkedProduction(p: Session, assets?: ReadonlyMap<string, AudioBuffer>) {
  checkSession(p);
  const s = useDawStore.getState();
  const existing = s.savedProjects.find(x=>x.snapshot.vocalSessionId===p.id);
  const snapshot = vocalToProduction(p, existing?.snapshot);
  const gridBpm=p.midiGridBpm??p.bpm;
  // Adding a stack or upgrading an older session must not recreate its MIDI clips.
  const midiContent = (rows: NonNullable<Session['midiOverlays']>) =>
    JSON.stringify(rows.map(({stackSource,mixerInsert, ...row}) => row));
  if (p.midiOverlays !== undefined && midiContent(p.midiOverlays)!==midiContent(captureMidiOverlays({...snapshot,bpm:gridBpm}))) {
    const priorMidi = new Set(snapshot.playlistClips.filter(c => c.midi).map(c => c.id));
    const priorTracks = new Set(snapshot.playlistClips.filter(c => c.midi).map(c => c.trackId));
    snapshot.playlistClips = snapshot.playlistClips.filter(c => !c.midi);
    snapshot.playlistTracks = snapshot.playlistTracks.filter(t => !priorTracks.has(t.id) || snapshot.playlistClips.some(c => c.trackId === t.id));
    snapshot.pianoRollNotes = snapshot.pianoRollNotes.filter(n => !n.midiClipId || !priorMidi.has(n.midiClipId));
    const midi = buildMidiRows(p.midiOverlays, {...snapshot,bpm:gridBpm});
    snapshot.playlistTracks.push(...midi.tracks);
    snapshot.playlistClips.push(...midi.clips);
    snapshot.pianoRollNotes.push(...midi.notes);
  }
  // A routing-only change must not recreate MIDI clips or their notes and
  // automation anchors. If a clip shares an audio track or another instrument
  // with a different destination, create a separate lane while retaining IDs.
  const routes=new Map((p.midiOverlays??[]).filter(o=>o.mixerInsert!==undefined).map(o=>[o.name,o.mixerInsert!]));
  let nextTrackId=Math.max(0,...snapshot.playlistTracks.map(t=>t.id))+1;
  for(const row of snapshot.playlistTracks.slice()){
    const clips=snapshot.playlistClips.filter(c=>c.trackId===row.id);
    const groups=new Map<number,typeof clips>();
    for(const clip of clips){
      const insert=clip.midi?routes.get(clip.name)??row.mixerInsert:row.mixerInsert;
      groups.set(insert,[...groups.get(insert)??[],clip]);
    }
    const ordered=Array.from(groups.entries()).sort(([a],[b])=>a===row.mixerInsert?-1:b===row.mixerInsert?1:0);
    for(const [index,[insert,group]] of ordered.entries()){
      if(index===0){snapshot.playlistTracks=snapshot.playlistTracks.map(t=>t.id===row.id?{...t,mixerInsert:insert}:t);continue;}
      const id=nextTrackId++;
      snapshot.playlistTracks.push({...row,id,numberLabel:id,vocalTrackId:undefined,name:group[0].name+' MIDI',mixerInsert:insert});
      const ids=new Set(group.map(c=>c.id));
      snapshot.playlistClips=snapshot.playlistClips.map(c=>ids.has(c.id)?{...c,trackId:id}:c);
    }
  }
  const old = new Map(existing?.snapshot.playlistClips.map(c => [c.id, c]));
  const waves = new Map<string, number[]>();
  const reused = new Map<string, AudioBuffer>();
  for (const clip of snapshot.playlistClips) {
    if (clip.type !== 'audio') continue;
    const source = p.clips.find(c => c.id === clip.id);
    const wave = source && assets?.get(source.asset);
    if (!source || !wave) continue;
    if (clip.audioAssetId) reused.set(clip.audioAssetId,wave);
    const saved = old.get(clip.id);
    if (saved?.audioAssetId === clip.audioAssetId && saved?.waveformSourceSeconds === wave.duration && saved?.waveformPeaks?.length) continue;
    let peaks = waves.get(source.asset);
    if (!peaks) {
      peaks = sourceWaveformPeaks(wave);
      waves.set(source.asset, peaks);
    }
    clip.waveformPeaks = peaks;
    clip.waveformSourceSeconds = wave.duration;
  }
  const result = saveProjectToLibrary({activeProjectId:s.activeProjectId,projects:s.savedProjects},
    {id:existing?.id ?? null,name:p.name,snapshot,saveAsNew:!existing});
  if (!result.ok || !result.project) throw Error(result.error ?? 'The linked Production project could not be saved.');
  dawAudioEngine.stop();
  dawAudioEngine.retainLinkedVocalAudio(reused);
  useDawStore.setState({savedProjects:result.library.projects});
  useDawStore.getState().loadSavedProject(result.project.id);
  useDawStore.getState().setActiveView('playlist');
}

export async function syncActiveProductionToVocal(createLink = false) {
  const s = useDawStore.getState();
  const record = s.savedProjects.find(p=>p.id===s.activeProjectId);
  if (!record || record.snapshot.lowLightSource || (record.name === 'Low Light 92'&&!record.snapshot.vocalSessionId)) return false;
  const key = record.snapshot.vocalSessionId;
  if (!key && !createLink) return false;
  const original = key ? await readVocalSession(key) : session();
  if (!original) throw Error('The linked Vocal Studio session is missing in this browser.');
  if (useDawStore.getState().activeProjectId !== record.id) throw Error('The active Production project changed.');
  const current = useDawStore.getState();
  const draft = attachVocalTrackIds({...record.snapshot,pitchKey:current.pitchKey,bpm:current.bpm,masterVolumeDb:current.masterVolumeDb,
    mixerChannels:current.mixerChannels,masterMuted:current.masterMuted,masterSolo:current.masterSolo,playlistTracks:current.playlistTracks,playlistClips:current.playlistClips,pianoRollNotes:current.pianoRollNotes,tempoAutomation:current.tempoAutomation,
    tempoMap:current.tempoMap,timeSignature:current.timeSignature,metronomeEnabled:current.metronomeEnabled},original.id);
  const next = productionToVocal(draft,original,current.activeProjectName);
  if (draft.playlistClips.some(c=>c.midi) || original.midiOverlays !== undefined) {
    next.midiOverlays = captureMidiOverlays(draft);
    next.midiGridBpm=draft.bpm;
  }
  checkSession(next);
  // Persist the current Production-only settings first and keep the track IDs mapped.
  const local = current.saveCurrentProject(current.activeProjectName);
  if (!local.ok || !local.project) throw Error(local.error ?? 'The linked Production project could not be saved.');
  const now = useDawStore.getState();
  const latest = saveProjectToLibrary({activeProjectId:now.activeProjectId,projects:now.savedProjects},
    {id:local.project.id,name:local.project.name,snapshot:{...local.project.snapshot,playlistTracks:draft.playlistTracks,vocalSessionId:original.id}});
  if (!latest.ok) throw Error(latest.error ?? 'The linked Production project could not be saved.');
  await save(next);
  useDawStore.setState({savedProjects:latest.library.projects,playlistTracks:draft.playlistTracks});
  return true;
}
