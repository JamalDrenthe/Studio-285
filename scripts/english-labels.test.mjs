import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

test('I18N-01 built UI excludes legacy Dutch control labels', async () => {
  const assets = new URL('../dist/assets/', import.meta.url);
  const chunks = (await readdir(assets)).filter(name => name.endsWith('.js'));
  assert.ok(chunks.length, 'Build the studio before checking UI labels');
  const hits = [];
  for (const name of chunks) {
    const source = await readFile(new URL(name, assets), 'utf8');
    // Match compound labels too, but allow words such as "uitsluitend".
    const matches = source.match(/toevoegen|\bsluiten\b|instellingen|kwinten|clipeffecten|speel|accountcentrum|aanmelding controleren|inloggen met gebruikersnaam/gi);
    if (matches) hits.push([name, ...new Set(matches)]);
  }
  assert.deepEqual(hits, []);
});
