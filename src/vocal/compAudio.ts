import { audioSlice, buffer, channelData, VocalAudio, type Library } from './audio';
import { id, track, type Clip, type Session, type Take, type TakeFolder } from './model';
import { clipSource } from './pitch/client';
import { readVocalAudio, storeAudio, storeRecipe } from './storage';
import { activeComp, recipe, renderComp, replaceFolder, removeTake } from './takes';

export async function source(lib: Library, key: string) {
  const b = lib.get(key) ?? (await readVocalAudio(key));
  if (!b) throw Error('Take audio is missing. Restore your backup.');
  return b;
}
export function activate(p: Session, f: TakeFolder) {
  const result = replaceFolder(p, f);
  return {
    ...result,
    clips: p.clips.map((c) =>
      c.id === f.clipId ? { ...c, muted: false } : f.outputs?.includes(c.id) ? { ...c, muted: true } : c,
    ),
  };
}
// The one timeline clip is a projection. Old recipes stay immutable for undo, Save As and linked projects.
export async function projectComp(p: Session, f: TakeFolder, lib: Library, persist = true) {
  const doc = recipe(f),
    single = doc.takes[0];
  const direct =
    doc.segments.length === 1 && !single.pitch && !single.offset && doc.segments[0].end === single.length;
  const key = direct ? single.asset : id();
  const b = direct ? await source(lib, key) : await renderComp(doc, (k) => source(lib, k));
  if (!direct && persist) await storeRecipe(key, doc);
  lib.set(key, b);
  const result = activate(p, f);
  return {
    ...result,
    clips: result.clips.map((c) =>
      c.id === f.clipId
        ? {
            ...c,
            asset: key,
            offset: 0,
            length: b.duration / (c.vocalFx?.tempo ?? 1),
            name: f.name + ' · ' + activeComp(f).name,
            productionTiming: undefined,
          }
        : c,
    ),
  };
}
export type PrintMode =
  'Flatten' | 'Flatten and Merge' | 'Dry Vocal' | 'Vocal with Clip Processing' | 'Vocal with Effects';
export async function printComp(p: Session, f: TakeFolder, lib: Library, mode: PrintMode) {
  const clip = p.clips.find((c) => c.id === f.clipId)!;
  const original = p.tracks.find((t) => t.id === f.track)!;
  const bounce = !mode.startsWith('Flatten');
  if (bounce && p.tracks.length >= 48) throw Error('The project already has 48 tracks.');
  const name = f.name + ' · ' + activeComp(f).name;
  const target = bounce ? track(name, p.tracks.length, 'Flat') : original;
  if (bounce) {
    target.mix.bypass = true;
    target.bus = 'Master';
    target.volume = 0;
  }
  let b: AudioBuffer;
  if (mode === 'Dry Vocal') b = await renderComp(recipe(f), (k) => source(lib, k), true);
  else if (mode === 'Vocal with Effects') {
    // Bounce the channel, its automation, bus and sends once. Keep the master live.
    const offline = new VocalAudio();
    offline.assets = lib;
    const mix = await offline.renderMix(
      {
        ...p,
        tracks: [{ ...original, solo: false, mute: false }],
        midiOverlays: [],
        clips: [{ ...clip, muted: false }],
        suite: p.suite && { ...p.suite, master: [] },
      },
      undefined,
      true,
    );
    b = buffer(
      channelData(mix).map((x) => x.slice(Math.round(f.start * mix.sampleRate))),
      mix.sampleRate,
    );
  } else {
    const prepared = await clipSource(await source(lib, clip.asset), clip);
    b = buffer(audioSlice(prepared, clip), prepared.sampleRate);
  }
  if (b.duration > 600 || b.duration + f.start > 1200)
    throw Error('Bounce exceeds the project length limit.');
  const asset = id();
  await storeAudio(asset, b);
  lib.set(asset, b);
  const points =
    mode === 'Flatten'
      ? activeComp(f).segments.map((s) =>
          Math.round((s.start * b.sampleRate) / f.rate / (clip.vocalFx?.tempo ?? 1)),
        )
      : [0];
  const rows: Clip[] = points
    .map((a, i) => ({
      id: id(),
      name: name + (points.length > 1 ? ' · ' + (i + 1) : ''),
      asset,
      track: target.id,
      start: f.start + a / b.sampleRate,
      offset: a / b.sampleRate,
      length: ((points[i + 1] ?? b.length) - a) / b.sampleRate,
      trim: 0,
      fadeIn: 0,
      fadeOut: 0,
      muted: false,
    }))
    .filter((c) => c.length > 0);
  const base = activate(p, f);
  return replaceFolder(
    {
      ...base,
      tracks: bounce ? [...p.tracks, target] : p.tracks,
      clips: [...base.clips.map((c) => (c.id === clip.id ? { ...c, muted: true } : c)), ...rows],
    },
    { ...f, expanded: true, outputs: [...(f.outputs ?? []), ...rows.map((c) => c.id)] },
  );
}
export async function sendTake(p: Session, f: TakeFolder, t: Take, lib: Library, action: string) {
  if (p.tracks.length >= 48) throw Error('The project already has 48 tracks.');
  const move = action === 'Move to Harmony';
  const label = move ? 'Harmony' : action === 'Copy to Double' ? 'Double' : t.name;
  const target = track(label, p.tracks.length, 'Flat');
  const { markers, number, recording, partial, favorite, ...clip } = t;
  const next = {
    ...p,
    tracks: [...p.tracks, target],
    clips: [...p.clips, { ...clip, id: id(), track: target.id, start: f.start, name: label }],
  };
  lib.set(t.asset, await source(lib, t.asset));
  return move ? projectComp(next, removeTake(f, t), lib) : next;
}
