import test from 'node:test';
import assert from 'node:assert/strict';
import { session as createSession } from '../src/vocal/model';
import { changes, draft } from '../src/suite/edit';
import { device, isDevice, presets, type DeviceId } from '../src/suite/spec';

test('Multi-effect safety: opening, editing, or bypassing one track plugin does not replace or disable another', () => {
  let session = createSession();
  const track0 = () => session.tracks[0];

  // Add Reverb (jd-space) to track 0
  const spaceDraft = draft(session, track0(), { id: 'jd-space', target: 'insert' });
  session = changes(session, track0(), spaceDraft);

  // Add Delay (jd-echo) to the same track
  const echoDraft = draft(session, track0(), { id: 'jd-echo', target: 'insert' });
  session = changes(session, track0(), echoDraft);

  const devicesAfterAdd = (track0().plugins ?? []).filter(isDevice);
  assert.equal(devicesAfterAdd.length, 2, 'Track should keep both Reverb and Delay');
  const [spaceSlot, echoSlot] = devicesAfterAdd;
  assert.equal(spaceSlot.id, 'jd-space');
  assert.equal(echoSlot.id, 'jd-echo');
  assert.equal(spaceSlot.enabled, true);
  assert.equal(echoSlot.enabled, true);

  // Edit & bypass Reverb — Delay must remain untouched and enabled
  const editSpace = draft(session, track0(), { id: 'jd-space', existing: spaceSlot, target: 'insert' });
  const updatedSpace = {
    ...editSpace,
    d: {
      ...editSpace.d,
      enabled: false,
      params: { ...editSpace.d.params, decay: 3.4, mix: 42 },
    },
  };
  session = changes(session, track0(), updatedSpace);

  const devicesAfterEdit = (track0().plugins ?? []).filter(isDevice);
  assert.equal(devicesAfterEdit.length, 2, 'Editing Reverb must not remove Delay');
  const spaceAfter = devicesAfterEdit.find((d) => d.uid === spaceSlot.uid)!;
  const echoAfter = devicesAfterEdit.find((d) => d.uid === echoSlot.uid)!;
  assert.equal(spaceAfter.enabled, false);
  assert.equal(spaceAfter.params.decay, 3.4);
  assert.equal(echoAfter.enabled, true, 'Delay must stay enabled when Reverb is bypassed');
  assert.deepEqual(echoAfter.params, echoSlot.params, 'Delay params must remain unchanged');
});

test('All existing JD Suite presets instantiate valid devices without altering preset counts', () => {
  const ids: DeviceId[] = ['jd-key', 'jd-clean', 'jd-space', 'jd-echo', 'jd-grid', 'jd-guard'];
  for (const id of ids) {
    const names = Object.keys(presets[id]);
    assert.ok(names.length >= 1, `Expected presets for ${id}`);
    for (const name of names) {
      const d = device(id, name);
      assert.equal(d.id, id);
      assert.equal(d.preset, name);
      assert.equal(d.enabled, true);
    }
  }
  assert.equal(Object.keys(presets['jd-grid']).length, 12, 'TimeGrid must retain all 12 patterns/presets');
});
