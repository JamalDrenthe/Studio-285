import { dawAudioEngine } from '../audio/DawAudioEngine';
import { STARTER_BARS, STARTER_BPM, STARTER_TITLE } from '../data/starterBeat';
import { studioAudioToken, watchStudioAccount } from '../firebase/studioCloud';
import { useDawStore } from '../store/useDawStore';
import type { DawProjectSnapshot, PianoRollNote, PlaylistClip, PlaylistTrack, StepPattern, StepSequencerRow } from '../types/daw';
import { createDemoArrangementSnapshot, saveProjectToLibrary } from '../utils/projectStorage';
import { copyStepRows } from '../utils/stepPatterns';
import { canLoadPrivateStarter, getPrivateStarter } from './privateStarter';
import { floatWav } from './storage';

export const EDITABLE_LOW_LIGHT = STARTER_TITLE;
export const isOldOriginal = (name: string, snapshot: Pick<DawProjectSnapshot,'playlistClips'|'pianoRollNotes'|'stepPatterns'>) =>
  name === STARTER_TITLE && snapshot.playlistClips.length === 4 &&
  [0,1,2,3].every(i => snapshot.playlistClips.some(c => c.id === 'low-light-private-' + i && c.type === 'audio')) &&
  !snapshot.pianoRollNotes.length && !snapshot.stepPatterns?.length;

export const isOldEditable = (name: string, snapshot: Pick<DawProjectSnapshot,'playlistClips'|'stepPatterns'>) =>
  (name === 'Low Light 92 Editable' || name === STARTER_TITLE) &&
  (snapshot.playlistClips.some(c => c.id.startsWith('low-light-native-')) ||
   Boolean(snapshot.stepPatterns?.some(p => p.id.startsWith('low-light-rack-v2-'))));

const kit = [
  { id: 'kick', name: 'Kick', color: '#ff9467', insert: 2, stem: 0, step: 0, seconds: .22, volume: .76 },
  { id: 'snare', name: 'Snare', color: '#ffc683', insert: 3, stem: 0, step: 8, seconds: .152, volume: .9 },
  { id: 'hat', name: 'Closed Hat', color: '#77dacf', insert: 4, stem: 0, step: 2, seconds: .107, volume: .76 },
  { id: 'perc', name: 'Percussion', color: '#bd9cff', insert: 6, stem: 3, step: 90, seconds: .132, volume: .82 },
] as const;

const pulse = 60 / STARTER_BPM / 4;
const patterns = [
  { name: 'Pocket', steps: [[0,14,22,26],[8,24],[2,4,6,10,12,16,18,20,21,28,30],[]] },
  { name: 'Pocket Fill', steps: [[0,6,14,22,26,28,30],[8,24],[2,4,10,12,16,18,20,21,28,30,31],[]] },
  { name: 'Percussion Lift', steps: [[0,14,22,26],[8,24],[2,4,6,10,12,16,18,20,21,28,30],[4,10,13,20,23,26,29]] },
  { name: 'Turnaround', steps: [[0,6,12,22,26,28,30],[8,24,31],[2,4,10,12,16,18,20,21,28,30,31],[7,13,20,26,29]] },
];

function signatureNotes() {
  const notes: PianoRollNote[] = [];
  const add = (pitch: number, startStep: number, durationSteps: number, velocity: number, voice: 'keys' | 'sub') => {
    notes.push({ id: voice + notes.length, pitch, startStep, durationSteps, velocity, voice, pan: 0, release: .7,
      pitchFine: 0, cutoff: .78, resonance: .16, color: voice === 'keys' ? '#78dbc9' : '#8aaeff' });
  };
  for (let b = 0; b < 4; b++) {
    const start = b * 16;
    const root = b % 2 ? 62 : 66;
    add(root, start, 8, .53, 'keys');
    add(b % 2 ? 69 : 73, start + 1, 7, .27, 'keys');
    add(80, start + 2, 5, .47, 'keys');
    add(78, start + 6, 3, .40, 'keys');
    add(74, start + 8, 5, .36, 'keys');
    add(78, start + 11, 3, .32, 'keys');
    add(b % 2 ? 69 : 74, start + 14, 2, .28, 'keys');
    add(root - 12, start, 6, .81, 'sub');
    add(root - 12, start + 7, 5, .61, 'sub');
    if (b % 2) add(52, start + 13, 3, .59, 'sub');
  }
  return notes;
}

export function editableLowLightSnapshot(assetIds: string[]): DawProjectSnapshot {
  if (assetIds.length !== kit.length) throw Error('Four private pad samples are required.');
  const base = createDemoArrangementSnapshot();
  const rack: StepPattern[] = patterns.map((pattern, index) => ({
    id: 'low-light-rack-v2-' + index, name: pattern.name,
    rows: kit.map((item, row): StepSequencerRow => ({
      id: 'row_' + item.id, name: item.name, shortName: item.name, color: item.color, category: 'audio',
      muted: false, mixerInsert: item.insert, volume: item.volume, pan: row === 2 ? -.10 : row === 3 ? .16 : 0,
      icon: 'audio', synthType: 'vocalSlice', audioAssetId: assetIds[row],
      steps: Array.from({length: 32}, (_, i) => pattern.steps[row].includes(i)),
      velocities: Array.from({length: 32}, (_, i) => row < 2 ? (i === 31 ? .44 : .90) : .59 + (i % 5) * .075),
      pitches: Array(32).fill(0),
    })),
  }));
  const points = (values: [number, number][]) => values.map(([bar, value]) => ({bar, value}));
  const tracks = base.playlistTracks.map((track): PlaylistTrack => {
    if (track.id === 1) return {...track,name:'Drum Patterns',category:'drums',color:'#ff9467'};
    if (track.id === 7) return {...track,name:'Piano Roll · Keys + Sub',mixerInsert:7,color:'#78dbc9'};
    if (track.automationTarget === 'cutoff') return {...track,name:'Filter Cutoff', automationPoints: points([
      [1,.75],[4,.84],[4.75,.95],[5,.98],[8,.94],[8.75,.54],[9,.78],[12,.87],[13,.99],[16,.95],[17,.75]])};
    if (track.automationTarget === 'reverb') return {...track,name:'Reverb Return',automationPoints:points([
      [1,.22],[4,.30],[4.75,.66],[5,.10],[8,.14],[8.75,.75],[9,.24],[12.75,.54],[13,.10],[16.4,.40],[17,.22]])};
    return track;
  }).sort((a,b) => {
    const order = [1,7,13,14];
    const priority = (id: number) => order.includes(id) ? order.indexOf(id) : 100 + id;
    return priority(a.id) - priority(b.id);
  });
  const neutral = base.mixerChannels.find(ch => ch.id === 18)!;
  const strip = new Map<number, [string,number,number]>([
    [2,['Kick',-1,0]],[3,['Snare',-1,.02]],[4,['Closed Hat',-3,.04]],
    [5,['Sub Bass',-1,0]],[6,['Percussion',1,.08]],[7,['Dark Keys',-1,.30]],
  ]);
  return { ...base, masterVolumeDb: -3, swing: 54, pianoRollScaleLock: false, legacyRackInSong: false,
    strumAmount:.06,humanizeAmount:.10,playlistTracks:tracks,stepPatterns:rack,stepRows:copyStepRows(rack[0].rows),
    selectedStepRowId:rack[0].rows[0].id,pianoRollNotes:signatureNotes(),
    mixerChannels:base.mixerChannels.map(ch => {
      const row = strip.get(ch.id);
      return row ? {...neutral,id:ch.id,name:row[0],color:ch.color,volumeDb:row[1],reverbWet:row[2],
        fxSlots:neutral.fxSlots.map(slot => ({...slot,enabled:!slot.isEmpty && slot.name.toLowerCase().includes('reverb')}))} : ch;
    }),
    playlistClips:[
      ...[0,1,2,3,0,1,2,3].map((p,i) => ({id:'low-light-native-drums-'+i,patternId:rack[p].id,
        type:'pattern' as const,trackId:1,startBar:1+i*2,lengthBars:2,name:rack[p].name,color:'#ff9467'})),
      ...Array.from({length:STARTER_BARS/4},(_,i) => ({id:'low-light-native-keys-'+i,pianoRoll:true,
        type:'pattern' as const,trackId:7,startBar:1+i*4,lengthBars:4,name:'Low Light · Keys + Sub',color:'#78dbc9'})),
    ],
  };
}

async function currentOwner() {
  return new Promise<string>((resolve,reject) => {
    let stop = () => {};
    stop = watchStudioAccount(account => {
      queueMicrotask(stop);
      if (account && canLoadPrivateStarter(account)) resolve(account.uid);
      else reject(Error('Sign in to your Studio owner account to open the private pads.'));
    });
  });
}

export async function prepareCombinedLowLight(uid: string, native?: DawProjectSnapshot, stems?: DawProjectSnapshot): Promise<DawProjectSnapshot> {
  const starter = await getPrivateStarter(uid);
  if (!starter) throw Error('The private Low Light 92 session could not be found.');
  const ids = native ? [] : await Promise.all(kit.map(async item => {
    const asset = starter.project.clips[item.stem].asset;
    const source = starter.library.get(asset)!;
    const first = Math.round(item.step * pulse * source.sampleRate);
    const length = Math.min(Math.round(item.seconds * source.sampleRate), source.length - first);
    if (length < 1) throw Error('A private pad source is incomplete.');
    const wave = new AudioBuffer({length, sampleRate:source.sampleRate, numberOfChannels:source.numberOfChannels});
    for (let c = 0; c < source.numberOfChannels; c++) {
      const data = source.getChannelData(c).subarray(first,first+length);
      const dst = wave.getChannelData(c);
      for (let i=0;i<length;i++) dst[i] = data[i] * Math.min(1, i / 32, (length-i-1) / 450);
    }
    const result = await dawAudioEngine.registerPrivateStarterSample(asset + '-low-light-rack-v2-' + item.id,
      () => new File([floatWav(wave)],item.id+'.wav',{type:'audio/wav'}),wave);
    return result.id;
  }));
  const base = native ?? editableLowLightSnapshot(ids);
  if (base.lowLightSource) return base;
  const occupiedInserts = new Set([5,7,9, ...base.playlistClips.flatMap(clip =>
    base.playlistTracks.filter(track => track.id === clip.trackId).map(track => track.mixerInsert)),
    ...[...base.stepRows,...(base.stepPatterns ?? []).flatMap(p=>p.rows)].filter(row=>row.steps.some(Boolean)).map(row=>row.mixerInsert)]);
  const insertIds = [15,16,17,18,19,20,14,13,12,11,10,8,6,4,3,2,1].filter(id => !occupiedInserts.has(id)).slice(0,4);
  if (insertIds.length !== 4) throw Error('There are not four unused mixer inserts for the original stems.');
  const trackStart = Math.max(...base.playlistTracks.map(t => t.id), 0) + 1;
  const colorNames = ['Drums','Keys','Sub Bass','Percussion'];
  const original: {clip: PlaylistClip; track: PlaylistTrack; source: typeof starter.project.tracks[number]}[] = [];
  for (const [i, source] of starter.project.clips.entries()) {
    const wave = starter.library.get(source.asset)!;
    const track = starter.project.tracks[i];
    const sample = await dawAudioEngine.registerPrivateStarterSample(source.asset, () =>
      new File([floatWav(wave)],source.name,{type:'audio/wav'}),wave);
    const old = stems?.playlistClips.find(c => c.id === 'low-light-private-' + i);
    const oldTrack = stems?.playlistTracks.find(t => t.id === old?.trackId);
    original.push({ clip: {id:'low-light-original-'+i,type:'audio' as const,lowLightOriginal:true,
      trackId:trackStart+i,startBar:old?.startBar ?? 1,lengthBars:old?.lengthBars ?? STARTER_BARS,
      audioOffsetBars:old?.audioOffsetBars,muted:old?.muted,audioAssetId:sample.id,waveformPeaks:sample.peaks,
      color:track.color,name:'Original · '+colorNames[i]},
      track: {id:trackStart+i,numberLabel:trackStart+i,name:'Original · '+colorNames[i],color:track.color,
        category:'fx' as const,mixerInsert:insertIds[i],muted:oldTrack?.muted ?? false,solo:oldTrack?.solo ?? false,icon:'music'},
      source:track });
  }
  await studioAudioToken(uid);
  const preferred = new Set([1,7,13,14]);
  return {...base,lowLightSource:'editable',playlistClips:[...base.playlistClips,...original.map(a=>a.clip)],
    playlistTracks:[...base.playlistTracks.filter(t=>preferred.has(t.id)),...original.map(a=>a.track),
      ...base.playlistTracks.filter(t=>!preferred.has(t.id))],
    mixerChannels:base.mixerChannels.map(ch => {
      const row = original.find(a=>a.track.mixerInsert===ch.id);
      if (!row) return ch;
      const old = stems?.playlistClips.find(c=>c.id === 'low-light-private-' + original.indexOf(row));
      const prevTrack = stems?.playlistTracks.find(t=>t.id===old?.trackId);
      const oldMixer = stems?.mixerChannels.find(c=>c.id===prevTrack?.mixerInsert);
      if (oldMixer) return {...oldMixer,id:ch.id,name:row.track.name,color:row.track.color};
      return {...ch,name:row.track.name,color:row.track.color,pan:row.source.pan/100,volumeDb:row.source.volume,
        activeBadges:[],muted:false,solo:false,routedToMaster:true,reverbWet:0,delayWet:0,
        fxSlots:ch.fxSlots.map(slot=>({...slot,enabled:false}))};
    })};
}

export async function openEditableLowLight() {
  const uid = await currentOwner();
  const before = useDawStore.getState();
  const current = before.savedProjects.find(p => p.name === STARTER_TITLE && p.snapshot.lowLightSource);
  if (current) { dawAudioEngine.stop(); before.loadSavedProject(current.id); return; }
  // Prefer the existing editable copy, retaining every note, rack edit and automation point.
  const legacy = before.savedProjects.find(p => isOldEditable(p.name,p.snapshot));
  const stems = before.savedProjects.find(p => isOldOriginal(p.name,p.snapshot));
  const snapshot = await prepareCombinedLowLight(uid,legacy?.snapshot,stems?.snapshot);
  const now = useDawStore.getState();
  const existing = now.savedProjects.find(p => p.name === STARTER_TITLE && p.snapshot.lowLightSource);
  if (existing) { dawAudioEngine.stop(); now.loadSavedProject(existing.id); return; }
  const starterHydrated = before.playlistClips.length === 1 && before.playlistClips[0].id === 'low-light-92-starter' && Boolean(now.lowLightSource);
  if (now.activeProjectId !== before.activeProjectId || now.activeModal !== before.activeModal ||
      (now.playlistClips !== before.playlistClips && !starterHydrated))
    throw Error('Your arrangement changed while loading. Open Low Light 92 again.');
  saveCombinedLowLight(snapshot,legacy?.id ?? stems?.id,legacy && stems ? stems.id : undefined);
  useDawStore.getState().setActiveView('playlist');
}

export function saveCombinedLowLight(snapshot: DawProjectSnapshot, legacyId?: string, archiveId?: string) {
  const now = useDawStore.getState();
  const result = saveProjectToLibrary({activeProjectId:now.activeProjectId,projects:now.savedProjects},
    { id:legacyId ?? null, name:STARTER_TITLE,snapshot,saveAsNew:!legacyId,archiveIntoProjectIds:archiveId?[archiveId]:undefined });
  if (!result.ok || !result.project) throw Error(result.error ?? 'Could not save this arrangement.');
  dawAudioEngine.stop();
  useDawStore.setState({savedProjects:result.library.projects});
  useDawStore.getState().loadSavedProject(result.project.id);
}
