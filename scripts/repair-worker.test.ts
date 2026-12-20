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
