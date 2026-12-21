import { uiEn } from '../../../i18n/en';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Lock,
  Maximize2,
  Mic,
  Minimize2,
  Pin,
  Play,
  Power,
  Redo2,
  Save,
  Sliders,
  Square,
  Undo2,
  Unlock,
  X,
} from 'lucide-react';
import type { VocalAudio } from '../../audio';
import { clamp, id as makeId, track as makeTrack, type Clip, type Session, type Take, type Track } from '../../model';
import type { Region } from '../../regions';
import { detect, measureVoice, pitchSource } from '../client';
import { Grid } from '../Grid';
import {
  defaultKey,
  label,
  nearest,
  settings as defaultPitchSettings,
  target as segmentTarget,
  within,
  type Key,
  type Pitch,
  type Segment,
} from '../model';
import { trajectory } from '../process';
import {
  EMPTY_METER,
  FLAT_NAMES,
  INPUT_TYPES,
  SCALES,
  SHARP_NAMES,
  TUNE_X_PRESETS,
  analyzeBufferForLearn,
  applyTuneXPreset,
  applyTuneXToPitch,
  defaultTuneX,
  detuneToA4,
  noteLabel,
  renderHarmonyStems,
  scaleDegreesFor,
  suggestVocalRange,
  toggleAB,
  type InputTypeId,
  type LearnResult,
  type NoteState,
  type ScaleId,
  type TuneXMeter,
  type TuneXState,
} from '../tuneX';
import { HarmonyView } from './HarmonyView';
import { Knob } from './Knob';
import { PitchMeter } from './PitchMeter';
import { TuneKeyboard } from './TuneKeyboard';
import './tunex.css';

export type TuneXTargetKind = 'Track' | 'Clip' | 'Take' | 'Comp';

type TuneXWindowProps = {
  session: Session;
  track: Track;
  clip?: Clip;
  take?: Take;
  source?: AudioBuffer;
  span?: Region;
  targetKind: TuneXTargetKind;
  targetName: string;
  initialView?: 'auto' | 'graph' | 'harmony';
  audio: VocalAudio;
  monitoring: boolean;
  onToggleMonitor: () => void;
  onUpdateSession: (next: Session, note?: string) => void;
  onLiveSync: (next: Session) => void;
  onClose: () => void;
};

export function TuneXWindow({
  session,
  track,
  clip,
  take,
  source,
  span,
  targetKind,
  targetName,
  initialView,
  audio,
  monitoring,
  onToggleMonitor,
  onUpdateSession,
  onLiveSync,
  onClose,
}: TuneXWindowProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [full, setFull] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [collapseHeader, setCollapseHeader] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [warnMsg, setWarnMsg] = useState('');

  // Local TuneX state synchronized live to track.tuneX & worklet
  const [tx, setTx] = useState<TuneXState>(() => {
    const base = track.tuneX ?? defaultTuneX(session.pitchKey ?? clip?.pitch?.key ?? defaultKey);
    return initialView ? { ...base, view: initialView } : base;
  });

  // Undo/redo stacks for Tune X parameters
  const undoStack = useRef<TuneXState[]>([]);
  const redoStack = useRef<TuneXState[]>([]);

  // Live telemetry meter + HOLD visual freeze
  const [liveMeter, setLiveMeter] = useState<TuneXMeter>(() => audio.latestTuneMeters.get(track.id) ?? EMPTY_METER);
  const [held, setHeld] = useState(false);
  const heldMeterRef = useRef<TuneXMeter>(EMPTY_METER);

  // Auto Key candidates & source selector
  const [keyCandidates, setKeyCandidates] = useState<Key[]>([]);
  const [keySourceId, setKeySourceId] = useState<string>(() => {
    const inst = session.clips.find(
      (c) => c.track !== track.id && !c.muted && session.tracks.some((t) => t.id === c.track && t.bus === 'Music'),
    );
    return inst?.id ?? clip?.id ?? session.clips[0]?.id ?? '';
  });

  // Learn vocal range state
  const [learning, setLearning] = useState(false);
  const [learnResult, setLearnResult] = useState<LearnResult | null>(null);
  const learnFramesRef = useRef<number[]>([]);
  const learnTimerRef = useRef<number | null>(null);

  // Graph Mode state (clip/take pitch document)
  const [doc, setDoc] = useState<Pitch | undefined>(() => clip?.pitch);
  const [measured, setMeasured] = useState<Pitch | undefined>();
  const [measuring, setMeasuring] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [graphTool, setGraphTool] = useState<'select' | 'note' | 'line' | 'curve' | 'split' | 'join' | 'eraser' | 'movePoint' | 'moveRegion'>('select');
  const [snapToNote, setSnapToNote] = useState(true);
  const [snapToScale, setSnapToScale] = useState(false);
  const [tuneSelectionOnly, setTuneSelectionOnly] = useState(!!span);
  const [noteDensity, setNoteDensity] = useState(50);
  const [selectedNotes, setSelectedNotes] = useState<number[]>([]);
  const [zoom, setZoom] = useState(1);
  const [playingPreview, setPlayingPreview] = useState<'' | 'A' | 'B'>('');
  const [playPos, setPlayPos] = useState(-1);

  // MIDI state
  const [midiLearningScale, setMidiLearningScale] = useState(false);
  const [midiLearnedPcs, setMidiLearnedPcs] = useState<number[]>([]);
  const [midiStatus, setMidiStatus] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const previewNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const rafRef = useRef(0);

  // Set native focus before the first paint so an immediate Escape reaches the dialog.
  useLayoutEffect(() => {
    const el = dialogRef.current;
    if (el && !el.open) el.showModal();
    return () => {
      abortRef.current?.abort();
      stopPreview();
      if (learnTimerRef.current) window.clearTimeout(learnTimerRef.current);
      if (el?.open) el.close();
    };
  }, []);

  // Subscribe to live worklet telemetry
  useEffect(() => {
    return audio.onTuneMeter((tid, m) => {
      if (tid !== track.id) return;
      if (learning && m.inputMidi > 0 && m.status === 'voice') {
        learnFramesRef.current.push(m.inputMidi);
      }
      if (!held) setLiveMeter(m);
    });
  }, [audio, track.id, held, learning]);

  // Web MIDI listener (Target Notes / Learn Scale / Harmony Triggers)
  useEffect(() => {
    const needMidi = tx.midi.mode !== 'off' || midiLearningScale;
    if (!needMidi || !navigator.requestMIDIAccess) return;
    let active = true;
    let access: MIDIAccess | null = null;
    const heldNotes: number[] = [];

    const onMidiMessage = (ev: MIDIMessageEvent) => {
      const data = ev.data;
      if (!data || data.length < 3) return;
      const status = data[0] & 0xf0;
      const ch = (data[0] & 0x0f) + 1;
      if (tx.midi.channel > 0 && ch !== tx.midi.channel) return;
      const note = clamp(data[1] + tx.midi.octave * 12, 0, 127);
      const vel = data[2];
      const isOn = status === 0x90 && vel > 0;
      const isOff = status === 0x80 || (status === 0x90 && vel === 0);

      if (midiLearningScale && isOn) {
        const pc = (((note - tx.key.root) % 12) + 12) % 12;
        setMidiLearnedPcs((prev) => (prev.includes(pc) ? prev : [...prev, pc].sort((a, b) => a - b)));
        return;
      }

      if (tx.midi.mode === 'target') {
        if (isOn) {
          if (!heldNotes.includes(note)) heldNotes.push(note);
        } else if (isOff) {
          const i = heldNotes.indexOf(note);
          if (i >= 0) heldNotes.splice(i, 1);
        }
        let targetNote = -1;
        if (heldNotes.length) {
          if (tx.midi.polyMode === 'highest') targetNote = Math.max(...heldNotes);
          else if (tx.midi.polyMode === 'lowest') targetNote = Math.min(...heldNotes);
          else targetNote = heldNotes[heldNotes.length - 1];
        }
        audio.sendTuneMidiNote(track.id, targetNote);
      } else if (tx.midi.mode === 'harmonyTriggers') {
        const idx = tx.harmony.voices.findIndex((v) => v.triggerKey === note);
        if (idx >= 0) {
          updateTx({
            ...tx,
            harmony: {
              ...tx.harmony,
              enabled: true,
              voices: tx.harmony.voices.map((v, i) =>
                i === idx ? { ...v, triggered: isOn } : v,
              ) as TuneXState['harmony']['voices'],
            },
          });
        }
      }
    };

    navigator
      .requestMIDIAccess()
      .then((acc) => {
        if (!active) return;
        access = acc;
        setMidiStatus(`${acc.inputs.size} MIDI input(s) actief`);
        acc.inputs.forEach((inp) => {
          inp.onmidimessage = onMidiMessage;
        });
        acc.onstatechange = () => {
          audio.sendTuneMidiNote(track.id, -1);
          setMidiStatus(`${acc.inputs.size} MIDI input(s) actief`);
        };
      })
      .catch(() => {
        if (active) setMidiStatus('Web MIDI niet beschikbaar of geweigerd');
      });

    return () => {
      active = false;
      audio.sendTuneMidiNote(track.id, -1);
      if (access) {
        access.inputs.forEach((inp) => {
          inp.onmidimessage = null;
        });
      }
    };
  }, [tx.midi.mode, tx.midi.channel, tx.midi.octave, tx.midi.polyMode, midiLearningScale, track.id]);

  const buildNextSession = (nextTx: TuneXState, nextDoc?: Pitch): Session => {
    const hasSlot = track.plugins?.some((s) => s.id === 'jd-tune-x');
    const plugins = hasSlot
      ? track.plugins
      : [...(track.plugins ?? []), { id: 'jd-tune-x' as const, enabled: true }];
    return {
      ...session,
      pitchKey: nextTx.key.locked || !session.pitchKey ? nextTx.key : session.pitchKey,
      tracks: session.tracks.map((tr) =>
        tr.id === track.id ? { ...tr, plugins, tuneX: nextTx } : tr,
      ),
      clips:
        clip && nextDoc
          ? session.clips.map((c) => (c.id === clip.id ? { ...c, pitch: nextDoc } : c))
          : session.clips,
    };
  };

  // Live update: immediately updates worklet + session without stopping playback!
  const updateTx = (next: TuneXState, recordUndo = true) => {
    if (recordUndo) {
      undoStack.current = [...undoStack.current.slice(-39), tx];
      redoStack.current = [];
    }
    setTx(next);
    const slot = track.plugins?.find((s) => s.id === 'jd-tune-x');
    audio.syncTuneX(track.id, next, slot ? slot.enabled : true);
    onLiveSync(buildNextSession(next, doc));
  };

  const handleUndo = () => {
    const prev = undoStack.current.pop();
    if (!prev) return;
    redoStack.current.push(tx);
    updateTx(prev, false);
  };

  const handleRedo = () => {
    const next = redoStack.current.pop();
    if (!next) return;
    undoStack.current.push(tx);
    updateTx(next, false);
  };

  // Auto Key analysis
  const runAutoKey = async (clipId = keySourceId) => {
    if (tx.key.locked) {
      setWarnMsg('Toonsoort is vergrendeld. Ontgrendel eerst om opnieuw te analyseren.');
      return;
    }
    const targetClip = session.clips.find((c) => c.id === clipId);
    const wave = targetClip ? audio.assets.get(targetClip.asset) : undefined;
    if (!targetClip || !wave) {
      setWarnMsg('Kies een audioclip of instrumental als Auto Key-bron.');
      return;
    }
    setWarnMsg('');
    setStatusMsg(`Auto Key analyseert ${targetClip.name}…`);
    abortRef.current?.abort();
    const ctl = new AbortController();
    abortRef.current = ctl;
    try {
      const list = await detect(
        wave,
        {
          name: targetClip.name,
          offset: targetClip.offset * (targetClip.vocalFx?.tempo ?? 1),
          length: targetClip.length * (targetClip.vocalFx?.tempo ?? 1),
        },
        ctl.signal,
      );
      if (ctl.signal.aborted) return;
      setKeyCandidates(list);
      if (list[0]) {
        const scaleId: ScaleId = list[0].mode === 'minor' ? 'minor' : 'major';
        updateTx({ ...tx, key: list[0], scaleId });
        setStatusMsg(`Voorstel: ${SHARP_NAMES[list[0].root]} ${list[0].mode} (${targetClip.name})`);
      } else {
        setWarnMsg('Geen duidelijke toonsoort gevonden. Kies handmatig.');
        setStatusMsg('');
      }
    } catch (e) {
      if (!ctl.signal.aborted) setWarnMsg(String(e));
      setStatusMsg('');
    }
  };

  // Learn vocal range (from clip/selection immediately, or 5 seconds of live mic)
  const runLearn = () => {
    setWarnMsg('');
    if (source && !monitoring) {
      const startSec = span ? span.start : clip?.offset ?? 0;
      const res = analyzeBufferForLearn(source, startSec, 6);
      if (!res) {
        setWarnMsg('Onvoldoende stemhebbend signaal gevonden in de clip. Huidige instelling behouden.');
        return;
      }
      setLearnResult(res);
      return;
    }
    if (!monitoring) {
      setWarnMsg('Schakel Monitor in om live te leren, of open een clip.');
      return;
    }
    learnFramesRef.current = [];
    setLearning(true);
    setLearnResult(null);
    setStatusMsg('Learn actief: zing ~5 seconden representatief in…');
    if (learnTimerRef.current) window.clearTimeout(learnTimerRef.current);
    learnTimerRef.current = window.setTimeout(() => {
      setLearning(false);
      setStatusMsg('');
      const res = suggestVocalRange(learnFramesRef.current);
      if (!res) {
        setWarnMsg('Te weinig stabiele stemframes ontvangen. Huidige bereik blijft actief.');
      } else {
        setLearnResult(res);
      }
    }, 4800);
  };

  // Analyze clip for Graph Mode (Track Pitch / Track Pitch + Time)
  const runTrackPitch = async (withTime = false) => {
    if (!source || !clip) {
      setWarnMsg('Geen audioclip geselecteerd op dit spoor. Neem eerst op of selecteer een clip.');
      return;
    }
    setWarnMsg('');
    setAnalyzing(true);
    setStatusMsg(withTime ? 'Track Pitch + Time analyseert…' : 'Track Pitch analyseert…');
    abortRef.current?.abort();
    const ctl = new AbortController();
    abortRef.current = ctl;
    try {
      const fresh = await measureVoice(source, ctl.signal, (pct) => {
        if (!ctl.signal.aborted) setStatusMsg(`pYIN analyse · ${pct}%`);
      });
      if (ctl.signal.aborted) return;
      // Preserve locked notes from previous doc if re-analyzing
      const lockedNotes = doc?.notes.filter((n) => n.locked) ?? [];
      const mergedNotes = fresh.notes.map((n) => {
        const match = lockedNotes.find((l) => Math.abs(l.a - n.a) < fresh.rate * 0.08);
        return match ? { ...n, manual: match.manual, locked: true } : { ...n, auto: true };
      });
      const anchors = withTime
        ? mergedNotes.slice(0, 64).map((n) => ({ source: n.a, target: n.a, fixed: false }))
        : doc?.timeAnchors;
      const nextDoc: Pitch = {
        ...applyTuneXToPitch({ ...fresh, notes: mergedNotes }, tx),
        timeAnchors: anchors,
      };
      setDoc(nextDoc);
      onLiveSync(buildNextSession(tx, nextDoc));
      setStatusMsg(`Analyse gereed · ${mergedNotes.length} noten`);
    } catch (e) {
      if (!ctl.signal.aborted) setWarnMsg(String(e));
    } finally {
      setAnalyzing(false);
    }
  };

  // Convert current Auto correction into editable blue Graph curve without double-correcting
  const createCurveFromAuto = () => {
    if (!doc) return;
    const synced = applyTuneXToPitch(doc, tx);
    const { move } = trajectory(synced);
    const pts: [number, number][] = [];
    const step = Math.max(1, Math.round(3 - noteDensity / 40));
    for (let j = 0; j < synced.f0.length; j += step) {
      if (!synced.f0[j]) continue;
      const t = j * synced.hop;
      if (t < rangeA || t > rangeB) continue;
      const outMidi = synced.f0[j] / 100 + (move[j] ?? 0);
      pts.push([t, clamp(outMidi, 0, 127)]);
    }
    const nextDoc: Pitch = { ...synced, mode: 'graph', points: pts.slice(0, 20000), smooth: true };
    setDoc(nextDoc);
    onLiveSync(buildNextSession(tx, nextDoc));
    setStatusMsg(`Auto-correctie vastgelegd als ${pts.length} curvepunten.`);
  };

  // Measure Output independently (processed lead before harmonies)
  const runMeasureOutput = async () => {
    if (!source || !doc) return;
    setMeasuring(true);
    setStatusMsg('Uitgang nameten…');
    abortRef.current?.abort();
    const ctl = new AbortController();
    abortRef.current = ctl;
    try {
      const processed = await pitchSource(source, applyTuneXToPitch(doc, tx), ctl.signal);
      const res = await measureVoice(processed, ctl.signal, () => {});
      if (!ctl.signal.aborted) {
        setMeasured(res);
        setStatusMsg('Uitgang nagemeten (alleen lead vóór harmonieën).');
      }
    } catch (e) {
      if (!ctl.signal.aborted) setWarnMsg(String(e));
    } finally {
      setMeasuring(false);
    }
  };

  // Stop & start preview audio for A (dry) / B (wet)
  const stopPreview = () => {
    cancelAnimationFrame(rafRef.current);
    try {
      previewNodeRef.current?.stop();
    } catch {}
    previewNodeRef.current?.disconnect();
    previewNodeRef.current = null;
    setPlayingPreview('');
    setPlayPos(-1);
  };

  const playPreview = async (dry: boolean) => {
    if (!source || !clip) {
      setWarnMsg('Geen clip op dit spoor. Schakel Monitor in om live in te zingen.');
      return;
    }
    stopPreview();
    setStatusMsg(dry ? 'A · Origineel laden…' : 'B · Preview renderen…');
    try {
      const ctx = await audio.init();
      let buf = source;
      if (!dry && doc) {
        buf = await pitchSource(source, applyTuneXToPitch(doc, tx));
      }
      if (!dry && tx.harmony.enabled && !tx.bypass) {
        const { mix } = await renderHarmonyStems(buf, tx);
        const st = new AudioBuffer({ numberOfChannels: 2, length: buf.length, sampleRate: buf.sampleRate });
        const sL = buf.getChannelData(0);
        const sR = buf.numberOfChannels > 1 ? buf.getChannelData(1) : sL;
        const hL = mix.getChannelData(0);
        const hR = mix.getChannelData(1);
        for (let i = 0; i < buf.length; i++) {
          st.getChannelData(0)[i] = sL[i] + hL[i];
          st.getChannelData(1)[i] = sR[i] + hR[i];
        }
        buf = st;
      }
      const node = ctx.createBufferSource();
      node.buffer = buf;
      node.connect(ctx.destination);
      const fromSec = rangeA / buf.sampleRate;
      const durSec = Math.max(0.1, (rangeB - rangeA) / buf.sampleRate);
      node.onended = () => {
        if (previewNodeRef.current === node) stopPreview();
      };
      const t0 = ctx.currentTime;
      node.start(t0, fromSec, durSec);
      previewNodeRef.current = node;
      setPlayingPreview(dry ? 'A' : 'B');
      setStatusMsg('');
      const tick = () => {
        const elapsed = ctx.currentTime - t0;
        if (elapsed <= durSec) {
          setPlayPos(rangeA + elapsed * buf.sampleRate);
          rafRef.current = requestAnimationFrame(tick);
        }
      };
      tick();
    } catch (e) {
      setWarnMsg(String(e));
      setStatusMsg('');
    }
  };

  // Send 1 or all 4 Harmony voices to aligned separate tracks (disables internal voices to avoid doubling)
  const handleSendVoicesToTracks = async (indices: number[], processed: boolean) => {
    if (!source || !clip) {
      setWarnMsg('Selecteer eerst een opgenomen clip om harmonie-stems naar sporen te sturen.');
      return;
    }
    setStatusMsg('Harmonie-stems genereren…');
    try {
      const leadBuf = doc ? await pitchSource(source, applyTuneXToPitch(doc, tx)) : source;
      const { voices } = await renderHarmonyStems(leadBuf, tx, indices);
      const newTracks: Track[] = [];
      const newClips: Clip[] = [];
      const createdIds: string[] = [];

      voices.forEach((buf, vi) => {
        const vc = tx.harmony.voices[vi];
        const tr = makeTrack(`${track.name} · ${vc.label.replace(/^Voice \d+ · /, '')}`, session.tracks.length + newTracks.length);
        tr.pan = processed ? vc.pan : 0;
        tr.volume = processed ? vc.levelDb : -6;
        const assetId = makeId();
        audio.assets.set(assetId, buf);
        const c: Clip = {
          id: makeId(),
          asset: assetId,
          track: tr.id,
          name: `${clip.name} (${vc.label})`,
          start: clip.start,
          offset: clip.offset,
          length: clip.length,
          fadeIn: clip.fadeIn,
          fadeOut: clip.fadeOut,
          trim: clip.trim,
          muted: false,
        };
        newTracks.push(tr);
        newClips.push(c);
        createdIds.push(tr.id);
      });

      // Mute sent voices internally so they don't play double!
      const nextTx: TuneXState = {
        ...tx,
        harmony: {
          ...tx.harmony,
          voices: tx.harmony.voices.map((v, i) =>
            indices.includes(i) ? { ...v, mute: true } : v,
          ) as TuneXState['harmony']['voices'],
          sentTrackIds: [...(tx.harmony.sentTrackIds ?? []), ...createdIds],
        },
      };
      setTx(nextTx);
      const baseSession = buildNextSession(nextTx, doc);
      onUpdateSession(
        {
          ...baseSession,
          tracks: [...baseSession.tracks, ...newTracks],
          clips: [...baseSession.clips, ...newClips],
        },
        `${newTracks.length} harmoniespoor(en) aangemaakt · interne stemmen gedempt tegen dubbeling`,
      );
      setStatusMsg(`${newTracks.length} harmoniespoor(en) toegevoegd.`);
    } catch (e) {
      setWarnMsg(String(e));
      setStatusMsg('');
    }
  };

  // Harmonize Selection / Harmony on Hook -> creates editable trigger automation spans
  const addHarmonySpans = (startSec: number, endSec: number, labelText: string) => {
    const enabledIndices = tx.harmony.voices.map((v, i) => (v.enabled ? i : -1)).filter((i) => i >= 0);
    const targets = enabledIndices.length ? enabledIndices : [1, 3]; // default: +3rd & 8vb
    const newSpans = targets.map((vi) => ({
      id: makeId(),
      voiceIndex: vi,
      startSec,
      endSec,
    }));
    updateTx({
      ...tx,
      harmony: {
        ...tx.harmony,
        enabled: true,
        voices: tx.harmony.voices.map((v, i) => (targets.includes(i) ? { ...v, enabled: true } : v)) as TuneXState['harmony']['voices'],
        triggers: [...tx.harmony.triggers, ...newSpans],
      },
    });
    setStatusMsg(`${labelText}: ${targets.length} stem(men) geautomatiseerd (${startSec.toFixed(2)}s–${endSec.toFixed(2)}s).`);
  };

  const hookSection = session.sections?.find((s) => /hook|refrein|chorus/i.test(s.name));
  const rate = doc?.rate ?? source?.sampleRate ?? 48000;
  const rangeA = Math.round((clip?.offset ?? 0) * rate + (span && tuneSelectionOnly ? span.start * rate : 0));
  const rangeB = Math.min(
    doc?.length ?? source?.length ?? rate * 4,
    Math.round((clip?.offset ?? 0) * rate + (span && tuneSelectionOnly ? span.end * rate : (clip?.length ?? 4) * rate)),
  );

  const allowedDegrees = useMemo(() => scaleDegreesFor(tx.scaleId, tx.key), [tx.scaleId, tx.key]);
  const activeMeter = held ? heldMeterRef.current : liveMeter;
  const classic = tx.mode === 'classic';
  const inputRangeInfo = INPUT_TYPES[tx.inputType];
  const latency = audio.getLiveLatencyInfo(track.id);
  const presetIndex = TUNE_X_PRESETS.findIndex((p) => p.name === tx.preset);
  const noteNames = tx.useFlats ? FLAT_NAMES : SHARP_NAMES;
  const selectedNoteObj = doc && selectedNotes.length ? doc.notes[selectedNotes[0]] : undefined;

  const toggleKeyboardNote = (midi: number, editMode: 'bypass' | 'remove', allOctaves: boolean) => {
    const nextStates = { ...tx.noteStates };
    const targetVal: NoteState = editMode === 'bypass' ? 1 : 2;
    const currentVal = nextStates[midi] ?? 0;
    const newVal: NoteState = currentVal === targetVal ? 0 : targetVal;
    const pc = midi % 12;
    if (allOctaves) {
      for (let m = pc; m < 128; m += 12) {
        if (newVal === 0) delete nextStates[m];
        else nextStates[m] = newVal;
      }
    } else {
      if (newVal === 0) delete nextStates[midi];
      else nextStates[midi] = newVal;
    }
    updateTx({ ...tx, noteStates: nextStates });
  };

  const addAutomationLane = (param: string, currentVal: number) => {
    const exists = tx.automation.some((a) => a.param === param);
    if (exists) {
      setStatusMsg(`Automation voor ${param} bestaat al.`);
      return;
    }
    const endSec = Math.max(4, clip ? clip.start + clip.length : 8);
    updateTx({
      ...tx,
      automation: [...tx.automation, { param, points: [[0, currentVal], [endSec, currentVal]] }],
    });
    setStatusMsg(`Automation aangemaakt voor ${param}.`);
  };

  const commitAndClose = () => {
    stopPreview();
    onUpdateSession(buildNextSession(tx, doc), 'JD Tune X bijgewerkt');
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className={`tx-dialog${full ? ' is-full' : ''}`}
      aria-label="JD Tune X zangplug-in"
      onCancel={(e) => {
        e.preventDefault();
        commitAndClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) commitAndClose();
          return;
        }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (e.shiftKey) handleRedo();
          else handleUndo();
        }
      }}
    >
      <header className="tx-titlebar">
        <span className="tx-brand">JD TUNE X</span>
        <button type="button" className="tx-close" onClick={commitAndClose} title={uiEn.tuneClose}>
          <X size={16} aria-hidden="true" />
          {uiEn.close}
        </button>
      </header>

      {/* Controls may wrap independently of the visible close action. */}
      <div className="tx-topbar">
        <div className="tx-top-left">
          <span className="tx-scope-badge" title={`${targetKind}: ${targetName}`}>
            {targetKind} · {targetName}
          </span>
          <button
            type="button"
            className={`tx-icon-btn${tx.followSelection ? ' is-active' : ''}`}
            aria-pressed={tx.followSelection}
            onClick={() => updateTx({ ...tx, followSelection: !tx.followSelection, pinnedTrackId: tx.followSelection ? track.id : undefined })}
            title={tx.followSelection ? 'Follow Selection actief' : 'Track vastgepind (Pin Track)'}
          >
            <Pin size={12} /> {tx.followSelection ? 'Follow' : 'Pinned'}
          </button>
          <div className="tx-in-meter" title="Inputniveau">
            <div className="tx-in-meter-fill" style={{ width: `${Math.min(100, Math.round(activeMeter.inputPeak * 120))}%` }} />
          </div>
        </div>

        <div className="tx-top-center">
          <div className="tx-preset-nav">
            <button
              type="button"
              aria-label="Vorige preset"
              onClick={() => {
                const idx = (presetIndex - 1 + TUNE_X_PRESETS.length) % TUNE_X_PRESETS.length;
                updateTx(applyTuneXPreset(tx, TUNE_X_PRESETS[idx].name));
              }}
            >
              <ChevronLeft size={14} />
            </button>
            <select
              aria-label="Preset"
              value={tx.preset}
              onChange={(e) => updateTx(applyTuneXPreset(tx, e.target.value))}
            >
              {TUNE_X_PRESETS.map((pr) => (
                <option key={pr.name} value={pr.name}>
                  {pr.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="Volgende preset"
              onClick={() => {
                const idx = (presetIndex + 1) % TUNE_X_PRESETS.length;
                updateTx(applyTuneXPreset(tx, TUNE_X_PRESETS[idx].name));
              }}
            >
              <ChevronRight size={14} />
            </button>
          </div>

          <button
            type="button"
            className="tx-chip-btn"
            onClick={() => {
              onUpdateSession(buildNextSession(tx, doc), 'JD Tune X opgeslagen');
              setStatusMsg(uiEn.saved);
            }}
            title={uiEn.save}
          >
            <Save size={12} /> Opslaan
          </button>

          <button
            type="button"
            className={`tx-chip-btn${tx.abSlot === 'B' ? ' is-active' : ''}`}
            onClick={() => updateTx(toggleAB(tx))}
            title="Vergelijk A en B direct zonder de beat te stoppen"
          >
            A / B ({tx.abSlot})
          </button>

          <button type="button" className="tx-icon-btn" disabled={!undoStack.current.length} onClick={handleUndo} aria-label="Ongedaan maken">
            <Undo2 size={13} />
          </button>
          <button type="button" className="tx-icon-btn" disabled={!redoStack.current.length} onClick={handleRedo} aria-label="Opnieuw">
            <Redo2 size={13} />
          </button>
        </div>

        <div className="tx-top-right">
          <button
            type="button"
            className={`tx-chip-btn${monitoring ? ' is-active' : ''}`}
            aria-pressed={monitoring}
            onClick={onToggleMonitor}
            title="Live hoofdtelefoon-monitoring met lage vertraging (opname blijft droog)"
          >
            <Mic size={12} /> {monitoring ? 'Live · Monitor Aan' : 'Studio'}
          </button>

          <button
            type="button"
            className={`tx-chip-btn${tx.bypass ? ' is-amber' : ' is-active'}`}
            aria-pressed={!tx.bypass}
            onClick={() => updateTx({ ...tx, bypass: !tx.bypass })}
            title="Hoofd-bypass (schakelt ook alle 4 harmonieën uit)"
          >
            <Power size={12} /> {tx.bypass ? 'Bypassed' : 'Actief'}
          </button>

          <button type="button" className="tx-icon-btn" onClick={() => setAdvancedOpen((v) => !v)} aria-label={uiEn.settings}>
            <Sliders size={13} />
          </button>
          <button type="button" className="tx-icon-btn" onClick={() => setFull((v) => !v)} aria-label="Vergroten">
            {full ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
        </div>
      </div>

      {/* 2. SETTINGS STRIP (collapsible in Graph for maximum drawing space) */}
      {!collapseHeader && (
        <section className="tx-strip" aria-label={uiEn.strip}>
          {/* Left: Tracking, Input Type, Learn */}
          <div className="tx-strip-group">
            <Knob
              label="Tracking"
              size="sm"
              value={tx.tracking}
              min={0}
              max={100}
              defaultValue={50}
              onChange={(v) => updateTx({ ...tx, tracking: v })}
            />
            <div className="tx-field">
              <label htmlFor="tx-input-type">Input Type</label>
              <select
                id="tx-input-type"
                value={tx.inputType}
                onChange={(e) => {
                  const id = e.target.value as InputTypeId;
                  const info = INPUT_TYPES[id];
                  updateTx({ ...tx, inputType: id, lowHz: info.lowHz, highHz: info.highHz });
                }}
              >
                {Object.entries(INPUT_TYPES).map(([id, info]) => (
                  <option key={id} value={id}>
                    {info.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className={`tx-chip-btn${learning ? ' is-active' : ''}`}
              onClick={runLearn}
              title="Analyseer ~5s zang en stel een geschikt stembereik voor"
            >
              {learning ? 'Luisteren…' : 'Learn'}
            </button>
          </div>

          {/* Next: Key, Scale, Auto Key, Lock */}
          <div className="tx-strip-group">
            <div className="tx-field">
              <label htmlFor="tx-key-root">Key</label>
              <select
                id="tx-key-root"
                disabled={tx.key.locked}
                value={tx.key.root}
                onChange={(e) => updateTx({ ...tx, key: { ...tx.key, root: Number(e.target.value), source: 'Manual' } })}
              >
                {noteNames.map((n, i) => (
                  <option key={n} value={i}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div className="tx-field">
              <label htmlFor="tx-scale">Scale</label>
              <select
                id="tx-scale"
                disabled={tx.key.locked}
                value={tx.scaleId}
                onChange={(e) => {
                  const sid = e.target.value as ScaleId;
                  const keyMode: Key['mode'] = sid === 'major' || sid === 'minor' || sid === 'chromatic' ? sid : 'custom';
                  updateTx({
                    ...tx,
                    scaleId: sid,
                    key: { ...tx.key, mode: keyMode, allowed: SCALES[sid].degrees, source: 'Manual' },
                  });
                }}
              >
                {Object.entries(SCALES).map(([sid, sc]) => (
                  <option key={sid} value={sid}>
                    {sc.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="tx-chip-btn"
              onClick={() => updateTx({ ...tx, useFlats: !tx.useFlats })}
              title="Wissel tussen kruisen (♯) en mollen (♭)"
            >
              {tx.useFlats ? '♭' : '♯'}
            </button>
            <button
              type="button"
              className="tx-chip-btn"
              disabled={tx.key.locked}
              onClick={() => void runAutoKey()}
              title="Detecteer toonsoort uit instrumental of gekozen clip"
            >
              Auto Key
            </button>
            <button
              type="button"
              className={`tx-icon-btn${tx.key.locked ? ' is-active' : ''}`}
              aria-pressed={tx.key.locked}
              onClick={() => updateTx({ ...tx, key: { ...tx.key, locked: !tx.key.locked } })}
              title={tx.key.locked ? 'Toonsoort vergrendeld' : 'Vergrendel toonsoort'}
            >
              {tx.key.locked ? <Lock size={12} /> : <Unlock size={12} />}
            </button>
          </div>

          {/* Center: Auto | Graph | Harmony */}
          <div className="tx-mode-tabs" role="tablist" aria-label="Modus">
            <button type="button" aria-pressed={tx.view === 'auto'} onClick={() => updateTx({ ...tx, view: 'auto' }, false)}>
              Auto
            </button>
            <button type="button" aria-pressed={tx.view === 'graph'} onClick={() => updateTx({ ...tx, view: 'graph' }, false)}>
              Graph
            </button>
            <button type="button" aria-pressed={tx.view === 'harmony'} onClick={() => updateTx({ ...tx, view: 'harmony' }, false)}>
              Harmony
            </button>
          </div>

          {/* Right: Modern/Classic, Formant, Transpose, Detune, Mix */}
          <div className="tx-strip-group">
            <div className="tx-seg" title="Classic volgt Pro X-beperkingen: Flex, Formant, Transpose en Timing worden tijdelijk gepauzeerd">
              <button
                type="button"
                aria-pressed={tx.mode === 'modern'}
                onClick={() => updateTx({ ...tx, mode: 'modern' })}
              >
                Modern
              </button>
              <button
                type="button"
                aria-pressed={tx.mode === 'classic'}
                onClick={() => updateTx({ ...tx, mode: 'classic' })}
              >
                Classic
              </button>
            </div>

            <Knob
              label="Formant"
              size="sm"
              bipolar
              value={tx.formantShift}
              min={-12}
              max={12}
              step={0.5}
              defaultValue={0}
              disabled={classic}
              disabledReason="Formantmodellering is uitgeschakeld in Classic Mode"
              format={(v) => (v === 0 ? '100%' : `${v > 0 ? '+' : ''}${v.toFixed(1)} st`)}
              onChange={(v) => updateTx({ ...tx, formantShift: v })}
            />
            <Knob
              label="Transpose"
              size="sm"
              bipolar
              value={clamp(tx.transpose, -12, 12)}
              min={-12}
              max={12}
              defaultValue={0}
              unit="st"
              disabled={classic}
              disabledReason="Transpose is uitgeschakeld in Classic Mode"
              onChange={(v) => updateTx({ ...tx, transpose: v })}
            />
            <Knob
              label="Detune"
              size="sm"
              bipolar
              value={tx.detuneCents}
              min={-100}
              max={100}
              defaultValue={0}
              format={(c) => `${detuneToA4(c).toFixed(1)} Hz`}
              onChange={(v) => updateTx({ ...tx, detuneCents: v })}
            />
            <Knob
              label="Mix"
              size="sm"
              value={tx.mix}
              min={0}
              max={100}
              defaultValue={100}
              unit="%"
              onChange={(v) => updateTx({ ...tx, mix: v })}
              onAutomate={() => addAutomationLane('mix', tx.mix)}
            />
          </div>
        </section>
      )}

      {/* Quick Actions & Honest Latency Bar */}
      <div className="tx-quickbar">
        <button
          type="button"
          className="tx-chip-btn"
          onClick={() => void runAutoKey()}
          title="Kies instrumental als toonsoortbron en pas direct toe"
        >
          Tune to Beat
        </button>
        <button
          type="button"
          className="tx-chip-btn"
          onClick={() => {
            updateTx({ ...tx, view: 'graph' }, false);
            if (!doc && source) void runTrackPitch(false);
          }}
          title="Open de geselecteerde passage direct in Graph Mode"
        >
          Fix This Word
        </button>
        <button
          type="button"
          className="tx-chip-btn"
          disabled={!doc || !selectedNoteObj}
          onClick={() => {
            if (!doc || !selectedNotes.length) return;
            const nextDoc: Pitch = {
              ...doc,
              notes: doc.notes.map((n, i) =>
                selectedNotes.includes(i) ? { ...n, locked: true, manual: n.center } : n,
              ),
            };
            setDoc(nextDoc);
            onLiveSync(buildNextSession(tx, nextDoc));
            setStatusMsg('Glijtoon beschermd (vergrendeld op originele verloop).');
          }}
        >
          Protect This Slide
        </button>
        <button
          type="button"
          className="tx-chip-btn"
          onClick={() => {
            if (hookSection) {
              const secPerBar = (240 / session.bpm);
              addHarmonySpans((hookSection.bar - 1) * secPerBar, (hookSection.bar - 1 + hookSection.bars) * secPerBar, `Hook (${hookSection.name})`);
            } else {
              addHarmonySpans(rangeA / rate, rangeB / rate, 'Selectie');
            }
            updateTx({ ...tx, view: 'harmony' }, false);
          }}
        >
          Harmony on Hook
        </button>
        <button
          type="button"
          className="tx-chip-btn"
          onClick={() => void handleSendVoicesToTracks([0, 1, 2, 3], true)}
          title="Exporteer bewerkte harmonie-stems naar aparte sporen zonder de originele take te overschrijven"
        >
          Print Lead + Harmonies
        </button>

        {take?.tuneXSnapshot && (
          <button
            type="button"
            className="tx-chip-btn is-active"
            onClick={() => {
              updateTx(take.tuneXSnapshot!);
              setStatusMsg(uiEn.takeRestored);
            }}
          >
            Recall Take Settings
          </button>
        )}

        <span className="tx-spacer" />

        {source && (
          <>
            <button type="button" className={`tx-chip-btn${playingPreview === 'A' ? ' is-amber' : ''}`} onClick={() => void playPreview(true)}>
              A · Origineel
            </button>
            <button type="button" className={`tx-chip-btn${playingPreview === 'B' ? ' is-active' : ''}`} onClick={() => void playPreview(false)}>
              <Play size={11} /> B · Preview
            </button>
            {playingPreview && (
              <button type="button" className="tx-icon-btn" onClick={stopPreview} aria-label="Stop preview">
                <Square size={11} />
              </button>
            )}
          </>
        )}

        <span className="tx-latency-note" title="Algoritmische vertraging vs. browser-schatting; fysieke apparaat-roundtrip is niet gemeten">
          Algo: {latency.algoLatencyMs ? `${latency.algoLatencyMs.toFixed(1)} ms` : 'onbekend'}
          {' · '}
          HW roundtrip: niet gemeten
        </span>
      </div>

      {/* Banners: Auto Key proposals, Learn result, status, warnings */}
      {keyCandidates.length > 0 && !tx.key.locked && (
        <div className="tx-banner">
          <span>
            Auto Key bron:{' '}
            <select
              value={keySourceId}
              onChange={(e) => {
                setKeySourceId(e.target.value);
                void runAutoKey(e.target.value);
              }}
            >
              {session.clips
                .filter((c) => audio.assets.has(c.asset))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {keyCandidates.map((k) => (
              <button
                key={`${k.root}-${k.mode}`}
                type="button"
                className="tx-chip-btn"
                onClick={() =>
                  updateTx({
                    ...tx,
                    key: k,
                    scaleId: k.mode === 'minor' ? 'minor' : 'major',
                  })
                }
              >
                {noteNames[k.root]} {k.mode}
              </button>
            ))}
            <button
              type="button"
              className="tx-primary-btn"
              onClick={() => {
                updateTx({ ...tx, key: { ...tx.key, locked: true } });
                setKeyCandidates([]);
              }}
            >
              <Lock size={11} /> Bevestig &amp; Lock
            </button>
            <button type="button" className="tx-chip-btn" onClick={() => setKeyCandidates([])}>
              Sluit
            </button>
          </div>
        </div>
      )}

      {learnResult && (
        <div className="tx-banner">
          <span>
            Learn voorstel: <strong>{INPUT_TYPES[learnResult.suggestedType].label}</strong> (
            {noteLabel(learnResult.lowMidi, tx.useFlats)} – {noteLabel(learnResult.highMidi, tx.useFlats)},{' '}
            {learnResult.lowHz}–{learnResult.highHz} Hz · {learnResult.frameCount} frames)
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="tx-primary-btn"
              onClick={() => {
                updateTx({
                  ...tx,
                  inputType: learnResult.suggestedType,
                  lowHz: learnResult.lowHz,
                  highHz: learnResult.highHz,
                });
                setLearnResult(null);
                setStatusMsg('Stembereik toegepast.');
              }}
            >
              Bevestig bereik
            </button>
            <button type="button" className="tx-chip-btn" onClick={runLearn}>
              Opnieuw
            </button>
            <button type="button" className="tx-chip-btn" onClick={() => setLearnResult(null)}>
              Annuleer
            </button>
          </div>
        </div>
      )}

      {statusMsg && (
        <div className="tx-banner" role="status">
          <span>{statusMsg}</span>
          <button type="button" className="tx-chip-btn" onClick={() => setStatusMsg('')}>
            OK
          </button>
        </div>
      )}
      {warnMsg && (
        <div className="tx-banner is-warn" role="alert">
          <span>{warnMsg}</span>
          <button type="button" className="tx-chip-btn" onClick={() => setWarnMsg('')}>
            Sluit
          </button>
        </div>
      )}

      {/* 3. MAIN BODY (AUTO | GRAPH | HARMONY) */}
      <div className="tx-body">
        {tx.view === 'auto' && (
          <>
            <section className="tx-auto-stage" aria-label="Auto Mode hoofdregelaars">
              <div className="tx-auto-side-knob">
                <Knob
                  label="Retune Speed"
                  size="lg"
                  value={Math.min(100, tx.retuneSpeed)}
                  min={0}
                  max={100}
                  defaultValue={20}
                  unit="ms"
                  onChange={(v) => updateTx({ ...tx, retuneSpeed: v })}
                  onAutomate={() => addAutomationLane('retuneSpeed', tx.retuneSpeed)}
                />
              </div>

              <div className="tx-auto-side-knob">
                <Knob
                  label="Flex"
                  size="lg"
                  value={tx.flex}
                  min={0}
                  max={100}
                  defaultValue={0}
                  disabled={classic}
                  disabledReason="Flex is uitgeschakeld in Classic Mode (Pro X-gedrag)"
                  onChange={(v) => updateTx({ ...tx, flex: v })}
                  onAutomate={() => addAutomationLane('flex', tx.flex)}
                />
              </div>

              <PitchMeter
                meter={activeMeter}
                range={tx.meterRange}
                useFlats={tx.useFlats}
                transpose={tx.transpose}
                classic={classic}
                held={held}
                bypassed={tx.bypass}
                measuredOutput={!!measured}
                onToggleRange={() => updateTx({ ...tx, meterRange: tx.meterRange === 100 ? 50 : 100 }, false)}
                onHoldStart={() => {
                  heldMeterRef.current = liveMeter;
                  setHeld(true);
                }}
                onHoldEnd={() => setHeld(false)}
              />

              <div className="tx-auto-side-knob">
                <Knob
                  label="Natural Vibrato"
                  size="lg"
                  bipolar
                  value={tx.naturalVibrato}
                  min={-12}
                  max={12}
                  step={0.5}
                  defaultValue={0}
                  onChange={(v) => updateTx({ ...tx, naturalVibrato: v })}
                />
              </div>

              <div className="tx-auto-side-knob">
                <Knob
                  label="Humanize"
                  size="lg"
                  value={tx.humanize}
                  min={0}
                  max={100}
                  defaultValue={0}
                  onChange={(v) => updateTx({ ...tx, humanize: v })}
                  onAutomate={() => addAutomationLane('humanize', tx.humanize)}
                />
              </div>
            </section>

            {/* Collapsible Advanced Bar */}
            <button
              type="button"
              className="tx-adv-toggle"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((v) => !v)}
            >
              {advancedOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              Advanced
              {tx.vibrato.enabled && <span className="tx-custom-pill">Create Vibrato</span>}
              {tx.midi.mode !== 'off' && <span className="tx-custom-pill">MIDI: {tx.midi.mode}</span>}
              {tx.amount < 100 && <span className="tx-custom-pill">Amount {tx.amount}%</span>}
            </button>

            {advancedOpen && (
              <section className="tx-adv-drawer" aria-label={uiEn.advanced}>
                <div className="tx-adv-card">
                  <h4>Correctie &amp; Bereik</h4>
                  <div className="tx-adv-row">
                    <Knob
                      label="Amount"
                      size="sm"
                      value={tx.amount}
                      min={0}
                      max={100}
                      defaultValue={100}
                      unit="%"
                      onChange={(v) => updateTx({ ...tx, amount: v })}
                      onAutomate={() => addAutomationLane('amount', tx.amount)}
                    />
                    <Knob
                      label="Speed (ext)"
                      size="sm"
                      value={tx.retuneSpeed}
                      min={0}
                      max={250}
                      defaultValue={20}
                      unit="ms"
                      onChange={(v) => updateTx({ ...tx, retuneSpeed: v })}
                    />
                    <Knob
                      label="Low Hz"
                      size="sm"
                      value={tx.lowHz}
                      min={40}
                      max={400}
                      defaultValue={110}
                      unit="Hz"
                      onChange={(v) => updateTx({ ...tx, inputType: 'custom', lowHz: v })}
                    />
                    <Knob
                      label="High Hz"
                      size="sm"
                      value={tx.highHz}
                      min={220}
                      max={1500}
                      defaultValue={660}
                      unit="Hz"
                      onChange={(v) => updateTx({ ...tx, inputType: 'custom', highHz: v })}
                    />
                  </div>
                  <div className="tx-adv-row">
                    <label className="tx-inline-check">
                      <input
                        type="checkbox"
                        checked={tx.formantPreserve}
                        disabled={classic}
                        onChange={(e) => updateTx({ ...tx, formantPreserve: e.target.checked })}
                      />
                      Formantbehoud (stemkleur behouden)
                    </label>
                    <Knob
                      label="Transpose ±24"
                      size="sm"
                      bipolar
                      value={tx.transpose}
                      min={-24}
                      max={24}
                      defaultValue={0}
                      unit="st"
                      disabled={classic}
                      onChange={(v) => updateTx({ ...tx, transpose: v })}
                    />
                  </div>
                </div>

                <div className="tx-adv-card">
                  <h4>Create Vibrato (kunstmatig)</h4>
                  <label className="tx-inline-check">
                    <input
                      type="checkbox"
                      checked={tx.vibrato.enabled}
                      onChange={(e) => updateTx({ ...tx, vibrato: { ...tx.vibrato, enabled: e.target.checked } })}
                    />
                    Activeer kunstmatige vibrato op aangehouden noten
                  </label>
                  <div className="tx-adv-row">
                    <select
                      aria-label="Vibrato golfvorm"
                      value={tx.vibrato.shape}
                      onChange={(e) =>
                        updateTx({ ...tx, vibrato: { ...tx.vibrato, shape: e.target.value as TuneXState['vibrato']['shape'] } })
                      }
                    >
                      <option value="sine">Sine</option>
                      <option value="triangle">Triangle</option>
                      <option value="square">Square</option>
                    </select>
                    <Knob
                      label="Rate"
                      size="sm"
                      value={tx.vibrato.rate}
                      min={0.5}
                      max={12}
                      step={0.1}
                      defaultValue={5.5}
                      unit="Hz"
                      disabled={!tx.vibrato.enabled}
                      onChange={(v) => updateTx({ ...tx, vibrato: { ...tx.vibrato, rate: v } })}
                    />
                    <Knob
                      label="Depth"
                      size="sm"
                      value={tx.vibrato.depth}
                      min={0}
                      max={100}
                      defaultValue={35}
                      unit="ct"
                      disabled={!tx.vibrato.enabled}
                      onChange={(v) => updateTx({ ...tx, vibrato: { ...tx.vibrato, depth: v } })}
                    />
                    <Knob
                      label="Delay"
                      size="sm"
                      value={tx.vibrato.delay}
                      min={0}
                      max={2}
                      step={0.05}
                      defaultValue={0.25}
                      unit="s"
                      disabled={!tx.vibrato.enabled}
                      onChange={(v) => updateTx({ ...tx, vibrato: { ...tx.vibrato, delay: v } })}
                    />
                    <Knob
                      label="Onset"
                      size="sm"
                      value={tx.vibrato.onset}
                      min={0}
                      max={2}
                      step={0.05}
                      defaultValue={0.25}
                      unit="s"
                      disabled={!tx.vibrato.enabled}
                      onChange={(v) => updateTx({ ...tx, vibrato: { ...tx.vibrato, onset: v } })}
                    />
                  </div>
                </div>

                <div className="tx-adv-card">
                  <h4>MIDI &amp; Automation</h4>
                  <div className="tx-adv-row">
                    <select
                      aria-label="MIDI modus"
                      value={tx.midi.mode}
                      onChange={(e) =>
                        updateTx({ ...tx, midi: { ...tx.midi, mode: e.target.value as TuneXState['midi']['mode'] } })
                      }
                    >
                      <option value="off">MIDI Uit</option>
                      <option value="target">Target Notes (lead)</option>
                      <option value="learnScale">Learn Scale</option>
                      <option value="harmonyTriggers">Harmony Triggers</option>
                    </select>
                    <select
                      aria-label="MIDI polyfonie keuze"
                      value={tx.midi.polyMode}
                      onChange={(e) =>
                        updateTx({ ...tx, midi: { ...tx.midi, polyMode: e.target.value as TuneXState['midi']['polyMode'] } })
                      }
                    >
                      <option value="last">{uiEn.lastPlayed}</option>
                      <option value="highest">Hoogste noot</option>
                      <option value="lowest">Laagste noot</option>
                    </select>
                  </div>
                  <div className="tx-adv-row">
                    <small style={{ color: '#8b9bb4' }}>{midiStatus || 'Rechtsklik op een knop voor Create Automation.'}</small>
                    {tx.automation.length > 0 && (
                      <span className="tx-custom-pill">{tx.automation.length} automation lane(s)</span>
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* Piano Keyboard across bottom */}
            <TuneKeyboard
              root={tx.key.root}
              allowedDegrees={allowedDegrees}
              noteStates={tx.noteStates}
              inputMidi={activeMeter.inputMidi}
              targetMidi={activeMeter.targetMidi}
              lowMidi={inputRangeInfo.lowMidi}
              highMidi={inputRangeInfo.highMidi}
              useFlats={tx.useFlats}
              isCustomScale={tx.scaleId === 'custom' || Object.keys(tx.noteStates).length > 0}
              midiLearning={midiLearningScale}
              onToggleNote={toggleKeyboardNote}
              onResetOctave={(oct) => {
                const next = { ...tx.noteStates };
                const a = (oct + 1) * 12;
                for (let m = a; m < a + 12; m++) delete next[m];
                updateTx({ ...tx, noteStates: next });
              }}
              onResetScale={() => updateTx({ ...tx, noteStates: {} })}
              onToggleMidiLearn={() => {
                if (midiLearningScale && midiLearnedPcs.length > 0) {
                  updateTx({
                    ...tx,
                    scaleId: 'custom',
                    key: { ...tx.key, mode: 'custom', allowed: midiLearnedPcs, source: 'MIDI Learn' },
                  });
                  setStatusMsg(`Schaal geleerd uit MIDI (${midiLearnedPcs.length} tonen).`);
                }
                setMidiLearnedPcs([]);
                setMidiLearningScale((v) => !v);
              }}
            />
          </>
        )}

        {/* GRAPH VIEW */}
        {tx.view === 'graph' && (
          <>
            <div className="tx-graph-toolbar">
              <button
                type="button"
                className="tx-primary-btn"
                disabled={analyzing || !source}
                onClick={() => void runTrackPitch(false)}
              >
                <Activity size={12} /> Track Pitch
              </button>
              <button
                type="button"
                className="tx-chip-btn"
                disabled={analyzing || !source || classic}
                title={classic ? 'Tijdcorrectie is uitgeschakeld in Classic Mode' : 'Analyseer toonhoogte én tijdankers'}
                onClick={() => void runTrackPitch(true)}
              >
                Track Pitch + Time
              </button>

              <div className="tx-seg">
                {(
                  [
                    ['select', 'Select'],
                    ['note', 'Note'],
                    ['line', 'Line'],
                    ['curve', 'Curve'],
                    ['movePoint', 'Move Point'],
                    ['moveRegion', 'Move Region'],
                  ] as const
                ).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    disabled={classic && (id === 'movePoint' || id === 'moveRegion')}
                    aria-pressed={graphTool === id}
                    onClick={() => setGraphTool(id)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <button type="button" className="tx-chip-btn" disabled={!doc} onClick={createCurveFromAuto}>
                Create Curve from Auto
              </button>
              <button
                type="button"
                className={`tx-chip-btn${snapToNote ? ' is-active' : ''}`}
                aria-pressed={snapToNote}
                onClick={() => setSnapToNote((v) => !v)}
              >
                Snap Note
              </button>
              <button
                type="button"
                className={`tx-chip-btn${snapToScale ? ' is-active' : ''}`}
                aria-pressed={snapToScale}
                onClick={() => setSnapToScale((v) => !v)}
              >
                Snap Scale
              </button>
              <button
                type="button"
                className={`tx-chip-btn${tuneSelectionOnly ? ' is-active' : ''}`}
                aria-pressed={tuneSelectionOnly}
                onClick={() => setTuneSelectionOnly((v) => !v)}
              >
                Tune Selection Only
              </button>
              <button
                type="button"
                className={`tx-chip-btn${measured ? ' is-active' : ''}`}
                disabled={!doc || measuring}
                onClick={() => (measured ? setMeasured(undefined) : void runMeasureOutput())}
              >
                {measuring ? 'Meten…' : measured ? 'Nagemeten ✓' : 'Measure Output'}
              </button>
              <button
                type="button"
                className="tx-chip-btn"
                disabled={!doc}
                onClick={() => {
                  if (!doc) return;
                  const nextDoc: Pitch = {
                    ...doc,
                    points: [],
                    timeAnchors: undefined,
                    notes: doc.notes.map((n) =>
                      within(n, rangeA, rangeB) && !n.locked
                        ? { ...n, manual: undefined, retuneSpeed: undefined, naturalVibrato: undefined, formant: undefined, delay: 0 }
                        : n,
                    ),
                  };
                  setDoc(nextDoc);
                  onLiveSync(buildNextSession(tx, nextDoc));
                }}
              >
                Reset Selection
              </button>
              <span className="tx-spacer" />
              <label className="tx-inline-check">
                Density
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={noteDensity}
                  onChange={(e) => setNoteDensity(Number(e.target.value))}
                  style={{ width: 64 }}
                />
              </label>
              <button type="button" className="tx-chip-btn" onClick={() => setZoom((z) => Math.max(1, z / 2))}>
                −
              </button>
              <button type="button" className="tx-chip-btn" onClick={() => setZoom((z) => Math.min(16, z * 2))}>
                +
              </button>
              <button
                type="button"
                className="tx-chip-btn"
                onClick={() => setCollapseHeader((v) => !v)}
                title="Klap bovenste strook in voor meer tekenruimte"
              >
                {collapseHeader ? 'Toon strook' : 'Meer ruimte'}
              </button>
            </div>

            <div className="tx-graph-stage">
              {!source && (
                <div className="tx-banner is-warn">
                  <span>
                    Geen opname op dit spoor. Gebruik <strong>Auto</strong> met Monitor om live in te zingen, of neem eerst een take op.
                  </span>
                </div>
              )}

              {source && !doc && (
                <div className="tx-banner">
                  <span>Klik op <strong>Track Pitch</strong> om de zanglijn van <strong>{targetName}</strong> in het raster te laden.</span>
                  <button type="button" className="tx-primary-btn" onClick={() => void runTrackPitch(false)}>
                    Track Pitch starten
                  </button>
                </div>
              )}

              {source && doc && (
                <>
                  <Grid
                    d={applyTuneXToPitch(doc, tx)}
                    source={source}
                    measured={measured}
                    a={rangeA}
                    b={rangeB}
                    selected={selectedNotes}
                    select={setSelectedNotes}
                    change={(next) => {
                      setDoc(next);
                      onLiveSync(buildNextSession(tx, next));
                    }}
                    melody={false}
                    graph={graphTool === 'curve' || graphTool === 'line'}
                    snap={snapToNote}
                    zoom={zoom}
                    position={playPos}
                  />

                  {/* Per-Object Inspector & Timing Nudge */}
                  {selectedNoteObj && (
                    <div className="tx-graph-inspector">
                      <strong>
                        {label(selectedNoteObj.center)} → {label(segmentTarget(selectedNoteObj, doc))}
                      </strong>
                      <button
                        type="button"
                        className={`tx-chip-btn${selectedNoteObj.locked ? ' is-active' : ''}`}
                        onClick={() => {
                          const nextDoc: Pitch = {
                            ...doc,
                            notes: doc.notes.map((n, i) =>
                              selectedNotes.includes(i)
                                ? { ...n, locked: !n.locked, manual: n.locked ? n.manual : segmentTarget(n, doc) }
                                : n,
                            ),
                          };
                          setDoc(nextDoc);
                          onLiveSync(buildNextSession(tx, nextDoc));
                        }}
                      >
                        {selectedNoteObj.locked ? <Lock size={11} /> : <Unlock size={11} />} Lock
                      </button>

                      <button
                        type="button"
                        className="tx-chip-btn"
                        disabled={selectedNoteObj.locked}
                        onClick={() => {
                          const nextDoc: Pitch = {
                            ...doc,
                            notes: doc.notes.map((n, i) =>
                              selectedNotes.includes(i)
                                ? { ...n, manual: nearest(n.center, tx.key) }
                                : n,
                            ),
                          };
                          setDoc(nextDoc);
                          onLiveSync(buildNextSession(tx, nextDoc));
                        }}
                      >
                        Center Note
                      </button>

                      <label className="tx-inline-check">
                        Retune ({selectedNoteObj.retuneSpeed !== undefined ? 'Lokaal' : 'Track'})
                        <input
                          type="number"
                          min={0}
                          max={250}
                          value={selectedNoteObj.retuneSpeed ?? tx.retuneSpeed}
                          style={{ width: 54 }}
                          onChange={(e) => {
                            const val = clamp(Number(e.target.value), 0, 250);
                            const nextDoc: Pitch = {
                              ...doc,
                              notes: doc.notes.map((n, i) =>
                                selectedNotes.includes(i) ? { ...n, retuneSpeed: val } : n,
                              ),
                            };
                            setDoc(nextDoc);
                            onLiveSync(buildNextSession(tx, nextDoc));
                          }}
                        />
                        ms
                      </label>

                      <label className="tx-inline-check">
                        Vibrato ({selectedNoteObj.naturalVibrato !== undefined ? 'Lokaal' : 'Track'})
                        <input
                          type="number"
                          min={-12}
                          max={12}
                          step={0.5}
                          value={selectedNoteObj.naturalVibrato ?? tx.naturalVibrato}
                          style={{ width: 50 }}
                          onChange={(e) => {
                            const val = clamp(Number(e.target.value), -12, 12);
                            const nextDoc: Pitch = {
                              ...doc,
                              notes: doc.notes.map((n, i) =>
                                selectedNotes.includes(i) ? { ...n, naturalVibrato: val } : n,
                              ),
                            };
                            setDoc(nextDoc);
                            onLiveSync(buildNextSession(tx, nextDoc));
                          }}
                        />
                      </label>

                      {!classic && (
                        <label className="tx-inline-check" title="Verschuif begin van deze lettergreep tussen vaste omliggende ankers">
                          Timing Shift
                          <input
                            type="number"
                            min={-150}
                            max={150}
                            step={5}
                            value={selectedNoteObj.delay ?? 0}
                            style={{ width: 56 }}
                            onChange={(e) => {
                              const ms = clamp(Number(e.target.value), -150, 150);
                              const shiftSamples = Math.round((ms * doc.rate) / 1000);
                              const prevB = doc.notes[selectedNotes[0] - 1]?.b ?? Math.max(0, selectedNoteObj.a - Math.round(doc.rate * 0.25));
                              const nextA = doc.notes[selectedNotes[0] + 1]?.a ?? Math.min(doc.length, selectedNoteObj.b + Math.round(doc.rate * 0.25));
                              const targetStart = clamp(selectedNoteObj.a + shiftSamples, prevB + 16, selectedNoteObj.b - 16);
                              const anchors = [
                                { source: prevB, target: prevB, fixed: true },
                                { source: selectedNoteObj.a, target: targetStart },
                                { source: nextA, target: nextA, fixed: true },
                              ];
                              const nextDoc: Pitch = {
                                ...doc,
                                timeAnchors: ms === 0 ? undefined : anchors,
                                notes: doc.notes.map((n, i) =>
                                  selectedNotes.includes(i) ? { ...n, delay: ms } : n,
                                ),
                              };
                              setDoc(nextDoc);
                              onLiveSync(buildNextSession(tx, nextDoc));
                            }}
                          />
                          ms
                        </label>
                      )}

                      <button
                        type="button"
                        className="tx-chip-btn"
                        onClick={() => {
                          const nextDoc: Pitch = {
                            ...doc,
                            notes: doc.notes.map((n, i) =>
                              selectedNotes.includes(i)
                                ? { ...n, retuneSpeed: undefined, naturalVibrato: undefined, formant: undefined, delay: 0 }
                                : n,
                            ),
                          };
                          setDoc(nextDoc);
                          onLiveSync(buildNextSession(tx, nextDoc));
                        }}
                      >
                        Reset to Track
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}

        {/* HARMONY VIEW */}
        {tx.view === 'harmony' && (
          <>
            <HarmonyView
              state={tx}
              meter={activeMeter}
              held={held}
              tracks={session.tracks.filter((tr) => tr.id !== track.id)}
              hasSelection={!!span}
              hasHook={!!hookSection}
              onChange={(next) => updateTx(next)}
              onHoldStart={() => {
                heldMeterRef.current = liveMeter;
                setHeld(true);
              }}
              onHoldEnd={() => setHeld(false)}
              onHarmonizeSelection={() => addHarmonySpans(rangeA / rate, rangeB / rate, span ? 'Selectie' : 'Clip')}
              onHarmonyOnHook={() => {
                if (hookSection) {
                  const secPerBar = 240 / session.bpm;
                  addHarmonySpans((hookSection.bar - 1) * secPerBar, (hookSection.bar - 1 + hookSection.bars) * secPerBar, `Hook (${hookSection.name})`);
                } else {
                  addHarmonySpans(rangeA / rate, rangeB / rate, 'Selectie');
                }
              }}
              onSendVoicesToTracks={(indices, processed) => void handleSendVoicesToTracks(indices, processed)}
            />
            <TuneKeyboard
              root={tx.key.root}
              allowedDegrees={allowedDegrees}
              noteStates={tx.noteStates}
              inputMidi={activeMeter.inputMidi}
              targetMidi={activeMeter.targetMidi}
              lowMidi={inputRangeInfo.lowMidi}
              highMidi={inputRangeInfo.highMidi}
              useFlats={tx.useFlats}
              isCustomScale={tx.scaleId === 'custom' || Object.keys(tx.noteStates).length > 0}
              midiLearning={midiLearningScale}
              onToggleNote={toggleKeyboardNote}
              onResetOctave={(oct) => {
                const next = { ...tx.noteStates };
                const a = (oct + 1) * 12;
                for (let m = a; m < a + 12; m++) delete next[m];
                updateTx({ ...tx, noteStates: next });
              }}
              onResetScale={() => updateTx({ ...tx, noteStates: {} })}
              onToggleMidiLearn={() => setMidiLearningScale((v) => !v)}
            />
          </>
        )}
      </div>
    </dialog>
  );
}
