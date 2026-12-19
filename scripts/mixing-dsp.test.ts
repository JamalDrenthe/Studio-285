import test from 'node:test';
import assert from 'node:assert/strict';
import { Processor } from '../src/suite/dsp';
import { device, validDevice, presets, latency, automatable } from '../src/suite/spec';
import { TempoMap } from '../src/tempo/tempoMap';

const rates = [44100, 48000, 96000];
const map = new TempoMap(120);
const ids = ['jd-eq', 'jd-compressor'] as const;

test('mixing inserts validate presets, automation and dry signals', () => {
  for (const id of ids) for (const name of Object.keys(presets[id])) {
    const d = device(id, name);
    assert.ok(validDevice(JSON.parse(JSON.stringify(d))));
    assert.equal(latency(d, 48000), 0);
    d.range = [480, 960];
    const fx = new Processor(d, 48000, map);
    fx.run(0.7, -0.3, 0);
    assert.equal(fx.l, 0.7);
    assert.equal(fx.r, -0.3);
    d.params.mix = 0;
    fx.run(0.7, -0.3, 0.3);
    assert.equal(fx.l, 0.7);
    d.params.mix = 100;
    d.enabled = false;
    fx.run(0.7, -0.3, 0.3);
    assert.equal(fx.r, -0.3);
    d.params[id === 'jd-eq' ? 'midQ' : 'ratio'] = 0;
    assert.ok(!validDevice(d));
  }
  assert.ok(automatable('jd-eq', 'midGain'));
  assert.ok(automatable('jd-compressor', 'ratio'));
  assert.ok(!automatable('jd-eq', 'midQ'));
});

test('EQ center gain and stereo isolation at three sample rates', () => {
  for (const rate of rates) for (const gain of [-9, 0, 6]) {
    const d = device('jd-eq');
    d.params.midGain = gain;
    const fx = new Processor(d, rate, map);
    let input = 0, output = 0;
    for (let i = 0; i < rate / 10; i++) {
      const x = Math.sin(2 * Math.PI * 1000 * i / rate);
      fx.run(x, 0, i / rate);
      assert.equal(fx.r, 0);
      if (i >= rate / 20) { input += x * x; output += fx.l * fx.l; }
    }
    assert.ok(Math.abs(10 * Math.log10(output / input) - gain) < 0.001);
  }
});

test('EQ impulse decays at low sample rate and automated boost remains finite', () => {
  const d = device('jd-eq');
  Object.assign(d.params, { midHz: 20000, midQ: 12, midGain: 18 });
  d.automation = { midGain: { shape: 'linear', points: [[0, 18], [240, -18]] } };
  const fx = new Processor(d, 16000, map);
  for (let i = 0; i < 16000; i++) {
    fx.run(i === 0 ? 1 : 0, 0, i / 16000);
    assert.ok(Number.isFinite(fx.l));
  }
  assert.ok(Math.abs(fx.l) < 1e-8);
  assert.ok(d.params.midGain < -17.9);
});

test('linked compressor reaches the expected hard and soft knee levels', () => {
  for (const rate of rates) for (const knee of [0, 8]) {
    const d = device('jd-compressor');
    Object.assign(d.params, { attack: 1, ratio: 4, threshold: -20, knee });
    for (const level of [-30, -20, -4]) {
      const fx = new Processor(d, rate, map);
      const x = 10 ** (level / 20);
      for (let i = 0; i < rate / 10; i++) fx.run(x, -x / 4, i / rate);
      const wanted = level === -4 ? -16 : level === -20 && knee ? -20.75 : level;
      assert.ok(Math.abs(20 * Math.log10(fx.l) - wanted) < 0.001);
      assert.equal(fx.r, -fx.l / 4);
    }
  }
});

test('compressor attack, release and unity ratio', () => {
  const d = device('jd-compressor');
  Object.assign(d.params, { attack: 10, release: 10, knee: 0 });
  const fx = new Processor(d, 48000, map);
  fx.run(1, 0, 0);
  assert.equal(fx.gr, 1);
  for (let i = 1; i < 4800; i++) fx.run(1, 0, i / 48000);
  assert.ok(fx.gr < 0.5);
  for (let i = 4800; i < 9600; i++) fx.run(0, 0, i / 48000);
  assert.equal(fx.gr, 1);
  d.params.ratio = 1;
  for (let i = 9600; i < 14400; i++) fx.run(1, -0.2, i / 48000);
  assert.equal(fx.l, 1);
  assert.equal(fx.r, -0.2);
});
