import test from 'node:test';
import assert from 'node:assert/strict';
import { inspect, similarity } from '../src/suite/inspect';
test('offline analyzer identifies pitch, peak, RMS, polarity, spectral similarity and silence', () => {
  for (const rate of [44100, 48000, 96000]) {
    const left = Float32Array.from(
      { length: rate },
      (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / rate),
    );
    const d = inspect({ left, right: left.map((x) => -x), rate });
    assert.ok(Math.abs(d.pitch - 440) < 4);
    assert.ok(Math.abs(d.rms + 9.03) < 0.01);
    assert.equal(d.phase, -1);
    assert.equal(d.image.length, 96);
    assert.ok(similarity(d, d) > 0.999);
    const zero = left.fill(0),
      s = inspect({ left: zero, right: zero, rate });
    assert.equal(s.pitch, 0);
    assert.equal(s.phase, 0);
    assert.equal(similarity(s, d), 0);
  }
});

import { integrated } from '../src/suite/loudness';
test('K weighting, absolute and relative loudness gates', () => {
  for (const rate of [44100, 48000, 96000]) {
    const tone = Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * 997 * i) / rate));
    const silence = new Float32Array(rate);
    assert.ok(Math.abs(integrated(tone, silence, rate, rate)! + 3.01) < 0.1);
    const stereo = tone.map((x) => x * 10 ** (-23 / 20));
    assert.ok(Math.abs(integrated(stereo, stereo, rate, rate)! + 23) < 0.1);
    assert.equal(integrated(silence, silence, rate, rate), null);
    assert.equal(integrated(tone, tone, rate, rate / 4), null);
    const gated = Float32Array.from(
      { length: 8 * rate },
      (_, i) => stereo[i % rate] * (i < 4 * rate ? 1 : 0.01),
    );
    assert.ok(Math.abs(integrated(gated, gated, rate, gated.length)! + 23) < 0.3);
  }
});
