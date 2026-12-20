import test from 'node:test';
import assert from 'node:assert/strict';
import { Processor } from '../src/suite/dsp';
import { TempoMap } from '../src/tempo/tempoMap';
import { device, fields, validDevice, validRack, latency, type DeviceId } from '../src/suite/spec';
const groups: DeviceId[][] = [
  ['jd-breath', 'jd-declick', 'jd-deplosive', 'jd-vocoder', 'jd-vocal-align', 'jd-vocal-exciter'],
  [
    'jd-chorus',
    'jd-flanger',
    'jd-phaser',
    'jd-vibrato',
    'jd-distortion',
    'jd-crusher',
    'jd-filter',
    'jd-ring',
    'jd-shift',
    'jd-granular',
    'jd-shimmer',
    'jd-resonator',
    'jd-lofi',
  ],
  [
    'jd-master-eq',
    'jd-linear-eq',
    'jd-master-comp',
    'jd-maximizer',
    'jd-band-width',
    'jd-harmonics',
    'jd-dither',
  ],
  [
    'jd-auto-master',
    'jd-center-split',
    'jd-restore',
    'jd-dereverb',
    'jd-declip',
    'jd-balance',
    'jd-isolate',
    'jd-smart',
    'jd-legacy',
  ],
];
test('35 additional inserts stay finite at parameter bounds and keep unselected audio aligned', () => {
  const map = new TempoMap(120);
  for (const rate of [24000, 44100, 48000, 96000]) {
    for (const id of groups.flat()) {
      for (const limit of [2, 3] as const) {
        const d = device(id);
        for (const [key, f] of Object.entries(fields[id])) d.params[key] = f[limit];
        d.params.mix = 100;
        assert.ok(validDevice(d), id);
        const fx = new Processor(d, rate, map);
        for (let i = 0; i < 8192; i++) {
          const x = Math.sin(0.7 * i);
          fx.run(x, -x / 2, i / rate);
          assert.ok(Number.isFinite(fx.l + fx.r) && Math.max(Math.abs(fx.l), Math.abs(fx.r)) < 1000, id);
        }
      }
      const d = device(id);
      d.range = [960, 1920];
      const fx = new Processor(d, rate, map);
      const wait = latency(d, rate);
      for (let i = 0; i < 300; i++) {
        fx.run(0.25, -0.5, i / rate);
        assert.equal(fx.l, i < wait ? 0 : 0.25, id);
        assert.equal(fx.r, i < wait ? 0 : -0.5, id);
      }
    }
  }
  assert.equal(validRack(Array.from({ length: 17 }, () => device('jd-filter'))), false);
});
