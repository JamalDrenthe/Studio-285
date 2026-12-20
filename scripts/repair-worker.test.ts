import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { speechEngine, splitHarmonics } from '../src/suite/repairKernels';
test('bundled RNNoise speech worker preserves length, resets state and attenuates stationary noise', async () => {
  const file = createRequire(import.meta.url).resolve('@sapphi-red/web-noise-suppressor/rnnoise.wasm');
  const run = await speechEngine(Uint8Array.from(await readFile(file)).buffer);
  let seed = 5;
  const x = Float32Array.from(
    { length: 96015 },
    () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.1,
  );
  const result = run(x);
  assert.equal(result.length, x.length);
  assert.ok(result.every(Number.isFinite));
  assert.deepEqual(result, run(x));
  const energy = (a: Float32Array) => a.subarray(48000).reduce((s, v) => s + v * v, 0);
  assert.ok(energy(result) < energy(x) * 0.4);
  assert.ok(energy(result) > 0);
});
test('median masks retain held sinusoids and reject isolated impulses', () => {
  const tone = Float32Array.from({ length: 48000 }, (_, i) => 0.3 * Math.sin((i * Math.PI) / 32));
  const clicks = new Float32Array(tone.length);
  clicks[24000] = 1;
  const [a, b] = splitHarmonics(tone, clicks);
  assert.ok(Math.abs(a[12016] - tone[12016]) < 0.03);
  assert.ok(Math.abs(b[24000]) < 0.1);
  assert.ok(a.every(Number.isFinite) && b.every(Number.isFinite));
});

import { stereoCenter, subtractBacking } from '../src/suite/repairKernels';

test('center mask preserves mono including edges and rejects hard pans and inverse polarity', () => {
  const x = Float32Array.from({ length: 19203 }, (_, i) => 0.3 * Math.cos(i * 0.17));
  const mono = stereoCenter(x, x);
  assert.ok(mono.every((v, i) => Math.abs(v - x[i]) < 1e-6));
  for (const right of [new Float32Array(x.length), x.map((v) => -v)])
    assert.ok(stereoCenter(x, right).every((v) => Math.abs(v) < 1e-6));
});

test('instrumental fit recovers the centered tone and rejects mismatched references', () => {
  const x = Float32Array.from({ length: 48000 }, (_, i) => 0.12 * Math.sin((2 * Math.PI * 440 * i) / 48000));
  const backing = [120, 900].map((hz) => x.map((_, i) => 0.1 * Math.sin((2 * Math.PI * hz * i) / 48000)));
  const mix = backing.map((b) => b.map((v, i) => 1.4 * v + x[i]));
  const result = subtractBacking(mix, backing);
  assert.ok(result.every((c) => c.every((v, i) => Math.abs(v - x[i]) < 1e-6)));
  assert.throws(() => subtractBacking(mix, [x.slice(1), x]), /length/);
  assert.throws(() => subtractBacking(mix, [x.fill(0), x]), /silent/);
  assert.throws(
    () =>
      subtractBacking(
        mix,
        backing.map((b) => b.map((v) => -v)),
      ),
    /sync/,
  );
});

test('instrumental fit compensates signed offsets without wrapping edges', () => {
  let seed = 41;
  const x = Float32Array.from(
    { length: 24000 },
    () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5,
  );
  for (const delay of [-480, -1, 48, 480]) {
    const shifted = x.map((_, i) => x[i - delay] ?? 0);
    const [out] = subtractBacking([x, x], [shifted, shifted]);
    assert.ok(out.every((v, i) => Math.abs(v - (i + delay < 0 || i + delay >= x.length ? x[i] : 0)) < 1e-6));
  }
});
