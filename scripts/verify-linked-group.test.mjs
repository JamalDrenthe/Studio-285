import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
test(
  'Linked MIDI follows the Drums group without changing the saved Production notes',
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
      await page.locator('[data-studio-production]').waitFor();
      const result = await page.evaluate(async () => {
        const { session } = await import('/src/vocal/model.ts');
        const { save, readVocalSession } = await import('/src/vocal/storage.ts');
        const { syncActiveProductionToVocal, openLinkedProduction } =
          await import('/src/vocal/linkedProduction.ts');
        const { useDawStore: store } = await import('/src/store/useDawStore.ts');
        const { createInstrumentInstance } = await import('/src/instruments/catalog.ts');
        const { VocalAudio } = await import('/src/vocal/audio.ts');
        const { dawAudioEngine } = await import('/src/audio/DawAudioEngine.ts');
        const { blank } = await import('/src/suite/spec.ts');
        const p = session();
        p.midiOverlays = [
          {
            name: 'Snare',
            instrument: createInstrumentInstance('jd-chiptune'),
            notes: [[60, 0, 100, 0, 400]],
          },
        ];
        await save(p);
        openLinkedProduction(p);
        const s = store.getState();
        const clip = s.playlistClips.find((c) => c.midi);
        const insert = s.playlistTracks.find((t) => t.id === clip.trackId).mixerInsert;
        const stack = {
          id: 'drums',
          name: 'Drums',
          db: 0,
          kind: 'sum',
          members: ['insert:' + insert],
          mute: false,
        };
        store.setState({
          mixerChannels: s.mixerChannels.map((ch, i) =>
            i === 0 ? { ...ch, jdSuite: { ...blank(), stacks: [stack] } } : ch,
          ),
        });
        store.getState().togglePianoRollNote(67, 1, 1, undefined, clip.id);
        if (!(await syncActiveProductionToVocal())) throw Error('Sync failed');
        const linked = await readVocalSession(p.id);
        const common = linked.sharedMixer;
        if (!common) throw Error('Linked mixer was not synchronized');
        const sharedMaster = common.channels[0];
        if (!sharedMaster.jdSuite?.stacks?.some(s => s.id === stack.id && s.members.includes('insert:' + insert))) throw Error('Shared group route was lost');
        const muted = { ...linked, sharedMixer: { ...common, channels: common.channels.map(ch =>
          ch.id === sharedMaster.id ? { ...ch, jdSuite: { ...ch.jdSuite, stacks: ch.jdSuite.stacks.map(s =>
            s.id === stack.id ? { ...s, mute: true } : s) } } : ch
        ) } };
        const engine = new VocalAudio();
        async function peak(project) {
          const b = await engine.renderMix(project, 0);
          return b.getChannelData(0).reduce((a, b) => Math.max(a, Math.abs(b)), 0);
        }
        const on = await peak(linked),
          off = await peak(muted);
        // Same project/insert graph in Production, including the default
        // enabled wet sends. Use its rendered PCM, not a meter or fake flag.
        const pcmPeak=async ()=>{
          const pcm=new DataView(await (await dawAudioEngine.exportArrangementWav()).arrayBuffer());
          let peak=0; for(let i=44;i+1<pcm.byteLength;i+=2)peak=Math.max(peak,Math.abs(pcm.getInt16(i,true))/32768);
          return peak;
        };
        const productionOn=await pcmPeak();
        const oldChannels=store.getState().mixerChannels;
        let productionOff;
        try {
          store.setState({mixerChannels:muted.sharedMixer.channels});
          productionOff=await pcmPeak();
        } finally {store.setState({mixerChannels:oldChannels});}
        const stored = store
          .getState()
          .savedProjects.find((x) => x.snapshot.vocalSessionId === p.id).snapshot;
        const original = stored.mixerChannels[0].jdSuite.stacks[0].mute;
        openLinkedProduction(linked);
        const after = store.getState();
        return {
          on,
          off,
          productionOn,
          productionOff,
          original,
          pitches: linked.midiOverlays[0].notes.map((n) => n[0]),
          same: after.playlistClips.some((c) => c.id === clip.id),
          notes: after.pianoRollNotes.filter((n) => n.midiClipId === clip.id).length,
        };
      });
      assert.ok(result.on > 0.001 && result.off < 1e-6, JSON.stringify(result));
      assert.ok(result.productionOn>0.001 && result.productionOff<1e-6, JSON.stringify(result));
      assert.equal(result.original, false);
      assert.deepEqual(result.pitches, [60, 67]);
      assert.equal(result.same, true);
      assert.equal(result.notes, 2);
    } finally {
      await browser?.close();
      await vite.close();
    }
  },
);
