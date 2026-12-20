// Run with node --import tsx scripts/profile-suite-extensions.ts.
// Relative CPU cost of Processor.run. Does not measure browser or driver latency.
import { Processor } from '../src/suite/dsp';
import { TempoMap } from '../src/tempo/tempoMap';
import { device, validRack, type DeviceId } from '../src/suite/spec';
import assert from 'node:assert/strict';
const banks: DeviceId[][] = [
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
const map = new TempoMap(120);
for (const rate of [44100, 48000, 96000]) {
  for (const ids of banks) {
    const rack = ids.map((id) => device(id));
    assert.ok(validRack(rack));
    const fx = rack.map((d) => new Processor(d, rate, map));
    let peak = 0;
    const times: number[] = [];
    for (let pass = 0; pass < 4; pass++) {
      const start = performance.now();
      for (let i = 0; i < rate; i++) {
        let l = 0.15 * Math.sin((440 * i * 2 * Math.PI) / rate),
          r = 0.7 * l;
        for (const effect of fx) {
          effect.run(l, r, pass + i / rate);
          l = effect.l;
          r = effect.r;
        }
        peak = Math.max(peak, Math.abs(l), Math.abs(r));
      }
      if (pass) times.push(performance.now() - start);
    }
    assert.ok(Number.isFinite(peak) && peak > 0);
    console.log(
      rate,
      ids[0],
      ids.length,
      Math.round(times.sort((a, b) => a - b)[1]),
      'ms/s',
      peak.toFixed(5),
    );
  }
}
