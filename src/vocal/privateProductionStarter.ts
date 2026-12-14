import { dawAudioEngine } from '../audio/DawAudioEngine';
import { STARTER_ASSET_ID, STARTER_BARS, STARTER_BPM, STARTER_TITLE } from '../data/starterBeat';
import { watchStudioAccount } from '../firebase/studioCloud';
import { useDawStore } from '../store/useDawStore';
import type { MixerChannel, PlaylistClip, PlaylistTrack } from '../types/daw';
import { canLoadPrivateStarter, getPrivateStarter } from './privateStarter';
import { floatWav } from './storage';

const inserts = [15, 16, 17, 18];
const categories = ['drums', 'synth', 'bass', 'perc'] as const;
const icons = ['drum', 'music', 'wave', 'perc'];
const get = useDawStore.getState;

function isFactory(s: ReturnType<typeof get>) {
  return !s.activeProjectId && s.bpm === STARTER_BPM && !s.isPlaying && !s.isRecording &&
    s.playlistClips.length === 1 && s.playlistClips[0].audioAssetId === STARTER_ASSET_ID &&
    s.playlistClips[0].startBar === 1 && s.playlistClips[0].lengthBars === STARTER_BARS &&
    !s.playlistClips[0].muted && s.stepPatterns.length === 0;
}

export function watchPrivateProductionStarter() {
  let cancelled = false;
  let revision = 0;
  let pending = false;
  let owner = '';
  let previous: Pick<ReturnType<typeof get>, 'activeProjectName'|'playlistTracks'|'playlistClips'|'mixerChannels'|'masterVolumeDb'> | undefined;
  const apply = () => {
    const s = get();
    if (cancelled || pending || !owner || !isFactory(s)) return;
    pending = true;
    const myRevision = revision;
    const uid = owner;
    void (async () => {
      const starter = await getPrivateStarter(uid);
      if (cancelled || myRevision !== revision || get().playlistClips !== s.playlistClips) return;
      if (!starter) throw Error('The saved starter session could not be found.');
      const { project, library } = starter;
      const clips: PlaylistClip[] = [];
      for (const [i, source] of project.clips.entries()) {
        const wave = library.get(source.asset)!;
        const track = project.tracks[i];
        const sample = await dawAudioEngine.registerPrivateStarterSample(source.asset, () =>
          new File([floatWav(wave)], source.name, {type:'audio/wav'}), wave);
        if (cancelled || myRevision !== revision) return;
        clips.push({ id: 'low-light-private-' + i, name: track.name, trackId: i + 1,
          startBar: 1, lengthBars: STARTER_BARS, audioAssetId: sample.id, waveformPeaks: sample.peaks,
          color: track.color, type: 'audio' });
      }
      const now = get();
      if (!isFactory(now) || now.playlistClips !== s.playlistClips || now.playlistTracks !== s.playlistTracks ||
        now.mixerChannels !== s.mixerChannels || now.masterVolumeDb !== s.masterVolumeDb) return;
      const neutral = now.mixerChannels.find(c => c.id === 18)!;
      const tracks = now.playlistTracks.map((t): PlaylistTrack => {
        const i = t.id - 1;
        if (i < 0 || i > 3) return t;
        const source = project.tracks[i];
        return {...t, name: source.name, color: source.color, category: categories[i], icon: icons[i],
          mixerInsert: inserts[i], muted: source.mute, solo: source.solo };
      });
      const mixerChannels = now.mixerChannels.map((c): MixerChannel => {
        const i = inserts.indexOf(c.id);
        if (i === -1) return c;
        const source = project.tracks[i];
        return {...neutral, id: c.id, name: source.name, color: source.color, icon: icons[i],
          volumeDb: source.volume, pan: source.pan / 100, muted: false, solo: false, routedToMaster: true };
      });
      previous = { activeProjectName: now.activeProjectName, playlistTracks: now.playlistTracks,
        playlistClips: now.playlistClips, mixerChannels: now.mixerChannels, masterVolumeDb: now.masterVolumeDb };
      useDawStore.setState({ playlistClips: clips, playlistTracks: tracks, mixerChannels,
        activeProjectName: STARTER_TITLE, masterVolumeDb: project.master.level, samplePlaybackWarning: null });
    })().catch((error: unknown) => {
      // The public stereo demo remains usable if the private copy is offline.
      if (!cancelled && myRevision === revision && isFactory(get()))
        useDawStore.setState({samplePlaybackWarning: 'Private starter unavailable. ' +
          (error instanceof Error ? error.message || error.name : '')});
    }).finally(() => { pending = false; if (myRevision !== revision) apply(); });
  };
  const unsubscribe = useDawStore.subscribe((next, prev) => {
    if ((next.playlistClips !== prev.playlistClips || prev.isPlaying && !next.isPlaying) && isFactory(next)) apply();
  });
  const unwatch = watchStudioAccount(a => {
    const uid = canLoadPrivateStarter(a) ? a!.uid : '';
    if (owner !== uid) {
      owner = uid;
      revision++;
    }
    const s = get();
    if (!uid && !s.activeProjectId && s.playlistClips.some(c => c.id.startsWith('low-light-private-'))) {
      dawAudioEngine.stop();
      if (previous) useDawStore.setState(previous);
      else s.resetToDemoProject();
    }
    apply();
  });
  return () => { cancelled = true; unsubscribe(); unwatch(); };
}
