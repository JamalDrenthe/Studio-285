import { MAX_PRODUCTION_BARS, PRODUCTION_END_BAR } from '../../tempo/productionBounds';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Eraser,
  Lock,
  MousePointer2,
  Paintbrush,
  Pencil,
  Piano,
  Scissors,
  Unlock,
  VolumeX,
} from 'lucide-react';
import {degrees,names,validKey} from '../../vocal/pitch/model'
import { dawAudioEngine } from '../../audio/DawAudioEngine';
import { useDawStore } from '../../store/useDawStore';
import {
  C_MINOR_PENTATONIC_SEMITONES,
  HARMONIC_WHEEL_CHORDS,
  isPitchInScale,
  midiToNoteName,
} from '../../utils/musicTheory';
import { acceptsPaneKey, editSelectedNotes, paneCode, pianoCommand } from '../../utils/paneShortcuts';
import { buildMidiRows, matchMidiOverlays, readMidiOverlays } from '../../utils/midiRows';
import { PrivateSamplePacks } from '../shared/PrivateSamplePacks';
import { RotaryKnob } from '../shared/RotaryKnob';
import { createInstrumentInstance, defaultGroovePatterns, INSTRUMENT_CATALOG } from '../../instruments/catalog';
import { InstrumentWindow, type RecordedInstrumentNote } from '../../instruments/InstrumentWindow';
import type { JDInstrumentInstance } from '../../instruments/types';

const COLOR_PALETTE = [
  '#18d8f0', '#22d3ee', '#52ff5a', '#f5b027',
  '#ff6b2b', '#ff4f5e', '#f038a8', '#9b51ff',
  '#6366f1', '#2b7cff', '#14b8a6', '#eab308',
];

const EXPRESSION_TABS = [
  { id: 'velocity', label: 'Velocity' },
  { id: 'pan', label: 'Pan' },
  { id: 'release', label: 'Release' },
  { id: 'pitchFine', label: 'Pitch Fine' },
  { id: 'cutoff', label: 'Cutoff' },
  { id: 'resonance', label: 'Resonance' },
] as const;

const MIN_MIDI = 46; // Bb2
const MAX_MIDI = 96; // C7
const TOTAL_STEPS = 64; // Four bars at sixteen steps per bar
const STEP_WIDTH = 19;
const ROW_H = 14;

export const PianoRollView: React.FC = () => {
  const allNotes = useDawStore((s) => s.pianoRollNotes);
  const clips = useDawStore((s) => s.playlistClips);
  const projectId = useDawStore((s) => s.activeProjectId);
  const pickedMidi=useDawStore(s=>s.selectedMidiClipId);
  const setPickedMidi=(id:string)=>useDawStore.setState(s=>{
    const clip=s.playlistClips.find(c=>c.id===id);
    const track=clip&&s.playlistTracks.find(t=>t.id===clip.trackId);
    return {selectedMidiClipId:id,...(track?{selectedMixerChannelId:track.mixerInsert}:{})};
  });
  const [drumPitch,setDrumPitch] = useState('');
  const [status,setStatus] = useState('');
  const midiClips=clips.filter(c=>c.midi);
  const activeMidi=midiClips.find(c=>c.id===pickedMidi) ?? (pickedMidi==='native'?undefined:midiClips[0]);
  const notes = allNotes.filter(n=>n.midiClipId===activeMidi?.id);
  const projectKey=useDawStore(s=>s.savedProjects.find(p=>p.id===s.activeProjectId)?.snapshot.pitchKey)
  const key=projectKey&&validKey(projectKey)?projectKey:undefined
  const allowed=key?degrees(key).map(v=>(v+key.root)%12):C_MINOR_PENTATONIC_SEMITONES
  const [ghosts,showGhosts]=useState(false)
  function vocalGuide(){
    const s=useDawStore.getState()
    const label='Vocal Guide '+crypto.randomUUID().slice(0,6)
    const factor=15000/s.bpm
    const usable=notes.filter(n=>!n.muted)
    if(!usable.length)return
    try{
      const data=buildMidiRows([{name:label,muted:true,startMs:Math.round(((activeMidi?.startBar??1)-1)*16*factor),notes:usable.map(n=>[n.pitch,n.midiChannel??0,Math.round(n.velocity*127),Math.round(n.startStep*factor),Math.max(1,Math.round(n.durationSteps*factor))])}],s)
      useDawStore.setState({playlistTracks:[...s.playlistTracks,...data.tracks],playlistClips:[...s.playlistClips,...data.clips],pianoRollNotes:[...s.pianoRollNotes,...data.notes]})
      setStatus(label+' · Vocal Studio → Edit Pitch → JD Melody')
    }catch(e){setStatus(String(e))}
  }
  const percussion = Array.from(new Set(notes.filter(n=>n.midiChannel===9).map(n=>n.pitch))).sort((a,b)=>a-b);
  const minMidi=activeMidi ? Math.max(0,Math.min(MIN_MIDI,...notes.map(n=>n.pitch))-2) : MIN_MIDI;
  const maxMidi=activeMidi ? Math.min(127,Math.max(72,...notes.map(n=>n.pitch))+2) : MAX_MIDI;
  const steps=activeMidi ? Math.min(MAX_PRODUCTION_BARS*16,Math.ceil(activeMidi.lengthBars*16)) : TOTAL_STEPS;
  async function importMidi(files: File[]) {
    const saved=useDawStore.getState();
    try {
      const result=buildMidiRows(matchMidiOverlays(await readMidiOverlays(files),await import('../../firebase/studioCloud').then(m=>m.privateMidiCatalog()).catch(()=>[])),saved);
      const current=useDawStore.getState();
      if(current.activeProjectId!==saved.activeProjectId || current.playlistClips!==saved.playlistClips) throw Error('Playlist changed. Try again.');
      if(!result.clips.length) throw Error('No new MIDI notes found.');
      useDawStore.setState({playlistTracks:[...current.playlistTracks,...result.tracks],playlistClips:[...current.playlistClips,...result.clips],
        pianoRollNotes:[...current.pianoRollNotes,...result.notes]});
      setPickedMidi(result.clips[0].id);
      setStatus(result.notes.length+' notes imported. WAV and MIDI layers play together; mute a channel only if you choose.');
    } catch (e) { setStatus(e instanceof Error ? e.message : 'MIDI import failed.'); }
  }
  function instrument(sampleId?:string,sampleName?:string,root?:number) {
    if(!activeMidi) return;
    useDawStore.setState(s=>({playlistClips:s.playlistClips.map(c=>{
      if(c.id!==activeMidi.id||!c.midi) return c;
      const drums={...c.midi.drums};
      if(drumPitch && sampleId && sampleName) { drums[Number(drumPitch)]={id:sampleId,name:sampleName}; return {...c,midi:{...c.midi,drums}}; }
      return {...c,midi:{...c.midi,sampleId:sampleId??c.midi.sampleId,sampleName:sampleName??c.midi.sampleName,root:root??c.midi.root}};
    })}));
  }
  const [instOpen, setInstOpen] = useState(false);
  const bpm = useDawStore((s) => s.bpm);
  const playlistTracks = useDawStore((s) => s.playlistTracks);
  const stepRows = useDawStore((s) => s.stepRows);

  function openClipInstrument() {
    if (!activeMidi) return;
    if (!activeMidi.midi?.jdInstrument) {
      const def = createInstrumentInstance('jd-electrik-piano');
      useDawStore.setState((s) => ({
        playlistClips: s.playlistClips.map((c) =>
          c.id === activeMidi.id && c.midi ? { ...c, midi: { ...c.midi, jdInstrument: def } } : c,
        ),
      }));
    }
    setInstOpen(true);
  }

  function updateActiveInstrument(nextInst: JDInstrumentInstance) {
    if (!activeMidi) return;
    useDawStore.setState((s) => ({
      playlistClips: s.playlistClips.map((c) =>
        c.id === activeMidi.id && c.midi ? { ...c, name: nextInst.name, midi: { ...c.midi, jdInstrument: nextInst } } : c,
      ),
    }));
  }

  function recordInstrumentNotes(captured: RecordedInstrumentNote[], inst: JDInstrumentInstance) {
    if (!activeMidi) return;
    const s = useDawStore.getState();
    const stepsPerSec = s.bpm / 15;
    const newNotes = captured.map((n) => ({
      id: crypto.randomUUID(),
      pitch: n.pitch,
      startStep: Number(Math.max(0, n.startSec * stepsPerSec).toFixed(3)),
      durationSteps: Number(Math.max(0.25, n.durationSec * stepsPerSec).toFixed(3)),
      velocity: n.velocity,
      pan: 0,
      release: 0.5,
      pitchFine: 0,
      cutoff: 0.5,
      resonance: 0,
      color: INSTRUMENT_CATALOG[inst.id].color,
      midiClipId: activeMidi.id,
      midiChannel: 0,
    }));
    const maxEndStep = newNotes.reduce((m, n) => Math.max(m, n.startStep + n.durationSteps), activeMidi.lengthBars * 16);
    const nextLengthBars = Math.max(activeMidi.lengthBars, Math.min(PRODUCTION_END_BAR-activeMidi.startBar, Math.ceil(maxEndStep / 16)));
    useDawStore.setState({
      playlistClips: s.playlistClips.map((c) => (c.id === activeMidi.id ? { ...c, lengthBars: nextLengthBars } : c)),
      pianoRollNotes: [...s.pianoRollNotes, ...newNotes],
    });
    setStatus(`${newNotes.length} MIDI-noten opgenomen in ${activeMidi.name}.`);
  }

  function commitGrooveToActiveClip(inst: JDInstrumentInstance) {
    if (!activeMidi) return;
    const slots = inst.groovePatterns ?? defaultGroovePatterns();
    const slot = slots[Math.max(0, Math.min(slots.length - 1, inst.grooveSlot ?? 0))] ?? slots[0];
    const out: typeof allNotes = [];
    const color = INSTRUMENT_CATALOG[inst.id].color;
    for (let bar = 0; bar < 2; bar++) {
      for (let step = 0; step < 16; step++) {
        for (const part of ['lead', 'chord', 'bass', 'perc'] as const) {
          const val = slot.steps[part]?.[step] ?? 0;
          if (val <= 0) continue;
          const pitch = part === 'perc' ? (val === 1 ? 36 : val === 2 ? 42 : 38) : Math.max(0, Math.min(127, val));
          for (const interval of part === 'chord' ? [0, 3, 7] : [0]) out.push({
            id: crypto.randomUUID(),
            pitch: Math.min(127, pitch + interval),
            startStep: bar * 16 + step,
            durationSteps: part === 'chord' ? 2 : part === 'perc' ? 0.5 : 1,
            velocity: 0.85,
            pan: 0,
            release: 0.5,
            pitchFine: 0,
            cutoff: 0.5,
            resonance: 0,
            color,
            midiClipId: activeMidi.id,
            midiChannel: part === 'perc' ? 9 : 0,
          });
        }
      }
    }
    if (!out.length) return;
    useDawStore.setState((s) => ({
      pianoRollNotes: [...s.pianoRollNotes, ...out],
      playlistClips: s.playlistClips.map((c)=>c.id===activeMidi.id?{...c,lengthBars:Math.max(c.lengthBars,2)}:c),
    }));
    setStatus(`ChipGroove Pattern ${slot.name} (${out.length} noten) toegevoegd aan Piano Roll.`);
  }

  const isLowLight = useDawStore(s => s.playlistClips.some(clip => clip.pianoRoll));
  const tool = useDawStore((s) => s.pianoRollTool);
  const activeColor = useDawStore((s) => s.pianoRollColor);
  const scaleLock = useDawStore((s) => s.pianoRollScaleLock);
  const snap = useDawStore((s) => s.pianoRollSnap);
  const exprTab = useDawStore((s) => s.pianoRollExpressionTab);
  const currentStep = useDawStore((s) => s.currentStep);
  const harmonizer3rd = useDawStore((s) => s.harmonizer3rd);
  const harmonizer5th = useDawStore((s) => s.harmonizer5th);
  const harmonizer7th = useDawStore((s) => s.harmonizer7th);
  const strumAmount = useDawStore((s) => s.strumAmount);
  const humanizeAmount = useDawStore((s) => s.humanizeAmount);
  const morphContour = useDawStore((s) => s.morphContour);

  const setTool = useDawStore((s) => s.setPianoRollTool);
  const setColor = useDawStore((s) => s.setPianoRollColor);
  const toggleScaleLock = useDawStore((s) => s.togglePianoRollScaleLock);
  const setSnap = useDawStore((s) => s.setPianoRollSnap);
  const setExprTab = useDawStore((s) => s.setPianoRollExpressionTab);
  const toggleNote = useDawStore((s) => s.togglePianoRollNote);
  const updateNoteExpr = useDawStore((s) => s.updatePianoRollNoteExpression);
  const setHarmonizerKnobs = useDawStore((s) => s.setHarmonizerKnobs);
  const setStrumAndHumanize = useDawStore((s) => s.setStrumAndHumanize);
  const applyMelodyMorph = useDawStore((s) => s.applyMelodyMorph);
  const insertChordFromWheel = useDawStore((s) => s.insertChordFromWheel);

  const [selection,setSelection]=useState<Set<string>>(()=>new Set());
  useEffect(()=>setSelection(new Set()),[projectId,activeMidi?.id]);
  useEffect(()=>{
    function shortcut(event:KeyboardEvent){
      if(!acceptsPaneKey(event,'piano-roll'))return;
      const key=paneCode(event);
      const command=pianoCommand(key);
      const selected=new Set(notes.filter(n=>selection.has(n.id)).map(n=>n.id));
      if(key==='mod+a'){event.preventDefault();event.stopPropagation();setSelection(new Set(notes.map(n=>n.id)));return;}
      if(key==='escape'&&selected.size){event.preventDefault();event.stopPropagation();setSelection(new Set());return;}
      if(!command||!selected.size)return;
      event.preventDefault();event.stopPropagation();
      if(event.repeat&&['chop','legato','mute','unmute','quantize'].includes(command))return;
      const state=useDawStore.getState();
      const grid=snap==='1/4 step'?.25:snap==='1/2 step'?.5:1;
      const result=editSelectedNotes(state.pianoRollNotes,selected,command,grid,steps);
      if(result.notes!==state.pianoRollNotes)useDawStore.setState({pianoRollNotes:result.notes});
      setSelection(result.selection);
    }
    window.addEventListener('keydown',shortcut,true);
    return ()=>window.removeEventListener('keydown',shortcut,true);
  },[notes,selection,snap,steps]);
  function selectNote(id:string|undefined, extend:boolean){
    if(!id){if(!extend)setSelection(new Set());return;}
    setSelection(previous=>{
      const next=new Set(extend?previous:[]);
      if(extend&&next.has(id))next.delete(id);else next.add(id);
      return next;
    });
  }

  const [voice, setVoice] = useState<'keys'|'sub'>('keys');
  useEffect(()=>{setDrumPitch('');setStatus('');},[projectId]);
  const gridScroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if(activeMidi&&gridScroller.current) { gridScroller.current.scrollTop=Math.max(0,(maxMidi-(notes[0]?.pitch??60)-5)*ROW_H); gridScroller.current.scrollLeft=0; }
    else if (isLowLight && gridScroller.current) gridScroller.current.scrollTop = (MAX_MIDI - 82) * ROW_H;
  }, [isLowLight,activeMidi?.id]);
  const [pressedMidi, setPressedMidi] = useState<number | null>(null);

  const pitches = useMemo(() => {
    const arr: number[] = [];
    for (let m = maxMidi; m >= minMidi; m--) arr.push(m);
    return arr;
  }, [maxMidi,minMidi]);

  const gridWidth = steps * STEP_WIDTH;
  const gridHeight = pitches.length * ROW_H;

  const isBlackKey = (midi: number) => [1, 3, 6, 8, 10].includes(midi % 12);

  const handleKeyClick = (midi: number) => {
    if(activeMidi) dawAudioEngine.auditionMidi(activeMidi,midi,percussion.includes(midi)?9:undefined);
    else dawAudioEngine.triggerPianoKey(midi, 0.85, isLowLight ? voice : undefined);
    setPressedMidi(midi);
    window.setTimeout(() => setPressedMidi((prev) => (prev === midi ? null : prev)), 200);
  };

  const handleGridClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const step = Math.max(0, Math.min(steps - 1, Math.floor(x / STEP_WIDTH)));
    const rowIdx = Math.max(0, Math.min(pitches.length - 1, Math.floor(y / ROW_H)));
    const pitch = pitches[rowIdx];
    if(tool==='select'||e.ctrlKey||e.metaKey||e.shiftKey){
      const position=x/STEP_WIDTH;
      const found=[...notes].reverse().find(n=>n.pitch===pitch&&position>=n.startStep&&position<n.startStep+n.durationSteps);
      selectNote(found?.id,e.ctrlKey||e.metaKey||e.shiftKey);return;
    }
    toggleNote(pitch, step, 2, isLowLight && !activeMidi ? voice : undefined,activeMidi?.id);
    if(activeMidi) dawAudioEngine.auditionMidi(activeMidi,pitch,percussion.includes(pitch)?9:undefined);
    else dawAudioEngine.triggerPianoKey(pitch, 0.78, isLowLight ? voice : undefined);
  };

  const handleMorphPadClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const idx = Math.min(
      morphContour.length - 1,
      Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * morphContour.length))
    );
    const val = Math.max(0.1, Math.min(0.95, 1 - (e.clientY - rect.top) / rect.height));
    const next = [...morphContour];
    next[idx] = val;
    applyMelodyMorph(next);
  };

  return (
    <div data-studio-shortcuts="piano-roll" tabIndex={0} aria-label="Piano Roll editor"
      onPointerDown={e=>{if(e.target instanceof Element&&!e.target.closest('button,input,textarea,select,[tabindex],a'))e.currentTarget.focus({preventScroll:true});}}
      className="flex-1 flex flex-col min-h-0 bg-[#0d121d] px-2 pb-1.5 pt-1 focus-visible:outline focus-visible:outline-cyan-400">
      <div className="flex-1 flex flex-col min-h-0 daw-panel rounded-lg overflow-hidden">
        {/* Window Header */}
        <div className="h-7 px-3 bg-[#151d2e] border-b border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-200">
            <Piano className="w-3.5 h-3.5 text-cyan-400" />
            <span>{activeMidi ? 'Piano Roll • '+activeMidi.name : isLowLight ? 'Piano Roll • Low Light 92 • Keys + Sub' : 'Piano Roll • Polyphonic Grid'}</span>
          </div>
          <div className="text-[10px] font-mono-tabular text-slate-400">
            {notes.length} Notes{notes.some(n=>selection.has(n.id)) ? ` · ${notes.filter(n=>selection.has(n.id)).length} selected` : ''}{activeMidi ? ' • '+(activeMidi.midi?.sampleName??'MIDI') : ' • Polyphonic Synth Active'}
          </div>
        </div>

        {/* Sub Toolbar */}
        <div className="h-10 px-2.5 bg-[#121928] border-b border-white/10 flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
          <div className="flex items-center gap-2 shrink-0">
            <label className="rounded border border-white/15 px-2 py-1 text-[10px] text-slate-200 cursor-pointer">
              Import MIDI <input className="sr-only" type="file" aria-label="Import MIDI" multiple accept=".mid,.midi" onChange={e=>{
                const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value='';if(files.length)void importMidi(files);
              }}/>
            </label>
            <button type="button" className="text-xs text-teal-300" disabled={!notes.some(n=>!n.muted)} onClick={vocalGuide}>Use as Vocal Guide</button>
            <button type="button" className="text-xs" aria-pressed={ghosts} onClick={()=>showGhosts(!ghosts)}>Ghost notes {ghosts?'on':'off'}</button>
            {!!midiClips.length&&<select aria-label="MIDI pattern" className="bg-[#0c111b] text-slate-200" value={activeMidi?.id??'native'}
              onChange={e=>{setPickedMidi(e.target.value);setDrumPitch('');}}>
              <option value="native">Native Piano Roll</option>
              {midiClips.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
            </select>}
            {activeMidi&&<>
              <button
                type="button"
                onClick={openClipInstrument}
                className="rounded border border-cyan-400/35 bg-cyan-500/15 hover:bg-cyan-500/25 px-2 py-1 text-[10px] font-semibold text-cyan-200 cursor-pointer"
              >
                {activeMidi.midi?.jdInstrument ? `JD: ${activeMidi.midi.jdInstrument.name}` : '+ JD Instrument'}
              </button>
              {!!percussion.length&&<select aria-label="Instrument note" className="bg-[#0c111b] text-slate-200" value={drumPitch} onChange={e=>setDrumPitch(e.target.value)}>
                <option value="">Pitched notes</option>
                {percussion.map(p=><option key={p} value={p}>Drum {p} {activeMidi.midi?.drums?.[p]?.name??''}</option>)}
              </select>}
              <PrivateSamplePacks onMidi={(id,name)=>instrument(id,name)}/>
              {!drumPitch && <label className="text-[10px] text-slate-200">Root <input type="number" aria-label="Sample root MIDI note"
                min={0} max={127} value={activeMidi.midi?.root??60} onChange={e=>instrument(undefined,undefined,Math.max(0,Math.min(127,e.target.valueAsNumber||0)))}
                className="w-12 bg-[#0c111b]"/></label>}
            </>}
            {status&&<span role="status" className="text-[10px] text-slate-300">{status}</span>}
            {isLowLight && !activeMidi && <select aria-label="Piano Roll instrument" value={voice} onChange={e => setVoice(e.target.value === 'sub' ? 'sub' : 'keys')}
              className="rounded border border-white/15 bg-[#0c111b] px-2 py-1 text-[10px] text-slate-200">
              <option value="keys">Dark Keys</option><option value="sub">Sub Bass</option>
            </select>}
            {/* 4x3 Note Color Group Palette */}
            <div className="grid grid-cols-4 gap-[2px] p-1 bg-[#0b101b] rounded border border-white/10">
              {COLOR_PALETTE.map((col) => (
                <button
                  key={col}
                  type="button"
                  aria-label={`Select note color ${col}`}
                  onClick={() => setColor(col)}
                  style={{ backgroundColor: col }}
                  className={`w-2.5 h-2 rounded-[1px] cursor-pointer ${
                    activeColor === col ? 'ring-1 ring-white scale-110' : 'opacity-75 hover:opacity-100'
                  }`}
                />
              ))}
            </div>

            {/* Editing Tools */}
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'draw', label: 'Draw note', icon: Pencil },
                  { id: 'paint', label: 'Paint notes', icon: Paintbrush },
                  { id: 'erase', label: 'Erase note', icon: Eraser },
                  { id: 'mute', label: 'Mute note', icon: VolumeX },
                  { id: 'slice', label: 'Slice note', icon: Scissors },
                  { id: 'select', label: 'Select notes', icon: MousePointer2 },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-label={label}
                  onClick={() => setTool(id)}
                  className={`w-6 h-6 rounded flex items-center justify-center cursor-pointer ${
                    tool === id
                      ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/60'
                      : 'text-slate-400 hover:text-white bg-[#0c111b] border border-white/10'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              ))}
            </div>

            <select
              aria-label="Snap grid resolution"
              value={snap}
              onChange={(e) => setSnap(e.target.value)}
              className="bg-[#0c111b] border border-white/15 rounded px-2 py-1 text-[10px] text-slate-200"
            >
              <option value="1/4 step">1/4 step</option>
              <option value="1/2 step">1/2 step</option>
              <option value="1 step">1 step</option>
              <option value="1/4 beat">1/4 beat</option>
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="px-2.5 py-1 rounded bg-[#0c111b] border border-white/10 text-[10px] text-slate-200">
              Target: <span className="text-cyan-300 font-semibold">LEAD SYNTH CHOP • Pattern 1 • Quantum Beat</span>
            </div>

            <button
              type="button"
              onClick={toggleScaleLock}
              className={`px-2.5 py-1 rounded text-[10px] font-semibold flex items-center gap-1.5 border cursor-pointer ${
                scaleLock
                  ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-300'
                  : 'bg-[#0c111b] border-white/10 text-slate-400'
              }`}
            >
              <span>SCALE: {key?names[key.root]+' '+key.mode:'C Minor Pentatonic / Neural'}</span>
              {scaleLock ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
              <span>{scaleLock ? 'LOCK ACTIVE' : 'FREE'}</span>
            </button>
          </div>
        </div>

        {/* Main Split: Left/Center Piano Grid + Bottom Expression Lane | Right AI MELODY CO PILOT */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          <div className="flex-1 flex flex-col min-w-0 min-h-0">
            {/* Piano Keyboard + Polyphonic Grid */}
            <div ref={gridScroller} className="flex-1 flex min-h-0 overflow-auto relative bg-[#0b101b]">
              {/* Vertical Piano Keyboard */}
              <div className="w-[62px] shrink-0 sticky left-0 z-20 bg-[#0f1524] border-r border-white/15 pt-5">
                {pitches.map((midi) => {
                  const black = isBlackKey(midi);
                  const isC = midi % 12 === 0;
                  const active = pressedMidi === midi;
                  return (
                    <button
                      key={midi}
                      type="button"
                      aria-label={`Audition piano key ${midiToNoteName(midi)}`}
                      onClick={() => handleKeyClick(midi)}
                      style={{ height: ROW_H }}
                      className={`w-full flex items-center justify-end pr-1.5 text-[8px] font-mono-tabular border-b border-black/30 cursor-pointer transition-colors ${
                        active
                          ? 'bg-cyan-400 text-[#0b0f17] font-bold shadow-[0_0_12px_#18d8f0]'
                          : black
                            ? 'bg-gradient-to-r from-[#1a2233] to-[#2a344a] text-slate-400 w-[72%] rounded-r-xs'
                            : 'bg-gradient-to-r from-slate-200 to-white text-slate-800 font-semibold'
                      }`}
                    >
                      {isC ? midiToNoteName(midi) : ''}
                    </button>
                  );
                })}
              </div>

              {/* Scrollable Note Grid */}
              <div className="flex-1 relative" style={{ minWidth: gridWidth }}>
                {/* Bar Ruler (Bars 25 to 41) */}
                <div className="sticky top-0 z-10 h-5 bg-[#121928]/95 border-b border-white/10 flex items-center">
                  {Array.from({ length: 4 }).map((_, barIdx) => (
                    <div
                      key={barIdx}
                      style={{ width: STEP_WIDTH * 16 }}
                      className="text-[9px] font-mono-tabular text-slate-400 pl-1 border-l border-white/10 shrink-0"
                    >
                      {1 + barIdx}
                    </div>
                  ))}
                </div>

                {/* Grid Surface */}
                <div
                  onClick={handleGridClick}
                  style={{ width: gridWidth, height: gridHeight }}
                  className="relative cursor-crosshair"
                >
                  {/* Horizontal Pitch Rows (Scale Highlighted) */}
                  {pitches.map((midi, idx) => {
                    const inScale = isPitchInScale(midi, allowed);
                    const black = isBlackKey(midi);
                    return (
                      <div
                        key={midi}
                        style={{ top: idx * ROW_H, height: ROW_H }}
                        className={`absolute left-0 right-0 border-b border-white/[0.04] ${
                          scaleLock && inScale
                            ? 'bg-cyan-500/[0.05]'
                            : black
                              ? 'bg-[#090d16]'
                              : 'bg-[#0e1422]'
                        }`}
                      />
                    );
                  })}

                  {/* Vertical Step Lines */}
                  {Array.from({ length: steps }).map((_, s) => (
                    <div
                      key={s}
                      style={{ left: s * STEP_WIDTH }}
                      className={`absolute top-0 bottom-0 border-l ${
                        s % 4 === 0 ? 'border-white/[0.11]' : 'border-white/[0.03]'
                      }`}
                    />
                  ))}

                  {/* Slide / Glide Connector Curves SVG */}
                  <svg
                    width={gridWidth}
                    height={gridHeight}
                    className="absolute inset-0 pointer-events-none"
                  >
                    {notes
                      .filter((n) => n.slideTo !== undefined && !n.muted)
                      .map((n) => {
                        const x1 = (n.startStep + n.durationSteps) * STEP_WIDTH;
                        const y1 = (maxMidi - n.pitch) * ROW_H + ROW_H / 2;
                        const x2 = x1 + STEP_WIDTH * 2;
                        const y2 = (maxMidi - (n.slideTo ?? n.pitch)) * ROW_H + ROW_H / 2;
                        const mx = (x1 + x2) / 2;
                        return (
                          <path
                            key={`glide_${n.id}`}
                            d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                            fill="none"
                            stroke={n.color}
                            strokeWidth={1.6}
                            style={{ filter: `drop-shadow(0 0 5px ${n.color})` }}
                          />
                        );
                      })}
                  </svg>

                  {/* Polyphonic Notes & Labeled Chord Blocks */}
                  {ghosts&&allNotes.filter(n=>n.midiClipId!==activeMidi?.id&&!n.muted&&n.pitch<=maxMidi&&n.pitch>=minMidi).map(n=>{
                    const offset=((clips.find(c=>c.id===n.midiClipId)?.startBar??1)-(activeMidi?.startBar??1))*16
                    return <div key={n.id} className="absolute pointer-events-none border border-dashed border-slate-400 opacity-50" style={{left:(offset+n.startStep)*gridWidth/steps,top:(maxMidi-n.pitch)*ROW_H+1,width:n.durationSteps*gridWidth/steps,height:ROW_H-2}}/>
                  })}
                  {notes.map((n) => {
                    const top = (maxMidi - n.pitch) * ROW_H + 1;
                    const left = n.startStep * STEP_WIDTH;
                    const width = Math.max(STEP_WIDTH - 2, n.durationSteps * STEP_WIDTH - 2);
                    return (
                      <div
                        key={n.id}
                        data-piano-note={n.id}
                        data-piano-selected={selection.has(n.id) || undefined}
                        style={{
                          top,
                          left,
                          width,
                          height: ROW_H - 2,
                          backgroundColor: n.muted ? 'rgba(100,116,139,0.22)' : `${n.color}38`,
                          borderColor: selection.has(n.id) ? '#f8fafc' : n.muted ? 'rgba(148,163,184,0.35)' : n.color,
                          boxShadow: selection.has(n.id) ? '0 0 0 1px #fff,0 0 8px #fff6' : n.muted ? 'none' : `0 0 8px ${n.color}66, inset 0 0 6px ${n.color}40`,
                        }}
                        className="absolute rounded-[3px] border px-1 flex items-center overflow-hidden pointer-events-none"
                      >
                        {n.chordLabel && (
                          <span className="text-[8px] font-bold text-white truncate leading-none">
                            {n.chordLabel}
                          </span>
                        )}
                      </div>
                    );
                  })}

                  {/* Neon Lime Green Playhead */}
                  <div
                    style={{ left: (currentStep % steps) * STEP_WIDTH }}
                    className="absolute top-0 bottom-0 w-[2px] bg-[#52ff5a] shadow-[0_0_10px_#52ff5a] pointer-events-none z-20"
                  />
                </div>
              </div>
            </div>

            {/* Bottom Expression Lane */}
            <div className="h-[116px] shrink-0 bg-[#0d1320] border-t border-white/15 flex">
              {/* Expression Tabs */}
              <div className="w-[74px] shrink-0 bg-[#111828] border-r border-white/10 flex flex-col justify-between py-1">
                {EXPRESSION_TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setExprTab(t.id)}
                    className={`px-2 py-0.5 text-right text-[9px] font-medium cursor-pointer transition-colors ${
                      exprTab === t.id
                        ? 'text-cyan-300 bg-cyan-500/15 font-bold border-r-2 border-cyan-400'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Draggable Lollipop Stems + Smooth Bezier Curve */}
              <div className="flex-1 relative overflow-x-auto px-2 py-2">
                <div style={{ width: gridWidth }} className="h-full relative">
                  <svg width={gridWidth} height={92} className="absolute inset-0 pointer-events-none">
                    <path
                      d="M 0 54 Q 160 22, 320 48 T 640 34 T 960 52 L 1088 46"
                      fill="none"
                      stroke="rgba(148,163,184,0.45)"
                      strokeWidth={1.4}
                    />
                  </svg>
                  {notes
                    .filter((n) => !n.muted)
                    .map((n) => {
                      const rawVal = n[exprTab];
                      const norm =
                        exprTab === 'pan' || exprTab === 'pitchFine' ? (rawVal + 1) / 2 : rawVal;
                      const hPct = Math.max(12, Math.min(96, Math.round(norm * 100)));
                      return (
                        <button
                          key={`expr_${n.id}`}
                          type="button"
                          aria-label={`Adjust ${exprTab} for note ${midiToNoteName(n.pitch)}`}
                          onClick={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            const rel = Math.max(0.05, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
                            const nextVal =
                              exprTab === 'pan' || exprTab === 'pitchFine' ? rel * 2 - 1 : rel;
                            updateNoteExpr(n.id, exprTab, nextVal);
                          }}
                          style={{ left: n.startStep * STEP_WIDTH + 3 }}
                          className="absolute bottom-0 top-0 w-3 flex flex-col items-center justify-end cursor-ns-resize"
                        >
                          <div
                            className="w-2 h-2 rounded-full mb-[-2px]"
                            style={{
                              backgroundColor: n.color,
                              boxShadow: `0 0 6px ${n.color}`,
                            }}
                          />
                          <div
                            className="w-[2px]"
                            style={{
                              height: `${hPct}%`,
                              backgroundColor: n.color,
                            }}
                          />
                        </button>
                      );
                    })}
                </div>
              </div>
            </div>
          </div>

          {/* Right Sidebar: AI MELODY CO PILOT v50 */}
          <aside className="w-[244px] shrink-0 bg-[#101624] border-l border-white/10 p-2.5 flex flex-col gap-2.5 overflow-y-auto">
            <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-slate-100 border-b border-white/10 pb-1.5">
              <span>AI MELODY CO PILOT v50</span>
            </div>

            {/* 1. Neural Harmonizer (3rd, 5th, 7th) */}
            <div className="daw-recessed rounded-md p-2 flex flex-col gap-2">
              <div className="text-[10px] font-semibold text-slate-200">Neural Harmonizer (3rd, 5th, 7th)</div>
              <div className="flex items-center justify-around">
                <RotaryKnob
                  value={harmonizer3rd}
                  onChange={(v) => setHarmonizerKnobs(v, harmonizer5th, harmonizer7th)}
                  size={38}
                  color="#18d8f0"
                  label="3rd"
                  ariaLabel="Harmonizer 3rd voice mix"
                />
                <RotaryKnob
                  value={harmonizer5th}
                  onChange={(v) => setHarmonizerKnobs(harmonizer3rd, v, harmonizer7th)}
                  size={38}
                  color="#9b51ff"
                  label="5th"
                  ariaLabel="Harmonizer 5th voice mix"
                />
                <RotaryKnob
                  value={harmonizer7th}
                  onChange={(v) => setHarmonizerKnobs(harmonizer3rd, harmonizer5th, v)}
                  size={38}
                  color="#f038a8"
                  label="7th"
                  ariaLabel="Harmonizer 7th voice mix"
                />
              </div>
            </div>

            {/* 2. Melody Morpher Contour Pad */}
            <div className="daw-recessed rounded-md p-2 flex flex-col gap-1.5">
              <div className="text-[10px] font-semibold text-slate-200">Melody Morpher</div>
              <svg
                width={204}
                height={62}
                viewBox="0 0 204 62"
                onClick={handleMorphPadClick}
                className="w-full h-[62px] bg-[#080c13] rounded border border-white/10 cursor-crosshair"
              >
                <path
                  d={morphContour
                    .map((v, i) => `${i === 0 ? 'M' : 'L'} ${(i / (morphContour.length - 1)) * 204} ${(1 - v) * 52 + 5}`)
                    .join(' ')}
                  fill="none"
                  stroke="#f038a8"
                  strokeWidth={2}
                />
                {morphContour.map((v, i) => (
                  <circle
                    key={i}
                    cx={(i / (morphContour.length - 1)) * 204}
                    cy={(1 - v) * 52 + 5}
                    r={3.2}
                    fill="#18d8f0"
                  />
                ))}
              </svg>
              <span className="text-[8.5px] text-slate-400">Click curve to reshape locked C Minor contour</span>
            </div>

            {/* 3. Strum & Humanize */}
            <div className="daw-recessed rounded-md p-2 flex flex-col gap-2">
              <div className="text-[10px] font-semibold text-slate-200">Strum & Humanize</div>
              <div className="flex items-center gap-3">
                <RotaryKnob
                  value={strumAmount}
                  onChange={(v) => setStrumAndHumanize(v, humanizeAmount)}
                  size={38}
                  color="#18d8f0"
                  label="Strum"
                  ariaLabel="Chord strum timing"
                />
                <div className="flex-1 flex flex-col gap-1">
                  <div className="flex justify-between text-[9px] text-slate-300">
                    <span>Humanize</span>
                    <span className="font-mono-tabular text-cyan-300">{Math.round(humanizeAmount * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(humanizeAmount * 100)}
                    onChange={(e) => setStrumAndHumanize(strumAmount, Number(e.target.value) / 100)}
                    aria-label="Humanize velocity amount"
                    className="w-full accent-violet-400 cursor-pointer"
                  />
                </div>
              </div>
            </div>

            {/* 4. Polyphonic Chord Suggester Wheel */}
            <div className="daw-recessed rounded-md p-2 flex flex-col items-center gap-1.5 flex-1 justify-between">
              <div className="text-[10px] font-semibold text-slate-200 w-full">Polyphonic Chord Suggester</div>
              <svg viewBox="0 0 180 180" className="w-[152px] h-[152px] shrink-0">
                <circle cx={90} cy={90} r={76} fill="#090e18" stroke="rgba(255,255,255,0.1)" strokeWidth={1.2} />
                {HARMONIC_WHEEL_CHORDS.map((ch, idx) => {
                  const total = HARMONIC_WHEEL_CHORDS.length;
                  const a0 = (idx / total) * Math.PI * 2 - Math.PI / 2;
                  const a1 = ((idx + 1) / total) * Math.PI * 2 - Math.PI / 2;
                  const rOut = 74;
                  const rIn = 34;
                  const x0o = 90 + Math.cos(a0) * rOut;
                  const y0o = 90 + Math.sin(a0) * rOut;
                  const x1o = 90 + Math.cos(a1) * rOut;
                  const y1o = 90 + Math.sin(a1) * rOut;
                  const x1i = 90 + Math.cos(a1) * rIn;
                  const y1i = 90 + Math.sin(a1) * rIn;
                  const x0i = 90 + Math.cos(a0) * rIn;
                  const y0i = 90 + Math.sin(a0) * rIn;
                  const midA = (a0 + a1) / 2;
                  const tx = 90 + Math.cos(midA) * 54;
                  const ty = 90 + Math.sin(midA) * 54;
                  const pathD = `M ${x0o} ${y0o} A ${rOut} ${rOut} 0 0 1 ${x1o} ${y1o} L ${x1i} ${y1i} A ${rIn} ${rIn} 0 0 0 ${x0i} ${y0i} Z`;
                  return (
                    <g
                      key={ch.name}
                      role="button"
                      tabIndex={0}
                      aria-label={`Insert chord ${ch.name}`}
                      onClick={() => {
                        insertChordFromWheel(idx);
                        dawAudioEngine.triggerPianoKey(ch.rootMidi, 0.78);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          insertChordFromWheel(idx);
                        }
                      }}
                      className="cursor-pointer hover:opacity-100 opacity-85 transition-opacity"
                    >
                      <path d={pathD} fill={`${ch.color}36`} stroke={ch.color} strokeWidth={1.4} />
                      <text
                        x={tx}
                        y={ty}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="#f8fafc"
                        fontSize="7.2"
                        fontWeight="700"
                      >
                        {ch.name.replace('Minor ', 'm').replace('Maj ', 'M')}
                      </text>
                    </g>
                  );
                })}
                <circle cx={90} cy={90} r={30} fill="#111827" stroke="#18d8f0" strokeWidth={1.4} />
                <text x={90} y={87} textAnchor="middle" fill="#18d8f0" fontSize="8.5" fontWeight="700">
                  C MIN
                </text>
                <text x={90} y={98} textAnchor="middle" fill="#94a3b8" fontSize="6.5">
                  WHEEL
                </text>
              </svg>
              <div className="text-[8.5px] text-slate-400 text-center">
                Click any harmonic segment to insert polyphonic chord
              </div>
            </div>
          </aside>
        </div>
      </div>
      {instOpen && activeMidi?.midi?.jdInstrument && (() => {
        const track = playlistTracks.find((t) => t.id === activeMidi.trackId);
        const mixerInsert = track?.mixerInsert ?? 9;
        const availableSamples = stepRows
          .filter((r) => !!r.audioAssetId)
          .map((r) => ({ id: r.audioAssetId!, name: r.name }));
        return (
          <InstrumentWindow
            initial={activeMidi.midi.jdInstrument}
            bpm={bpm}
            titleContext={`Piano Roll · ${activeMidi.name} · Insert ${mixerInsert}`}
            getAudioHost={() => dawAudioEngine.getInstrumentHost(
              mixerInsert,
              activeMidi.midi!.jdInstrument!.pads?.flatMap((pad) => pad.sampleAssetId ? [pad.sampleAssetId] : []) ?? [],
              activeMidi.midi!.jdInstrument!.id === 'jd-pad-sampler' ? availableSamples.map((sample) => sample.id) : [],
            )}
            sampleResolver={(assetId) => dawAudioEngine.getSampleBuffer(assetId)}
            availableSamples={availableSamples}
            onImportSampleFile={async (file) => {
              const id = await dawAudioEngine.importRackSample(file);
              await dawAudioEngine.prepareRackSample(id);
              return { id, name: file.name.replace(/\.[^.]+$/, '') };
            }}
            onChange={updateActiveInstrument}
            onRecordNotes={recordInstrumentNotes}
            onCommitGrooveToMidi={commitGrooveToActiveClip}
            onClose={() => setInstOpen(false)}
          />
        );
      })()}
    </div>
  );
};
