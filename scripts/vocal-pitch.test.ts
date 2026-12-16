import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as sonare from '@libraz/libsonare';
import { song } from './vocal-fixture.mjs';
import { analyze, findKeys } from '../src/vocal/pitch/analyze';
import { processPitch } from '../src/vocal/pitch/process';
import { validPitch, settings, nearest, defaultKey } from '../src/vocal/pitch/model';
import { audioMidi, midiBytes, follow, harmony } from '../src/vocal/pitch/melody';
import { session, type Clip } from '../src/vocal/model';
import { fragment } from '../src/vocal/regions';
import { readMidi } from '../src/utils/midiImport';
import { vocalToProduction, productionToVocal } from '../src/vocal/sharedArrangement';

await sonare.init({ wasmBinary: readFileSync(new URL(import.meta.resolve('@libraz/libsonare/wasm'))) });
const p = session(),
  rate = 48000,
  { voice, left } = song(rate);
const clip: Clip = {
  id: 'voice',
  asset: 'raw',
  track: p.tracks[0].id,
  name: 'Lead',
  start: 0,
  offset: 0,
  length: 4,
  trim: 0,
  muted: false,
  fadeIn: 0,
  fadeOut: 0,
};
const d = analyze(voice, rate);
test('WASM detects C major and three voiced regions. Validate the installed APIs.', () => {
  assert.equal(d.notes.length, 3);
  assert.ok(validPitch(d));
  assert.equal(findKeys(left, rate, 'Beat')[0].mode, 'major');
  assert.equal(findKeys(left, rate, 'Beat')[0].root, 0);
  assert.equal(nearest(60, { ...defaultKey, mode: 'major' }, 2), 64);
  assert.throws(() => harmony(p, clip, d, 0, d.length, 'Third up'), /seven note/);
  assert.equal(
    harmony(p, clip, { ...d, key: { ...defaultKey, mode: 'major' } }, 0, d.length, 'Third up').pitchKey?.mode,
    'major',
  );
  for (const name of [
    'autoTune',
    'pitchCorrectTimevarying',
    'pitchShift',
    'renderNotes',
    'assignNoteTargets',
    'noteTargetsFromSmf',
  ] as const)
    assert.equal(typeof sonare[name], 'function');
  assert.ok(!validPitch({ ...d, points: [[3, NaN]] }));
  assert.ok(!validPitch({ ...d, notes: [{ ...d.notes[0], b: Infinity }] }));
  assert.equal(findKeys(new Float32Array(48000), rate, 'Silence').length, 0);
  assert.equal(analyze(new Float32Array(48000), rate).notes.length, 0);
});
test('bypass and zero amount are sample identical, edits respect selection and immutable source', () => {
  const original = voice.slice(),
    settings0 = { ...settings(), amount: 0 };
  const auto = { ...d, notes: d.notes.map((n) => ({ ...n, auto: true })) };
  for (const doc of [
    { ...auto, bypass: true },
    { ...auto, params: settings0 },
  ]) {
    assert.deepEqual(processPitch([voice], doc, rate)[0], voice);
  }
  const edited = processPitch([voice], { ...auto, range: [77000, 105000] }, rate)[0];
  assert.deepEqual(edited.slice(0, 77000), voice.slice(0, 77000));
  assert.deepEqual(edited.slice(105000), voice.slice(105000));
  assert.notDeepEqual(edited, voice);
  assert.deepEqual(voice, original);
});
test('WASM pYIN to SMF, back to just one word, harmony and linked arrangement', () => {
  const midi = audioMidi(d, p, clip, 0, d.length),
    bytes = midiBytes(p, midi);
  assert.deepEqual(
    readMidi(bytes.buffer).map((n) => n.pitch),
    [57, 60, 64],
  );
  const targets = sonare.noteTargetsFromSmf({ data: bytes });
  assert.equal(targets.length, 3);
  const { f0, voicedFlag } = sonare.pitchPyin(voice, rate, { hopLength: d.hop });
  const notes = sonare.extractNotes(voice, rate, { f0Hz: f0, voiced: voicedFlag, frameRate: 100 });
  const assigned = sonare.assignNoteTargets({ notes, sampleRate: rate, targets });
  assert.equal(assigned.assignedCount, 3);
  const render = sonare.renderNotes(voice, rate, { notes: assigned.notes });
  assert.equal(render.length, voice.length);
  midi.notes[1][0] += 2;
  const result = follow(d, p, clip, 0, d.length, midi);
  assert.equal(result.matched, 3);
  assert.deepEqual(
    result.doc.notes.map((n) => n.midi),
    [undefined, 62, undefined],
  );
  for (const mode of ['pitch', 'midi'] as const) {
    const next = processPitch([voice], { ...result.doc, mode, params: settings('Hard Tune') }, rate)[0];
    assert.deepEqual(next.slice(0, d.notes[1].a), voice.slice(0, d.notes[1].a));
    assert.deepEqual(next.slice(d.notes[1].b), voice.slice(d.notes[1].b));
    const center = analyze(next, rate).notes.find((n) => n.a < rate * 1.9 && n.b > rate * 1.9)?.center;
    console.log({ mode, center });
    assert.ok(center && Math.abs(center - 62) < 0.15);
  }
  const h = harmony({ ...p, clips: [clip] }, clip, result.doc, 0, d.length, 'MIDI');
  assert.equal(h.clips.length, 2);
  assert.equal(h.clips[0].pitch, undefined);
  const recalled = productionToVocal(JSON.parse(JSON.stringify(vocalToProduction(h))), h);
  assert.equal(recalled.clips[1].pitch?.notes[1].midi, 62);
  const part = fragment(recalled.clips[1], { start: 1.3, end: 2.6 });
  assert.ok(part.pitch!.notes[1].a > part.offset * rate);
});
test('absolute graph to relative interval, locked targets and tempo ramps', () => {
  const n = d.notes[1],
    curve = {
      ...d,
      mode: 'graph' as const,
      points: [
        [n.a, 63],
        [n.b, 63],
      ] as [number, number][],
    };
  const y = processPitch([voice], curve, rate)[0];
  assert.ok(Math.abs(analyze(y, rate).notes[1].center - 63) < 0.15);
  const locked = { ...curve, notes: d.notes.map((v) => ({ ...v, locked: true })) };
  assert.deepEqual(processPitch([voice], locked, rate)[0], voice);
  const project = {
    ...p,
    productionTempo: {
      timeSignature: { numerator: 3, denominator: 8 },
      tempoMap: [
        { startTick: 0, bpm: 96, curve: 'linear' as const },
        { startTick: 5000, bpm: 122 },
      ],
    },
  };
  const shifted = { ...clip, start: 1, offset: 0.06 };
  const midi = audioMidi(d, project, shifted, 0, d.length);
  assert.equal(follow(d, project, shifted, 0, d.length, midi).matched, 3);
});
for (const sr of [44100, 48000])
  test('full pitch and stereo at ' + sr, () => {
    const { voice } = song(sr),
      d = analyze(voice, sr);
    for (const mode of ['pitch', 'auto'] as const) {
      const doc = { ...d, mode, params: settings('Hard Tune'), notes: d.notes.map((n) => ({ ...n, auto: true })) };
      const [x, y] = processPitch([voice, voice.map((v) => v * 0.5)], doc, sr);
      assert.equal(x.length, voice.length);
      assert.ok(x.every((v, i) => Number.isFinite(v) && Math.abs(v * 0.5 - y[i]) < 1e-5));
      const measured = analyze(x, sr);
      const errors = measured.notes
        .map((n) => Math.abs(n.center - Math.round(n.center)) * 100)
        .sort((a, b) => a - b);
      console.log({ sr, mode, errors, unvoiced: d.f0.filter((x) => !x).length });
      assert.ok(errors.length >= 3 && errors[1] <= 10);
    }
  });
