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
  const old = new Map(existing?.snapshot.playlistClips.map(c => [c.id, c]));
  const waves = new Map<string, number[]>();
  for (const clip of snapshot.playlistClips) {
    if (clip.type !== 'audio') continue;
    const source = p.clips.find(c => c.id === clip.id);
    const wave = source && assets?.get(source.asset);
    if (!source || !wave) continue;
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
  useDawStore.setState({savedProjects:result.library.projects});
  useDawStore.getState().loadSavedProject(result.project.id);
  useDawStore.getState().setActiveView('playlist');
}

export async function syncActiveProductionToVocal(createLink = false) {
  const s = useDawStore.getState();
  const record = s.savedProjects.find(p=>p.id===s.activeProjectId);
  if (!record || record.snapshot.lowLightSource || record.name === 'Low Light 92') return false;
  const key = record.snapshot.vocalSessionId;
  if (!key && (!createLink || !s.playlistClips.some(c=>c.type==='audio' && c.audioAssetId?.startsWith('playlist:')))) return false;
  const original = key ? await readVocalSession(key) : session();
  if (!original) throw Error('The linked Vocal Studio session is missing in this browser.');
  if (useDawStore.getState().activeProjectId !== record.id) throw Error('The active Production project changed.');
  const current = useDawStore.getState();
  const draft = attachVocalTrackIds({...record.snapshot,bpm:current.bpm,masterVolumeDb:current.masterVolumeDb,
    mixerChannels:current.mixerChannels,playlistTracks:current.playlistTracks,playlistClips:current.playlistClips},original.id);
  const next = productionToVocal(draft,original,current.activeProjectName);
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
