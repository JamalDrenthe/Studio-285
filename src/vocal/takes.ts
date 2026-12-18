import {
  clamp,
  id,
  measure,
  punch,
  type Clip,
  type Comp,
  type CompSegment,
  type CycleRange,
  type FavoriteMarker,
  type Session,
  type Take,
  type TakeFolder,
  type Track,
} from './model';
import { cycleFrames } from './cycle';
import { sectionSpan } from './sections';
import { pitchSource } from './pitch/client';

export const activeComp = (f: TakeFolder) => f.comps.find((c) => c.id === f.activeComp)!;
export const frames = (f: TakeFolder) => cycleFrames(f, f.rate);
export const fullTake = (t: Take): CompSegment[] => [{ start: 0, end: t.recording.frames, takeId: t.id }];
export const compLength = (f: TakeFolder) => activeComp(f).segments.at(-1)!.end;
export const setComp = (f: TakeFolder, comp: Comp) => ({
  ...f,
  comps: f.comps.map((c) => (c.id === comp.id ? comp : c)),
});
export const setSegments = (f: TakeFolder, segments: CompSegment[]) =>
  setComp(f, { ...activeComp(f), segments });
export const replaceFolder = (p: Session, f: TakeFolder): Session => ({
  ...p,
  takeFolders: (p.takeFolders ?? []).map((x) => (x.id === f.id ? f : x)),
});
export const findFolder = (p: Session, r: CycleRange, track: string) =>
  p.takeFolders?.find(
    (f) =>
      f.track === track && Math.abs(f.start - r.start) < 1 / f.rate && Math.abs(f.end - r.end) < 1 / f.rate,
  );
export const isFolder = (f: TakeFolder) =>
  f.takes.length > 1 ||
  f.comps.length > 1 ||
  f.takes[0].partial ||
  f.takes[0].favorite ||
  !!f.outputs?.length ||
  f.expanded;
export const switchComp = (f: TakeFolder, target: string) =>
  target === f.activeComp ? f : { ...f, activeComp: target, previousComp: f.activeComp };

export function captureTake(
  p: Session,
  target: Track,
  r: CycleRange,
  b: AudioBuffer,
  options: {
    runId: string;
    folderId: string;
    preserve: boolean;
    markers: FavoriteMarker[];
    partial: boolean;
    shiftMs: number;
    recordedAt: number;
  },
) {
  const old = p.takeFolders?.find((f) => f.id === options.folderId);
  const number = old?.nextTake ?? 1;
  const take: Take = {
    id: id(),
    asset: id(),
    track: target.id,
    name: 'Take ' + String(number).padStart(2, '0'),
    start: r.start,
    offset: 0,
    length: b.duration,
    trim: 0,
    fadeIn: 0,
    fadeOut: 0,
    muted: false,
    number,
    partial: options.partial,
    favorite: !!options.markers.length,
    markers: options.markers,
    recording: {
      rate: b.sampleRate,
      frames: b.length,
      recordedAt: options.recordedAt,
      shiftMs: options.shiftMs,
      runId: options.runId,
    },
    tuneXSnapshot: target.tuneX ? structuredClone(target.tuneX) : undefined,
  };
  const comp = { id: id(), name: 'Comp A', segments: fullTake(take) };
  const section = p.sections?.find((m) => Math.abs(sectionSpan(p, m).start - r.start) < 0.001);
  const prior = p.clips.find((c) => c.id === old?.clipId);
  let folder: TakeFolder = old ?? {
    id: options.folderId,
    clipId: id(),
    track: target.id,
    name: section?.name ?? target.name,
    start: r.start,
    end: r.end,
    rate: b.sampleRate,
    takes: [],
    nextTake: 1,
    comps: [comp],
    activeComp: comp.id,
    expanded: false,
    fade: { ms: 4, curve: 'Equal power', zero: false, shape: 1 },
  };
  // A complete pass can supersede an initial partial, but Record More keeps an existing performance.
  const choose = !old || (!take.partial && (!options.preserve || !old.takes.some((t) => !t.partial)));
  if (choose) folder = setSegments(folder, fullTake(take));
  folder = { ...folder, takes: [...folder.takes, take], nextTake: number + 1 };
  const row: Clip =
    choose || !prior
      ? {
          id: folder.clipId,
          asset: take.asset,
          track: target.id,
          name: folder.name + ' · ' + take.name + (take.partial ? ' · PARTIAL' : ''),
          start: r.start,
          offset: 0,
          length: take.length,
          trim: target.auto ? measure(b.getChannelData(0)).trim : 0,
          fadeIn: 0.003,
          fadeOut: 0.006,
          muted: false,
        }
      : prior;
  const clips = prior ? p.clips.map((c) => (c === prior ? row : c)) : [...punch(p.clips, row), row];
  const next: Session = {
    ...p,
    clips,
    takeFolders: old
      ? p.takeFolders!.map((f) => (f === old ? folder : f))
      : [...(p.takeFolders ?? []), folder],
  };
  return { take, folder, next };
}

// Timeline coordinates and source coordinates always advance together. Partition
// only the intersected intervals, then coalesce adjacent pieces of the same take.
export function swipe(f: TakeFolder, t: Take, a: number, b: number) {
  const limit = Math.min(compLength(f), t.recording.frames);
  const start = clamp(Math.round(Math.min(a, b)), 0, limit),
    end = clamp(Math.round(Math.max(a, b)), 0, limit);
  if (end <= start) return f;
  const result: CompSegment[] = [];
  function append(s: CompSegment) {
    const last = result.at(-1);
    if (last?.takeId === s.takeId) last.end = s.end;
    else result.push({ ...s });
  }
  for (const s of activeComp(f).segments) {
    if (s.end <= start || s.start >= end) {
      append(s);
      continue;
    }
    if (s.start < start) append({ ...s, end: start });
    append({
      takeId: t.id,
      start: Math.max(s.start, start),
      end: Math.min(s.end, end),
      transition: s.start === start ? s.transition : undefined,
    });
    if (s.end > end) append({ ...s, start: end, transition: undefined });
  }
  return setSegments(f, result);
}
export function moveCut(f: TakeFolder, index: number, frame: number) {
  const parts = activeComp(f).segments.slice();
  const left = parts[index - 1],
    right = parts[index];
  const bound = f.takes.find((t) => t.id === left.takeId)!.recording.frames;
  const edge = clamp(Math.round(frame), left.start + 1, Math.min(right.end - 1, bound));
  parts[index - 1] = { ...left, end: edge };
  parts[index] = { ...right, start: edge };
  return setSegments(f, parts);
}
export function removeTake(f: TakeFolder, t: Take) {
  const takes = f.takes.filter((x) => x !== t);
  const substitute = takes.slice().sort((x, y) => y.recording.frames - x.recording.frames)[0];
  if (!substitute) throw Error('Remove the folder clip to delete the last take.');
  const comps = f.comps.map((c) => {
    if (!c.segments.some((s) => s.takeId === t.id)) return c;
    if (c.segments.some((s) => s.takeId === t.id && s.end > substitute.recording.frames))
      throw Error('Keep one complete take to cover this comp.');
    let next = { ...f, activeComp: c.id };
    for (const s of c.segments) if (s.takeId === t.id) next = swipe(next, substitute, s.start, s.end);
    return activeComp(next);
  });
  return { ...f, takes, comps };
}

// This light recipe is also the persistent source for the Production audio clip.
// Versions and edits never own copies of the PCM.
export function recipe(f: TakeFolder) {
  const segments = activeComp(f).segments;
  const used = new Set(segments.map((s) => s.takeId));
  return {
    segments,
    rate: f.rate,
    fade: f.fade,
    takes: f.takes
      .filter((t) => used.has(t.id))
      .map((t) => ({
        id: t.id,
        asset: t.asset,
        offset: t.offset,
        pitch: t.pitch,
        length: t.recording.frames,
      })),
  };
}
export type Recipe = ReturnType<typeof recipe>;
export async function renderComp(
  doc: Recipe,
  read: (key: string) => Promise<AudioBuffer | null>,
  dry = false,
) {
  const sources = new Map<string, Float32Array>();
  for (const t of doc.takes) {
    const raw = await read(t.asset);
    if (!raw || raw.sampleRate !== doc.rate || raw.length < Math.round(t.offset * doc.rate) + t.length)
      throw Error('Missing take audio. Restore the original recording.');
    const b = dry ? raw : await pitchSource(raw, t.pitch);
    const from = Math.round(t.offset * doc.rate);
    sources.set(t.id, b.getChannelData(0).subarray(from, from + t.length));
  }
  const { segments, rate } = doc;
  const output = new AudioBuffer({ length: segments.at(-1)!.end, numberOfChannels: 1, sampleRate: rate });
  const out = output.getChannelData(0);
  for (const s of segments) out.set(sources.get(s.takeId)!.subarray(s.start, s.end), s.start);
  for (let i = 1; i < segments.length; i++) {
    const prev = segments[i - 1],
      next = segments[i],
      fade = next.transition ?? doc.fade;
    const a = sources.get(prev.takeId)!,
      b = sources.get(next.takeId)!;
    const edge = next.start;
    const lo = Math.ceil((prev.start + edge) / 2),
      hi = Math.min(a.length, b.length, Math.floor((edge + next.end) / 2));
    const width = Math.min(Math.round((rate * fade.ms) / 1000), hi - lo);
    if (width < 1) continue;
    let center = edge;
    if (fade.zero) {
      let best = Infinity;
      const radius = Math.min(Math.round(0.002 * rate), Math.floor(width / 2));
      for (let j = Math.max(lo, edge - radius); j < Math.min(hi, edge + radius); j++) {
        const cost = Math.abs(a[j]) + Math.abs(b[j]) + Math.abs(j - edge) / rate;
        if (cost < best) {
          best = cost;
          center = j;
        }
      }
    }
    const first = clamp(center - Math.floor(width / 2), lo, hi - width);
    for (let j = 0; j < width; j++) {
      const x = (j + 1) / (width + 1),
        k = first + j;
      const w = fade.curve === 'Custom' ? x ** fade.shape / (x ** fade.shape + (1 - x) ** fade.shape) : x;
      out[k] =
        fade.curve === 'Equal power'
          ? a[k] * Math.cos((w * Math.PI) / 2) + b[k] * Math.sin((w * Math.PI) / 2)
          : a[k] * (1 - w) + b[k] * w;
    }
  }
  return output;
}
