import { getTempoMap } from '../tempo/projectTempo';
import { PPQN } from '../tempo/tempoMap';
import { id, punch, type Clip, type Session } from './model';
import { fragment } from './regions';
export type Section = { id: string; name: string; bar: number; bars: number };
export function sectionSpan(p: Session, m: Section) {
  const sig = p.productionTempo?.timeSignature ?? { numerator: 4, denominator: 4 };
  const map = getTempoMap({ ...p.productionTempo, bpm: p.bpm });
  const ticks = (PPQN * sig.numerator * 4) / sig.denominator,
    first = (m.bar - 1) * ticks,
    last = first + m.bars * ticks;
  const start = map.ticksToSeconds(first),
    end = map.ticksToSeconds(last);
  return { start, end, length: end - start, first, last, map };
}
export function duplicateSection(p: Session, m: Section, bar: number) {
  const a = sectionSpan(p, m),
    next = { ...m, id: id(), bar },
    b = sectionSpan(p, next);
  const shift = (t: number) => b.map.ticksToSeconds(a.map.secondsToTicks(t) - a.first + b.first);
  if (b.end > 1200 || (b.start < a.end && b.end > a.start))
    throw Error('Choose a separate section within 20 minutes.');
  const copies: Clip[] = [];
  for (const c of p.clips) {
    const from = Math.max(c.start, a.start),
      to = Math.min(c.start + c.length, a.end);
    if (to - from < 0.001) continue;
    if (c.productionTiming && c.productionTiming.mode !== 'none')
      throw Error('Bounce stretched Production clips before copying a section.');
    const part = fragment(c, { start: from - c.start, end: Math.min(c.length, to - c.start) });
    part.start = shift(from);
    copies.push(part);
  }
  const factor = ((p.midiGridBpm ?? p.bpm) * PPQN) / 60000;
  const midiOverlays = p.midiOverlays?.map((o) => {
    const delta = (b.first - a.first) / factor;
    const notes = o.notes.flatMap((n) => {
      const t = ((o.startMs ?? 0) + n[3]) * factor;
      if (t < a.first || t >= a.last) return [];
      const copy = structuredClone(n);
      copy[3] = Math.round(n[3] + delta);
      if (copy[3] < 0) throw Error('Choose a later bar for this MIDI overlay.');
      return [copy];
    });
    return { ...o, notes: [...o.notes, ...notes].sort((a, b) => a[3] - b[3]) };
  });
  return {
    ...p,
    midiOverlays,
    sections: [...(p.sections ?? []), next],
    clips: [...p.clips, ...copies],
    tracks: p.tracks.map((t) => ({
      ...t,
      automation: [
        ...t.automation,
        ...t.automation
          .filter((v) => v.time >= a.start && v.time < a.end)
          .map((v) => ({ ...v, time: shift(v.time) })),
      ].sort((a, b) => a.time - b.time),
    })),
  };
}
export type Loop = { start: number; length: number; passes: number };
export function loopTakes(clips: Clip[], source: Clip, loop: Loop, rate: number) {
  const slices: Clip[] = [];
  for (let i = 0; i < loop.passes; i++) {
    const offset = Math.round(i * loop.length * rate) / rate;
    const end = Math.min(source.length, Math.round((i + 1) * loop.length * rate) / rate);
    if (end - offset < 0.01) break;
    slices.push({
      ...source,
      id: id(),
      name: source.name + ' · Take ' + (i + 1),
      start: source.start,
      offset,
      length: end - offset,
      muted: true,
    });
  }
  if (!slices.length) throw Error('Loop recording too short');
  const chosen =
    slices
      .slice()
      .reverse()
      .find((t) => t.length >= loop.length - 1 / rate) ?? slices[0];
  chosen.muted = false;
  return { clips: [...punch(clips, chosen), ...slices], chosen };
}
