import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frozenTrack } from '../src/vocal/freeze';
import { track, type Track, validTrackPlugins } from '../src/vocal/model';
import { defaultTuneX } from '../src/vocal/pitch/tuneX';
import { device, isDevice } from '../src/suite/spec';
import { blockLane } from '../src/suite/effectBlock';

test('Freeze bypasses printed harmony and preserves independent live block automation', () => {
  const source: Track = track('Lead', 0, 'JD Legacy Vocal');
  const tune = defaultTuneX();
  tune.bypass = false;
  tune.harmony.enabled = true;
  source.tuneX = tune;
  const devices = ['take', 'elsewhere'].map((clip) => {
    const d = device('jd-compressor');
    d.automation = {
      mix: {
        ...blockLane({ start: 60, end: 900, rise: 20, fall: 20, mix: 80 }),
        anchor: { clip, offset: 60 },
      },
    };
    return d;
  });
  source.plugins = [{ id: 'jd-tune-x', enabled: true }, ...devices];
  const before = structuredClone(source);
  const copy = frozenTrack(source, 'take', 'printed');
  assert.deepEqual(source, before);
  assert.notEqual(copy.id, source.id);
  assert.equal(copy.mix.legacy, false);
  assert.equal(copy.tuneX?.bypass, true);
  assert.equal(copy.plugins?.[0].enabled, false);
  assert.ok(validTrackPlugins(copy.plugins));
  const slots = copy.plugins.filter(isDevice);
  assert.equal(slots.length, 2);
  assert.notEqual(slots[0].uid, devices[0].uid);
  assert.deepEqual(slots[0].automation?.mix.anchor, { clip: 'printed', offset: 60 });
  assert.equal(slots[1].automation?.mix.anchor, undefined);
  assert.deepEqual(slots[1].automation?.mix.points, devices[1].automation?.mix.points);
});
