import test from 'node:test';
import assert from 'node:assert/strict';
import { Processor } from '../src/suite/dsp';
import { device, delayMs } from '../src/suite/spec';
import {
  guardMeterAtTime,
  telemetryAtTime,
  type EchoTelemetryFrame,
  type SuiteTelemetryMap,
} from '../src/suite/telemetry';
import { TempoMap } from '../src/tempo/tempoMap';

const rate = 48000;
const map = new TempoMap(120);

test('3D DSP telemetry: JD Echo reports real tap timing and wet energy on signal, zero on silence', () => {
  const d = device('jd-echo');
  d.params.division = 3; // 1/4 at 120 BPM = 500 ms
  d.params.feel = 0;
  d.params.mix = 50;
  d.params.feedback = 40;
  const fx = new Processor(d, rate, map);

  // Silence produces strictly zero wet echo telemetry
  for (let i = 0; i < 4800; i++) {
    fx.run(0, 0, i / rate);
  }
  assert.equal(fx.wetL, 0);
  assert.equal(fx.wetR, 0);
  assert.ok(Math.abs(fx.echoLeftMs - delayMs(d.params, 120)) < 1.5);

  // Impulse produces measurable wet echo at the real delay tap
  const fx2 = new Processor(d, rate, map);
  let maxWetL = 0;
  let maxWetR = 0;
  for (let i = 0; i < rate * 1.2; i++) {
    const s = i === 0 ? 0.9 : 0;
    fx2.run(s, s, i / rate);
    maxWetL = Math.max(maxWetL, Math.abs(fx2.wetL));
    maxWetR = Math.max(maxWetR, Math.abs(fx2.wetR));
  }
  assert.ok(maxWetL > 0.1, `Expected real left wet echo > 0.1, got ${maxWetL}`);
  assert.ok(maxWetR > 0.05, `Expected real right ping-pong echo > 0.05, got ${maxWetR}`);
});

test('3D DSP telemetry: JD Space mirrors real wet tail input without altering dry/wet mix', () => {
  const d = device('jd-space');
  d.params.mix = 50;
  const fx = new Processor(d, rate, map);

  fx.run(0, 0, 0, 0, 0);
  assert.equal(fx.wetL, 0);
  assert.equal(fx.wetR, 0);

  fx.run(0.2, 0.2, 0.01, 0.35, -0.25);
  assert.equal(fx.wetL, 0.35);
  assert.equal(fx.wetR, -0.25);
});

test('3D DSP telemetry: JD Denoise gate reports real open/closed state on signal vs silence', () => {
  const d = device('jd-clean');
  d.params.mode = 2; // Gate mode
  d.params.threshold = -30;
  d.params.hold = 10;
  const fx = new Processor(d, rate, map);

  // Silence -> gate stays closed
  for (let i = 0; i < 2000; i++) fx.run(0, 0, i / rate);
  assert.equal(fx.cleanGateOpen, false);

  // Strong tone -> gate opens
  for (let i = 0; i < 1000; i++) {
    const v = 0.5 * Math.sin((i * 2 * Math.PI * 220) / rate);
    fx.run(v, v, (2000 + i) / rate);
  }
  assert.equal(fx.cleanGateOpen, true);
});

test('3D DSP telemetry: JD TimeGrid reports real phase and non-zero read offset on Stutter vs 0 on Normal', () => {
  const normal = device('jd-grid', 'Normal');
  const fxNormal = new Processor(normal, rate, map);
  for (let i = 0; i < rate * 0.5; i++) fxNormal.run(0.2, 0.2, i / rate);
  assert.equal(fxNormal.gridDelayMs, 0);

  const stutter = device('jd-grid', 'Stutter 1/16');
  const fxStutter = new Processor(stutter, rate, map);
  let maxDelayMs = 0;
  let maxPhase = 0;
  for (let i = 0; i < rate; i++) {
    fxStutter.run(0.2, 0.2, i / rate);
    maxDelayMs = Math.max(maxDelayMs, fxStutter.gridDelayMs);
    maxPhase = Math.max(maxPhase, fxStutter.gridPhase);
  }
  assert.ok(maxDelayMs > 50, `Expected real stutter buffer read offset > 50 ms, got ${maxDelayMs}`);
  assert.ok(maxPhase > 0.4 && maxPhase < 1.0, `Expected valid transport phase in (0.4, 1), got ${maxPhase}`);
});

test('Per-instance isolation: telemetry maps keep distinct device UIDs isolated and resolve timestamps accurately', () => {
  const a = device('jd-echo');
  const b = device('jd-echo');
  assert.notEqual(a.uid, b.uid);

  const mapData: SuiteTelemetryMap = {
    [a.uid]: [
      { kind: 'jd-echo', t: 0.1, dryPeak: 0.8, wetPeakL: 0.4, wetPeakR: 0.1, outPeak: 0.85, leftMs: 250, rightMs: 250 },
      { kind: 'jd-echo', t: 0.5, dryPeak: 0.2, wetPeakL: 0.35, wetPeakR: 0.3, outPeak: 0.45, leftMs: 250, rightMs: 250 },
    ],
    [b.uid]: [
      { kind: 'jd-echo', t: 0.1, dryPeak: 0, wetPeakL: 0, wetPeakR: 0, outPeak: 0, leftMs: 500, rightMs: 500 },
    ],
  };

  const frameA = telemetryAtTime(mapData[a.uid] as EchoTelemetryFrame[], 0.48);
  const frameB = telemetryAtTime(mapData[b.uid] as EchoTelemetryFrame[], 0.48);
  assert.equal(frameA?.leftMs, 250);
  assert.equal(frameA?.wetPeakL, 0.4);
  assert.equal(frameB?.leftMs, 500);
  assert.equal(frameB?.wetPeakL, 0);

  const guardFrames = Array.from({ length: 30 }, (_, idx) => [
    idx >= 12 ? 1.8 : 0.5,
    idx >= 12 ? 0.89 : 0.5,
    idx >= 12 ? 0.49 : 1.0,
    idx / 30,
  ]);
  assert.equal(guardMeterAtTime(guardFrames, 0.45)?.[2], 0.49);
  assert.equal(guardMeterAtTime(guardFrames, 0.05)?.[2], 1.0);
});
