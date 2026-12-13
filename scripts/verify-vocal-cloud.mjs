import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:[0-9]+$/);
test(
  'local V2 Firebase recall, private sample to vocal and production, float R2 audio round trip',
  { timeout: 60000 },
  async () => {
    // Only this test server substitutes identity. The real Firebase client writes to local rules.
    const server = await createServer({
      server: { host: '127.0.0.1', port: 0, hmr: false },
      plugins: [
        {
          name: 'studio-cloud-fixture',
          enforce: 'pre',
          transform(code, id) {
            if (!id.endsWith('/src/firebase/studioCloud.ts')) return;
            return code
              .replaceAll('jd-studio-285', 'demo-studio285')
              .replace(
                'const auth = getAuth(app);',
                `
    import {connectFirestoreEmulator} from 'firebase/firestore/lite'
    const fixture={uid:'alice',email:'info@jamaldrenthe.com',emailVerified:true,getIdToken:async()=>'fixture'}
    const auth={currentUser:fixture}`,
              )
              .replaceAll('onAuthStateChanged(auth, cb)', '(cb(fixture),()=>{})')
              .replace(
                'const db = getFirestore(app);',
                `
    const db = getFirestore(app)
    connectFirestoreEmulator(db,'127.0.0.1',${host.split(':')[1]},{mockUserToken:{sub:'alice',firebase:{sign_in_provider:'google.com'}}})`,
              );
          },
        },
      ],
    });
    let browser, page;
    try {
      await server.listen();
      const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
      browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
      page = await browser.newPage();
      page.setDefaultTimeout(7500);
      const files = new Map();
      const sample = Buffer.alloc(96044);
      sample.write('RIFF');
      sample.writeUInt32LE(sample.length - 8, 4);
      sample.write('WAVEfmt ', 8);
      sample.writeUInt32LE(16, 16);
      sample.writeUInt16LE(1, 20);
      sample.writeUInt16LE(1, 22);
      sample.writeUInt32LE(48000, 24);
      sample.writeUInt32LE(96000, 28);
      sample.writeUInt16LE(2, 32);
      sample.writeUInt16LE(16, 34);
      sample.write('data', 36);
      sample.writeUInt32LE(96000, 40);
      for (let i = 0; i < 48000; i++) sample.writeInt16LE(6700 * Math.sin(i * 0.07), 44 + 2 * i);
      await page.route('**/*', (r) => {
        const req = r.request(),
          url = new URL(req.url());
        if (url.origin === 'http://' + host || url.protocol === 'blob:') return r.continue();
        if (url.origin !== origin) return r.abort();
        if (!url.pathname.startsWith('/api/studio/')) return r.continue();
        if (req.headers().authorization !== 'Bearer fixture') return r.fulfill({ status: 401 });
        if (url.pathname === '/api/studio/samples') {
          if (url.search) return r.fulfill({ contentType: 'audio/wav', body: sample });
          return r.fulfill({
            json: {
              version: 1,
              files: 1,
              packs: 1,
              entries: [{ id: 'a'.repeat(64), path: 'Test/Tone.wav', bytes: sample.length }],
            },
          });
        }
        if (req.method() === 'POST') {
          const id = Date.now() + '-' + crypto.randomUUID() + '.wav';
          files.set(id, req.postDataBuffer());
          return r.fulfill({ json: { id } });
        }
        return r.fulfill({ contentType: 'audio/wav', body: files.get(url.pathname.split('/').pop()) });
      });
      await page.goto(origin);
      const btn = (name) => page.getByRole('button', { name, exact: true });
      const status = (text) => page.locator('footer').getByText(text, { exact: true }).waitFor();
      const sampleTo = async (target) => {
        await btn('Samplepacks').click();
        await btn('Test/Tone.wav').click();
        await page
          .getByRole('dialog', { name: 'Privé samplebibliotheek' })
          .getByRole('button', { name: target, exact: true })
          .click();
      };
      await status('Ready');
      await page.getByLabel('Mix preset').selectOption('JD Legacy Vocal');
      await btn('Midnight Session').click();
      await sampleTo('Vocal Playlist');
      await page.locator('.v-clip').waitFor();
      await btn('Midnight Session').click();
      await btn('Save to Firebase').click();
      await status('Preset synced');
      await page.locator('.v-files input[type=checkbox]').check();
      await btn('Back up session').click();
      await status('Session backed up');
      assert.equal(files.size, 1);
      await btn('New session').click();
      await btn('Midnight Session').click();
      await btn('Load cloud library').click();
      await btn('preset · My vocal').click();
      assert.equal(await page.getByLabel('Mix preset').inputValue(), 'JD Legacy Vocal');
      await btn('Midnight Session').click();
      await btn('session · Midnight Session').click();
      await page.locator('.v-clip canvas').waitFor();
      await btn('Clip').click();
      const [wav] = await Promise.all([page.waitForEvent('download'), btn('Dry WAV').click()]);
      const { readFile } = await import('node:fs/promises');
      assert.deepEqual(await readFile(await wav.path()), [...files.values()][0]);
      await btn('Production').click();
      await sampleTo('Channel Rack');
      await page.locator('[data-active-view=channelRack]').waitFor();
      await sampleTo('Playlist');
      await page.locator('[data-active-view=playlist]').waitFor();
      const saved = await page.evaluate(async () => {
        const { useDawStore } = await import('/src/store/useDawStore.ts');
        const s = useDawStore.getState();
        const row = s.stepRows.find((r) => r.audioAssetId),
          clip = s.playlistClips.find((c) => c.name === 'Tone.wav');
        if (!row || !clip?.audioAssetId) return false;
        return s.saveCurrentProject('R2 test', true).ok;
      });
      assert.ok(saved);
      await page.goto(origin + '/?production');
      await page.locator('[data-active-view]').waitFor();
      const peaks = await page.evaluate(async () => {
        const { useDawStore } = await import('/src/store/useDawStore.ts');
        const { dawAudioEngine } = await import('/src/audio/DawAudioEngine.ts');
        const s = useDawStore.getState();
        const clip = s.playlistClips.find((c) => c.name === 'Tone.wav');
        if (!clip || !s.stepRows.some((r) => r.audioAssetId)) return 0;
        useDawStore.setState({
          playlistClips: [{ ...clip, startBar: 1 }],
          legacyRackInSong: false,
          pianoRollNotes: [],
        });
        const wav = await dawAudioEngine.exportArrangementWav();
        return new Int16Array(await wav.arrayBuffer(), 44).reduce((a, b) => Math.max(a, Math.abs(b)), 0);
      });
      assert.ok(peaks > 0);
    } catch (e) {
      if (page)
        console.log(
          await page
            .locator('footer')
            .innerText({ timeout: 500 })
            .catch(() => ''),
        );
      throw e;
    } finally {
      await browser?.close();
      await server.close();
    }
  },
);
