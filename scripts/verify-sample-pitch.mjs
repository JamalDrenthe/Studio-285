import assert from 'node:assert/strict';
import test from 'node:test';
import { estimateSamplePitch } from '../src/audio/samplePitch.js';

const fs = 44100;
const tone = (hz, length = fs) => Float32Array.from({ length }, (_, i) => 0.4 * Math.sin(2 * Math.PI * hz * i / fs));
test('A4, bass note and detuning', () => {
  const a = estimateSamplePitch(tone(440), fs);
  assert.equal(a.note, 'A4');
  assert.ok(Math.abs(a.hz - 440) < 0.3);
  assert.equal(estimateSamplePitch(tone(55), fs).note, 'A1');
  assert.equal(estimateSamplePitch(tone(445), fs).cents, 20);
});
test('Reject silence, tiny files and changing notes', () => {
  assert.equal(estimateSamplePitch(new Float32Array(fs), fs), null);
  assert.equal(estimateSamplePitch(tone(440, 1000), fs), null);
  const change = tone(440);
  change.set(tone(600, Math.floor(fs / 2)), fs - Math.floor(fs / 2));
  assert.equal(estimateSamplePitch(change, fs), null);
});
