import { integrated } from '../suite/loudness';
import { limiterLine } from '@audio/dynamics-limiter';

// Only the fixed 16 bit stereo format produced by encodeStereoWav.
export function measureProgram(bytes: ArrayBuffer) {
  const view = new DataView(bytes);
  const rate = view.getUint32(24, true),
    frames = view.getUint32(40, true) / 4;
  if (
    view.getUint32(0) !== 0x52494646 ||
    view.getUint32(36) !== 0x64617461 ||
    view.getUint16(20, true) !== 1 ||
    view.getUint16(22, true) !== 2 ||
    view.getUint16(34, true) !== 16 ||
    !Number.isInteger(frames) ||
    frames <= 0 ||
    frames * 4 + 44 !== bytes.byteLength ||
    rate < 8000 ||
    rate > 192000
  )
    throw Error('Invalid Studio WAV');
  const left = new Float32Array(frames),
    right = new Float32Array(frames);
  let peak = 0,
    truePeak = 0;
  for (let i = 0; i < frames; i++) {
    const l = (left[i] = view.getInt16(44 + 4 * i, true) / 32768),
      r = (right[i] = view.getInt16(46 + 4 * i, true) / 32768);
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
  }
  if (peak) {
    const levels = new Float64Array(4096),
      scratch = new Float32Array(4096);
    for (const channel of [left, right]) {
      // The limiter skips reconstruction when its ceiling cannot be exceeded. Use the measured sample peak as the bound.
      const meter = limiterLine({ sampleRate: rate, truePeak: true }, Float64Array.of(peak * 0.99, 0.99));
      for (let pos = 0; pos < frames; pos += 4096) {
        const block = channel.subarray(pos, pos + 4096);
        meter.level(block, levels);
        for (let i = 0; i < block.length; i++) truePeak = Math.max(truePeak, levels[i]);
        meter.apply(block, levels, scratch);
        if (pos + 4096 >= frames) {
          const tail = new Float32Array(64);
          meter.level(tail, levels);
          for (let j = 0; j < 64; j++) truePeak = Math.max(truePeak, levels[j]);
          break;
        }
      }
    }
  }
  const db = (x: number) => (x ? 20 * Math.log10(x) : null);
  return {
    frames,
    rate,
    peak: db(peak),
    truePeak: db(Math.max(peak, truePeak)),
    lufs: integrated(left, right, rate, frames),
  };
}
