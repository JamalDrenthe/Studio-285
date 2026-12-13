import test from 'node:test';
import assert from 'node:assert/strict';
import { chain, balance, punch, session, preset, validPreset, measure } from '../src/vocal/model.ts';
import { overlap, processChain } from '../src/vocal/render.ts';
import { directConvolve } from '../src/audio/vendor/legacy-cool-edit/domain/convolve.ts';
const signal = (hz, rate, n, amp = 0.2) =>
  Float32Array.from({ length: n }, (_, i) => amp * Math.sin((i * 2 * Math.PI * hz) / rate));
const peak = (x) => x.reduce((p, n) => Math.max(p, Math.abs(n)), 0);
test('FFT worker aligns with direct convolution for irregular block lengths and latency', async () => {
  const x = signal(486, 44100, 1203),
    h = signal(139, 44100, 37);
  for (const latency of [0, 18]) {
    const a = await directConvolve(x, h, latency),
      b = await overlap(x, h, latency);
    assert.ok(peak(a.map((v, i) => v - b[i])) < 1e-5);
  }
});
for (const rate of [44100, 48000])
  test('all ten slots, tail, deterministic stereo, ceiling and bypass at ' + rate, async () => {
    const a = signal(231, rate, rate / 2),
      b = signal(680, rate, rate / 2, 0.08),
      copy = a.slice();
    const order = [];
    const [x, y] = await processChain([a, b], rate, chain(), (n) => order.push(n));
    assert.deepEqual(order, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual(a, copy);
    assert.equal(x.length, a.length + 0.7 * rate);
    assert.ok(peak(x) > 0.1 && peak(x) <= 10 ** (-6.5 / 20) + 0.0001);
    assert.ok(peak(y) > 0.01 && peak(y) <= 10 ** (-6.5 / 20) + 0.0001);
    assert.ok(peak(x.subarray(a.length + 512)) > 0.0001);
    assert.deepEqual((await processChain([a, b], rate, chain()))[0], x);
    assert.deepEqual(
      (
        await processChain(
          [a],
          rate,
          chain().map((s) => ({ ...s, on: false })),
        )
      )[0],
      a,
    );
  });
test('SpitClear estimate attenuates 355 Hz, boosts 8 kHz, custom band overrides the estimate', async () => {
  const stage = chain()[4];
  async function level(hz) {
    const [x] = await processChain([signal(hz, 48000, 48000)], 48000, [stage]);
    return measure(x.subarray(4000, 44000)).rms;
  }
  const mid = await level(355),
    air = await level(8000);
  assert.ok(air - mid > 3);
  stage.values[7] = 6;
  assert.ok((await level(355)) > mid + 5);
});
test('preset recall validates slot order, numeric limits and uniqueness', () => {
  const p = preset('JD Legacy Vocal');
  assert.equal(validPreset(JSON.parse(JSON.stringify(p))), true);
  p.slots.reverse();
  assert.equal(validPreset(p), true);
  p.slots[0].values[1] = 1000;
  assert.equal(validPreset(p), false);
  p.slots[0] = p.slots[1];
  assert.equal(validPreset(p), false);
});
test('punch replaces exactly the overlap and retains the original take', () => {
  const c = { track: 'lead', start: 2, offset: 1, length: 5, id: 'old', muted: false };
  const next = punch([c], { track: 'lead', start: 3, length: 1.5 });
  assert.equal(next[0].muted, true);
  assert.equal(c.muted, false);
  assert.deepEqual(
    next.slice(1).map(({ start, offset, length }) => [start, offset, length]),
    [
      [2, 1, 1],
      [4.5, 3.5, 2.5],
    ],
  );
});
test('Auto Mix levels active speech, ducks the instrumental and leaves muted clips unchanged', () => {
  const p = session();
  p.clips = p.tracks.map((t, i) => ({ track: t.id, muted: i === 1, trim: 0 }));
  const q = balance(p, (c) => signal(260, 48000, 48000, c === p.clips[0] ? 0.04 : 0.8));
  assert.ok(q.clips[0].trim > 0 && q.clips[4].trim < 0);
  assert.equal(q.clips[1].trim, 0);
  assert.equal(q.tracks[4].mix.live.duck, 3);
  assert.equal(p.tracks[4].mix.live.duck, 0);
});

import { auditionSession, editRegion } from '../src/vocal/regions.ts';

test('a comp uses the exact source range and never layers the old vocal under it', () => {
  const p = session();
  const take = {
    track: p.tracks[0].id,
    id: 'a',
    asset: 'first',
    offset: 4,
    start: 5,
    length: 5,
    muted: true,
    fadeIn: 0.003,
    fadeOut: 0.01,
    trim: 0,
  };
  const old = { ...take, id: 'b', asset: 'second', offset: 0.1, muted: false };
  const harmony = { ...old, track: p.tracks[2].id, id: 'c' };
  p.clips = [take, old, harmony];
  const span = { start: 0.005, end: 3.25 };
  const { clips, part } = editRegion(p, take, span, 'comp');
  assert.equal(part.offset, 4.005);
  assert.equal(part.start, 5.005);
  assert.equal(part.muted, false);
  assert.equal(clips.find((x) => x.id === 'b').muted, true);
  assert.equal(
    clips.find((x) => x.id === 'c'),
    harmony,
  );
  const comp = clips.filter((x) => !x.muted && x.track === take.track).sort((a, b) => a.start - b.start);
  assert.deepEqual(
    comp.map((x) => x.asset),
    ['second', 'first', 'second'],
  );
  assert.ok(Math.abs(comp[2].offset - 3.35) < 1e-9);
  assert.ok(Math.abs(comp.reduce((n, c) => n + c.length, 0) - 5) < 1e-9);
  assert.equal(old.muted, false);
  const preview = auditionSession(p, p.tracks[0], take, span, true);
  assert.equal(preview.tracks.length, 1);
  assert.equal(preview.clips[0].start, 0);
  assert.equal(preview.clips[0].muted, false);
  assert.equal(preview.tracks[0].mix.bypass, true);
  assert.equal(p.tracks[0].mix.bypass, false);
});

test('clip selection gain, silence, separation and crop retain source and time', () => {
  const p = session();
  const c = {
    track: p.tracks[0].id,
    id: 'a',
    asset: 'a',
    offset: 1,
    start: 5,
    length: 5,
    muted: false,
    fadeIn: 0.003,
    fadeOut: 0.01,
    trim: -1,
  };
  p.clips = [c];
  const span = { start: 1, end: 3 };
  for (const action of ['gain', 'silence', 'split', 'crop']) {
    const { clips, part } = editRegion(p, c, span, action, -4);
    assert.equal(clips.length, action === 'crop' ? 1 : 3);
    assert.equal(part.trim, action === 'gain' ? -5 : -1);
    assert.equal(part.muted, action === 'silence');
    assert.equal(part.start, 6);
    assert.equal(part.offset, 2);
    assert.equal(part.length, 2);
    assert.ok(clips.every((x) => x.asset === 'a'));
  }
  assert.throws(() => editRegion(p, c, { start: 1, end: 9 }, 'crop'));
});
