import test from 'node:test';
import assert from 'node:assert/strict';
import { indexKey, readIndex, sampleLabel, previewRate } from '../src/components/shared/sampleInfo';
test('private sample annotations survive reopen, ignore bad fields and only sync rhythmic loops', () => {
  const id = 'a'.repeat(64),
    m = { kind: 'loop', star: true, bpm: 100, key: 'C', tags: 'pad', seconds: 9.6 };
  const read = readIndex(JSON.stringify({ [id]: m, other: 123 }));
  assert.deepEqual(read, { [id]: m });
  assert.equal(previewRate(read[id], 120), 1.2);
  assert.equal(previewRate({ ...read[id], kind: 'one shot' }, 120), undefined);
  assert.equal(previewRate(read[id], 400), undefined);
  assert.ok(sampleLabel(read[id]).includes('100 BPM · C · pad · 9.60 s'));
  assert.notEqual(indexKey('one'), indexKey('two'));
  assert.deepEqual(readIndex('invalid'), {});
});
