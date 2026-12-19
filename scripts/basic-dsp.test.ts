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
