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
