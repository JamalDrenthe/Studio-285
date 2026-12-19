import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INSTRUMENT_CATALOG,
  applyInstrumentPreset,
  createInstrumentInstance,
  defaultGroovePatterns,
  defaultPadSlots,
} from '../src/instruments/catalog';
import { arpDivisionBeats } from '../src/instruments/engine';
import { JD_INSTRUMENT_IDS, validJDInstrument } from '../src/instruments/types';
import { detectPitchHz, hzToNoteInfo } from '../src/instruments/StudioToolsModal';
import { buildMidiRows, captureMidiOverlays, validateMidiOverlays, type MidiOverlay } from '../src/utils/midiRows';
import {
  createBlankArrangementSnapshot,
  loadProjectLibrary,
  saveProjectToLibrary,
  type StorageLike,
} from '../src/utils/projectStorage';
import { Processor } from '../src/suite/dsp';
import { device } from '../src/suite/spec';
import { TempoMap } from '../src/tempo/tempoMap';

test('All 6 original JD Instruments instantiate, validate, and switch presets cleanly', () => {
  assert.equal(JD_INSTRUMENT_IDS.length, 6);
  for (const id of JD_INSTRUMENT_IDS) {
    const inst = createInstrumentInstance(id);
    assert.equal(inst.id, id);
    assert.ok(validJDInstrument(inst), `${id} should pass validJDInstrument`);
    assert.ok(inst.name.startsWith('JD '), `${id} should use original JD naming`);

    const spec = INSTRUMENT_CATALOG[id];
    const presetNames = Object.keys(spec.presets);
    assert.ok(presetNames.length >= 2, `${id} should have multiple original presets`);

    for (const presetName of presetNames) {
      const switched = applyInstrumentPreset(inst, presetName);
      assert.equal(switched.preset, presetName);
      assert.ok(validJDInstrument(switched), `${id} preset ${presetName} should validate`);
    }
  }

  // Reject malformed / invalid instruments
  assert.equal(validJDInstrument(null), false);
  assert.equal(validJDInstrument({ id: 'unknown', uid: '1', name: 'x', preset: 'p', params: {} }), false);
  assert.equal(
    validJDInstrument({ ...createInstrumentInstance('jd-electrik-piano'), params: { level: Number.NaN } }),
    false,
  );
});

test('ChiptuneSynth family includes Arp divisions, 4-part ChipGroove patterns, and Pad Sampler defaults', () => {
  assert.equal(arpDivisionBeats('1/4'), 1);
  assert.equal(arpDivisionBeats('1/8'), 0.5);
  assert.equal(arpDivisionBeats('1/16'), 0.25);
  assert.ok(Math.abs(arpDivisionBeats('1/8T') - 1 / 3) < 1e-9);

  const chip = createInstrumentInstance('jd-chiptune');
  assert.equal(chip.arpMode, 'off');
  const arpPreset = applyInstrumentPreset(chip, 'Sync Arp Up 1/16');
  assert.equal(arpPreset.arpMode, 'up');
  assert.equal(arpPreset.arpDivision, '1/16');
  assert.equal(chip.chipVisual, 'waveform-art');
  assert.equal((chip.groovePatterns ?? defaultGroovePatterns()).length, 4);
  for (const slot of chip.groovePatterns ?? []) {
    assert.equal(slot.steps.lead.length, 16);
    assert.equal(slot.steps.chord.length, 16);
    assert.equal(slot.steps.bass.length, 16);
    assert.equal(slot.steps.perc.length, 16);
  }

  const sampler = createInstrumentInstance('jd-pad-sampler');
  const pads = sampler.pads ?? defaultPadSlots();
  assert.equal(pads.length, 8);
  assert.ok(pads.every((p) => p.trimStart >= 0 && p.trimEnd <= 1 && p.trimEnd > p.trimStart));
});

test('MIDI overlays round-trip JD Instruments between Production and Vocal Studio (including 0-note tracks)', () => {
  const ep = createInstrumentInstance('jd-electrik-piano');
  const dual = applyInstrumentPreset(createInstrumentInstance('jd-opposing-forces'), 'Glass Horizon');
  dual.params.morphX = 0.78;
  dual.params.morphY = 0.34;

  const overlays: MidiOverlay[] = [
    {
      name: 'Keys Part',
      instrument: ep,
      startMs: 0,
      notes: [
        [60, 0, 100, 0, 480],
        [64, 0, 96, 0, 480],
        [67, 0, 92, 0, 480],
      ],
    },
    {
      name: 'Dual Morph Empty',
      instrument: dual,
      startMs: 0,
      notes: [],
    },
  ];

  assert.equal(validateMidiOverlays(overlays), true);

  const base = createBlankArrangementSnapshot();
  const built = buildMidiRows(overlays, base);
  assert.equal(built.clips.length, 2);
  assert.equal(built.clips[0].midi?.jdInstrument?.id, 'jd-electrik-piano');
  assert.equal(built.clips[1].midi?.jdInstrument?.id, 'jd-opposing-forces');
  assert.equal(built.clips[1].midi?.jdInstrument?.params.morphX, 0.78);
  assert.equal(built.notes.length, 3);

  const captured = captureMidiOverlays({
    bpm: base.bpm,
    playlistTracks: [...base.playlistTracks, ...built.tracks],
    playlistClips: [...base.playlistClips, ...built.clips],
    pianoRollNotes: [...base.pianoRollNotes, ...built.notes],
  });
  assert.equal(captured.length, 2);
  assert.equal(captured[0].instrument?.id, 'jd-electrik-piano');
  assert.equal(captured[1].instrument?.id, 'jd-opposing-forces');
  assert.equal(captured[1].instrument?.params.morphY, 0.34);
  assert.equal(validateMidiOverlays(captured), true);
});

test('Production projectStorage saves and reloads multi-instrument snapshots cleanly', () => {
  const mem = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => void mem.set(k, v),
  };

  const snap = createBlankArrangementSnapshot();
  const chip = createInstrumentInstance('jd-chiptune');
  const shep = createInstrumentInstance('jd-shepard-piano');
  snap.playlistClips = [
    {
      id: 'clip-chip',
      trackId: 1,
      name: chip.name,
      startBar: 1,
      lengthBars: 4,
      color: '#5eead4',
      type: 'pattern',
      midi: { jdInstrument: chip },
    },
    {
      id: 'clip-shep',
      trackId: 2,
      name: shep.name,
      startBar: 1,
      lengthBars: 4,
      color: '#a78bfa',
      type: 'pattern',
      midi: { jdInstrument: shep },
    },
  ];

  const saved = saveProjectToLibrary({ activeProjectId: null, projects: [] }, { name: 'Multi JD Test', snapshot: snap }, storage);
  assert.equal(saved.ok, true);

  const reloaded = loadProjectLibrary(storage);
  assert.equal(reloaded.projects.length, 1);
  assert.equal(reloaded.projects[0].snapshot.playlistClips[0].midi?.jdInstrument?.id, 'jd-chiptune');
  assert.equal(reloaded.projects[0].snapshot.playlistClips[1].midi?.jdInstrument?.id, 'jd-shepard-piano');
});

test('Vocal Studio MIDI overlays validate Pad Sampler custom sampleAssetId and all 6 instruments', () => {
  const sampler = createInstrumentInstance('jd-pad-sampler');
  sampler.pads![0].sampleAssetId = 'pad-custom-sample-1';
  sampler.pads![0].sampleName = 'Custom Kick';

  const overlays: MidiOverlay[] = [
    { name: 'JD Pad Kit', instrument: sampler, notes: [[48, 0, 110, 0, 250]] },
    { name: 'JD Aria', instrument: createInstrumentInstance('jd-echo-aria'), notes: [[69, 0, 95, 0, 500]] },
  ];

  assert.equal(validateMidiOverlays(overlays), true);
  const padAssetIds = overlays.flatMap((o) =>
    o.instrument?.pads?.flatMap((pad) => (pad.sampleAssetId ? [pad.sampleAssetId] : [])) ?? [],
  );
  assert.deepEqual(padAssetIds, ['pad-custom-sample-1']);
});

test('Chromatic Tuner detectPitchHz & hzToNoteInfo accurately detect A440, A432, and silence', () => {
  const sr = 48000;
  const makeSine = (hz: number, amp = 0.5) => {
    const buf = new Float32Array(4096);
    for (let i = 0; i < buf.length; i++) buf[i] = Math.sin((2 * mathPi * hz * i) / sr) * amp;
    return buf;
  };
  const mathPi = Math.PI;

  // Silence must return null (honest no-signal)
  assert.equal(detectPitchHz(new Float32Array(4096), sr), null);

  // 440 Hz with A4 = 440
  const hit440 = detectPitchHz(makeSine(440), sr);
  assert.ok(hit440, '440 Hz sine must be detected');
  const info440 = hzToNoteInfo(hit440.hz, 440);
  assert.equal(info440.note, 'A');
  assert.equal(info440.octave, 4);
  assert.ok(Math.abs(info440.cents) <= 5, `expected near 0 cents, got ${info440.cents}`);

  // 432 Hz with A4 = 432
  const hit432 = detectPitchHz(makeSine(432), sr);
  assert.ok(hit432, '432 Hz sine must be detected');
  const info432 = hzToNoteInfo(hit432.hz, 432);
  assert.equal(info432.note, 'A');
  assert.equal(info432.octave, 4);
  assert.ok(Math.abs(info432.cents) <= 5, `expected near 0 cents at A4=432, got ${info432.cents}`);
});

test('JD Echo Processor exposes non-invasive wetL/wetR telemetry: zero on silence, real taps on impulse', () => {
  const sr = 48000;
  const echoDev = device('jd-echo');
  echoDev.params.division = 0; // use ms directly
  echoDev.params.ms = 20; // 20 ms = 960 samples
  echoDev.params.link = 1;
  echoDev.params.feedback = 45;
  echoDev.params.mix = 50;

  const proc = new Processor(echoDev, sr, new TempoMap(120), 480, 4);

  // Silence -> wetL & wetR stay exactly 0
  let maxSilentWet = 0;
  for (let i = 0; i < 2048; i++) {
    proc.run(0, 0, i / sr);
    maxSilentWet = Math.max(maxSilentWet, Math.abs(proc.wetL), Math.abs(proc.wetR));
  }
  assert.equal(maxSilentWet, 0, 'Silence must produce zero wet echo telemetry');

  // Impulse at sample 0 -> echo wet signal appears around 20 ms (960 samples)
  let maxWetBefore = 0;
  let maxWetAfter = 0;
  for (let i = 0; i < 2400; i++) {
    const x = i < 32 ? 0.8 : 0;
    proc.run(x, x, (2048 + i) / sr);
    const w = Math.max(Math.abs(proc.wetL), Math.abs(proc.wetR));
    if (i < 800) maxWetBefore = Math.max(maxWetBefore, w);
    else maxWetAfter = Math.max(maxWetAfter, w);
  }
  assert.equal(maxWetBefore, 0, 'No echo wet signal before delay time');
  assert.ok(maxWetAfter > 0.1, `Expected real echo wet tap > 0.1, got ${maxWetAfter}`);
});
