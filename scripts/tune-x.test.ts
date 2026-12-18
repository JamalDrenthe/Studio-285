import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { defaultKey, settings } from '../src/vocal/pitch/model';
import { processPitch, trajectory } from '../src/vocal/pitch/process';
import {
  applyTuneXPreset,
  defaultTuneX,
  detuneToA4,
  harmonyTargetMidi,
  suggestVocalRange,
  toggleAB,
  tuneXToWorkletConfig,
  validTuneX,
} from '../src/vocal/pitch/tuneX';
import { validTrackPlugins } from '../src/vocal/model';

test('Scale vs Fixed harmony intervals match musical expectations', () => {
  const cMajor = { ...defaultKey, root: 0, mode: 'major' as const };
  // C4 (60) + diatonic 3rd (steps=2) in C Major -> E4 (64)
  assert.equal(harmonyTargetMidi(60, { interval: 2, fixedSemi: 4 }, 'scale', 0, 'major', cMajor), 64);
  // D4 (62) + diatonic 3rd (steps=2) in C Major -> F4 (65)
  assert.equal(harmonyTargetMidi(62, { interval: 2, fixedSemi: 4 }, 'scale', 0, 'major', cMajor), 65);
  // D4 (62) + Fixed +4 semitones -> F#4 (66)
  assert.equal(harmonyTargetMidi(62, { interval: 2, fixedSemi: 4 }, 'fixed', 0, 'major', cMajor), 66);
});

test('Detune A4 conversion follows 440 * 2^(cents/1200)', () => {
  assert.ok(Math.abs(detuneToA4(0) - 440) < 1e-9);
  assert.ok(Math.abs(detuneToA4(100) - 440 * Math.pow(2, 1 / 12)) < 1e-6);
  assert.ok(Math.abs(detuneToA4(-100) - 440 * Math.pow(2, -1 / 12)) < 1e-6);
});

test('Classic mode disables Flex, Formant, and Transpose in worklet config while preserving stored Modern values', () => {
  const tx = { ...defaultTuneX(), flex: 65, formantShift: 3, transpose: 5, mode: 'classic' as const };
  const cfg = tuneXToWorkletConfig(tx);
  assert.equal(cfg.classic, true);
  assert.equal(cfg.flex, 0);
  assert.equal(cfg.formantShift, 0);
  assert.equal(cfg.transpose, 0);
  // Stored Modern values remain intact when switching back
  const modernCfg = tuneXToWorkletConfig({ ...tx, mode: 'modern' });
  assert.equal(modernCfg.flex, 65);
  assert.equal(modernCfg.formantShift, 3);
  assert.equal(modernCfg.transpose, 5);
});

test('Presets preserve locked key and A/B toggles cleanly', () => {
  const lockedKey = { ...defaultKey, root: 6, mode: 'minor' as const, locked: true, source: 'Beat' };
  const s0 = defaultTuneX(lockedKey);
  const s1 = applyTuneXPreset(s0, 'Hard Tune');
  assert.equal(s1.key.root, 6);
  assert.equal(s1.key.locked, true);
  assert.equal(s1.mode, 'classic');
  assert.equal(s1.retuneSpeed, 0);

  const sB = toggleAB({ ...s1, retuneSpeed: 35 });
  assert.equal(sB.abSlot, 'B');
  const sA = toggleAB({ ...sB, retuneSpeed: 0 });
  assert.equal(sA.abSlot, 'A');
  assert.equal(sA.retuneSpeed, 35);
});

test('Learn range ignores single-frame octave outliers', () => {
  const frames = [57, 58, 59, 60, 62, 64, 88 /* outlier */, 62, 60, 59, 58, 57, 59, 60, 62];
  const res = suggestVocalRange(frames);
  assert.ok(res);
  assert.ok(res.highMidi <= 66, `Expected outlier filtered out, got ${res.highMidi}`);
  assert.equal(res.suggestedType, 'altoTenor');
});

test('Offline Bypass vs Remove keyboard noteStates behave distinctly on E4', () => {
  const rate = 48000;
  const hop = 480;
  const length = rate;
  // Slightly sharp of E4 (64.25)
  const f0 = Array.from({ length: 100 }, () => 6425);
  const base = {
    v: 1 as const,
    engine: 'JD1' as const,
    rate,
    length,
    hop,
    f0,
    notes: [{ a: 0, b: length, center: 64.25, level: 0.3, auto: true }],
    key: { ...defaultKey, root: 0, mode: 'major' as const },
    params: { ...settings('Hard Tune'), speed: 0, amount: 100 },
    points: [],
    smooth: false,
    mode: 'auto' as const,
    bypass: false,
    range: [0, length] as [number, number],
  };

  const onMove = trajectory({ ...base, noteStates: {} }).move[50];
  const bypassMove = trajectory({ ...base, noteStates: { 64: 1 } }).move[50];
  const removeMove = trajectory({ ...base, noteStates: { 64: 2 } }).move[50];

  // On: pulls 64.25 down toward E4 (64.0) -> negative shift ~ -0.25
  assert.ok(onMove < -0.1, `Expected negative pull to E4, got ${onMove}`);
  // Bypass: leaves pitch untouched -> 0
  assert.equal(bypassMove, 0);
  // Remove: skips E4 and moves up to F4 (65.0) -> positive shift ~ +0.75
  assert.ok(removeMove > 0.4, `Expected upward pull to F4 when E4 removed, got ${removeMove}`);
});

test('Validation accepts jd-tune-x plugin slot and TuneXState v2', () => {
  assert.equal(validTrackPlugins([{ id: 'jd-tune-x', enabled: true }]), true);
  assert.equal(validTuneX(defaultTuneX()), true);
});

test('Live AudioWorklet jd-tune-live detects flat A3 and applies upward correction vs bypass', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'public/worklets/jd-tune-live.js'), 'utf8');
  let ProcessorCtor: any;
  const sandbox = {
    sampleRate: 48000,
    AudioWorkletProcessor: class {
      port = { onmessage: null as any, postMessage: (_: any) => {} };
    },
    registerProcessor: (_name: string, ctor: any) => {
      ProcessorCtor = ctor;
    },
    Float32Array,
    Uint8Array,
    Math,
    Object,
    Array,
  };
  vm.runInNewContext(src, sandbox);
  assert.ok(ProcessorCtor, 'jd-tune-live processor registered');

  const tx = {
    ...defaultTuneX({ ...defaultKey, root: 0, mode: 'chromatic' }),
    retuneSpeed: 0,
    amount: 100,
    flex: 0,
    humanize: 0,
    mix: 100,
  };
  const proc = new ProcessorCtor({ processorOptions: { config: tuneXToWorkletConfig(tx) } });
  const meterEvents: any[] = [];
  proc.port.postMessage = (msg: any) => {
    if (msg?.type === 'meter') meterEvents.push(msg);
  };

  // Feed 0.15s of flat A3 (215 Hz, ~40 cents flat of 220 Hz) in 128-sample blocks
  const fsRate = 48000;
  const freq = 215;
  for (let blk = 0; blk < 56; blk++) {
    const inL = new Float32Array(128);
    const outL = new Float32Array(128);
    const outR = new Float32Array(128);
    for (let i = 0; i < 128; i++) {
      inL[i] = 0.4 * Math.sin((2 * Math.PI * freq * (blk * 128 + i)) / fsRate);
    }
    proc.process([[inL]], [[outL, outR]]);
  }

  const last = meterEvents.at(-1);
  assert.ok(last, 'Expected telemetry meter events from worklet');
  assert.equal(last.status, 'voice');
  assert.ok(last.correctionCents > 20 && last.correctionCents < 60, `Expected ~+40 ct upward pull, got ${last.correctionCents}`);
  assert.ok(last.algoLatencyMs > 0 && last.algoLatencyMs < 35, `Expected low algo latency <35ms, got ${last.algoLatencyMs}`);
});
