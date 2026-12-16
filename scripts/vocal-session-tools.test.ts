import test from 'node:test';
import assert from 'node:assert/strict';
import { session, type Clip } from '../src/vocal/model';
import { loopTakes, duplicateSection, sectionSpan } from '../src/vocal/sections';
import { editRegion } from '../src/vocal/regions';
const p = session();
const lead: Clip = {
  id: 'raw',
  track: p.tracks[0].id,
  asset: 'raw',
  name: 'Lead',
  start: 0,
  length: 38.4,
  offset: 0,
  trim: 0,
  muted: false,
  fadeIn: 0.003,
  fadeOut: 0.008,
};
const hook = { id: 'm1', bar: 1, bars: 4, name: 'Hook' };
test('loop takes use one source, four phase aligned offsets, last active. Comp preserves the other takes.', () => {
  const { clips, chosen } = loopTakes([], lead, { start: 0, length: 9.6, passes: 4 }, 48000);
  assert.equal(chosen.id, clips[3].id);
  assert.deepEqual(
    clips.map((c) => c.offset),
    [0, 9.6, 19.2, 28.8],
  );
  assert.equal(clips.filter((c) => c.muted).length, 3);
  const { clips: next, part } = editRegion({ ...p, clips }, clips[1], { start: 0.75, end: 1.75 }, 'compWithFades');
  assert.equal(part.offset, 10.35);
  const [left, word, right] = next.filter((c) => !c.muted).sort((a, b) => a.start - b.start);
  assert.equal(word.id, part.id);
  assert.equal(left.fadeOut, word.fadeIn);
  assert.equal(right.fadeIn, word.fadeOut);
  assert.ok(Math.abs(left.start + left.length - word.start - 0.004) < 1e-8);
  assert.ok(Math.abs(word.start + word.length - right.start - 0.004) < 1e-8);
  assert.ok(Math.abs(right.start + right.length - 9.6) < 1e-8);
  assert.equal(next.filter((c) => c.muted).length, 4);
  assert.ok(next.every((c) => c.asset === 'raw'));
});
test('section copy moves MIDI and automation once. Source offsets stay in the take.', () => {
  const project = { ...p, bpm: 100, clips: [{ ...lead, length: 9.6 }], sections: [hook] };
  project.tracks[0].automation = [{ time: 1, db: 2 }];
  project.midiOverlays = [{ name: 'hook', notes: [[60, 0, 81, 1200, 300]] }];
  const next = duplicateSection(project, hook, 5);
  assert.equal(next.clips[1].start, 9.6);
  assert.equal(next.clips[1].offset, 0);
  assert.equal(next.midiOverlays?.[0].notes[1][3], 10800);
  assert.equal(next.tracks[0].automation[1].time, 10.6);
  assert.equal(
    sectionSpan({ ...project, productionTempo: { timeSignature: { numerator: 3, denominator: 8 } } }, hook).length,
    3.6,
  );
  assert.throws(() => duplicateSection(project, hook, 2));
});
