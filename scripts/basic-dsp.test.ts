import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amplitude, clipSample, stereoMid, stereoSide, tremoloGain, panGain, advancePhase } from '../src/suite/basicDSP';
test('clip ceiling and symmetry', () => {
  for (const soft of [false,true]) for (let i=-100;i<=100;i++) {
    const x=i/10, y=clipSample(x,2,0.5,soft);
    assert.ok(Math.abs(y)<=0.5);
    assert.ok(Math.abs(y+clipSample(-x,2,0.5,soft))<1e-12);
  }
  assert.equal(clipSample(0.2,1,1,false),0.2);
});
test('mid side reconstruction', () => {
  const l=0.7,r=-0.2,m=stereoMid(l,r),s=stereoSide(l,r);
  assert.ok(Math.abs(m+s-l)<1e-12);
  assert.ok(Math.abs(m-s-r)<1e-12);
});
test('modulation bounds and unity', () => {
  assert.equal(tremoloGain(1,0),1);
  assert.equal(tremoloGain(Math.PI/2,1),0);
  assert.ok(Math.abs(panGain(0,false)-1)<1e-12);
  assert.ok(Math.abs(panGain(0,true)-1)<1e-12);
  assert.ok(Math.abs(advancePhase(0,1,48000)-2*Math.PI/48000)<1e-12);
  assert.equal(amplitude(0),1);
});

import { BasicEffect } from '../src/suite/basicDSP';
test('effect adapter dry mix and bypass', () => {
  const fx = new BasicEffect('jd-clipper',48000);
  fx.run(0.8,-0.8,{mix:100,drive:12,ceiling:-6,mode:0},false);
  assert.equal(fx.l,0.8); assert.equal(fx.r,-0.8);
  fx.run(0.8,-0.8,{mix:100,drive:12,ceiling:-6,mode:0});
  assert.ok(Math.abs(fx.l)<=amplitude(-6)+1e-12);
});
test('stereo width zero collapses to mono', () => {
  const fx = new BasicEffect('jd-stereo',48000);
  fx.run(0.8,-0.2,{mix:100,width:0});
  assert.ok(Math.abs(fx.l-0.3)<1e-12);
  assert.ok(Math.abs(fx.r-0.3)<1e-12);
});

import { Processor } from '../src/suite/dsp';
import { TempoMap } from '../src/tempo/tempoMap';
import { device, presets, validDevice, latency, tailTime, validSuite, blank } from '../src/suite/spec';

const ids = ['jd-clipper', 'jd-stereo', 'jd-tremolo', 'jd-autopan'] as const;
test('suite accepts new insert and master presets, keeps return restrictions', () => {
  for (const id of ids) for (const name of Object.keys(presets[id])) {
    const d = device(id, name);
    assert.ok(validDevice(JSON.parse(JSON.stringify(d))));
    assert.ok(validSuite({ ...blank(), master: [d] }));
    assert.ok(!validSuite({ ...blank(), returns: [d] }));
    assert.equal(latency(d, 48000), 0);
    assert.equal(tailTime([d], 120), 0);
    d.params.mix = 101;
    assert.ok(!validDevice(d));
  }
});

test('Processor dispatches each insert and restores dry samples outside its range', () => {
  for (const rate of [44100, 48000, 96000]) for (const id of ids) {
    const d = device(id);
    d.range = [480, 960];
    if (id === 'jd-stereo') d.params.width = 0;
    const fx = new Processor(d, rate, new TempoMap(120));
    let changed = false;
    for (let i = 0; i <= rate / 2; i++) {
      fx.run(1, -0.5, i / rate);
      assert.ok(Number.isFinite(fx.l) && Number.isFinite(fx.r));
      if (i < rate / 4 || i === rate / 2) {
        assert.equal(fx.l, 1);
        assert.equal(fx.r, -0.5);
      } else if (Math.abs(fx.l - 1) > 0.001) changed = true;
    }
    assert.ok(changed, id);
    d.enabled = false;
    fx.run(1, -0.5, 0.3);
    assert.equal(fx.l, 1);
    assert.equal(fx.r, -0.5);
  }
});

test('automated stereo width reaches mono, curve selection stays discrete', () => {
  const d = device('jd-stereo');
  d.automation = { width: { shape: 'linear', points: [[0, 100], [100, 0]] } };
  assert.ok(validDevice(d));
  const fx = new Processor(d, 48000, new TempoMap(120));
  for (let i = 0; i < 4800; i++) fx.run(1, -1, i / 48000);
  assert.ok(Math.abs(fx.l) + Math.abs(fx.r) < 1e-8);
  const clip = device('jd-clipper');
  clip.automation = { mode: { shape: 'linear', points: [[0, 0], [100, 1]] } };
  assert.ok(!validDevice(clip));
});
