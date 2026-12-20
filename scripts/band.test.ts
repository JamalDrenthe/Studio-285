import test from 'node:test';
import assert from 'node:assert/strict';
import { editBand, crossing } from '../src/booth/band';
for (const rate of [44100, 48000])
  test('Spectral region isolation ' + rate, () => {
    const sine = (i: number, f: number) => Math.sin((i * 2 * Math.PI * f) / rate);
    const x = Float32Array.from({ length: rate }, (_, i) => 0.3 * (sine(i, 1000) + sine(i, 5000))),
      original = x.slice();
    const y = editBand(x, rate, 500, 1500, -20);
    function amplitude(f: number) {
      let sum = 0;
      for (let i = rate / 4; i < rate * 0.75; i++) sum += y[i] * sine(i, f);
      return (sum * 4) / rate;
    }
    assert.ok(Math.abs(amplitude(1000) - 0.03) < 0.001);
    assert.ok(Math.abs(amplitude(5000) - 0.3) < 0.001);
    assert.deepEqual(x, original);
    assert.equal(x[0], y[0]);
    assert.equal(x.at(-1), y.at(-1));
    assert.deepEqual(editBand(x, rate, 0, rate / 2, 0), x);
    assert.throws(() => editBand(x, rate, 99, 1, -1));
    assert.throws(() => editBand(x, rate, 1, 2, -1));
  });
test('Crossings respect clip boundaries and maximum travel', () => {
  const x = Float32Array.of(1, 1, -1, -1, -1, -1, 1);
  assert.equal(crossing(x, 3, 2), 2);
  assert.equal(crossing(x, 3, 2, 3), 3);
  assert.equal(crossing(x, 4, 1), 4);
  assert.equal(crossing(x, 5, 2, 0, 5), 5);
});
