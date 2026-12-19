import test from 'node:test';
import assert from 'node:assert/strict';
import { Processor } from '../src/suite/dsp';
import { device, validDevice, presets, latency, tailTime, automatable } from '../src/suite/spec';
import { TempoMap } from '../src/tempo/tempoMap';

const rates = [44100, 48000, 96000];
const map = new TempoMap(120);
const ids = ['jd-multiband', 'jd-channel-strip', 'jd-transient', 'jd-dynamic-eq', 'jd-eq', 'jd-compressor', 'jd-gate', 'jd-saturator'] as const;

test('mixing inserts validate presets, automation and dry signals', () => {
  for (const id of ids) for (const name of Object.keys(presets[id])) {
    const d = device(id, name);
    assert.ok(validDevice(JSON.parse(JSON.stringify(d))));
    assert.equal(latency(d, 48000), id === 'jd-multiband' ? 2 * (Math.round(0.319 * 48000 / d.params.splitLow) - 1) : id === 'jd-saturator' ? 15 : 0);
    d.range = [480, 960];
    const fx = new Processor(d, 48000, map);
    for (let i = 0; i <= latency(d, 48000); i++) fx.run(0.7, -0.3, i / 48000);
    assert.equal(fx.l, 0.7);
    assert.equal(fx.r, -0.3);
    d.params.mix = 0;
    for (let i = 0; i <= latency(d, 48000); i++) fx.run(0.7, -0.3, 0.3 + i / 48000);
    assert.equal(fx.l, 0.7);
    d.params.mix = 100;
    d.enabled = false;
    fx.run(0.7, -0.3, 0.3);
    assert.equal(fx.r, -0.3);
    const invalid = { 'jd-multiband': 'splitLow', 'jd-channel-strip': 'ratio', 'jd-transient': 'windowMs', 'jd-dynamic-eq': 'q', 'jd-eq': 'midQ', 'jd-compressor': 'ratio', 'jd-gate': 'hold', 'jd-saturator': 'drive' };
    d.params[invalid[id]] = -1;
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

test('gate uses either channel, hysteresis, hold and a finite closed gain', () => {
  for (const rate of rates) {
    const d = device('jd-gate');
    Object.assign(d.params, { threshold: -20, hysteresis: 6, minimum: 20, attack: 1, release: 10, hold: 10 });
    const fx = new Processor(d, rate, map);
    let frame = 0;
    const run = (l: number, r: number) => fx.run(l, r, frame++ / rate);
    run(0.01, 0);
    assert.ok(Math.abs(fx.l - 0.001) < 1e-12);
    for (let i = 0; i < rate / 50; i++) run(0.01, -0.5);
    assert.ok(fx.cleanGateOpen && fx.l > 0.00999);
    for (let i = 0; i < rate / 50; i++) run(0.075, 0);
    assert.ok(fx.cleanGateOpen);
    for (let i = 0; i < rate / 100 - 1; i++) run(0.01, 0);
    assert.ok(fx.cleanGateOpen);
    run(0.01, 0);
    assert.ok(!fx.cleanGateOpen && fx.l > 0.009);
    for (let i = 0; i < rate / 5; i++) run(0.01, 0);
    assert.ok(Math.abs(fx.l - 0.001) < 1e-9);
  }
});

test('standalone gate and Denoise gate follow the same detector without changing legacy onset', () => {
  const clean = device('jd-clean'), gate = device('jd-gate');
  Object.assign(clean.params, gate.params, { mode: 2, hum: 0 });
  const a = new Processor(clean, 48000, map), b = new Processor(gate, 48000, map);
  for (let i = 0; i < 24000; i++) {
    const x = i < 1200 ? 0.5 : 0.001;
    a.run(x, -x, i / 48000);
    b.run(x, -x, i / 48000);
    assert.equal(a.cleanGateOpen, b.cleanGateOpen);
    if (i === 0) assert.ok(a.l < b.l);
    if (i > 2400) assert.ok(Math.abs(a.l - b.l) < 1e-7);
  }
});

test('saturation is symmetric, normalized and transparent at zero drive', () => {
  for (const drive of [0, 0.1, 6, 18, 30]) {
    const d = device('jd-saturator');
    Object.assign(d.params, { drive, out: 0, mix: 100 });
    const fx = new Processor(d, 48000, map);
    for (let i = 0; i <= 100; i++) {
      const x = i / 100;
      for (let j = 0; j < 32; j++) fx.run(x, -x, (32 * i + j) / 48000);
      assert.ok(Math.abs(fx.l + fx.r) < 1e-12 && fx.l <= 1 + 1e-12);
      if (drive === 0 || i === 100) assert.ok(Math.abs(fx.l - x) < 1e-12);
      if (drive > 0 && i === 50) assert.ok(fx.l > x);
    }
  }
});

test('saturation drive automation and gate threshold automation change audio', () => {
  for (const id of ['jd-saturator', 'jd-gate'] as const) {
    const d = device(id);
    const sat = id === 'jd-saturator';
    Object.assign(d.params, sat ? { drive: 0, mix: 100, out: 0 } : { threshold: -6, attack: 1 });
    d.automation = { [sat ? 'drive' : 'threshold']: { shape: 'linear', points: [[0, sat ? 0 : -6], [96, sat ? 18 : -40]] } };
    assert.ok(validDevice(d));
    const fx = new Processor(d, 48000, map);
    fx.run(0.25, 0, 0);
    const initial = fx.l;
    for (let i = 1; i < 4800; i++) fx.run(0.25, 0, i / 48000);
    assert.ok(fx.l > initial + 0.2 && fx.r === 0);
  }
});

test('saturator aligns dry and wet paths to the reported delay', () => {
  for (const rate of rates) for (const mix of [0, 40, 100]) {
    const d = device('jd-saturator');
    Object.assign(d.params, { drive: 0, out: 0, mix });
    const fx = new Processor(d, rate, map);
    for (let i = 0; i < 80; i++) {
      fx.run(i === 0 ? 1 : 0, 0, i / rate);
      assert.equal(fx.l, i === latency(d, rate) ? 1 : 0);
      assert.equal(fx.r, 0);
    }
    d.enabled = false;
    assert.equal(latency(d, rate), 0);
  }
});

test('Drum Crunch keeps the 18 kHz alias of a 10 kHz sine below minus 45 dBc', () => {
  const fx = new Processor(device('jd-saturator', 'Drum Crunch'), 48000, map);
  let a = 0, b = 0, c = 0, e = 0;
  for (let i = 0; i < 48000; i++) {
    const time = i / 48000, phase = 2 * Math.PI * time;
    fx.run(0.5 * Math.sin(10000 * phase), 0, time);
    a += fx.l * Math.sin(10000 * phase);
    b += fx.l * Math.cos(10000 * phase);
    c += fx.l * Math.sin(18000 * phase);
    e += fx.l * Math.cos(18000 * phase);
  }
  assert.ok(Math.hypot(a, b) > 1000);
  assert.ok(20 * Math.log10(Math.hypot(c, e) / Math.hypot(a, b)) < -45);
});

test('transient separates onset from sustain and preserves the stereo ratio', () => {
  for (const rate of rates) {
    const d = device('jd-transient');
    Object.assign(d.params, { punch: 6, sustain: -6 });
    const fx = new Processor(d, rate, map);
    fx.run(0.1, -0.5, 0);
    assert.ok(fx.r < -0.95);
    for (let i = 1; i < rate / 2; i++) {
      fx.run(0.1, -0.5, i / rate);
      assert.ok(Math.abs(fx.r + 5 * fx.l) < 1e-12);
    }
    assert.ok(Math.abs(fx.l - 0.1 * 10 ** (-6 / 20)) < 1e-7);
  }
});

test('transient sustain automation follows a steady tone and leaves silence silent', () => {
  const d = device('jd-transient');
  d.automation = { sustain: { shape: 'linear', points: [[0, 0], [240, 6]] } };
  assert.ok(validDevice(d));
  const fx = new Processor(d, 48000, map);
  for (let i = 0; i < 24000; i++) fx.run(0.25, 0, i / 48000);
  assert.ok(Math.abs(fx.l - 0.25 * 10 ** (6 / 20)) < 1e-6);
  fx.run(0, 0, 0.5);
  assert.equal(fx.l, 0);
  assert.equal(fx.r, 0);
});

test('dynamic EQ changes only loud in-band tones and caps both directions', () => {
  for (const rate of rates) for (const rangeDb of [-6, 4]) {
    for (const [frequency, level] of [[1000, 0.5], [1000, 0.01], [100, 0.5]]) {
      const d = device('jd-dynamic-eq');
      Object.assign(d.params, { frequency: 1000, q: 4, threshold: -24, rangeDb, attack: 1 });
      const fx = new Processor(d, rate, map);
      let input = 0, output = 0;
      for (let i = 0; i < rate / 5; i++) {
        const x = level * Math.cos(2 * Math.PI * frequency * i / rate);
        fx.run(x, -x * 0.25, i / rate);
        assert.ok(Math.abs(fx.l + 4 * fx.r) < 1e-10);
        if (i >= rate / 10) { input += x * x; output += fx.l * fx.l; }
      }
      const expected = frequency === 1000 && level > 0.1 ? rangeDb : 0;
      assert.ok(Math.abs(10 * Math.log10(output / input) - expected) < 0.01);
    }
  }
});

test('dynamic EQ survives extreme Q, low sample rates and signed range automation', () => {
  for (const frequency of [20, 20000]) {
    const d = device('jd-dynamic-eq');
    Object.assign(d.params, { frequency, q: 12, threshold: -80, attack: 0.1 });
    d.automation = { rangeDb: { shape: 'linear', points: [[0, -18], [480, 18]] } };
    assert.ok(validDevice(d));
    const fx = new Processor(d, 16000, map);
    for (let i = 0; i < 32000; i++) {
      fx.run(i === 0 ? 1 : 0, 0, i / 16000);
      assert.ok(Number.isFinite(fx.l) && Math.abs(fx.l) < 8 && fx.r === 0);
    }
    assert.ok(Math.abs(fx.l) < 1e-7);
  }
});

test('three bands reconstruct stereo exactly after latency compensation', () => {
  for (const rate of rates) for (const splitLow of [100, 250, 800]) {
    const d = device('jd-multiband');
    Object.assign(d.params, { splitLow, lowRatio: 1, midRatio: 1, highRatio: 1 });
    const fx = new Processor(d, rate, map), delay = latency(d, rate);
    const signal = (i: number) => i < 0 || i >= 4096 ? 0 : Math.sin(i * 0.107) + Math.cos(i * 0.87);
    for (let i = 0; i < 4096 + delay; i++) {
      fx.run(signal(i), signal(i - 19), i / rate);
      assert.ok(Math.abs(fx.l - signal(i - delay)) < 1e-12);
      assert.ok(Math.abs(fx.r - signal(i - delay - 19)) < 1e-12);
    }
  }
});

test('each band reacts to its own tone and keeps stereo linked', () => {
  for (const [k, hz] of [['low', 40], ['mid', 1000], ['high', 11000]] as const) {
    for (const band of ['low','mid','high']) {
      const d = device('jd-multiband');
      Object.assign(d.params, { lowRatio: 1, midRatio: 1, highRatio: 1, attack: 1 });
      d.params[band + 'Ratio'] = 6;
      d.params[band + 'Threshold'] = -18;
      const fx = new Processor(d, 48000, map);
      let energy = 0;
      for (let i = 0; i < 14400; i++) {
        const x = Math.sin(2 * Math.PI * hz * i / 48000);
        fx.run(x, -x * 0.25, i / 48000);
        assert.ok(Math.abs(fx.l + 4 * fx.r) < 1e-12);
        if (i >= 9600) energy += fx.l ** 2;
      }
      const rms = Math.sqrt(energy / 4800);
      assert.ok(k === band ? rms < 0.3 : rms > 0.65, k + ' vs ' + band + ' ' + rms);
    }
  }
});

test('multiband selection follows the delayed signal and automates individual trim', () => {
  const d = device('jd-multiband');
  Object.assign(d.params, { lowRatio: 1, midRatio: 1, highRatio: 1 });
  d.range = [192, 384];
  d.automation = { lowGain: { shape: 'step', points: [[0, -6]] } };
  assert.ok(validDevice(d));
  assert.ok(!automatable(d.id, 'splitLow'));
  const fx = new Processor(d, 48000, map);
  for (let i = 0; i <= 10000; i++) {
    fx.run(0.5, 0, i / 48000);
    const j = i - latency(d, 48000);
    const expected = j < 0 ? 0 : j >= 4800 && j < 9600 ? 0.5 * 10 ** (-6 / 20) : 0.5;
    assert.ok(Math.abs(fx.l - expected) < 1e-8);
  }
});

test('channel strip matches a single EQ into a single compressor with one outer mix', () => {
  for (const rate of rates) {
    const strip = device('jd-channel-strip', 'Vocal Focus'), p = strip.params;
    Object.assign(p, { input: 3, mix: 65 });
    const eq = device('jd-eq'), comp = device('jd-compressor');
    for (const k of ['lowGain','midGain','highGain','midHz','midQ']) eq.params[k] = p[k];
    for (const k of ['attack','release','ratio','threshold','knee']) comp.params[k] = p[k];
    const a = new Processor(strip, rate, map), b = new Processor(eq, rate, map), c = new Processor(comp, rate, map);
    for (let i = 0; i < 5000; i++) {
      const x = Math.sin(i * 0.34), y = Math.cos(i * 0.09), t = i / rate;
      a.run(x, y, t);
      b.run(x * 10 ** (3 / 20), y * 10 ** (3 / 20), t);
      c.run(b.l, b.r, t);
      assert.ok(Math.abs(a.l - (0.35 * x + 0.65 * c.l * 10 ** (p.out / 20))) < 1e-10);
      assert.ok(Math.abs(a.r - (0.35 * y + 0.65 * c.r * 10 ** (p.out / 20))) < 1e-10);
    }
  }
});

test('multiband tail covers the remaining impulse after trimming latency', () => {
  for (const rate of rates) {
    const d = device('jd-multiband');
    Object.assign(d.params, { lowGain: 6, lowRatio: 1, midRatio: 1, highRatio: 1 });
    const fx = new Processor(d, rate, map);
    const delay = latency(d, rate), end = delay + Math.ceil(rate * tailTime([d], 120));
    let last = 0;
    for (let i = 0; i < end + 128; i++) {
      fx.run(i === 0 ? 1 : 0, 0, i / rate);
      if (Math.abs(fx.l) > 1e-10) last = i;
    }
    assert.ok(last > delay && last <= end);
    d.enabled = false;
    assert.equal(tailTime([d], 120), 0);
    assert.equal(latency(d, rate), 0);
  }
});
