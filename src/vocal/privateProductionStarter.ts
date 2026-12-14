import { STARTER_ASSET_ID, STARTER_BARS, STARTER_BPM, STARTER_TITLE } from '../data/starterBeat';
import { watchStudioAccount } from '../firebase/studioCloud';
import { useDawStore } from '../store/useDawStore';
import { canLoadPrivateStarter } from './privateStarter';
import { isOldEditable, isOldOriginal, prepareCombinedLowLight, saveCombinedLowLight } from './editableLowLight';
import { dawAudioEngine } from '../audio/DawAudioEngine';

const get = useDawStore.getState;

function isFactory(s: ReturnType<typeof get>) {
  return !s.activeProjectId && s.bpm === STARTER_BPM && !s.isPlaying && !s.isRecording &&
    s.playlistClips.length === 1 && s.playlistClips[0].audioAssetId === STARTER_ASSET_ID &&
    s.playlistClips[0].startBar === 1 && s.playlistClips[0].lengthBars === STARTER_BARS &&
    !s.playlistClips[0].muted && s.stepPatterns.length === 0;
}

export function watchPrivateProductionStarter() {
  let cancelled = false, revision = 0, pending = false;
  let owner = '';
  const apply = () => {
    const s = get();
    if (cancelled || pending || !owner || s.isPlaying || s.isRecording || s.lowLightSource) return;
    const active = s.savedProjects.find(p => p.id === s.activeProjectId);
    const oldActive = active && (isOldEditable(active.name,active.snapshot) || isOldOriginal(active.name,active.snapshot));
    if (!oldActive && !isFactory(s)) return;
    const legacy = oldActive ? s.savedProjects.find(p=>isOldEditable(p.name,p.snapshot)) : undefined;
    const stems = oldActive ? s.savedProjects.find(p=>isOldOriginal(p.name,p.snapshot)) : undefined;
    if (oldActive && s.savedProjects.some(p=>p.name===STARTER_TITLE && p.snapshot.lowLightSource)) return;
    pending = true;
    const myRevision = revision;
    void prepareCombinedLowLight(owner,legacy?.snapshot,stems?.snapshot).then(snapshot => {
      const now = get();
      if (cancelled || myRevision !== revision || now.isPlaying || now.isRecording || now.activeProjectId !== s.activeProjectId ||
          now.playlistClips !== s.playlistClips || now.pianoRollNotes !== s.pianoRollNotes ||
          now.stepRows !== s.stepRows || now.stepPatterns !== s.stepPatterns ||
          now.playlistTracks !== s.playlistTracks || now.mixerChannels !== s.mixerChannels ||
          now.bpm !== s.bpm || now.masterVolumeDb !== s.masterVolumeDb) return;
      if (legacy || stems) {
        saveCombinedLowLight(snapshot,legacy?.id ?? stems?.id,legacy && stems ? stems.id : undefined);
        return;
      }
      useDawStore.setState({ ...snapshot, stepPatterns:snapshot.stepPatterns ?? [],legacyRackInSong:false,
        activeProjectName:STARTER_TITLE,samplePlaybackWarning:null });
    }).catch((error: unknown) => {
      if (!cancelled && myRevision === revision && get().playlistClips === s.playlistClips)
        useDawStore.setState({samplePlaybackWarning:'Low Light 92 could not be combined. Your arrangement is unchanged. ' +
          (error instanceof Error ? error.message || error.name : '')});
    }).finally(() => {
      pending = false;
      if (myRevision !== revision) apply();
    });
  };
  const unsubscribe = useDawStore.subscribe((next, prev) => {
    if (next.activeProjectId !== prev.activeProjectId || next.playlistClips !== prev.playlistClips ||
      (prev.isPlaying && !next.isPlaying)) apply();
  });
  const unwatch = watchStudioAccount(a => {
    const uid = canLoadPrivateStarter(a) ? a!.uid : '';
    if (owner !== uid) {
      owner = uid;
      revision++;
    }
    const s = get();
    if (!uid && !s.activeProjectId && s.lowLightSource) {
      dawAudioEngine.stop();
      s.resetToDemoProject();
    }
    apply();
  });
  return () => { cancelled = true; unsubscribe(); unwatch(); };
}
