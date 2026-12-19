import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CircleDot,
  Disc3,
  Keyboard,
  Play,
  SlidersHorizontal,
  Square,
  Upload,
  VolumeX,
  X,
} from 'lucide-react';
import { StudioKnob } from '../components/shared/StudioKnob';
import { midiToNoteName } from '../utils/musicTheory';
import {
  INSTRUMENT_CATALOG,
  applyInstrumentPreset,
  createInstrumentInstance,
  defaultGroovePatterns,
  defaultPadSlots,
} from './catalog';
import { LiveInstrumentSession, type SampleBufferResolver } from './engine';
import {
  JD_INSTRUMENT_IDS,
  type ArpDivision,
  type ArpMode,
  type ChipWave,
  type GroovePartId,
  type JDInstrumentId,
  type JDInstrumentInstance,
} from './types';
import './instruments.css';

export type RecordedInstrumentNote = {
  pitch: number;
  velocity: number;
  startSec: number;
  durationSec: number;
};

export type SampleOption = {
  id: string;
  name: string;
};

export type InstrumentWindowProps = {
  initial: JDInstrumentInstance;
  bpm: number;
  titleContext: string;
  getAudioHost: () => Promise<{ ctx: AudioContext; dest: AudioNode }>;
  sampleResolver?: SampleBufferResolver;
  availableSamples?: SampleOption[];
  onImportSampleFile?: (file: File) => Promise<{ id: string; name: string } | undefined>;
  onChange: (next: JDInstrumentInstance) => void;
  onRecordNotes?: (notes: RecordedInstrumentNote[], inst: JDInstrumentInstance) => void;
  onCommitGrooveToMidi?: (inst: JDInstrumentInstance) => void;
  onClose: () => void;
};

// Computer keyboard layout (2 rows -> 13 semitones starting at baseOctave)
const KEY_MAP: Record<string, number> = {
  KeyA: 0,
  KeyW: 1,
  KeyS: 2,
  KeyE: 3,
  KeyD: 4,
  KeyF: 5,
  KeyT: 6,
  KeyG: 7,
  KeyY: 8,
  KeyH: 9,
  KeyU: 10,
  KeyJ: 11,
  KeyK: 12,
  KeyO: 13,
  KeyL: 14,
};

const WHITE_OFFSETS = [0, 2, 4, 5, 7, 9, 11];
const BLACK_MAP: Record<number, number> = { 0: 1, 1: 3, 3: 6, 4: 8, 5: 10 };

export const InstrumentWindow: React.FC<InstrumentWindowProps> = ({
  initial,
  bpm,
  titleContext,
  getAudioHost,
  sampleResolver,
  availableSamples = [],
  onImportSampleFile,
  onChange,
  onRecordNotes,
  onCommitGrooveToMidi,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [inst, setInst] = useState<JDInstrumentInstance>(initial);
  const [octave, setOctave] = useState(4);
  const [activeNotes, setActiveNotes] = useState<number[]>([]);
  const [midiStatus, setMidiStatus] = useState('Web MIDI: klaar');
  const [recording, setRecording] = useState(false);
  const [recordedCount, setRecordedCount] = useState(0);
  const [groovePlaying, setGroovePlaying] = useState(false);
  const [groovePlayStep, setGroovePlayStep] = useState(-1);
  const [selectedPadIdx, setSelectedPadIdx] = useState(0);
  const [hitPadIdx, setHitPadIdx] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState('Klaar · speel via toetsenbord, touch of Web MIDI');

  const sessionRef = useRef<LiveInstrumentSession | null>(null);
  const hostInitRef = useRef<Promise<LiveInstrumentSession> | null>(null);
  const lifecycleRef = useRef(0);
  const pendingNotes = useRef(new Map<number, symbol>());
  const keyboardNotes = useRef(new Map<string, number>());
  const instRef = useRef(inst);
  instRef.current = inst;
  const bpmRef = useRef(bpm);
  bpmRef.current = bpm;

  // MIDI recording state
  const recStartRef = useRef(0);
  const recOpenNotesRef = useRef<Map<number, { startSec: number; velocity: number }>>(new Map());
  const recCapturedRef = useRef<RecordedInstrumentNote[]>([]);
  const recordingRef = useRef(false);
  recordingRef.current = recording;

  // Real-signal visualizer canvas ref (Chiptune Waveform Art / Retro Display)
  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const commit = (next: JDInstrumentInstance) => {
    setInst(next);
    onChange(next);
    sessionRef.current?.update(next, bpmRef.current);
  };

  const ensureSession = async (): Promise<LiveInstrumentSession> => {
    if (sessionRef.current) return sessionRef.current;
    if (!hostInitRef.current) {
      const lifecycle = lifecycleRef.current;
      hostInitRef.current = getAudioHost().then(({ ctx, dest }) => {
        if (lifecycleRef.current !== lifecycle || !dialogRef.current?.open) {
          throw new DOMException('Instrument editor is closed.', 'AbortError');
        }
        const s = new LiveInstrumentSession(ctx, dest, instRef.current, bpmRef.current, sampleResolver, {
          onGrooveStep: setGroovePlayStep,
          onActiveNotesChange: setActiveNotes,
        });
        sessionRef.current = s;
        return s;
      }).catch((error) => {
        if (lifecycleRef.current === lifecycle) hostInitRef.current = null;
        throw error;
      });
    }
    return hostInitRef.current;
  };

  const handleNoteOn = (pitch: number, velocity = 0.85) => {
    const p = Math.max(0, Math.min(127, Math.round(pitch)));
    const attack = Symbol();
    pendingNotes.current.set(p, attack);
    void ensureSession().then((s) => {
      if (pendingNotes.current.get(p) === attack) s.noteOn(p, velocity);
    }).catch((error) => {
      if (pendingNotes.current.get(p) === attack) pendingNotes.current.delete(p);
      if (error?.name !== 'AbortError' && dialogRef.current?.open) setStatusMsg('Audio kon niet worden gestart.');
    });
    if (recordingRef.current) {
      const nowSec = Math.max(0, (performance.now() - recStartRef.current) / 1000);
      recOpenNotesRef.current.set(p, { startSec: nowSec, velocity });
    }
  };

  const handleNoteOff = (pitch: number) => {
    const p = Math.max(0, Math.min(127, Math.round(pitch)));
    pendingNotes.current.delete(p);
    sessionRef.current?.noteOff(p);
    if (recordingRef.current) {
      const open = recOpenNotesRef.current.get(p);
      if (open) {
        recOpenNotesRef.current.delete(p);
        const endSec = Math.max(open.startSec + 0.06, (performance.now() - recStartRef.current) / 1000);
        recCapturedRef.current.push({
          pitch: p,
          velocity: open.velocity,
          startSec: open.startSec,
          durationSec: endSec - open.startSec,
        });
        setRecordedCount(recCapturedRef.current.length);
      }
    }
  };

  const handlePanic = () => {
    pendingNotes.current.clear();
    keyboardNotes.current.clear();
    sessionRef.current?.allNotesOff();
    setGroovePlaying(false);
    setGroovePlayStep(-1);
    setStatusMsg('Alle stemmen gestopt (Panic / All Notes Off)');
  };

  const toggleRecording = () => {
    if (!recording) {
      recStartRef.current = performance.now();
      recOpenNotesRef.current.clear();
      recCapturedRef.current = [];
      setRecordedCount(0);
      setRecording(true);
      setStatusMsg('MIDI-opname actief · speel noten en klik opnieuw om op te slaan in Piano Roll / Project');
    } else {
      // Flush any still-held notes so nothing is lost or stuck
      const endSec = (performance.now() - recStartRef.current) / 1000;
      recOpenNotesRef.current.forEach((open, pitch) => {
        recCapturedRef.current.push({
          pitch,
          velocity: open.velocity,
          startSec: open.startSec,
          durationSec: Math.max(0.12, endSec - open.startSec),
        });
      });
      recOpenNotesRef.current.clear();
      setRecording(false);
      const captured = recCapturedRef.current.slice();
      if (captured.length && onRecordNotes) {
        onRecordNotes(captured, instRef.current);
        setStatusMsg(`${captured.length} MIDI-no(o)t(en) opgenomen in het project & Piano Roll.`);
      } else {
        setStatusMsg('Opname gestopt (geen noten ontvangen).');
      }
    }
  };

  // Modal lifecycle + strict cleanup (zero stuck notes on close/blur/hidden!)
  useEffect(() => {
    const el = dialogRef.current;
    if (el && !el.open) el.showModal();
    const onBlur = () => {
      [...pendingNotes.current.keys()].forEach(handleNoteOff);
      pendingNotes.current.clear();
      keyboardNotes.current.clear();
      sessionRef.current?.allNotesOff();
    };
    const onVis = () => {
      if (document.hidden) {
        onBlur();
        setGroovePlaying(false);
      }
    };
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVis);
      lifecycleRef.current++;
      pendingNotes.current.clear();
      keyboardNotes.current.clear();
      sessionRef.current?.dispose();
      sessionRef.current = null;
      hostInitRef.current = null;
      if (el?.open) el.close();
    };
  }, []);

  useEffect(() => {
    sessionRef.current?.update(inst, bpm);
  }, [inst, bpm]);

  // Computer keyboard polyphonic play
  useEffect(() => {
    const pressed = keyboardNotes.current;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'KeyZ') {
        setOctave((o) => Math.max(1, o - 1));
        return;
      }
      if (e.code === 'KeyX') {
        setOctave((o) => Math.min(6, o + 1));
        return;
      }
      if (instRef.current.id === 'jd-pad-sampler' && /^Digit[1-8]$/.test(e.code)) {
        const idx = Number(e.code.slice(5)) - 1;
        if (!pressed.has(e.code)) {
          const pads = instRef.current.pads ?? defaultPadSlots();
          const pad = pads[idx];
          if (pad) {
            pressed.set(e.code, pad.midiNote);
            setSelectedPadIdx(idx);
            setHitPadIdx(idx);
            handleNoteOn(pad.midiNote, 0.9);
            window.setTimeout(() => setHitPadIdx((cur) => (cur === idx ? null : cur)), 130);
          }
        }
        return;
      }
      const semi = KEY_MAP[e.code];
      if (semi === undefined || e.repeat || pressed.has(e.code)) return;
      e.preventDefault();
      const pitch = (octave + 1) * 12 + semi;
      pressed.set(e.code, pitch);
      handleNoteOn(pitch, 0.85);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const pitch = pressed.get(e.code);
      if (pitch === undefined) return;
      pressed.delete(e.code);
      handleNoteOff(pitch);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [octave]);

  // Web MIDI API input support
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.requestMIDIAccess) {
      setMidiStatus('Web MIDI niet ondersteund');
      return;
    }
    let mounted = true;
    let access: MIDIAccess | null = null;
    const onMessage = (ev: MIDIMessageEvent) => {
      const data = ev.data;
      if (!data || data.length < 2) return;
      const status = data[0] & 0xf0;
      const note = data[1];
      const vel = data.length >= 3 ? data[2] : 0;
      if (status === 0x90 && vel > 0) handleNoteOn(note, vel / 127);
      else if (status === 0x80 || (status === 0x90 && vel === 0)) handleNoteOff(note);
    };
    navigator
      .requestMIDIAccess()
      .then((acc) => {
        if (!mounted) return;
        access = acc;
        const bind = () => {
          setMidiStatus(`Web MIDI: ${acc.inputs.size} input(s)`);
          acc.inputs.forEach((inp) => {
            inp.onmidimessage = onMessage;
          });
        };
        bind();
        acc.onstatechange = bind;
      })
      .catch(() => {
        if (mounted) setMidiStatus('Web MIDI: geen toegang');
      });
    return () => {
      mounted = false;
      access?.inputs.forEach((inp) => {
        inp.onmidimessage = null;
      });
    };
  }, []);

  // Real-signal visualizer loop for ChiptuneSynth (Waveform Art & Retro Display)
  useEffect(() => {
    if (inst.id !== 'jd-chiptune') return;
    let raf = 0;
    const timeBuf = new Float32Array(256);
    const freqBuf = new Uint8Array(128);
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const draw = () => {
      if (document.hidden) {
        raf = 0;
        return;
      }
      const canvas = scopeCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);
          const analyser = sessionRef.current?.analyser;
          let peak = 0;
          if (analyser) {
            analyser.getFloatTimeDomainData(timeBuf);
            for (let i = 0; i < timeBuf.length; i++) peak = Math.max(peak, Math.abs(timeBuf[i]));
          }

          if ((instRef.current.chipVisual ?? 'waveform-art') === 'waveform-art') {
            // Waveform Art: luminous real oscilloscope trace + harmonic grid
            ctx.strokeStyle = 'rgba(94, 234, 212, 0.12)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, h / 2);
            ctx.lineTo(w, h / 2);
            ctx.stroke();

            if (analyser && peak > 0.001) {
              ctx.strokeStyle = '#5eead4';
              ctx.lineWidth = 2.2;
              ctx.beginPath();
              for (let i = 0; i < timeBuf.length; i++) {
                const x = (i / (timeBuf.length - 1)) * w;
                const y = h / 2 - timeBuf[i] * (h * 0.44);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              ctx.stroke();
            } else {
              ctx.fillStyle = '#64748b';
              ctx.font = '11px ui-monospace, monospace';
              ctx.textAlign = 'center';
              ctx.fillText('WAVEFORM ART · Geen signaal (speel een noot of start ChipGroove)', w / 2, h / 2 + 4);
            }
          } else {
            // Retro Display: pixel-matrix real FFT spectrum + chip status HUD
            if (analyser) analyser.getByteFrequencyData(freqBuf);
            const cols = 32;
            const rows = 10;
            const cw = w / cols;
            const rh = (h - 20) / rows;
            let hasSpec = false;
            for (let c = 0; c < cols; c++) {
              const val = analyser ? freqBuf[c] / 255 : 0;
              if (val > 0.02) hasSpec = true;
              const litRows = Math.round(val * rows);
              for (let r = 0; r < rows; r++) {
                const lit = r < litRows;
                ctx.fillStyle = lit
                  ? r >= 8
                    ? '#fbbf24'
                    : r >= 5
                      ? '#38bdf8'
                      : '#5eead4'
                  : 'rgba(30, 41, 59, 0.5)';
                ctx.fillRect(c * cw + 2, h - 18 - (r + 1) * rh + 2, cw - 4, rh - 3);
              }
            }
            ctx.fillStyle = hasSpec ? '#5eead4' : '#64748b';
            ctx.font = '10px ui-monospace, monospace';
            ctx.textAlign = 'left';
            ctx.fillText(
              `RETRO DISPLAY · WAVE ${(instRef.current.chipWave ?? 'pulse25').toUpperCase()} · ARP ${(instRef.current.arpMode ?? 'off').toUpperCase()} · ${bpmRef.current} BPM${hasSpec ? ' · LIVE' : ' · GEEN SIGNAAL'}`,
              8,
              h - 5,
            );
          }
        }
      }
      if (!reduced) raf = requestAnimationFrame(draw);
    };

    const onVis = () => {
      if (document.hidden && raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      } else if (!document.hidden && !raf) {
        raf = requestAnimationFrame(draw);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    raf = requestAnimationFrame(draw);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [inst.id, inst.chipVisual, inst.chipWave, inst.arpMode]);

  const spec = INSTRUMENT_CATALOG[inst.id];
  const baseMidi = (octave + 1) * 12;

  // Build 2-octave playable keyboard layout (14 white keys + 10 black keys)
  const keyboardKeys = useMemo(() => {
    const whites: { midi: number; label: string; idx: number }[] = [];
    const blacks: { midi: number; label: string; leftPct: number }[] = [];
    let whiteCount = 0;
    for (let oct = 0; oct < 2; oct++) {
      for (let wi = 0; wi < WHITE_OFFSETS.length; wi++) {
        const midi = baseMidi + oct * 12 + WHITE_OFFSETS[wi];
        whites.push({ midi, label: midiToNoteName(midi), idx: whiteCount });
        const blackSemi = BLACK_MAP[wi];
        if (blackSemi !== undefined) {
          const bMidi = baseMidi + oct * 12 + blackSemi;
          blacks.push({
            midi: bMidi,
            label: midiToNoteName(bMidi),
            leftPct: ((whiteCount + 0.68) / 14) * 100,
          });
        }
        whiteCount++;
      }
    }
    return { whites, blacks };
  }, [baseMidi]);

  const switchInstrumentType = (nextId: JDInstrumentId) => {
    if (nextId === inst.id) return;
    handlePanic();
    const fresh = createInstrumentInstance(nextId);
    commit({ ...fresh, uid: inst.uid });
    setStatusMsg(`${fresh.name} geladen`);
  };

  const setParam = (key: string, val: number) => {
    commit({ ...inst, params: { ...inst.params, [key]: val } });
  };

  const pads = inst.pads ?? defaultPadSlots();
  const selectedPad = pads[selectedPadIdx] ?? pads[0];
  const grooveSlots = inst.groovePatterns ?? defaultGroovePatterns();
  const activeGrooveIdx = inst.grooveSlot ?? 0;
  const activeGroove = grooveSlots[activeGrooveIdx] ?? grooveSlots[0];

  const updateSelectedPad = (patch: Partial<typeof selectedPad>) => {
    const nextPads = pads.map((p, i) => (i === selectedPadIdx ? { ...p, ...patch } : p));
    commit({ ...inst, pads: nextPads });
  };

  const toggleGrooveStep = (part: GroovePartId, step: number) => {
    const defaults: Record<GroovePartId, number> = { lead: 72, chord: 60, bass: 36, perc: 1 };
    const cur = activeGroove.steps[part][step];
    const nextVal = part === 'perc' ? (cur + 1) % 4 : cur > 0 ? 0 : defaults[part];
    const nextSlots = grooveSlots.map((slot, si) =>
      si === activeGrooveIdx
        ? {
            ...slot,
            steps: {
              ...slot.steps,
              [part]: slot.steps[part].map((v, idx) => (idx === step ? nextVal : v)),
            },
          }
        : slot,
    );
    commit({ ...inst, groovePatterns: nextSlots });
  };

  // Interactive XY handler (shared by Opposing Forces & Aria Bloom)
  const handleXyInteraction = (
    e: React.PointerEvent<HTMLDivElement>,
    keyX: string,
    keyY: string,
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.round(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * 100);
    const y = Math.round(Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height)) * 100);
    commit({ ...inst, params: { ...inst.params, [keyX]: x, [keyY]: y } });
  };

  const handleXyKey = (e: React.KeyboardEvent<HTMLDivElement>, keyX: string, keyY: string) => {
    const step = e.shiftKey ? 10 : 4;
    let x = inst.params[keyX] ?? 50;
    let y = inst.params[keyY] ?? 50;
    if (e.key === 'ArrowLeft') x = Math.max(0, x - step);
    else if (e.key === 'ArrowRight') x = Math.min(100, x + step);
    else if (e.key === 'ArrowUp') y = Math.min(100, y + step);
    else if (e.key === 'ArrowDown') y = Math.max(0, y - step);
    else return;
    e.preventDefault();
    commit({ ...inst, params: { ...inst.params, [keyX]: x, [keyY]: y } });
  };

  return (
    <dialog
      ref={dialogRef}
      className="jdi-dialog"
      aria-label="JD Instrumenten"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header className="jdi-header">
        <strong>
          JD <span style={{ color: '#5eead4' }}>285</span> · INSTRUMENT
        </strong>
        <span style={{ color: '#94a3b8' }}>/ {titleContext}</span>
        <span className="jdi-grow" />
        <span style={{ fontSize: 11, color: '#94a3b8' }}>{midiStatus}</span>
        <button type="button" className="jdi-btn" onClick={handlePanic} title="Stop alle klinkende noten">
          <VolumeX size={14} /> Panic
        </button>
        <button type="button" className="jdi-btn" onClick={onClose} aria-label="Sluit instrumentvenster">
          <X size={15} /> Sluiten
        </button>
      </header>

      <div className="jdi-body">
        {/* Shared JD Instrument Catalog */}
        <div className="jdi-catalog" role="radiogroup" aria-label="JD Instrumentcatalogus">
          {JD_INSTRUMENT_IDS.map((cid) => {
            const s = INSTRUMENT_CATALOG[cid];
            return (
              <button
                key={cid}
                type="button"
                className="jdi-choice"
                aria-pressed={cid === inst.id}
                onClick={() => switchInstrumentType(cid)}
              >
                <small>{s.category}</small>
                <span>{s.name}</span>
              </button>
            );
          })}
        </div>

        {/* Active Instrument Header & Controls */}
        <div className="jdi-row">
          <div>
            <h2 style={{ margin: 0, fontSize: 20, color: spec.color }}>{spec.name}</h2>
            <small style={{ color: '#94a3b8' }}>{spec.description}</small>
          </div>
          <span className="jdi-grow" />
          <label className="jdi-row" style={{ fontSize: 11.5, color: '#cbd5e1' }}>
            Preset
            <select
              aria-label="Instrument preset"
              className="jdi-select"
              value={inst.preset}
              onChange={(e) => commit(applyInstrumentPreset(inst, e.target.value))}
            >
              {Object.keys(spec.presets).map((pn) => (
                <option key={pn} value={pn}>
                  {pn}
                </option>
              ))}
            </select>
          </label>
          {onRecordNotes && (
            <button
              type="button"
              className={`jdi-btn${recording ? ' is-rec' : ''}`}
              aria-pressed={recording}
              onClick={toggleRecording}
            >
              <CircleDot size={14} /> {recording ? `Stop Opname (${recordedCount})` : 'Opnemen naar MIDI'}
            </button>
          )}
        </div>

        {/* INSTRUMENT-SPECIFIC PANEL: JD ChiptuneSynth (Arp + ChipGroove + Real-Signal Visualizers) */}
        {inst.id === 'jd-chiptune' && (
          <section className="jdi-panel" aria-label="ChiptuneSynth engine en visualisatie">
            <div className="jdi-row">
              <label style={{ fontSize: 11, color: '#cbd5e1' }}>
                Golfvorm{' '}
                <select
                  aria-label="Chiptune golfvorm"
                  className="jdi-select"
                  value={inst.chipWave ?? 'pulse25'}
                  onChange={(e) => commit({ ...inst, chipWave: e.target.value as ChipWave })}
                >
                  <option value="pulse25">Pulse 25%</option>
                  <option value="square">Square 50%</option>
                  <option value="triangle">Triangle</option>
                  <option value="sawtooth">Sawtooth</option>
                  <option value="noise">8-Bit Noise</option>
                </select>
              </label>

              <label style={{ fontSize: 11, color: '#cbd5e1' }}>
                Arpeggiator{' '}
                <select
                  aria-label="Arpeggiator modus"
                  className="jdi-select"
                  value={inst.arpMode ?? 'off'}
                  onChange={(e) => commit({ ...inst, arpMode: e.target.value as ArpMode })}
                >
                  <option value="off">Off</option>
                  <option value="up">Up</option>
                  <option value="down">Down</option>
                  <option value="updown">Up / Down</option>
                  <option value="random">Random</option>
                </select>
              </label>

              <label style={{ fontSize: 11, color: '#cbd5e1' }}>
                Sync ({bpm} BPM){' '}
                <select
                  aria-label="Arpeggiator deling"
                  className="jdi-select"
                  value={inst.arpDivision ?? '1/16'}
                  onChange={(e) => commit({ ...inst, arpDivision: e.target.value as ArpDivision })}
                >
                  <option value="1/4">1/4</option>
                  <option value="1/8">1/8</option>
                  <option value="1/16">1/16</option>
                  <option value="1/8T">1/8T</option>
                </select>
              </label>

              <button
                type="button"
                className="jdi-btn"
                aria-pressed={!!inst.arpHold}
                onClick={() => commit({ ...inst, arpHold: !inst.arpHold })}
              >
                Hold
              </button>

              <label style={{ fontSize: 11, color: '#cbd5e1' }}>
                Oct{' '}
                <select
                  aria-label="Arp octaven"
                  className="jdi-select"
                  value={inst.arpOctaves ?? 1}
                  onChange={(e) => commit({ ...inst, arpOctaves: Number(e.target.value) })}
                >
                  <option value={1}>1</option>
                  <option value={2}>2</option>
                  <option value={3}>3</option>
                </select>
              </label>

              <span className="jdi-grow" />
              <div className="jdi-row" role="group" aria-label="Chiptune visualisatie">
                <button
                  type="button"
                  className="jdi-btn"
                  aria-pressed={(inst.chipVisual ?? 'waveform-art') === 'waveform-art'}
                  onClick={() => commit({ ...inst, chipVisual: 'waveform-art' })}
                >
                  Waveform Art
                </button>
                <button
                  type="button"
                  className="jdi-btn"
                  aria-pressed={inst.chipVisual === 'retro-display'}
                  onClick={() => commit({ ...inst, chipVisual: 'retro-display' })}
                >
                  Retro Display
                </button>
              </div>
            </div>

            <canvas
              ref={scopeCanvasRef}
              width={760}
              height={112}
              className="jdi-scope"
              aria-label="Echt audiosignaal visualisatie van JD ChiptuneSynth"
            />

            {/* Built-in JD ChipGroove 4-Part Pattern Sequencer */}
            <div className="jdi-row" style={{ marginTop: 4 }}>
              <strong style={{ fontSize: 11.5, color: '#5eead4' }}>
                <Disc3 size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                JD ChipGroove (4 Parts × 16 Steps)
              </strong>
              {grooveSlots.map((slot, idx) => (
                <button
                  key={slot.name}
                  type="button"
                  className="jdi-btn"
                  aria-pressed={idx === activeGrooveIdx}
                  onClick={() => commit({ ...inst, grooveSlot: idx })}
                >
                  {['A', 'B', 'C', 'D'][idx]}
                </button>
              ))}
              <button
                type="button"
                className="jdi-btn"
                aria-pressed={groovePlaying}
                onClick={() => {
                  if (groovePlaying) {
                    sessionRef.current?.stopGroove();
                    setGroovePlaying(false);
                  } else {
                    void ensureSession().then((s) => {
                      s.startGroove();
                      if (dialogRef.current?.open && !document.hidden) setGroovePlaying(true);
                      else s.stopGroove();
                    }).catch((error) => {
                      if (error?.name !== 'AbortError' && dialogRef.current?.open) setStatusMsg('Audio kon niet worden gestart.');
                    });
                  }
                }}
              >
                {groovePlaying ? <Square size={12} /> : <Play size={12} />} {groovePlaying ? 'Stop Groove' : 'Speel Groove'}
              </button>
              {onCommitGrooveToMidi && (
                <button
                  type="button"
                  className="jdi-btn"
                  onClick={() => {
                    onCommitGrooveToMidi(inst);
                    setStatusMsg(`ChipGroove ${activeGroove.name} geschreven naar project MIDI.`);
                  }}
                >
                  Schrijf Groove → MIDI
                </button>
              )}
            </div>

            <div className="jdi-groove" aria-label="JD ChipGroove stappenmatrix">
              {(['lead', 'chord', 'bass', 'perc'] as GroovePartId[]).map((part) => (
                <div key={part} className="jdi-groove-row">
                  <span style={{ fontSize: 10.5, textTransform: 'uppercase', color: '#94a3b8' }}>{part}</span>
                  {activeGroove.steps[part].map((val, step) => (
                    <button
                      key={step}
                      type="button"
                      className={`jdi-groove-step${val > 0 ? ' is-on' : ''}${groovePlayStep === step ? ' is-playhead' : ''}`}
                      aria-label={`${part} stap ${step + 1}`}
                      aria-pressed={val > 0}
                      onClick={() => toggleGrooveStep(part, step)}
                    />
                  ))}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* INSTRUMENT-SPECIFIC PANEL: JD Dual Morph (Opposing Forces) XY Morph Pad */}
        {inst.id === 'jd-opposing-forces' && (
          <section className="jdi-panel" aria-label="JD Dual Morph XY controller">
            <div className="jdi-xy-wrap">
              <div
                className="jdi-xy-pad"
                role="slider"
                tabIndex={0}
                aria-label="Dual Morph XY Pad (pijltjestoetsen of slepen)"
                aria-valuetext={`X ${inst.params.morphX ?? 45}% Warm naar Helder, Y ${inst.params.morphY ?? 38}% Spanning`}
                onKeyDown={(e) => handleXyKey(e, 'morphX', 'morphY')}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  handleXyInteraction(e, 'morphX', 'morphY');
                }}
                onPointerMove={(e) => {
                  if (e.buttons) handleXyInteraction(e, 'morphX', 'morphY');
                }}
              >
                <span className="jdi-xy-corner" style={{ bottom: 6, left: 8 }}>Warm Laag</span>
                <span className="jdi-xy-corner" style={{ top: 6, right: 8 }}>Helder Hoog</span>
                <span className="jdi-xy-corner" style={{ top: 6, left: 8 }}>Resonantie +</span>
                <div
                  className="jdi-xy-puck"
                  style={{
                    left: `${inst.params.morphX ?? 45}%`,
                    top: `${100 - (inst.params.morphY ?? 38)}%`,
                  }}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 8 }}>
                <strong style={{ color: '#fb923c' }}>Laag A (Warm Laag) ↔ Laag B (Helder Hoog)</strong>
                <p style={{ margin: 0, fontSize: 12, color: '#cbd5e1', lineHeight: 1.5 }}>
                  Sleep met muis/touch op het XY-vlak, gebruik pijltjestoetsen, of draai aan de <b>Morph X</b> en{' '}
                  <b>Morph Y</b> knoppen. Beide waarden worden direct opgeslagen in het projectmodel.
                </p>
                <div className="jdi-row" style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }}>
                  <span>X Morph: {Math.round(inst.params.morphX ?? 45)}%</span>
                  <span>·</span>
                  <span>Y Spanning: {Math.round(inst.params.morphY ?? 38)}%</span>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* INSTRUMENT-SPECIFIC PANEL: JD Aria Pluck (Echo of Aria) Optional Bloom Pad */}
        {inst.id === 'jd-echo-aria' && (
          <section className="jdi-panel" aria-label="JD Aria Pluck ruimtelijke pad en akkoordmodus">
            <div className="jdi-xy-wrap">
              <div
                className="jdi-xy-pad"
                role="slider"
                tabIndex={0}
                aria-label="Aria Expressieve Bloom Pad (optioneel)"
                aria-valuetext={`Air ${inst.params.brightness ?? 58}%, Ruimtelijke staart ${inst.params.spaceTail ?? 65}%`}
                onKeyDown={(e) => handleXyKey(e, 'brightness', 'spaceTail')}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  handleXyInteraction(e, 'brightness', 'spaceTail');
                }}
                onPointerMove={(e) => {
                  if (e.buttons) handleXyInteraction(e, 'brightness', 'spaceTail');
                }}
              >
                <span className="jdi-xy-corner" style={{ bottom: 6, left: 8 }}>Zacht</span>
                <span className="jdi-xy-corner" style={{ top: 6, right: 8 }}>Lucht + Staart</span>
                <div
                  className="jdi-xy-puck"
                  style={{
                    left: `${inst.params.brightness ?? 58}%`,
                    top: `${100 - (inst.params.spaceTail ?? 65)}%`,
                  }}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 8 }}>
                <strong style={{ color: '#a78bfa' }}>Speelmodus (MIDI &amp; Piano Roll hoofdroute)</strong>
                <div className="jdi-row">
                  {(['Polyfoon', 'Triad Akkoord', 'Zachte Arpeggio'] as const).map((lbl, idx) => (
                    <button
                      key={lbl}
                      type="button"
                      className="jdi-btn"
                      aria-pressed={Math.round(inst.params.chordSpread ?? 0) === idx}
                      onClick={() => setParam('chordSpread', idx)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <small style={{ color: '#94a3b8' }}>
                  De optionele XY-pad stuurt helderheid (X) en ruimtelijke staart (Y) zonder de MIDI-noten te veranderen.
                </small>
              </div>
            </div>
          </section>
        )}

        {/* INSTRUMENT-SPECIFIC PANEL: JD Pad Sampler */}
        {inst.id === 'jd-pad-sampler' && (
          <section className="jdi-panel" aria-label="JD Pad Sampler 8 pads en sample-mapping">
            <div className="jdi-pads-grid">
              {pads.map((pad, idx) => (
                <button
                  key={pad.index}
                  type="button"
                  className={`jdi-pad${idx === selectedPadIdx ? ' is-selected' : ''}${hitPadIdx === idx ? ' is-hit' : ''}`}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const rect = e.currentTarget.getBoundingClientRect();
                    const vel = Math.max(0.25, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
                    setSelectedPadIdx(idx);
                    setHitPadIdx(idx);
                    handleNoteOn(pad.midiNote, vel);
                  }}
                  onPointerUp={() => {
                    setHitPadIdx((cur) => (cur === idx ? null : cur));
                    handleNoteOff(pad.midiNote);
                  }}
                  onLostPointerCapture={() => {
                    setHitPadIdx((cur) => (cur === idx ? null : cur));
                    handleNoteOff(pad.midiNote);
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: 12 }}>
                    {idx + 1} · {pad.sampleName ?? pad.label}
                  </span>
                  <small>
                    {midiToNoteName(pad.midiNote)} · {pad.pitch >= 0 ? `+${pad.pitch}` : pad.pitch} st ·{' '}
                    {pad.sampleAssetId ? 'Sample' : 'Synth'}
                  </small>
                </button>
              ))}
            </div>

            {/* Selected Pad Inspector: Pitch, Trim, Existing Sample Mapping, Local Audio Upload */}
            <div className="jdi-row" style={{ borderTop: '1px solid rgba(148,163,184,0.16)', paddingTop: 10 }}>
              <strong style={{ color: '#f472b6', fontSize: 12 }}>Pad {selectedPadIdx + 1}:</strong>
              <label style={{ fontSize: 11, color: '#cbd5e1' }}>
                Pitch {selectedPad.pitch} st{' '}
                <input
                  type="range"
                  min={-12}
                  max={12}
                  value={selectedPad.pitch}
                  onChange={(e) => updateSelectedPad({ pitch: Number(e.target.value) })}
                />
              </label>
              <label style={{ fontSize: 11, color: '#cbd5e1' }}>
                Trim Start {Math.round(selectedPad.trimStart * 100)}%{' '}
                <input
                  type="range"
                  min={0}
                  max={85}
                  value={Math.round(selectedPad.trimStart * 100)}
                  onChange={(e) => {
                    const start = Number(e.target.value) / 100;
                    updateSelectedPad({ trimStart: start, trimEnd: Math.max(start + 0.08, selectedPad.trimEnd) });
                  }}
                />
              </label>
              <label style={{ fontSize: 11, color: '#cbd5e1' }}>
                Trim End {Math.round(selectedPad.trimEnd * 100)}%{' '}
                <input
                  type="range"
                  min={15}
                  max={100}
                  value={Math.round(selectedPad.trimEnd * 100)}
                  onChange={(e) => {
                    const end = Number(e.target.value) / 100;
                    updateSelectedPad({ trimEnd: end, trimStart: Math.min(selectedPad.trimStart, end - 0.08) });
                  }}
                />
              </label>
              {availableSamples.length > 0 && (
                <select
                  aria-label="Koppel bestaande Studio sample aan pad"
                  className="jdi-select"
                  value={selectedPad.sampleAssetId ?? ''}
                  onChange={(e) => {
                    const chosen = availableSamples.find((s) => s.id === e.target.value);
                    updateSelectedPad({
                      sampleAssetId: chosen?.id,
                      sampleName: chosen?.name,
                    });
                  }}
                >
                  <option value="">Standaard JD synth-pad</option>
                  {availableSamples.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
              {onImportSampleFile && (
                <label className="jdi-btn">
                  <Upload size={13} /> Eigen audio laden
                  <input
                    type="file"
                    accept="audio/*"
                    hidden
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      const lifecycle = lifecycleRef.current;
                      try {
                        const res = await onImportSampleFile(f);
                        const current = instRef.current;
                        if (!res || lifecycleRef.current !== lifecycle || !dialogRef.current?.open ||
                            current.uid !== inst.uid || current.id !== 'jd-pad-sampler') return;
                        const updated = (current.pads ?? defaultPadSlots()).map((p, index) =>
                          index === selectedPadIdx ? { ...p, sampleAssetId: res.id, sampleName: res.name } : p);
                        commit({ ...current, pads: updated });
                        setStatusMsg(`Sample "${res.name}" gekoppeld aan Pad ${selectedPadIdx + 1}.`);
                      } catch (error) {
                        if (lifecycleRef.current === lifecycle && dialogRef.current?.open)
                          setStatusMsg(error instanceof Error ? error.message : 'Sample kon niet worden geladen.');
                      }
                    }}
                  />
                </label>
              )}
            </div>
          </section>
        )}

        {/* INSTRUMENT-SPECIFIC PANEL: JD Shepard Keys Gaussian Bell Overview (NO Autoplay!) */}
        {inst.id === 'jd-shepard-piano' && (
          <section className="jdi-panel" aria-label="JD Shepard Keys spectrale octaaflagen">
            <div className="jdi-row">
              <strong style={{ color: '#fbbf24', fontSize: 12 }}>
                Gecontroleerde Shepard-octaaflagen (geen autoplay — klinkt alleen bij gespeelde noten)
              </strong>
              <span className="jdi-grow" />
              <small style={{ color: '#94a3b8' }}>
                Centrum {midiToNoteName(Math.round(inst.params.centerMidi ?? 64))} · {Math.round(inst.params.layers ?? 5)}{' '}
                octaaflagen
              </small>
            </div>
            <svg viewBox="0 0 600 72" style={{ width: '100%', height: 68, background: '#070d17', borderRadius: 8 }} role="img" aria-label="Gaussische Shepard octaaflagen verdeling">
              {Array.from({ length: 48 }, (_, i) => {
                const midi = 36 + i;
                const center = inst.params.centerMidi ?? 64;
                const spread = inst.params.spread ?? 14;
                const w = Math.exp(-0.5 * ((midi - center) / spread) ** 2);
                const active = activeNotes.some((n) => n % 12 === midi % 12);
                const h = Math.max(3, w * 56);
                return (
                  <rect
                    key={midi}
                    x={12 + i * 12}
                    y={66 - h}
                    width="8"
                    height={h}
                    rx="2"
                    fill={active ? '#5eead4' : '#fbbf24'}
                    opacity={active ? 0.98 : 0.42}
                  />
                );
              })}
            </svg>
          </section>
        )}

        {/* Shared Tactile Parameter Knobs (StudioKnob) */}
        <section className="jdi-panel" aria-label="Instrument parameters">
          <div className="jdi-row" style={{ fontSize: 11, color: '#94a3b8' }}>
            <SlidersHorizontal size={13} /> Parameters (automatisch bewaard in sessie / undo)
          </div>
          <div className="jdi-knobs">
            {spec.params.map((ps) => (
              <div key={ps.key} className="jdi-knob-cell">
                <StudioKnob
                  label={ps.label}
                  unit={ps.unit ?? ''}
                  value={inst.params[ps.key] ?? ps.defaultValue}
                  min={ps.min}
                  max={ps.max}
                  step={ps.step}
                  defaultValue={ps.defaultValue}
                  bipolar={ps.min < 0 && ps.max > 0}
                  accent={inst.id === 'jd-shepard-piano' || inst.id === 'jd-opposing-forces' ? 'amber' : 'mint'}
                  onChange={(v) => setParam(ps.key, v)}
                />
              </div>
            ))}
          </div>
        </section>

        {/* Shared Polyphonic Playable Keyboard (Mouse + Touch + Computer Keys + Web MIDI) */}
        <section className="jdi-panel" aria-label="Speelbaar klavier">
          <div className="jdi-row">
            <Keyboard size={14} style={{ color: '#5eead4' }} />
            <strong style={{ fontSize: 12 }}>Speelbaar Klavier (toetsen A–L, Z/X octaaf, touch &amp; Web MIDI)</strong>
            <span className="jdi-grow" />
            <button type="button" className="jdi-btn" onClick={() => setOctave((o) => Math.max(1, o - 1))}>
              Oct −
            </button>
            <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }}>C{octave}–B{octave + 1}</span>
            <button type="button" className="jdi-btn" onClick={() => setOctave((o) => Math.min(6, o + 1))}>
              Oct +
            </button>
          </div>
          <div className="jdi-kb-wrap">
            <div className="jdi-kb" role="group" aria-label="Twee-octaafs speelbaar klavier">
              {keyboardKeys.whites.map((k) => {
                const isDown = activeNotes.includes(k.midi);
                return (
                  <button
                    key={k.midi}
                    type="button"
                    className={`jdi-key-white${isDown ? ' is-active' : ''}`}
                    aria-label={`Speel noot ${k.label}`}
                    aria-pressed={isDown}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      const rect = e.currentTarget.getBoundingClientRect();
                      const vel = Math.max(0.25, Math.min(1, (e.clientY - rect.top) / rect.height));
                      handleNoteOn(k.midi, vel);
                    }}
                    onPointerUp={() => handleNoteOff(k.midi)}
                    onPointerCancel={() => handleNoteOff(k.midi)}
                    onLostPointerCapture={() => handleNoteOff(k.midi)}
                  >
                    {k.label}
                  </button>
                );
              })}
              {keyboardKeys.blacks.map((k) => {
                const isDown = activeNotes.includes(k.midi);
                return (
                  <button
                    key={k.midi}
                    type="button"
                    className={`jdi-key-black${isDown ? ' is-active' : ''}`}
                    style={{ left: `${k.leftPct}%` }}
                    aria-label={`Speel noot ${k.label}`}
                    aria-pressed={isDown}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      handleNoteOn(k.midi, 0.88);
                    }}
                    onPointerUp={(e) => {
                      e.stopPropagation();
                      handleNoteOff(k.midi);
                    }}
                    onPointerCancel={() => handleNoteOff(k.midi)}
                    onLostPointerCapture={() => handleNoteOff(k.midi)}
                  >
                    {k.label.replace(/\d+$/, '')}
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      <footer className="jdi-footer">
        <span className="jdi-grow" role="status" style={{ color: '#94a3b8', fontSize: 12 }}>
          {statusMsg}
        </span>
        <button type="button" className="jdi-btn is-primary" onClick={onClose}>
          Gereed
        </button>
      </footer>
    </dialog>
  );
};
