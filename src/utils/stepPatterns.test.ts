import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_PLAYLIST_TRACKS, INITIAL_STEP_ROWS } from '../data/demoProject';
import type { PlaylistClip, StepPattern } from '../types/daw';
import { copyStepRows, getPatternHits } from './stepPatterns';

const row = { ...INITIAL_STEP_ROWS[0], steps: Array(32).fill(false) };
row.steps[0] = true;
row.steps[17] = true;
const pattern: StepPattern = { id: 'one', name: 'Binary', rows: [row] };
const clip: PlaylistClip = { id: 'first', type: 'pattern', patternId: 'one', startBar: 3, lengthBars: 4, trackId: 1, name: 'Binary', color: '#18d8f0' };
const hits = (step: number, clips = [clip], tracks = INITIAL_PLAYLIST_TRACKS) => getPatternHits(step, clips, tracks, [pattern]);

test('reusable clips play relative to their playlist position, repeated within bounds', () => {
  assert.deepEqual(hits(31), []);
  assert.equal(hits(32)[0].step, 0);
  assert.equal(hits(49)[0].step, 17);
  assert.equal(hits(64)[0].step, 0);
  assert.deepEqual(hits(96), []);
  assert.equal(hits(112, [clip, { ...clip, id: 'second', startBar: 8 }])[0].step, 0);
});

test('split clips keep the original pattern phase', () => {
  const split = { ...clip, startBar: 4, lengthBars: 1, patternOffsetSteps: 16 };
  assert.deepEqual(hits(48, [split]), []);
  assert.equal(hits(49, [split])[0].step, 17);
});

test('muted clips and tracks and non-solo tracks are silent', () => {
  assert.deepEqual(hits(32, [{ ...clip, muted: true }]), []);
  assert.deepEqual(hits(32, [clip], INITIAL_PLAYLIST_TRACKS.map((t) => t.id === 1 ? { ...t, muted: true } : t)), []);
  assert.deepEqual(hits(32, [clip], INITIAL_PLAYLIST_TRACKS.map((t) => t.id === 2 ? { ...t, solo: true } : t)), []);
  assert.deepEqual(hits(32, [{ ...clip, patternId: 'missing' }]), []);
});

test('copying a pattern isolates editable rack steps, velocity and pitch', () => {
  const clone = copyStepRows([row]);
  clone[0].steps[0] = false;
  clone[0].velocities[0] = 0.13;
  clone[0].pitches[0] = -12;
  assert.equal(row.steps[0], true);
  assert.notEqual(clone[0].velocities[0], row.velocities[0]);
  assert.notEqual(clone[0].pitches[0], row.pitches[0]);
});

test('Rack row solo in a saved pattern does not change independent row mutes',()=>{
  const rows=[row,{...row,id:'other',solo:true},{...row,id:'muted-solo',solo:true,muted:true}];
  const result=getPatternHits(32,[clip],INITIAL_PLAYLIST_TRACKS,[{...pattern,rows}]);
  assert.deepEqual(result.map(h=>h.row.id),['other']);
  assert.equal(rows[0].muted,row.muted);
});
