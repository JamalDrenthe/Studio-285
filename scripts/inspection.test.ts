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
