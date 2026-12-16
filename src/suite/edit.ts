import {
  blank,
  device,
  isDevice,
  patterns,
  validSuite,
  type Device,
  type DeviceId,
  type Pattern,
  type Point,
} from './spec';
import {
  liveParams,
  validTrackPlugins,
  type Clip,
  type Session,
  type Track,
  type TrackPluginSlot,
} from '../vocal/model';
import type { Region } from '../vocal/regions';
import { getTempoMap, metronomeBeatTicks } from '../tempo/projectTempo';
export type Target = 'insert' | 'master' | 'returns';
export type Request = {
  id: DeviceId;
  existing?: Device;
  target?: Target;
  span?: Region;
  chain?: string;
  dropBar?: number;
  auto?: boolean;
};
export const chains = ['Bedroom Vocal', 'R&B Hook', 'Drill Drop', 'Clean Master'];
export function position(p: Session, c?: Clip, span?: Region) {
  const map = getTempoMap({ ...p.productionTempo, bpm: p.bpm }),
    sig = p.productionTempo?.timeSignature ?? { numerator: 4, denominator: 4 };
  const beat = metronomeBeatTicks(sig),
    bar = beat * sig.numerator;
  const start = c ? map.secondsToTicks(c.start + (span?.start ?? 0)) : 0;
  const end = c ? map.secondsToTicks(c.start + (span?.end ?? c.length)) : bar;
  const drop = Math.max(bar, Math.round(end / bar) * bar);
  return { map, beat, bar, start, end, drop };
}
export function draft(p: Session, t: Track, req: Request, c?: Clip) {
  const { id, existing, span, chain } = req,
    { start, end, beat, drop } = position(p, c, span);
  const s = p.suite ?? blank();
  const target = req.target ?? (id === 'jd-guard' ? 'master' : 'insert');
  const d =
    existing ??
    (target === 'master' && id === 'jd-guard' ? s.master.find((v) => v.id === id) : null) ??
    device(id);
  const extra: Device[] = [];
  if (!existing && span && c) {
    if (id === 'jd-echo') Object.assign(d, { ...device('jd-echo', 'Last Word'), range: [start, end] });
    if (id === 'jd-grid') Object.assign(d, { ...device('jd-grid', 'Tape Stop'), range: [drop - beat, drop] });
    // For Bedroom Vocal this selection is a word to echo, not a room noise sample.
    if (id === 'jd-clean' && !chain) d.params.mode = 1;
  }
  if (req.auto && id === 'jd-guard')
    return { d: { ...device('jd-guard'), uid: d.uid }, extra, target, send: 25, translate: false };
  if (req.dropBar && id === 'jd-grid') {
    const tick = (req.dropBar - 1) * position(p, c, span).bar;
    Object.assign(d, { ...device('jd-grid', 'Tape Stop'), range: [tick - beat, tick] });
  }
  if (chain === 'Bedroom Vocal') {
    extra.push(device('jd-space', 'Close Vocal'), { ...device('jd-echo', 'Last Word'), range: [start, end] });
  }
  if (chain === 'R&B Hook') {
    Object.assign(d, device('jd-space', 'R&B Plate'));
    extra.push(device('jd-echo', 'Vocal Bounce'));
  }
  if (chain === 'Drill Drop') {
    Object.assign(d, { ...device('jd-grid', 'Stutter 1/16'), range: [Math.max(0, drop - beat * 2), drop - beat] });
    extra.push({ ...device('jd-grid', 'Tape Stop'), range: [drop - beat, drop] });
  }
  return { d, extra, target, send: t.aux?.[d.uid] ?? 25, translate: false };
}
export type Draft = ReturnType<typeof draft>;
export function changes(p: Session, t: Track, state: Draft, chain?: string, remove = false): Session {
  const { d, target, extra, send, translate } = state;
  const s = p.suite ?? blank();
  const swap = (list: Device[]) =>
    list.some((x) => x.uid === d.uid)
      ? remove
        ? list.filter((x) => x.uid !== d.uid)
        : list.map((x) => (x.uid === d.uid ? d : x))
      : [...list, d, ...extra];
  if (target !== 'insert') {
    const suite = { ...s, [target]: swap(s[target]) };
    if (!validSuite(suite))
      throw Error('Use up to two shared returns and one final PeakGuard. Check the settings.');
    return {
      ...p,
      suite,
      tracks:
        target === 'returns'
          ? p.tracks.map((row) => {
              const aux = { ...row.aux };
              if (remove) delete aux[d.uid];
              else if (row === t) aux[d.uid] = send;
              return { ...row, aux };
            })
          : p.tracks,
    };
  }
  const old = t.plugins ?? [];
  let classic: TrackPluginSlot[] = old.filter((x) => !isDevice(x));
  if (translate)
    classic = [...classic.filter((x) => x.id !== 'room-and-delay'), { id: 'room-and-delay', enabled: false }];
  if (chain === 'Bedroom Vocal' || chain === 'R&B Hook')
    classic = [...classic.filter((x) => x.id !== 'room-and-delay'), { id: 'room-and-delay', enabled: false }];
  if (chain === 'Bedroom Vocal')
    classic = [...classic.filter((x) => x.id !== 'vocal-de-esser'), { id: 'vocal-de-esser', enabled: true }];
  const plugins = [...classic, ...swap(old.filter(isDevice))];
  if (!validTrackPlugins(plugins)) throw Error('Check the range and device settings. Maximum 16 slots.');
  const mix =
    chain === 'Bedroom Vocal'
      ? { ...t.mix, live: { ...t.mix.live, deEss: t.mix.live.deEss || liveParams.deEss[1] } }
      : t.mix;
  return { ...p, tracks: p.tracks.map((row) => (row === t ? { ...row, plugins, mix } : row)) };
}
export function range(a: number, b: number): Point | undefined {
  return b > a && a >= 0 ? [a, b] : undefined;
}
export const custom = (): Pattern[] =>
  patterns.map((name, i) => ({
    name,
    color: ['#65e4c4', '#a699ff', '#ffa569'][i % 3],
    time: { points: [], shape: 'linear' },
    volume: { points: [], shape: 'linear' },
  }));
export function rackAction(t: Track, d: Device, which: string) {
  const rows = t.plugins ?? [],
    classic = rows.filter((s) => !isDevice(s)),
    rack = rows.filter(isDevice),
    i = rack.findIndex((s) => s.uid === d.uid);
  if (i < 0) return rows;
  if (which === 'remove') rack.splice(i, 1);
  if (which === 'bypass') rack[i] = { ...d, enabled: !d.enabled };
  if (which === 'copy' && rows.length < 16)
    rack.splice(i + 1, 0, { ...structuredClone(d), uid: crypto.randomUUID() });
  if (which === 'up' && i > 0) rack.splice(i - 1, 0, ...rack.splice(i, 1));
  if (which === 'down' && i + 1 < rack.length) rack.splice(i + 1, 0, ...rack.splice(i, 1));
  return [...classic, ...rack];
}
