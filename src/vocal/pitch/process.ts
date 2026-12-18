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
      const objSpeed = n.retuneSpeed ?? p.speed;
      const objVar = n.naturalVibrato !== undefined ? clamp(50 + (n.naturalVibrato / 12) * 50, 0, 100) : p.variation;
      const effFlex = d.classic ? 0 : p.flex;
      slow += (actual - slow) * 0.16;
      let shift = 0;
      if (n.manual !== undefined || graph !== undefined)
        shift = graph !== undefined ? graph - actual : n.manual! - n.center;
      else if (n.midi !== undefined)
        shift = Math.abs(n.midi - n.center) * 100 >= p.tolerance ? ((n.midi - n.center) * p.amount) / 100 : 0;
      else if (isAuto && inRange && duration >= p.min && hz >= p.low && hz <= p.high) {
        const nearestChrom = Math.round(n.center - offset);
        const noteState = d.noteStates?.[nearestChrom] ?? 0;
        if (noteState === 1) {
          // Bypassed note: leave pitch untouched
          shift = 0;
        } else {
          let goal = target(n, d);
          if (d.noteStates && Object.keys(d.noteStates).length > 0) {
            // Respect Remove (2) and Bypass (1) states when picking nearest allowed target
            const degs = degrees(d.key);
            let best = -1;
            let bestDist = Infinity;
            for (let cand = Math.max(0, Math.floor(n.center - offset) - 12); cand <= Math.min(127, Math.ceil(n.center - offset) + 12); cand++) {
              if ((d.noteStates[cand] ?? 0) !== 0) continue;
              if (!degs.includes(((cand - d.key.root) % 12 + 12) % 12)) continue;
              const dist = Math.abs(n.center - offset - cand);
              if (dist < bestDist) {
                bestDist = dist;
                best = cand;
              }
            }
            goal = best >= 0 ? best + offset : n.center;
          }
          const delta = goal - n.center;
          const centered = auto && !d.noteStates ? auto[j * 2] : delta;
          const snap = Math.abs(delta) * 100 < p.tolerance ? 0 : centered;
          const motion = (auto && objSpeed === 0) || d.classic ? 0 : (n.center - actual) * (1 - objVar / 100);
          const keep = 1 - (p.humanize / 100) * clamp((ms - 200) / 350, 0, 1) * 0.65;
          const flex = 1 - (effFlex / 100) * clamp(Math.abs(actual - n.center) * 2, 0, 1);
          const attack = objSpeed ? ease(ms / objSpeed) : 1;
          shift = clamp((((snap + motion) * p.amount) / 100) * keep * flex * attack, -p.max / 100, p.max / 100);
        }
      }
      shift += ((n.center - slow) * (n.drift ?? 0)) / 100 + ((slow - actual) * (n.mod ?? 0)) / 100;
      if (inRange && !d.classic) shift += p.transpose;
      if (p.transition) shift *= ease(edge / Math.min(duration / 3, p.transition));
      move[j] = clamp(shift, -36, 36);
      which[j] = index;
    }
  }
  return { move, which };
}

// Piecewise pitch-preserving overlap-add time warp between fixed outer anchors.
// Audio outside the outer anchors stays at its exact original sample position.
function applyTimeAnchors(channels: Float32Array[], anchors: { source: number; target: number }[], rate: number) {
  if (!anchors || anchors.length < 2) return channels;
  const sorted = [...anchors].sort((a, b) => a.source - b.source);
  // Ensure strictly monotonic non-crossing anchors
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].source <= sorted[i - 1].source || sorted[i].target <= sorted[i - 1].target) return channels;
  }
  const hasShift = sorted.some((a) => Math.abs(a.source - a.target) > 1);
  if (!hasShift) return channels;

  const out = channels.map((c) => c.slice());
  const fadeLen = Math.round(rate * 0.008);
  const grain = Math.round(rate * 0.025);
  const half = grain >> 1;

  for (let seg = 0; seg < sorted.length - 1; seg++) {
    const sA = Math.max(0, Math.round(sorted[seg].source));
    const sB = Math.min(channels[0].length, Math.round(sorted[seg + 1].source));
    const tA = Math.max(0, Math.round(sorted[seg].target));
    const tB = Math.min(channels[0].length, Math.round(sorted[seg + 1].target));
    const srcLen = sB - sA;
    const dstLen = tB - tA;
    if (srcLen < 8 || dstLen < 8) continue;
    if (sA === tA && sB === tB) continue;

    for (let c = 0; c < channels.length; c++) {
      const src = channels[c];
      const dst = out[c];
      const acc = new Float32Array(dstLen);
      const norm = new Float32Array(dstLen);
      for (let outPos = 0; outPos < dstLen; outPos += half) {
        const frac = outPos / dstLen;
        const srcPos = sA + Math.round(frac * srcLen);
        for (let k = 0; k < grain; k++) {
          const oi = outPos + k - half;
          const si = srcPos + k - half;
          if (oi < 0 || oi >= dstLen || si < 0 || si >= src.length) continue;
          const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / grain);
          acc[oi] += src[si] * w;
          norm[oi] += w;
        }
      }
      for (let i = 0; i < dstLen; i++) {
        const warped = norm[i] > 1e-6 ? acc[i] / norm[i] : src[Math.min(src.length - 1, sA + Math.round((i / dstLen) * srcLen))];
        const edgeFade = ease(Math.min(i, dstLen - 1 - i) / Math.max(1, fadeLen));
        dst[tA + i] = dst[tA + i] * (1 - edgeFade) + warped * edgeFade;
      }
    }
  }
  return out;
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
  const wetMix = clamp((d.mix ?? 100) / 100, 0, 1);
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
        const mix = ease(Math.min(i - a, b - 1 - i) / (0.005 * rate)) * wetMix;
        const u = i - Math.round(((n.delay ?? 0) * rate) / 1000);
        const sample = u < a || u >= b ? 0 : w[u] * gain;
        if (!Number.isFinite(sample)) throw Error('Invalid pitch output. Reduce the interval or bypass.');
        y[i] = dry[i] + mix * (sample - dry[i]);
      }
    }
  }
  if (!d.classic && d.timeAnchors && d.timeAnchors.length >= 2) {
    return applyTimeAnchors(
      output,
      d.timeAnchors.map((a) => ({ source: a.source * scale, target: a.target * scale })),
      rate,
    );
  }
  return output;
}
