import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from '../src/booth/catalog.js';
import { designValue, links, targets } from '../src/booth/mapping';
import { fields, device, validDevice } from '../src/suite/spec';
test('Studio Booth links address valid rack keys and retain visual-only controls', () => {
  assert.equal(catalog.length, 63);
  assert.equal(targets.length, catalog.length);
  assert.equal(targets[48], null);
  assert.equal(targets[2], 'jd-compressor');
  assert.equal(targets[37], 'jd-master-comp');
  const assigned = targets.filter(Boolean);
  assert.equal(assigned.length, new Set(assigned).size);
  assert.equal(assigned.length, 51);
  targets.forEach((id, i) => {
    if (id) assert.ok(links[i]?.some(Boolean), id);
  });
  for (const [index, keys] of Object.entries(links)) {
    const id = targets[+index];
    assert.ok(id);
    const scene = catalog[+index];
    assert.ok(keys.length <= scene.controls.length);
    for (const key of keys.filter(Boolean)) {
      const spec: (typeof fields)[keyof typeof fields][string] = fields[id][key];
      assert.ok(spec, scene.name + ' ' + key);
      if (spec[5]) {
        assert.equal(id, 'jd-dither');
        assert.equal(key, 'bits');
        assert.deepEqual(
          spec[5].map((_, i): number => designValue(id, key, i)),
          [16, 20, 24],
        );
      }
      const d = device(id);
      for (const v of [spec[2], spec[3]]) {
        d.params[key] = v;
        assert.ok(validDevice(d), scene.name + ' ' + key + ' boundary ' + v);
      }
      d.params[key] = spec[1];
      assert.ok(validDevice(d), scene.name + ' ' + key);
    }
  }
});
import { validStacks } from '../src/suite/stacks';
test('stack validation rejects duplicate routing and unsafe gain', () => {
  const s = { id: 'a', kind: 'sum' as const, members: ['drums'], db: 0, mute: false, name: 'Kit' };
  assert.ok(validStacks([s]));
  assert.ok(!validStacks([s, { ...s, id: 'b' }]));
  for (const db of [NaN, Infinity, -100, 11]) assert.ok(!validStacks([{ ...s, db }]));
});
import { possibleKeys } from '../src/suite/detector';
test('Detector choices exclude self and indirect routing loops', () => {
  const graph = [
    { source: 'lead', keys: ['bed'] },
    { source: 'bed', keys: ['drums'] },
    { source: 'drums', keys: [] },
    { source: 'fx', keys: [] },
  ];
  assert.deepEqual([...possibleKeys(graph, 'drums')], ['fx']);
  assert.deepEqual([...possibleKeys(graph, 'bed')], ['drums', 'fx']);
  assert.deepEqual([...possibleKeys(graph, 'lead')], ['bed', 'drums', 'fx']);
});
