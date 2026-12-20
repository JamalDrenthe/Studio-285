import test from 'node:test';
import assert from 'node:assert/strict';
import { Processor } from '../src/suite/dsp';
import { device, presets, validRack, latency } from '../src/suite/spec';
import { TempoMap } from '../src/tempo/tempoMap';
const map = new TempoMap(120);
const ids = [
  'jd-breath',
  'jd-declick',
  'jd-deplosive',
  'jd-vocoder',
  'jd-vocal-align',
  'jd-vocal-exciter',
] as const;
test('repair rack roundtrip, bypass, finite stereo and signal response', () => {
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
            : i === 300
              ? 1
              : id === 'jd-declick'
                ? 0
                : id === 'jd-breath'
                  ? 0.02 * (i % 2 ? 1 : -1)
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

test('DeClick interpolates a spike and leaves a sustained step intact', () => {
  const fx = new Processor(device('jd-declick'), 48000, map);
  const samples = [0, 0, 1, 0, 0, 1, 1, 1].map((x, i) => {
    fx.run(x, 0, i / 48000);
    return fx.l;
  });
  assert.deepEqual(samples, [0, 0, 0, 0, 0, 0, 1, 1]);
});

test('external compressor key and bounded live control',()=>{
 const d=device('jd-compressor');d.sidechain='voice';
 assert.ok(validRack([d]));
 const fx=new Processor(d,48000,map);
 assert.equal(fx.setParameter('mix',101),false);
 assert.equal(fx.setParameter('attack',10),false);
 assert.equal(fx.setParameter('threshold',-30),true);
 for(let i=0;i<24000;i++)fx.run(0.01,-0.01,i/48000,1,1);
 assert.ok(fx.l>0&&fx.l<0.005);
 assert.equal(fx.r,-fx.l);
});
