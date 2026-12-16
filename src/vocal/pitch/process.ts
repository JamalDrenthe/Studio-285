import { tuneCurve, tuneMidi } from '@audio/tune';
import { correction } from '@audio/tune-snap';
import { atPoint, degrees, midiToHz, target, tuning, validPitch, type Pitch, type Segment } from './model';
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
const ease = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(t, 0, 1));
export function trajectory(d: Pitch) {
  const { rate, hop, params: p, notes } = d;
  const offset = tuning(p);
  const midi = Float64Array.from(d.f0, (v) => (v ? v / 100 - offset : NaN));
  const auto =
    d.mode === 'auto'
      ? correction(
          Float64Array.from({ length: 2 * midi.length }, (_, i) => midi[i >> 1]),
          { root: d.key.root, scale: degrees(d.key), speed: p.speed, strength: 1, tolerance: p.tolerance },
        )
      : null;
  const move = new Float64Array(midi.length);
  const which = new Int32Array(midi.length).fill(-1);
  for (const [index, n] of notes.entries()) {
    const first = Math.ceil(n.a / hop),
      last = Math.min(midi.length, Math.ceil(n.b / hop));
    let slow = n.center;
    for (let j = first; j < last; j++) {
      const t = j * hop;
      if (!d.f0[j]) continue;
      const actual = d.f0[j] / 100,
        hz = midiToHz(actual);
      const graph = !n.locked && t >= d.range[0] && t < d.range[1] ? atPoint(d.points, t, d.smooth) : undefined;
      const isAuto = n.auto && n.midi === undefined && n.manual === undefined && graph === undefined;
      const ms = ((t - n.a) * 1000) / rate,
        duration = ((n.b - n.a) * 1000) / rate;
      const edge = Math.min(ms, duration - ms);
      const inRange = t >= d.range[0] && t < d.range[1];
      slow += (actual - slow) * 0.16;
      let shift = 0;
      if (n.manual !== undefined || graph !== undefined)
        shift = graph !== undefined ? graph - actual : n.manual! - n.center;
      else if (n.midi !== undefined)
        shift = Math.abs(n.midi - n.center) * 100 >= p.tolerance ? ((n.midi - n.center) * p.amount) / 100 : 0;
      else if (isAuto && inRange && duration >= p.min && hz >= p.low && hz <= p.high) {
        const delta = target(n, d) - n.center;
        const centered = auto ? auto[j * 2] : delta;
        const snap = Math.abs(delta) * 100 < p.tolerance ? 0 : centered;
        const motion = auto && p.speed === 0 ? 0 : (n.center - actual) * (1 - p.variation / 100);
        const keep = 1 - (p.humanize / 100) * clamp((ms - 200) / 350, 0, 1) * 0.65;
        const flex = 1 - (p.flex / 100) * clamp(Math.abs(actual - n.center) * 2, 0, 1);
        const attack = p.speed ? ease(ms / p.speed) : 1;
        shift = clamp((((snap + motion) * p.amount) / 100) * keep * flex * attack, -p.max / 100, p.max / 100);
      }
      shift += ((n.center - slow) * (n.drift ?? 0)) / 100 + ((slow - actual) * (n.mod ?? 0)) / 100;
      if (inRange) shift += p.transpose;
      if (p.transition) shift *= ease(edge / Math.min(duration / 3, p.transition));
      move[j] = clamp(shift, -36, 36);
      which[j] = index;
    }
  }
  return { move, which };
}
export function processPitch(channels: Float32Array[], d: Pitch, rate: number) {
  if (!validPitch(d)) throw Error('Unsupported pitch edit. Reset the clip or restore its backup.');
  if (d.bypass) return channels;
  if (Math.abs(channels[0].length / rate - d.length / d.rate) > 0.002)
    throw Error('Source length changed. Relink the original recording or reset pitch.');
  const { move, which } = trajectory(d),
    p = d.params;
  const scale = rate / d.rate;
  const guides = new Set<Segment>();
  const guide =
    d.mode === 'midi' && !d.points.length && p.transpose === 0
      ? d.notes.flatMap((n) => {
          if (
            n.midi === undefined ||
            n.manual !== undefined ||
            n.locked ||
            !p.amount ||
            Math.abs(n.midi - n.center) < p.tolerance / 100
          )
            return [];
          guides.add(n);
          return [{ time: n.a / d.rate, duration: (n.b - n.a) / d.rate, midi: n.midi }];
        })
      : [];
  const midi = guide.length
    ? channels.map((x) =>
        tuneMidi(x, {
          fs: rate,
          guide,
          strength: p.amount / 100,
          maxShift: 2400,
          tolerance: p.tolerance,
          fade: p.transition / 1000,
        }),
      )
    : null;
  const time = Float64Array.from(move, (_, i) => (i * d.hop) / d.rate);
  const f0 = { t: time, v: Float64Array.from(d.f0, (v) => (v ? midiToHz(v / 100) : 0)) };
  const wet = move.some((v) => Math.abs(v) > 0.00001)
    ? tuneCurve(channels, { fs: rate, f0, semitones: { t: time, v: move } })
    : channels;
  const output = channels.map((c) => c.slice());
  // Only write into the relevant note. PSOLA may borrow periods from a neighbour.
  for (const [index, n] of d.notes.entries()) {
    const first = Math.max(0, Math.floor(n.a / d.hop)),
      last = Math.ceil(n.b / d.hop);
    const shifted = move.subarray(first, last).some((v) => Math.abs(v) > 1e-5);
    if (!shifted && !n.gain && !n.delay) continue;
    const local = n.manual === undefined && n.midi === undefined && !n.mod && !n.drift && !n.gain && !n.delay;
    const a = Math.round(Math.max(n.a, local ? d.range[0] : 0) * scale),
      b = Math.round(Math.min(n.b, local ? d.range[1] : d.length) * scale);
    const gain = 10 ** ((n.gain ?? 0) / 20);
    const data = guides.has(n) && midi ? midi : shifted ? wet : channels;
    for (let c = 0; c < channels.length; c++) {
      const dry = channels[c],
        y = output[c],
        w = data[c];
      for (let i = a; i < Math.min(b, dry.length); i++) {
        const f = Math.round(i / scale / d.hop);
        if (which[f] !== index) continue;
        const mix = ease(Math.min(i - a, b - 1 - i) / (0.005 * rate));
        const u = i - Math.round(((n.delay ?? 0) * rate) / 1000);
        const sample = u < a || u >= b ? 0 : w[u] * gain;
        if (!Number.isFinite(sample)) throw Error('Invalid pitch output. Reduce the interval or bypass.');
        y[i] = dry[i] + mix * (sample - dry[i]);
      }
    }
  }
  return output;
}
