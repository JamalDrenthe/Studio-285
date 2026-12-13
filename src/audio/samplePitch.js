import yin from './vendor/pitch-yin.js';

const FRAME = 4096;
const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

// Use evenly spaced frames and require agreement rather than reporting any transient as a note.
export function estimateSamplePitch(samples, fs) {
  if (samples.length < FRAME || !Number.isFinite(fs) || fs <= 0) return null;
  const found = [];
  const count = Math.min(7, 1 + Math.floor((samples.length - FRAME) / 2048));
  for (let i = 0; i < count; i++) {
    const start = count === 1 ? 0 : Math.round(i * (samples.length - FRAME) / (count - 1));
    const frame = samples.subarray(start, start + FRAME);
    let sum = 0;
    for (const x of frame) sum += x * x;
    if (sum / FRAME < 0.000001) continue;
    const result = yin(frame, {fs, minFreq: 45, maxFreq: 1800, threshold: 0.12});
    if (result && result.clarity >= 0.9) found.push(result.freq);
  }
  if (found.length < Math.min(3, count)) return null;
  found.sort((a, b) => a - b);
  const mid = found[Math.floor(found.length / 2)];
  const matching = found.filter(hz => Math.abs(1200 * Math.log2(hz / mid)) <= 35);
  if (matching.length < Math.max(Math.min(3, count), Math.ceil(count * 0.6))) return null;
  const hz = matching[Math.floor(matching.length / 2)];
  const midiFloat = 69 + 12 * Math.log2(hz / 440);
  const midi = Math.round(midiFloat);
  return {hz, note: NOTES[midi % 12] + (Math.floor(midi / 12) - 1), cents: Math.round(100 * (midiFloat - midi))};
}
