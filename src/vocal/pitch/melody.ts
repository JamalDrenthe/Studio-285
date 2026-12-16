import { PPQN } from '../../tempo/tempoMap';
import { getTempoMap, GRID_BAR_TICKS } from '../../tempo/projectTempo';
import { buildMidiRows, type MidiOverlay } from '../../utils/midiRows';
import { buildStudioMidi } from '../../utils/studioMidiExport';
import { clamp, id, track, type Clip, type Session } from '../model';
import { nearest, within, target, type Pitch } from './model';

export function projectClock(p: Session, c: Clip, d: Pitch) {
  const map = getTempoMap({ ...p.productionTempo, bpm: p.bpm });
  const factor = (PPQN * (p.midiGridBpm ?? p.bpm)) / 60000;
  const tempo = c.vocalFx?.tempo ?? 1;
  const first = map.secondsToTicks(c.start);
  function tick(sample: number) {
    const elapsed = sample / d.rate / tempo - c.offset;
    if (c.productionTiming && c.productionTiming.mode !== 'none')
      return first + (elapsed / c.length) * c.productionTiming.lengthBars * GRID_BAR_TICKS;
    return map.secondsToTicks(Math.max(0, c.start + elapsed));
  }
  return {
    map,
    factor,
    tick,
    ms: (sample: number) => tick(sample) / factor,
    seconds: (sample: number) => map.ticksToSeconds(tick(sample)),
  };
}
export function audioMidi(
  d: Pitch,
  p: Session,
  c: Clip,
  a: number,
  b: number,
  quantize = 0,
  strength = 100,
): MidiOverlay {
  const clock = projectClock(p, c, d);
  const grid = quantize ? (4 * PPQN) / quantize : 0;
  const notes: MidiOverlay['notes'] = [];
  for (const n of d.notes) {
    if (!within(n, a, b)) continue;
    const t = clock.tick(Math.max(n.a, a)),
      e = clock.tick(Math.min(n.b, b));
    const pos = grid ? t + ((Math.round(t / grid) * grid - t) * strength) / 100 : t;
    notes.push([
      clamp(Math.round(target(n, d)), 0, 127),
      0,
      clamp(Math.round(112 * Math.sqrt(n.level / 0.25)), 12, 124),
      Math.max(0, Math.round(pos / clock.factor)),
      Math.max(1, Math.round((e - t) / clock.factor)),
    ]);
  }
  let i = 1;
  while (p.midiOverlays?.some((o) => o.name === 'Vocal Guide ' + i)) i++;
  return { name: 'Vocal Guide ' + i, muted: true, notes };
}
export function midiBytes(p: Session, o: MidiOverlay) {
  const rows = buildMidiRows([{ ...o, muted: false }], {
    bpm: p.midiGridBpm ?? p.bpm,
    playlistClips: [],
    playlistTracks: [],
    pianoRollNotes: [],
  });
  return buildStudioMidi({
    ...p.productionTempo,
    bpm: p.bpm,
    playlistTracks: rows.tracks,
    playlistClips: rows.clips,
    pianoRollNotes: rows.notes,
    stepRows: [],
  });
}
export const linking = {
  channel: -1,
  offset: 0,
  octave: 0,
  overlap: 40,
  maxShift: 7,
  voice: 'closest',
  low: 24,
  high: 96,
  timing: 0,
};
export function follow(d: Pitch, p: Session, c: Clip, a: number, b: number, o: MidiOverlay, settings = linking) {
  const clock = projectClock(p, c, d);
  const time = (ms: number) => clock.map.ticksToSeconds(ms * clock.factor) * 1000 + settings.offset;
  const guide = o.notes.flatMap(([pitch, ch, , t, len, mute]) => {
    const midi = pitch + settings.octave * 12,
      start = (o.startMs ?? 0) + t;
    if (mute || (settings.channel >= 0 && ch !== settings.channel) || midi < settings.low || midi > settings.high)
      return [];
    return [{ midi, start: time(start), end: time(start + len) }];
  });
  let matched = 0,
    skipped = 0,
    protectedCount = 0;
  const notes = d.notes.map((n) => {
    if (!within(n, a, b)) return n;
    if (n.locked || n.manual !== undefined) {
      protectedCount++;
      return n;
    }
    const onset = clock.seconds(n.a) * 1000,
      off = clock.seconds(n.b) * 1000;
    const candidates = guide
      .flatMap((g) => {
        const overlap = (Math.min(off, g.end) - Math.max(onset, g.start)) / Math.max(0.001, off - onset);
        return overlap > 0 && overlap >= settings.overlap / 100 ? [{ ...g, overlap }] : [];
      })
      .sort((x, y) =>
        settings.voice === 'highest'
          ? y.midi - x.midi
          : settings.voice === 'lowest'
            ? x.midi - y.midi
            : y.overlap - x.overlap || Math.abs(x.midi - n.center) - Math.abs(y.midi - n.center),
      );
    const best = candidates[0];
    if (!best || Math.abs(best.midi - n.center) > settings.maxShift) {
      if (best) skipped++;
      return { ...n, auto: false, midi: undefined, delay: 0 };
    }
    matched++;
    // A guide from the original voice should not quantize unchanged syllables.
    const unchanged = best.midi === Math.round(n.center);
    return {
      ...n,
      auto: false,
      midi: unchanged ? undefined : best.midi,
      delay: clamp(
        ((best.start - onset) * settings.timing) / 100,
        -Math.min(250, (off - onset) / 4),
        Math.min(250, (off - onset) / 4),
      ),
    };
  });
  return { doc: { ...d, guide: o.name, notes, bypass: false }, matched, skipped, protectedCount };
}
export function harmony(p: Session, c: Clip, d: Pitch, a: number, b: number, kind: string) {
  if (
    kind.startsWith('Third') &&
    (d.key.mode === 'chromatic' || (d.key.mode === 'custom' && d.key.allowed.length !== 7))
  )
    throw Error('Choose a seven note scale for a diatonic third.');
  const doubles = kind === 'Wide Doubles';
  if (p.tracks.length + (doubles ? 2 : 1) > 48) throw Error('No free tracks');
  const result = { ...p, pitchKey: d.localKey ? p.pitchKey : d.key, tracks: [...p.tracks], clips: [...p.clips] };
  for (const side of doubles ? [-1, 1] : [1]) {
    const t = {
      ...track(kind + (doubles ? (side === 1 ? ' R' : ' L') : ''), result.tracks.length, 'Flat'),
      pan: side * (doubles ? 62 : 22),
      volume: -10,
    };
    const notes = d.notes.map((n) => {
      if (kind === 'MIDI') return n;
      const base = target(n, d);
      const manual = doubles
        ? base + side * 0.075
        : kind === 'Fifth'
          ? base + 7
          : kind === 'Octave'
            ? base + 12
            : nearest(base, d.key, kind === 'Third up' ? 2 : -2);
      return { ...n, manual: clamp(manual, 0, 127), midi: undefined };
    });
    const clock = projectClock(p, c, d);
    const timing = c.productionTiming;
    const length = (b - a) / d.rate / (c.vocalFx?.tempo ?? 1);
    result.tracks.push(t);
    result.clips.push({
      ...c,
      id: id(),
      track: t.id,
      name: t.name + ' · ' + c.name,
      muted: false,
      start: clock.seconds(a),
      offset: a / d.rate / (c.vocalFx?.tempo ?? 1),
      length,
      fadeIn: Math.min(0.005, length / 4),
      fadeOut: Math.min(0.005, length / 4),
      productionTiming: timing ? { ...timing, lengthBars: (timing.lengthBars * length) / c.length } : undefined,
      pitch: { ...d, notes, points: kind === 'MIDI' ? d.points : [], bypass: false },
    });
  }
  return result;
}
