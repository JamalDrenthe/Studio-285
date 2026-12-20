import test from 'node:test';
import assert from 'node:assert/strict';
import { Processor } from '../src/suite/dsp';
import { device, presets, validRack, latency } from '../src/suite/spec';
import { TempoMap } from '../src/tempo/tempoMap';
const map = new TempoMap(120);
const ids = [
  'jd-auto-master',
  'jd-center-split',
  'jd-restore',
  'jd-dereverb',
  'jd-declip',
  'jd-balance',
  'jd-isolate',
  'jd-smart',
  'jd-legacy',
] as const;
test('adaptive rack roundtrip, bypass, finite stereo and signal response', () => {
  assert.ok(validRack(JSON.parse(JSON.stringify(ids.map((id) => device(id))))));
  for (const id of ids)
    for (const rate of [44100, 48000, 96000])
      for (const preset of Object.keys(presets[id])) {
        const d = device(id, preset);
        const fx = new Processor(d, rate, map);
        const wait = latency(d, rate);
        const dry = device(id, preset);
        dry.params.mix = 0;
        const ref = new Processor(dry, rate, map);
        let delta = 0;
        const signal = (i: number) =>
          i < 0
            ? 0
            : i === 300 || i === 301
              ? 1
              : i === 299 || i === 302
                ? 0.7
                : 0.42 * Math.sin(i * 0.015) + 0.1 * Math.sin(i * 1.1);
        for (let i = 0; i < 12000; i++) {
          const l = signal(i),
            r = -0.3 * l;
          fx.run(l, r, i / rate);
          ref.run(l, r, i / rate);
          assert.ok(Number.isFinite(fx.l + fx.r), id);
          assert.ok(Math.abs(ref.l - signal(i - wait)) < 1e-6, id);
          delta += Math.abs(fx.l - ref.l) + Math.abs(fx.r - ref.r);
        }
        assert.ok(delta > 1e-6, id + ' ' + preset);
        d.enabled = false;
        fx.run(0.25, -0.2, 1);
        assert.equal(fx.l, 0.25);
        assert.equal(fx.r, -0.2);
      }
});

test('center and residual reproduce the stereo input at unity', () => {
  const mid = new Processor(device('jd-center-split'), 48000, map);
  const side = new Processor(device('jd-center-split', 'Sides'), 48000, map);
  for (let i = 0; i < 1000; i++) {
    const l = Math.sin(i),
      r = Math.cos(i);
    mid.run(l, r, i / 48000);
    side.run(l, r, i / 48000);
    assert.ok(Math.abs(mid.l + side.l - l) < 1e-9);
    assert.ok(Math.abs(mid.r + side.r - r) < 1e-9);
  }
});
