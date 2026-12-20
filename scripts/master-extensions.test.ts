import test from 'node:test';
import assert from 'node:assert/strict';
import { Processor } from '../src/suite/dsp';
import { device, presets, validRack, latency } from '../src/suite/spec';
import { TempoMap } from '../src/tempo/tempoMap';
const map = new TempoMap(120);
const ids = [
  'jd-master-eq',
  'jd-linear-eq',
  'jd-master-comp',
  'jd-maximizer',
  'jd-band-width',
  'jd-harmonics',
  'jd-dither',
] as const;
test('master rack roundtrip, bypass, finite stereo and signal response', () => {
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
          i < 0 ? 0 : i === 300 ? 1 : 0.42 * Math.sin(i * 0.015) + 0.1 * Math.sin(i * 1.1);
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

test('symmetric impulse, linked ceiling and repeatable triangular quantization', () => {
  const fir = new Processor(device('jd-linear-eq'), 48000, map);
  const impulse = Array.from({ length: 127 }, (_, i) => {
    fir.run(i ? 0 : 1, 0, i / 48000);
    return fir.l;
  });
  assert.deepEqual(impulse, impulse.slice().reverse());
  const max = new Processor(device('jd-maximizer'), 48000, map);
  const a = new Processor(device('jd-dither'), 48000, map),
    b = new Processor(device('jd-dither'), 48000, map);
  for (let i = 0; i < 5000; i++) {
    max.run(2, -1, i / 48000);
    assert.ok(Math.abs(max.l) <= 10 ** (-1 / 20) + 1e-9);
    assert.equal(max.l, -2 * max.r);
    a.run(0.345, 0.5, i / 48000);
    b.run(0.345, 0.5, i / 48000);
    assert.equal(a.l, b.l);
    assert.ok(Number.isInteger(a.l * 32768));
  }
});
