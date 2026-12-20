import { test } from 'node:test';
import assert from 'node:assert/strict';
import { device, deviceIds, latency } from '../src/suite/spec';
import { response } from '../src/suite/response';
const ids = deviceIds.filter((id) => id !== 'jd-key');
for (let i = 0; i < ids.length; i += 16)
  test('isolated response fixture ' + i, () => {
    for (const id of ids.slice(i, i + 16)) {
      const d = device(id),
        before = JSON.stringify(d),
        r = response(d);
      assert.equal(JSON.stringify(d), before);
      assert.equal(r.delay, latency(d, 48000));
      assert.ok(
        [r.after.peak, r.after.rms, ...r.after.bands, ...r.after.stereo, ...r.after.shape].every(
          Number.isFinite,
        ),
        id,
      );
      d.enabled = false;
      assert.deepEqual(response(d).after, r.before);
    }
  });
