import test from 'node:test';
import assert from 'node:assert/strict';
import {
  midiToNoteName,
  midiToFrequency,
  dbToGain,
  snapPitchToScale,
  formatDawTimecode,
  stepTimeWithSwing,
  evaluateAutomationCurve,
  buildChordNotes,
  HARMONIC_WHEEL_CHORDS,
  applyGrooveMutation,
  applyHarmonicVoices,
} from './musicTheory';
import type { StepSequencerRow } from '../types/daw';

test('midi conversions return exact note names and frequencies', () => {
  assert.equal(midiToNoteName(60), 'C4');
  assert.equal(midiToNoteName(69), 'A4');
  assert.ok(Math.abs(midiToFrequency(69) - 440) < 0.001);
  assert.ok(Math.abs(midiToFrequency(60) - 261.6255) < 0.01);
});

test('dbToGain maps 0dB to unity and -40dB to silence', () => {
  assert.equal(dbToGain(0), 1);
  assert.equal(dbToGain(-40), 0);
  assert.ok(Math.abs(dbToGain(-6) - 0.50118) < 0.01);
});

test('snapPitchToScale locks notes into C Minor Pentatonic', () => {
  assert.equal(snapPitchToScale(60), 60); // C4
  assert.equal(snapPitchToScale(63), 63); // D#4 / Eb4
  assert.equal(snapPitchToScale(61), 60); // C#4 snaps to C4
  assert.equal(snapPitchToScale(66), 67); // F#4 snaps to G4
});

test('formatDawTimecode computes bar, beat, ticks and timecode', () => {
  const res = formatDawTimecode(41, 138);
  assert.equal(res.barLabel, 'Bar 41.01.000');
  assert.match(res.timecode, /^\d{2}:\d{2}:\d{2}:\d{2}$/);
});

test('stepTimeWithSwing delays odd steps above 50 percent swing', () => {
  const dur = 0.1;
  assert.equal(stepTimeWithSwing(0, dur, 52), 0);
  assert.equal(stepTimeWithSwing(1, dur, 50), 0.1);
  assert.ok(stepTimeWithSwing(1, dur, 65) > 0.1);
});

test('evaluateAutomationCurve smoothly interpolates between control points', () => {
  const pts = [
    { bar: 1, value: 0.2 },
    { bar: 41, value: 0.8 },
  ];
  assert.equal(evaluateAutomationCurve(pts, 1), 0.2);
  assert.equal(evaluateAutomationCurve(pts, 41), 0.8);
  assert.ok(Math.abs(evaluateAutomationCurve(pts, 21) - 0.5) < 0.001);
});

test('buildChordNotes creates polyphonic chord stack with label', () => {
  const notes = buildChordNotes(HARMONIC_WHEEL_CHORDS[0], 8, 8, 0.8);
  assert.equal(notes.length, 5);
  assert.equal(notes[0].chordLabel, 'C Minor 9');
  assert.equal(notes[0].pitch, 60);
});

test('applyGrooveMutation roll populates final 8 steps with rising velocities', () => {
  const row: StepSequencerRow = {
    id: 'k1',
    name: 'KICK',
    shortName: 'KICK',
    color: '#ff6b2b',
    category: 'drums',
    mixerInsert: 2,
    muted: false,
    volume: 0.9,
    pan: 0,
    icon: 'kick',
    synthType: 'kick',
    steps: Array(32).fill(false),
    velocities: Array(32).fill(0.5),
    pitches: Array(32).fill(0),
  };
  const rolled = applyGrooveMutation(row, 'roll', 1);
  for (let i = 24; i < 32; i++) {
    assert.equal(rolled.steps[i], true);
  }
  assert.ok(rolled.velocities[31] > rolled.velocities[24]);
});

test('applyHarmonicVoices adds 3rd/5th/7th harmony voices cleanly', () => {
  const base = buildChordNotes(HARMONIC_WHEEL_CHORDS[0], 0, 4, 0.8).map((n) => ({ ...n, pitch: n.pitch + 12 }));
  const harmonized = applyHarmonicVoices(base, 0.7, 0.6, 0);
  assert.ok(harmonized.length > base.length);
  assert.ok(harmonized.some((n) => n.id.startsWith('harm_3rd_')));
  assert.ok(harmonized.some((n) => n.id.startsWith('harm_5th_')));
  assert.ok(!harmonized.some((n) => n.id.startsWith('harm_7th_')));
});
