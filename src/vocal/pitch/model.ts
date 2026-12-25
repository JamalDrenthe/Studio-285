export const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const label = (n: number) => names[(Math.round(n) + 120) % 12] + (Math.floor(Math.round(n) / 12) - 1);
export type Key = {
  root: number;
  mode: 'major' | 'minor' | 'chromatic' | 'custom';
  allowed: number[];
  source: string;
  locked: boolean;
  analysis?:{fingerprint:string;confidence:number;sources:number;missing:number;kind:'audio'|'midi'|'both'|'none'};
};
export const defaultKey: Key = {
  root: 0,
  mode: 'chromatic',
  allowed: [0, 2, 4, 5, 7, 9, 11],
  source: 'Manual',
  locked: false,
};
export function degrees(k: Key) {
  return k.mode === 'custom'
    ? k.allowed
    : k.mode === 'major'
      ? [0, 2, 4, 5, 7, 9, 11]
      : k.mode === 'minor'
        ? [0, 2, 3, 5, 7, 8, 10]
        : names.map((_, i) => i);
}
export function nearest(n: number, k: Key, steps = 0) {
  const notes = Array.from({ length: 128 }, (_, i) => i).filter((i) =>
    degrees(k).includes((i - k.root + 120) % 12),
  );
  const best = notes.reduce((a, b) => (Math.abs(n - b) < Math.abs(n - a) ? b : a));
  return notes[Math.max(0, Math.min(notes.length - 1, notes.indexOf(best) + steps))];
}
export const profiles = {
  'Natural Lead': [55, 70, 95, 34, 65, 50, 0],
  'Smooth R&B': [70, 45, 82, 60, 55, 40, 0],
  'Melodic Rap': [85, 20, 65, 22, 25, 20, 0],
  'Hard Tune': [100, 0, 0, 4, 0, 0, 0],
  'Deep Ad-lib': [55, 70, 90, 25, 50, 30, -12],
  'High Ad-lib': [55, 70, 90, 25, 50, 30, 12],
};
export type Preset = keyof typeof profiles;
export function settings(name: Preset = 'Natural Lead') {
  const [amount, speed, variation, transition, humanize, flex, transpose] = profiles[name];
  return {
    name,
    amount,
    speed,
    variation,
    transition,
    humanize,
    flex,
    transpose,
    max: 200,
    min: 80,
    a4: 440,
    tolerance: 5,
    low: 65,
    high: 1000,
  };
}
export type Params = ReturnType<typeof settings>;
export type Segment = {
  a: number;
  b: number;
  center: number;
  level: number;
  target?: number;
  manual?: number;
  locked?: boolean;
  gain?: number;
  drift?: number;
  mod?: number;
  midi?: number;
  delay?: number;
  auto?: boolean;
  retuneSpeed?: number;
  naturalVibrato?: number;
  formant?: number;
};
export type Point = [number, number];
export type TimeAnchor = { source: number; target: number; fixed?: boolean };
export type Pitch = {
  v: 1;
  engine: 'JD1';
  localKey?: boolean;
  rate: number;
  length: number;
  hop: number;
  f0: number[];
  notes: Segment[];
  key: Key;
  params: Params;
  points: Point[];
  smooth: boolean;
  mode: 'pitch' | 'auto' | 'midi' | 'graph';
  bypass: boolean;
  range: [number, number];
  guide?: string;
  noteStates?: Record<number, 0 | 1 | 2>;
  classic?: boolean;
  mix?: number;
  timeAnchors?: TimeAnchor[];
};
export const hzToMidi = (n: number) => 69 + 12 * Math.log2(n / 440);
export const midiToHz = (n: number) => 440 * 2 ** ((n - 69) / 12);
export const tuning = (p: Params) => 12 * Math.log2(p.a4 / 440);
export function target(n: Segment, d: Pitch) {
  const ref = tuning(d.params);
  return n.manual ?? n.midi ?? (n.auto ? nearest(n.center - ref, d.key) + ref : n.center);
}
export const within = (n: Segment, a: number, b: number) => n.b > a && n.a < b;
export function atPoint(p: Point[], t: number, smooth: boolean) {
  if (!p.length || t < p[0][0] || t > p[p.length - 1][0]) return;
  let l = 0,
    h = p.length - 1;
  while (l + 1 < h) {
    let m = (l + h) >> 1;
    if (t < p[m][0]) h = m;
    else l = m;
  }
  const a = p[l],
    b = p[h],
    k = (t - a[0]) / Math.max(1, b[0] - a[0]);
  return a[1] + (b[1] - a[1]) * (smooth ? k * k * (3 - 2 * k) : k);
}
const num = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max;
export function validKey(k: Key) {
  return (
    !!k &&
    Number.isInteger(k.root) &&
    num(k.root, 0, 11) &&
    ['major', 'minor', 'chromatic', 'custom'].includes(k.mode) &&
    typeof k.source === 'string' &&
    k.source.length <= 512 &&
    typeof k.locked === 'boolean' &&
    (k.analysis===undefined||!!k.analysis&&typeof k.analysis.fingerprint==='string'&&k.analysis.fingerprint.length<=64&&
      num(k.analysis.confidence,0,100)&&Number.isSafeInteger(k.analysis.sources)&&num(k.analysis.sources,0,1000)&&
      Number.isSafeInteger(k.analysis.missing)&&num(k.analysis.missing,0,10000)&&['audio','midi','both','none'].includes(k.analysis.kind)) &&
    Array.isArray(k.allowed) &&
    k.allowed.length > 0 &&
    k.allowed.length <= 12 &&
    k.allowed.every((n) => Number.isInteger(n) && num(n, 0, 11))
  );
}
export function validPitch(d: Pitch) {
  if (
    !d ||
    d.v !== 1 ||
    d.engine !== 'JD1' ||
    (d.localKey !== undefined && typeof d.localKey !== 'boolean') ||
    !validKey(d.key) ||
    !num(d.rate, 8000, 192000) ||
    !num(d.length, 1, 600 * d.rate) ||
    !num(d.hop, 1, d.rate) ||
    !Array.isArray(d.f0) ||
    d.f0.length > 61000 ||
    Math.abs(d.f0.length - d.length / d.hop) > 2 ||
    !d.f0.every((v) => num(v, 0, 12700))
  )
    return false;
  const p = d.params;
  return (
    !!p &&
    Object.hasOwn(profiles, p.name) &&
    [p.amount, p.variation, p.flex, p.humanize].every((v) => num(v, 0, 100)) &&
    num(p.speed, 0, 500) &&
    num(p.transition, 0, 500) &&
    num(p.transpose, -24, 24) &&
    num(p.max, 0, 2400) &&
    num(p.min, 0, 1000) &&
    num(p.a4, 400, 480) &&
    num(p.tolerance, 0, 200) &&
    num(p.low, 30, 500) &&
    num(p.high, 200, 2000) &&
    p.low < p.high &&
    ['pitch', 'auto', 'midi', 'graph'].includes(d.mode) &&
    typeof d.smooth === 'boolean' &&
    typeof d.bypass === 'boolean' &&
    Array.isArray(d.range) &&
    num(d.range[0], 0, d.length) &&
    num(d.range[1], d.range[0], d.length) &&
    (d.guide === undefined || (typeof d.guide === 'string' && d.guide.length <= 128)) &&
    Array.isArray(d.notes) &&
    d.notes.length <= 10000 &&
    d.notes.every(
      (n, i) =>
        n &&
        num(n.a, i ? d.notes[i - 1].b : 0, d.length) &&
        num(n.b, n.a + 1, d.length) &&
        num(n.center, 0, 127) &&
        num(n.level, 0, 10) &&
        [n.manual, n.midi].every((x) => x === undefined || num(x, 0, 127)) &&
        [n.auto, n.locked].every((x) => x === undefined || typeof x === 'boolean') &&
        num(n.gain ?? 0, -36, 18) &&
        num(n.mod ?? 0, -100, 100) &&
        num(n.drift ?? 0, -100, 100) &&
        num(n.delay ?? 0, -500, 500),
    ) &&
    Array.isArray(d.points) &&
    d.points.length <= 20000 &&
    d.points.every(
      (p, i) => Array.isArray(p) && num(p[0], i ? d.points[i - 1][0] + 1 : 0, d.length) && num(p[1], 0, 127),
    )
  );
}
