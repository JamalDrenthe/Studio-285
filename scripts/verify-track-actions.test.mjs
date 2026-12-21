import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
test(
  'Replace and delete a MIDI track without altering notes or the shared insert',
  { timeout: 60000 },
  async () => {
    const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
    let browser;
    try {
      await vite.listen();
      const origin = 'http://127.0.0.1:' + vite.httpServer.address().port;
      browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--mute-audio'] });
      const page = await browser.newPage({ viewport: { width: 1250, height: 840 } });
      await page.route('**/*', (r) => (r.request().url().startsWith(origin) ? r.continue() : r.abort()));
      await page.goto(origin + '/?production');
      const root = page.locator('[data-studio-production]');
      await root.waitFor();
      page.setDefaultTimeout(7500);
      await page.evaluate(async () => {
        const store = (await import('/src/store/useDawStore.ts')).useDawStore;
        const { device } = await import('/src/suite/spec.ts');
        const { createInstrumentInstance } = await import('/src/instruments/catalog.ts');
        const s = store.getState(),
          track = s.playlistTracks.find((t) => !t.isAutomation);
        const clip = {
          id: 'fixture',
          trackId: track.id,
          name: 'Lead motif',
          startBar: 2,
          lengthBars: 4,
          type: 'pattern',
          color: track.color,
          midi: { jdInstrument: createInstrumentInstance('jd-chiptune') },
        };
        store.setState({
          playlistTracks: s.playlistTracks.map((t) => (t === track ? { ...t, name: 'Fixture' } : t)),
          playlistClips: [clip, { ...clip, id: 'echo', name: 'Reply' }],
          pianoRollNotes: [],
          mixerChannels: s.mixerChannels.map((c) =>
            c.id === track.mixerInsert ? { ...c, jdRack: [device('jd-compressor')], jdAux: { room: 28 } } : c,
          ),
        });
        store.getState().togglePianoRollNote(63, 0, 2, undefined, 'fixture');
      });
      const read = () =>
        page.evaluate(async () => {
          const s = (await import('/src/store/useDawStore.ts')).useDawStore.getState();
          return {
            tracks: s.playlistTracks,
            clips: s.playlistClips,
            notes: s.pianoRollNotes,
            channels: s.mixerChannels,
          };
        });
      const before = await read();
      assert.equal(before.notes.length, 1);
      const click = (name) => page.getByRole('button', { name, exact: true }).click();
      await click('Track actions Fixture');
      await page.getByLabel('Search instruments').fill('Electrik');
      await click('Preview JD Electrik Keys');
      assert.deepEqual(await read(), before);
      await click('Replace with JD Electrik Keys');
      const replaced = await read();
      assert.ok(replaced.clips.every((c) => c.midi.jdInstrument.id === 'jd-electrik-piano'));
      assert.deepEqual(replaced.notes, before.notes);
      assert.deepEqual(replaced.tracks, before.tracks);
      assert.deepEqual(replaced.channels, before.channels);
      assert.deepEqual(
        replaced.clips.map((c) => c.name),
        ['Lead motif', 'Reply'],
      );
      await click('Track actions Fixture');
      await click('Delete track');
      assert.match(await page.getByRole('dialog').innerText(), /2 clips.*1 note/);
      await click('Cancel');
      assert.deepEqual(await read(), replaced);
      await click('Track actions Fixture');
      await click('Delete track');
      await click('Confirm delete');
      const deleted = await read();
      assert.equal(deleted.clips.length + deleted.notes.length, 0);
      assert.deepEqual(deleted.channels, before.channels);
      assert.deepEqual(
        deleted.tracks,
        before.tracks.filter((t) => t.name !== 'Fixture'),
      );
      await page.keyboard.press('Control+z');
      assert.deepEqual(await read(), replaced);
      await page.keyboard.press('Control+z');
      assert.deepEqual(await read(), before);

      await page.evaluate(async () => {
        const store = (await import('/src/store/useDawStore.ts')).useDawStore;
        const { blank } = await import('/src/suite/spec.ts');
        const s = store.getState();
        const channel = s.mixerChannels.find(
          (c) => c.id === s.playlistTracks.find((t) => t.name === 'Fixture').mixerInsert,
        );
        const stack = {
          id: 'music',
          name: 'Music',
          kind: 'folder',
          members: [channel.jdSourceId ?? 'insert:' + channel.id],
          mute: false,
          db: 0,
        };
        store.setState({
          mixerChannels: s.mixerChannels.map((c, i) =>
            i === 0 ? { ...c, jdSuite: { ...blank(), stacks: [stack] } } : c,
          ),
        });
      });
      const folder = await read();
      await page.getByRole('tab', { name: /Channel Rack/ }).click();
      const select = page.getByLabel('Instrument folder and shared insert');
      assert.match(await select.locator('option').nth(1).innerText(), /Music/);
      await select.selectOption({ index: 1 });
      for (const width of [320, 390, 768, 1250]) {
        await page.setViewportSize({ width, height: 840 });
        await select.scrollIntoViewIfNeeded();
        const rect = await select.boundingBox();
        assert.ok(rect && rect.width > 0 && rect.x >= -1 && rect.x + rect.width <= width + 1, JSON.stringify(rect));
      }
      await click('+ JD ChiptuneSynth');
      await click('Sluit instrumentvenster');
      const added = await read();
      assert.equal(
        added.tracks.at(-1).mixerInsert,
        folder.tracks.find((t) => t.name === 'Fixture').mixerInsert,
      );
      assert.deepEqual(added.channels, folder.channels);
      await page.getByRole('tab', { name: /Playlist/ }).click();
      await click('Track actions ' + added.tracks.at(-1).name);
      await click('Replace with JD Electrik Keys');
      const changed = await read();
      assert.equal(changed.clips.at(-1).midi.jdInstrument.id, 'jd-electrik-piano');
      await click('Track actions ' + added.tracks.at(-1).name);
      await click('Delete track');
      await click('Confirm delete');
      assert.deepEqual(await read(), folder);
      for (const expected of [changed, added, folder]) {
        await page.keyboard.press('Control+z');
        assert.deepEqual(await read(), expected);
      }
    } finally {
      await browser?.close();
      await vite.close();
    }
  },
);
