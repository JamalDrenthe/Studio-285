import test from 'node:test';
import assert from 'node:assert/strict';
import { stemZip } from '../src/audio/stemZip';

test('Cancel during the last render suppresses the complete download', async () => {
  const ctl = new AbortController();
  const render = async () => {
    ctl.abort();
    return new Blob(['wav']);
  };
  await assert.rejects(
    stemZip([{ name: 'last', render }], ctl.signal, () => {}),
    { name: 'AbortError' },
  );
});
test('Reject inconsistent stem lengths before creating the final archive', async () => {
  const jobs = ['first', 'second'].map((name) => ({ name, render: async () => new Blob([name]) }));
  await assert.rejects(
    stemZip(jobs, new AbortController().signal, () => {}),
    /Unequal stem durations/,
  );
});
