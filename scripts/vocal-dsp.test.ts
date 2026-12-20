import test from 'node:test';
import assert from 'node:assert/strict';
import { Processor } from '../src/suite/dsp';
import { device, presets, validDevice, latency, tailTime, automatable } from '../src/suite/spec';
import { TempoMap } from '../src/tempo/tempoMap';

const rates = [44100, 48000, 96000];
const map = new TempoMap(120);

test('vocal presets survive storage, dry mix, bypass and parameter validation', () => {
  for (const id of ['jd-vocal-rider', 'jd-doubler'] as const) {
    for (const preset of Object.keys(presets[id])) {
      const d = device(id, preset);
      assert.ok(validDevice(JSON.parse(JSON.stringify(d))));
      assert.equal(latency(d, 48000), 0);
      const fx = new Processor(d, 48000, map);
      d.params.mix = 0;
      fx.run(0.3, -0.5, 0);
      assert.equal(fx.l, 0.3);
      assert.equal(fx.r, -0.5);
      d.enabled = false;
      d.params.mix = 100;
      fx.run(0.4, -0.2, 0.01);
      assert.equal(fx.l, 0.4);
      assert.equal(fx.r, -0.2);
      assert.equal(tailTime([d], 120), 0);
      d.params[id === 'jd-doubler' ? 'driftMs' : 'maxBoost'] = -1;
      assert.ok(!validDevice(d));
    }
  }
  assert.ok(automatable('jd-doubler', 'rate'));
  assert.ok(!automatable('jd-doubler', 'delayMs'));
});

test('rider follows level steps within boost and cut limits while preserving stereo', () => {
  for (const rate of rates) {
    const d = device('jd-vocal-rider');
    Object.assign(d.params, { targetDb: -20, maxBoost: 6, maxCut: 9, attack: 10, release: 40 });
    const fx = new Processor(d, rate, map);
    let frame = 0;
    for (const [level, correction] of [[-60, 0], [-32, 6], [-23, 3], [-16, -4], [-6, -9], [-65, 0]]) {
      const x = 10 ** (level / 20);
      for (let i = 0; i < rate; i++) {
        fx.run(-x / 4, x, frame++ / rate);
        assert.equal(fx.l, -fx.r / 4);
        assert.ok(fx.r / x <= 10 ** (6 / 20) + 1e-10 && fx.r / x >= 10 ** (-9 / 20) - 1e-10);
      }
      assert.ok(Math.abs(20 * Math.log10(fx.r / x) - correction) < 0.01);
    }
    fx.run(0, 0, frame / rate);
    assert.equal(fx.l, 0);
    assert.equal(fx.r, 0);
  }
});

test('rider tracks automated RMS target on a sine wave', () => {
  const d = device('jd-vocal-rider');
  Object.assign(d.params, { attack: 30, release: 30, maxBoost: 12, maxCut: 12 });
  d.automation = { targetDb: { shape: 'step', points: [[0, -24], [1920, -15]] } };
  assert.ok(validDevice(d));
  const fx = new Processor(d, 48000, map);
  for (let second = 0; second < 2; second++) {
    let energy = 0;
    for (let i = 0; i < 48000; i++) {
      fx.run(0.15 * Math.sin(2 * Math.PI * 440 * i / 48000), 0, second + i / 48000);
      if (i >= 36000) energy += fx.l ** 2;
    }
    assert.ok(Math.abs(10 * Math.log10(energy / 12000) - (second ? -15 : -24)) < 0.05);
  }
});

test('doubler reads fractional stereo delays and bounds its tail', () => {
  for (const rate of rates) {
    const d = device('jd-doubler');
    Object.assign(d.params, { delayMs: 10.1, spreadMs: 6.2, driftMs: 0, mix: 100 });
    const fx = new Processor(d, rate, map);
    const end = Math.ceil(rate * tailTime([d], 120));
    for (let i = 0; i < end + 100; i++) {
      fx.run(i ? 0 : 1, i ? 0 : -1, i / rate);
      const expected = (ms: number) => Math.max(0, 1 - Math.abs(i - rate * ms / 1000));
      assert.ok(Math.abs(fx.l - expected(10.1)) < 1e-9);
      assert.ok(Math.abs(fx.r + expected(16.3)) < 1e-9);
      if (i > end) assert.equal(Math.abs(fx.l) + Math.abs(fx.r), 0);
    }
  }
});

test('doubler decorrelates mono deterministically with no signal outside selection', () => {
  const d = device('jd-doubler', 'Wide Hook');
  d.range = [480, 1440];
  const a = new Processor(d, 48000, map), b = new Processor(structuredClone(d), 48000, map);
  let ll = 0, rr = 0, lr = 0;
  for (let i = 0; i < 48000; i++) {
    const x = 0.5 * Math.sin(i * 2 * Math.PI * 330 / 48000);
    a.run(x, x, i / 48000);
    b.run(x, x, i / 48000);
    assert.equal(a.l, b.l);
    assert.equal(a.r, b.r);
    if (i < 12000 || i >= 36000) {
      assert.equal(a.l, x);
      assert.equal(a.r, x);
    } else {
      ll += a.l ** 2;
      rr += a.r ** 2;
      lr += a.l * a.r;
    }
  }
  assert.ok(Math.abs(lr / Math.sqrt(ll * rr)) < 0.95);
});

test('vocal selections fade the processed contribution over five milliseconds', () => {
  for (const id of ['jd-vocal-rider', 'jd-doubler'] as const) {
    const d = device(id);
    d.range = [480, 1440];
    Object.assign(d.params, { out: -6, mix: 100 });
    if (id === 'jd-vocal-rider') Object.assign(d.params, { maxBoost: 0, maxCut: 0 });
    const fx = new Processor(d, 48000, map);
    for (let i = 0; i <= 36001; i++) {
      fx.run(0.5, 0, i / 48000);
      if (i === 12000 || i >= 36000) assert.equal(fx.l, 0.5);
      if (i === 35880) assert.ok(Math.abs(fx.l - 0.25 * (1 + 10 ** (-6 / 20))) < 1e-8);
    }
  }
});
