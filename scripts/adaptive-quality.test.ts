import test from 'node:test';
import assert from 'node:assert/strict';
import { Processor } from '../src/suite/dsp';
import { device, latency, type DeviceId } from '../src/suite/spec';
import { TempoMap } from '../src/tempo/tempoMap';

for (const rate of [24000, 44100, 48000, 96000]) {
  const tone = (hz: number, i: number) => Math.sin((2 * Math.PI * hz * i) / rate);
  function render(id: DeviceId, signal: (i: number) => number, overrides: Record<string, number> = {}) {
    const d = device(id);
    Object.assign(d.params, overrides);
    const fx = new Processor(d, rate, new TempoMap(120));
    return Float64Array.from({ length: rate + latency(d, rate) }, (_, i) => {
      const x = i < rate ? signal(i) : 0;
      fx.run(x, -x, i / rate);
      assert.ok(Math.abs(fx.l + fx.r) < 1e-8);
      return fx.l;
    }).slice(latency(d, rate));
  }
  const rms = (a: Float64Array) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
  test('DeClip restores flat peaks and preserves rounded peaks at ' + rate, () => {
    const clean = (i: number) => tone(997, i);
    const clip = (i: number) => Math.min(0.8, Math.max(-0.8, clean(i)));
    const repaired = render('jd-declip', clip, { clip: 0.8, amount: 100 });
    const dry = render('jd-declip', clip, { clip: 0.8, mix: 0 });
    assert.ok(rms(repaired.map((x, i) => x - clean(i))) < 0.7 * rms(dry.map((x, i) => x - clean(i))));
    assert.ok(render('jd-declip', clean, { clip: 0.8 }).every((v, i) => Math.abs(v - clean(i)) < 1e-6));
  });
  test('Auto Master links peaks, limits and releases smoothly at ' + rate, () => {
    const out = render('jd-auto-master', (i) => (i === rate / 2 ? 2 : 0.1));
    assert.ok(out.every((v) => Math.abs(v) <= 10 ** (-1 / 20) + 1e-8));
    assert.ok(out[rate / 2 + 1] < 0.05 && out[rate - 1] > 0.11);
  });
  test('DeReverb attenuates tails and preserves sustained levels at ' + rate, () => {
    const tail = render('jd-dereverb', (i) => tone(500, i) * (i < rate * 0.5 ? 0.8 : 0.08));
    assert.ok(rms(tail.slice(rate * 0.3, rate * 0.48)) > 0.54);
    assert.ok(rms(tail.slice(rate * 0.58, rate * 0.68)) < 0.04);
  });
  test('Adaptive EQ reduces bass and treble excess at ' + rate, () => {
    for (const hz of [60, 10000]) {
      const out = render('jd-balance', (i) => tone(hz, i));
      assert.ok(rms(out.slice(rate / 2)) < 0.69);
    }
  });
}
