import { useDawStore } from '../store/useDawStore';

export const ranges = {
  masterDb: [-40, 10], volumeDb: [-40, 10], pan: [-1, 1],
  lowDb: [-15, 15], midDb: [-15, 15], highDb: [-15, 15],
  threshold: [-100, 0], ratio: [1, 20], attack: [0, 1], release: [0, 1],
  reverb: [0, 1], delay: [0, 1],
} as const;
type Key = keyof typeof ranges;
export type PresetKind = 'vocal' | 'master';
export type PresetValues = Partial<Record<Key, number>>;

function keys(kind: PresetKind): Key[] {
  return kind === 'master' ? ['masterDb'] : (Object.keys(ranges) as Key[]).filter(k => k !== 'masterDb');
}
export function isPresetValues(kind: PresetKind, value: unknown): value is PresetValues {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const required = keys(kind);
  const rec = value as Record<Key, unknown>;
  return Object.keys(rec).length === required.length && required.every(k => {
    const n = rec[k], [min,max] = ranges[k];
    return typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
  });
}
export function captureMixPreset(kind: PresetKind): PresetValues {
  const s = useDawStore.getState();
  if (kind === 'master') return {masterDb:s.masterVolumeDb};
  const ch = s.mixerChannels.find(c=>c.id === s.selectedMixerChannelId);
  if (!ch) throw new Error('Select a mixer insert first.');
  const gain = (type: 'lowshelf'|'peaking'|'highshelf') => ch.eqBands.find(b=>b.type === type)?.gain ?? 0;
  const p = {volumeDb:ch.volumeDb,pan:ch.pan,lowDb:gain('lowshelf'),midDb:gain('peaking'),highDb:gain('highshelf'),
    threshold:ch.compressor.threshold,ratio:ch.compressor.ratio,attack:ch.compressor.attack,release:ch.compressor.release,
    reverb:ch.reverbWet,delay:ch.delayWet};
  if (!isPresetValues(kind,p)) throw new Error('This insert has settings outside the supported preset range.');
  return p;
}
export function applyMixPreset(kind: PresetKind, value: unknown) {
  if (!isPresetValues(kind,value)) throw new Error('Invalid preset.');
  const s = useDawStore.getState();
  if (kind === 'master') { s.setMasterVolumeDb(value.masterDb!); return; }
  const id = s.selectedMixerChannelId;
  if (!s.mixerChannels.some(c=>c.id === id)) throw new Error('Select a mixer insert first.');
  useDawStore.setState({mixerChannels:s.mixerChannels.map(c=>c.id!==id ? c : {
    ...c, volumeDb:value.volumeDb!,pan:value.pan!,reverbWet:value.reverb!,delayWet:value.delay!,
    compressor:{threshold:value.threshold!,ratio:value.ratio!,attack:value.attack!,release:value.release!},
    eqBands:c.eqBands.map(b=>({...b,gain:value[b.type==='lowshelf'?'lowDb':b.type==='highshelf'?'highDb':'midDb']!})),
  })});
}
