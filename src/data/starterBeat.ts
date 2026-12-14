import type { MixerChannel, PlaylistClip, PlaylistTrack, SectionMarker } from '../types/daw';

export const STARTER_TITLE = 'Low Light 92';
export const STARTER_BPM = 92;
export const STARTER_BARS = 16;
export const STARTER_ASSET_ID = 'studio285:low-light-92:v1';
export const STARTER_AUDIO_URL = '/starter/low-light-92-v1.mp3';

export const STARTER_MARKERS: SectionMarker[] = [
  { bar: 1, label: 'LOW LIGHT' },
  { bar: 5, label: 'VERSE A' },
  { bar: 9, label: 'TURN' },
  { bar: 13, label: 'VERSE B' },
  { bar: 17, label: 'END' },
];

export const STARTER_CLIP: PlaylistClip = {
  id: 'low-light-92-starter',
  type: 'audio',
  name: STARTER_TITLE,
  trackId: 1,
  startBar: 1,
  lengthBars: STARTER_BARS,
  color: '#62e4cd',
  audioAssetId: STARTER_ASSET_ID,
  waveformPeaks: [
    .290,.260,.327,.287,.448,.318,.410,.306,.411,.290,.456,.373,
    .407,.276,.427,.284,.454,.309,.418,.316,.415,.288,.459,.333,
    .283,.271,.336,.287,.448,.318,.415,.308,.413,.290,.470,.413,
    .406,.276,.427,.284,.455,.310,.416,.318,.412,.288,.459,.223,
  ],
};

export const starterTracks = (tracks: PlaylistTrack[]): PlaylistTrack[] =>
  tracks.map((track) => track.id === STARTER_CLIP.trackId
    ? { ...track, name: 'STARTER BEAT', color: STARTER_CLIP.color, category: 'fx', mixerInsert: 18, icon: 'music' }
    : track.isAutomation ? { ...track, automationPoints: [] } : track);

export const starterMixer = (channels: MixerChannel[]): MixerChannel[] =>
  channels.map((channel) => channel.id === 18
    ? {
      ...channel, name: 'STARTER MIX', volumeDb: 0, pan: 0, spatial: { x: 0, y: 0, z: 0 },
      activeBadges: [], eqBands: channel.eqBands.map((band) => ({ ...band, gain: 0 })),
      compressor: { ...channel.compressor, threshold: 0, ratio: 1 },
      reverbWet: 0, delayWet: 0, fxSlots: channel.fxSlots.map((slot) => ({ ...slot, enabled: false })),
    }
    : channel);
