import { getTempoMap, metronomeBeatTicks } from '../tempo/projectTempo';
import { DEFAULT_TIME_SIGNATURE, PPQN } from '../tempo/tempoMap';
import { clamp, type CycleRange, type Session } from './model';

export function cycleGrid(p: Session) {
  const score = getTempoMap({ ...p.productionTempo, bpm: p.bpm });
  const signature = p.productionTempo?.timeSignature ?? DEFAULT_TIME_SIGNATURE;
  const beat = metronomeBeatTicks(signature),
    bar = beat * signature.numerator;
  const ticks = (s: number) => score.secondsToTicks(Math.max(0, s));
  const seconds = (n: number) => score.ticksToSeconds(Math.max(0, n));
  const snap = (s: number, unit: CycleRange['snap']) => {
    const step = { Bar: bar, 'Half bar': bar / 2, Beat: beat, '1/8': PPQN / 2, '1/16': PPQN / 4, Free: 0 }[
      unit
    ];
    return step ? seconds(Math.round(ticks(s) / step) * step) : Math.round(s * 1000) / 1000;
  };
  function bars(at: number, count: number) {
    const first = Math.floor((ticks(at) + 1e-5) / bar) * bar;
    return { start: seconds(first), end: seconds(first + count * bar), enabled: true, musical: true };
  }
  return { score, beat, bar, ticks, seconds, snap, bars };
}
export function cycleDefaults(p: Session, cursor: number, count: boolean): CycleRange {
  return {
    ...cycleGrid(p).bars(cursor, 4),
    enabled: false,
    passes: 0,
    snap: 'Bar',
    countIn: count ? 1 : 0,
    preRoll: false,
  };
}
export function validCycle(r: CycleRange) {
  return (
    !!r &&
    Number.isFinite(r.start) &&
    r.start >= 0 &&
    Number.isFinite(r.end) &&
    r.end <= 1200 &&
    r.end - r.start >= 0.01 &&
    r.end - r.start <= 590.000001 &&
    ['Bar', 'Half bar', 'Beat', '1/8', '1/16', 'Free'].includes(r.snap) &&
    Number.isSafeInteger(r.passes) &&
    r.passes >= 0 &&
    [0, 1, 2].includes(r.countIn) &&
    typeof r.enabled === 'boolean' &&
    typeof r.preRoll === 'boolean'
  );
}
export const cycleFrames = (r: { start: number; end: number }, rate: number) =>
  Math.round((r.end - r.start) * rate);
export function cycleLead(p: Session, r: CycleRange) {
  const { ticks, beat, bar, seconds, score } = cycleGrid(p);
  const t = ticks(r.start),
    first = t - r.countIn * bar;
  const position = (tick: number) => (tick < 0 ? (tick * 60) / (score.bpmAtTick(0) * PPQN) : seconds(tick));
  const beginning = position(first);
  const clicks: number[] = [];
  for (let tick = first; tick < t - 1e-5; tick += beat) clicks.push(position(tick) - beginning);
  return { duration: r.start - beginning, clicks };
}
// Count and metronome are mixed into a separate cue buffer, never the microphone.
export function addClick(b: AudioBuffer, s: number, accent: boolean) {
  const at = Math.round(s * b.sampleRate);
  for (let c = 0; c < b.numberOfChannels; c++) {
    const x = b.getChannelData(c);
    for (let i = 0; i < 0.04 * b.sampleRate && at + i < x.length; i++) {
      const t = i / b.sampleRate;
      x[at + i] +=
        Math.sin(2 * Math.PI * (accent ? 1550 : 1040) * t) * Math.exp(-190 * t) * (accent ? 0.15 : 0.09);
    }
  }
}
export function cycleWindow(src: AudioBuffer | undefined, from: number, frames: number, rate: number) {
  const b = new AudioBuffer({ length: frames, numberOfChannels: 2, sampleRate: rate });
  if (src) {
    const start = Math.round(from * rate);
    for (let i = 0; i < 2; i++) {
      const channel = src.getChannelData(Math.min(i, src.numberOfChannels - 1));
      if (start + frames > 0 && start < channel.length)
        b.getChannelData(i).set(
          channel.subarray(Math.max(0, start), start + frames),
          clamp(-start, 0, frames),
        );
    }
  }
  return b;
}
