import test from 'node:test';
import assert from 'node:assert/strict';
import { blockLane, readBlock, placeBlock } from '../src/suite/effectBlock';
import { device, validRack } from '../src/suite/spec';
import { Processor } from '../src/suite/dsp';
import { TempoMap } from '../src/tempo/tempoMap';
const block = { start: 240, end: 1200, rise: 120, fall: 120, mix: 100 };
test('Effect blocks preserve other automation and reject existing Mix curves', () => {
  const d = device('jd-compressor');
  d.automation = { ratio: { points: [[0, 2]], shape: 'linear' } };
  const a = placeBlock(d, block);
  assert.equal(a.uid, d.uid);
  assert.deepEqual(readBlock(a.automation?.mix), block);
  assert.deepEqual(placeBlock(a), d);
  assert.throws(() => blockLane({ ...block, rise: 1000 }));
  assert.throws(() =>
    placeBlock({ ...d, automation: { mix: { shape: 'linear', points: [[0, 70]] } } }, block),
  );
  assert.equal(
    validRack(
      Array(17)
        .fill(a)
        .map((d, i) => ({ ...d, uid: String(i) })),
    ),
    false,
  );
});
for (const bpm of [90, 150])
  test('Overlapping blocks preserve dry samples, fades and timing at ' + bpm, () => {
    const map = new TempoMap(bpm);
    const units = [0, 480].map((offset) => {
      const d = device('jd-compressor');
      Object.assign(d.params, { ratio: 1, out: -6, mix: 100 });
      return new Processor(
        placeBlock(d, { ...block, start: block.start + offset, end: block.end + offset }),
        48000,
        map,
      );
    });
    let prev = 0.25,
      maximum = 0;
    for (let i = 0; i < Math.ceil(map.ticksToSeconds(1920) * 48000); i++) {
      const time = i / 48000,
        tick = map.secondsToTicks(time);
      let x = 0.25;
      for (const u of units) {
        u.run(x, x, time);
        x = u.l;
      }
      if (tick < 239 || tick > 1681) assert.equal(x, 0.25);
      if (tick > 850 && tick < 1070) assert.ok(Math.abs(x - 0.25 * 10 ** (-12 / 20)) < 1e-6);
      maximum = Math.max(maximum, Math.abs(x - prev));
      prev = x;
    }
    assert.ok(maximum < 0.0002);
  });
import { moveBlock, splitBlock } from '../src/suite/effectBlock';
test('Block movement preserves lengths, split keeps old uid and gives the second part its own uid', () => {
  const a = placeBlock(device('jd-compressor'), block);
  const moved = moveBlock(block, 'move', -900);
  assert.equal(moved.start, 0);
  assert.equal(moved.end, 960);
  assert.equal(moveBlock(block, 'end', -5000).end, 481);
  assert.equal(moveBlock(block, 'start', 5000).start, 959);
  const pair = splitBlock(a, 720);
  assert.equal(pair[0].uid, a.uid);
  assert.notEqual(pair[1].uid, a.uid);
  assert.ok(validRack(pair));
  assert.equal(readBlock(pair[1].automation?.mix)?.start, 720);
  assert.throws(() => splitBlock(a, 260));
});
import { anchorBlock, followClip } from '../src/suite/effectBlock';
test('Clip anchors preserve offsets across clamping, edits and JSON reload', () => {
  const d = anchorBlock(placeBlock(device('jd-compressor'), block), 'take', 480);
  assert.equal(followClip(d, 'other', 4000), d);
  const clamped = followClip(d, 'take', 0);
  assert.equal(readBlock(clamped.automation?.mix)?.start, 0);
  const moved = followClip(JSON.parse(JSON.stringify(clamped)), 'take', 4800);
  assert.equal(readBlock(moved.automation?.mix)?.start, 4560);
  assert.ok(validRack([moved]));
  const resized = placeBlock(moved, { ...block, start: 4700, end: 5800 });
  assert.equal(readBlock(followClip(resized, 'take', 5000).automation?.mix)?.start, 4900);
  assert.equal(followClip(d, 'take').automation?.mix?.anchor, undefined);
});
