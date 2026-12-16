import test from 'node:test';
import assert from 'node:assert/strict';
import { midiTake } from '../src/vocal/pitch/capture';
test('MIDI take filters controls, pairs channels and zero velocity and releases held notes at stop', () => {
  const t = midiTake((ms) => 2000 + ms * 1.25);
  for (const [status, n, v, at] of [
    [176, 1, 1, 100],
    [128, 61, 1, 500],
    [144, 62, 98, 900],
    [145, 62, 85, 1100],
    [144, 62, 0, 1300],
    [145, 62, 84, 1500],
  ])
    t.event(new Uint8Array([status, n, v]), at);
  assert.deepEqual(t.finish(1900), [
    [62, 0, 98, 2000, 500],
    [62, 1, 85, 2250, 500],
    [62, 1, 84, 2750, 500],
  ]);
  assert.throws(() => midiTake((t) => t).finish(3000), /No MIDI notes/);
});
