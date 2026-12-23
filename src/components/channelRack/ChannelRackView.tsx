import { PRODUCTION_END_BAR } from '../../tempo/productionBounds';
import { uiEn } from '../../i18n/en';
import React, { useEffect, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  BarChart3,
  Disc3,
  Keyboard,
  Mic,
  Piano,
  Plus,
  Send,
  Volume2,
  VolumeX,
  Zap,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { dawAudioEngine } from '../../audio/DawAudioEngine';
import { useDawStore } from '../../store/useDawStore';
import { acceptsPaneKey,paneCode } from '../../utils/paneShortcuts';
import { copyStepRows } from '../../utils/stepPatterns';
import { createInstrumentInstance, defaultGroovePatterns, INSTRUMENT_CATALOG } from '../../instruments/catalog';
import { InstrumentWindow, type RecordedInstrumentNote } from '../../instruments/InstrumentWindow';
import { StudioToolsModal } from '../../instruments/StudioToolsModal';
import { JD_INSTRUMENT_IDS, type JDInstrumentId, type JDInstrumentInstance } from '../../instruments/types';
import { RotaryKnob } from '../shared/RotaryKnob';

export const ChannelRackView: React.FC = () => {
  const playlistClips=useDawStore(s=>s.playlistClips);
  const playlistTracks=useDawStore(s=>s.playlistTracks);
  const toggleTrack=useDawStore(s=>s.toggleTrackMute);
  const midiClips=playlistClips.filter(c=>c.midi);
  const stepRows = useDawStore((s) => s.stepRows);
  const selectedRowId = useDawStore((s) => s.selectedStepRowId);
  const currentStep = useDawStore((s) => s.currentStep);
  const isPlaying = useDawStore((s) => s.isPlaying);
  const swing = useDawStore((s) => s.swing);
  const filterCat = useDawStore((s) => s.stepFilterCategory);
  const aiGrooveAssistant = useDawStore((s) => s.aiGrooveAssistant);
  const stepGraphOpen = useDawStore((s) => s.stepGraphOpen);

  const setActiveView = useDawStore((s) => s.setActiveView);
  const setSwing = useDawStore((s) => s.setSwing);
  const selectStepRow = useDawStore((s) => s.selectStepRow);
  const toggleStep = useDawStore((s) => s.toggleStep);
  const setStepVelocity = useDawStore((s) => s.setStepVelocity);
  const toggleStepRowMute = useDawStore((s) => s.toggleStepRowMute);
  const setStepRowVolume = useDawStore((s) => s.setStepRowVolume);
  const setStepRowPan = useDawStore((s) => s.setStepRowPan);
  const setStepFilterCategory = useDawStore((s) => s.setStepFilterCategory);
  const toggleAiGrooveAssistant = useDawStore((s) => s.toggleAiGrooveAssistant);
  const toggleStepGraphOpen = useDawStore((s) => s.toggleStepGraphOpen);
  const mutateSelectedRowGroove = useDawStore((s) => s.mutateSelectedRowGroove);

  const addRackSample = useDawStore((s) => s.addRackSample);
  const activeProjectId = useDawStore((s) => s.activeProjectId);
  const [importing, setImporting] = useState(false);
  const stepPatterns = useDawStore((s) => s.stepPatterns);
  const legacyRackInSong = useDawStore((s) => s.legacyRackInSong);
  const saveStepPattern = useDawStore((s) => s.saveStepPattern);
  const loadStepPattern = useDawStore((s) => s.loadStepPattern);
  const sendRackToPlaylist = useDawStore((s) => s.sendRackToPlaylist);
  const replaceStepPattern = useDawStore((s) => s.replaceStepPattern);
  const [rackPatternId, setRackPatternId] = useState('');
  const [patternName, setPatternName] = useState('');
  const [patternMessage, setPatternMessage] = useState('');

  const [activePads, setActivePads] = useState<string[]>([]);
  const [openPads, setOpenPads] = useState<string[]>([]);
  const [activeInstClipId, setActiveInstClipId] = useState<string | null>(null);
  const [toolsTab, setToolsTab] = useState<'tuner' | 'fifths' | null>(null);
  const bpm = useDawStore((s) => s.bpm);
  useEffect(() => { setOpenPads([]); setActiveInstClipId(null); }, [activeProjectId]);
  const [meterLevels, setMeterLevels] = useState<number[]>(() => Array(21).fill(0));

  const channels = useDawStore(s => s.mixerChannels);
  const routeLocked=useDawStore(s=>s.isPlaying||s.isRecording);
  const [destination, chooseDestination] = useState('');
  useEffect(() => chooseDestination(''), [activeProjectId]);
  // Production folders address inserts. Share only the insert explicitly chosen by the user.
  const folderDestinations = (channels[0]?.jdSuite?.stacks ?? []).flatMap(stack =>
    stack.kind === 'folder' ? channels.flatMap(ch => {
      const key = ch.jdSourceId ?? 'insert:' + ch.id;
      return ch.id > 0 && stack.members.includes(key)
        ? [{ key: JSON.stringify([stack.id, key]), id: ch.id, label: stack.name + ' · Insert ' + ch.id + ' · ' + ch.name }]
        : [];
    }) : []
  );
  const destinations=[...folderDestinations,...channels.filter(ch=>ch.id>0).map(ch=>({key:'insert:'+ch.id,id:ch.id,label:'Insert '+ch.id+' · '+ch.name}))];
  const target = destinations.find(option => option.key === destination);
  const instantiateJDInstrument = (instId: JDInstrumentId) => {
    const s = useDawStore.getState();
    const inst = createInstrumentInstance(instId);
    const baseName = inst.name;
    for (let suffix = 2; s.playlistClips.some((c) => c.midi && c.name === inst.name); suffix++) inst.name = `${baseName} ${suffix}`;
    const occupied = new Set([
      ...s.stepRows.map((r) => r.mixerInsert),
      ...s.playlistTracks.map((t) => t.mixerInsert),
      ...s.stepPatterns.flatMap(p=>p.rows.map(r=>r.mixerInsert)),
    ]);
    const freeInsert = target?.id ?? s.mixerChannels.find((ch) => ch.id > 0 && !occupied.has(ch.id))?.id;
    if(freeInsert===undefined){setPatternMessage('No unused insert is available. Choose an existing mixer insert to share its effect rack.');return;}
    const nextTrackId = Math.max(0, ...s.playlistTracks.map((t) => t.id)) + 1;
    const clipId = crypto.randomUUID();
    const color = INSTRUMENT_CATALOG[instId].color;
    const newTrack = {
      id: nextTrackId,
      numberLabel: nextTrackId,
      name: inst.name,
      color,
      category: 'synth' as const,
      mixerInsert: freeInsert,
      muted: false,
      solo: false,
      icon: 'music',
    };
    const newClip = {
      id: clipId,
      trackId: nextTrackId,
      name: inst.name,
      startBar: 1,
      lengthBars: 4,
      color,
      type: 'pattern' as const,
      midi: { jdInstrument: inst },
    };
    useDawStore.setState({
      playlistTracks: [...s.playlistTracks, newTrack],
      playlistClips: [...s.playlistClips, newClip],
      selectedMidiClipId: clipId,
      selectedMixerChannelId:freeInsert,
    });
    setActiveInstClipId(clipId);
    setPatternMessage(`${inst.name} created on Insert ${freeInsert}${occupied.has(freeInsert)?' · shared effect rack':''}.`);
  };

  const updateClipInstrument = (clipId: string, nextInst: JDInstrumentInstance) => {
    useDawStore.setState((s) => ({
      playlistClips: s.playlistClips.map((c) =>
        c.id === clipId && c.midi ? { ...c, name: nextInst.name, midi: { ...c.midi, jdInstrument: nextInst } } : c,
      ),
    }));
  };

  const recordNotesToProductionClip = (clipId: string, captured: RecordedInstrumentNote[], inst: JDInstrumentInstance) => {
    const s = useDawStore.getState();
    const clip = s.playlistClips.find((c) => c.id === clipId);
    if (!clip) return;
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
      midiClipId: clipId,
      midiChannel: 0,
    }));
    const maxStep = Math.max(clip.lengthBars * 16, ...newNotes.map((n) => n.startStep + n.durationSteps));
    const neededBars = Math.max(clip.lengthBars, Math.min(PRODUCTION_END_BAR-clip.startBar, Math.ceil(maxStep / 16)));
    useDawStore.setState({
      pianoRollNotes: [...s.pianoRollNotes, ...newNotes],
      playlistClips: s.playlistClips.map((c) => (c.id === clipId ? { ...c, lengthBars: neededBars } : c)),
      selectedMidiClipId: clipId,
    });
  };

  const commitGrooveToProductionClip = (clipId: string, inst: JDInstrumentInstance) => {
    const s = useDawStore.getState();
    const slots = inst.groovePatterns?.length ? inst.groovePatterns : defaultGroovePatterns();
    const slot = slots[inst.grooveSlot ?? 0] ?? slots[0];
    const color = INSTRUMENT_CATALOG[inst.id].color;
    const generated: typeof s.pianoRollNotes = [];
    for (let bar = 0; bar < 2; bar++) {
      for (let step = 0; step < 16; step++) {
        const startStep = bar * 16 + step;
        const add = (pitch: number, dur: number, vel: number, ch = 0) =>
          generated.push({
            id: crypto.randomUUID(),
            pitch,
            startStep,
            durationSteps: dur,
            velocity: vel,
            pan: 0,
            release: 0.5,
            pitchFine: 0,
            cutoff: 0.5,
            resonance: 0,
            color,
            midiClipId: clipId,
            midiChannel: ch,
          });
        if (slot.steps.lead[step] > 0) add(slot.steps.lead[step], 0.9, 0.78);
        if (slot.steps.chord[step] > 0) {
          for (const iv of [0, 3, 7]) add(slot.steps.chord[step] + iv, 2.5, 0.5);
        }
        if (slot.steps.bass[step] > 0) add(slot.steps.bass[step], 0.9, 0.85);
        const perc = slot.steps.perc[step];
        if (perc > 0) add(perc === 1 ? 36 : perc === 2 ? 42 : 38, .5, perc === 2 ? .45 : .68, 9);
      }
    }
    useDawStore.setState({
      pianoRollNotes: [...s.pianoRollNotes, ...generated],
      playlistClips: s.playlistClips.map((c) => c.id === clipId ? { ...c, lengthBars: Math.max(c.lengthBars, 2) } : c),
      selectedMidiClipId: clipId,
    });
  };

  const activeInstClip = playlistClips.find((c) => c.id === activeInstClipId);
  const activeInstTrack = activeInstClip ? playlistTracks.find((t) => t.id === activeInstClip.trackId) : undefined;
  const availableSamples = stepRows
    .filter((r) => r.audioAssetId)
    .map((r) => ({ id: r.audioAssetId!, name: r.name }));

  useEffect(() => {
    const id = window.setInterval(() => {
      const next: number[] = [];
      for (let i = 0; i <= 20; i++) next.push(dawAudioEngine.channelLevels[i] || 0);
      setMeterLevels(next);
    }, 55);
    return () => window.clearInterval(id);
  }, []);

  const visibleRows = stepRows.filter((r) => filterCat === 'all' || r.category === filterCat);
  const selectedRow = stepRows.find((r) => r.id === selectedRowId) ?? stepRows[0];

  useEffect(()=>{
    function shortcut(event:KeyboardEvent){
      if(!acceptsPaneKey(event,'channel-rack'))return;
      const key=paneCode(event);
      const state=useDawStore.getState();
      const rows=state.stepRows.filter(r=>state.stepFilterCategory==='all'||r.category===state.stepFilterCategory);
      const current=rows.findIndex(r=>r.id===state.selectedStepRowId);
      const row=rows[current];
      const match=/^(mod\+)?([0-9])$/.exec(key);
      if(!match&&!['arrowup','arrowdown','alt+c','alt+delete','mod+l'].includes(key))return;
      if(match&&!rows[(Number(match[2])+9)%10]||!match&&!rows.length)return;
      event.preventDefault();event.stopPropagation();
      if(match){
        if(event.repeat)return;
        const id=rows[(Number(match[2])+9)%10].id;
        if(!match[1])state.toggleStepRowMute(id);
        else useDawStore.setState({stepRows:state.stepRows.map(r=>r.id===id?{...r,solo:!r.solo}:r)});
        return;
      }
      if(key==='arrowup'||key==='arrowdown'){
        const target=current<0?(key==='arrowup'?rows.length-1:0):Math.max(0,Math.min(rows.length-1,current+(key==='arrowdown'?1:-1)));
        state.selectStepRow(rows[target].id);return;
      }
      if(!row||event.repeat)return;
      if(key==='alt+delete'){
        const next=rows[current+1]??rows[current-1];
        useDawStore.setState({stepRows:state.stepRows.filter(r=>r.id!==row.id),selectedStepRowId:next?.id??''});
        setOpenPads(items=>items.filter(id=>id!==row.id));setPatternMessage('Channel removed from the rack; saved patterns are unchanged.');return;
      }
      if(key==='alt+c'){
        if(state.stepRows.length>=40){setPatternMessage('The rack has reached its channel limit.');return;}
        const id=crypto.randomUUID();
        const clone={...copyStepRows([row])[0],id,name:(row.name+' Copy').slice(0,64),solo:false};
        const index=state.stepRows.indexOf(row)+1;
        useDawStore.setState({stepRows:[...state.stepRows.slice(0,index),clone,...state.stepRows.slice(index)],selectedStepRowId:id});
        return;
      }
      const occupied=new Set([...state.stepRows.map(r=>r.mixerInsert),...state.playlistTracks.map(t=>t.mixerInsert),
        ...state.stepPatterns.flatMap(p=>p.rows.map(r=>r.mixerInsert))]);
      const insert=state.mixerChannels.find(ch=>ch.id>0&&!occupied.has(ch.id));
      if(!insert){setPatternMessage('No unused Mixer insert is available.');return;}
      if(state.setStepRowMixerInsert(row.id,insert.id))setPatternMessage(`Routed ${row.name} to Insert ${insert.id} across its saved patterns.`);
    }
    window.addEventListener('keydown',shortcut,true);
    return ()=>window.removeEventListener('keydown',shortcut,true);
  },[]);

  const pads = stepRows.map((row, i) => ({ id: row.id, color: row.color, name: row.name, number: i + 1 }));
  const togglePadEditor = (id: string) => setOpenPads(items => items.includes(id) ? items.filter(x => x !== id) : [...items, id]);
  const handlePadTrigger = (e: React.MouseEvent<HTMLButtonElement>, pad: (typeof pads)[number]) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relY = Math.max(0.2, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    dawAudioEngine.triggerPad(pad.id, e.detail === 0 ? 0.85 : relY);
    selectStepRow(pad.id);
    setActivePads(ids => ids.includes(pad.id) ? ids : [...ids, pad.id]);
    window.setTimeout(() => setActivePads(ids => ids.filter(id => id !== pad.id)), 140);
  };

  return (
    <div data-studio-shortcuts="channel-rack" tabIndex={0} aria-label="Channel Rack editor"
      onPointerDown={e=>{if(e.target instanceof Element&&!e.target.closest('button,input,textarea,select,[tabindex],a'))e.currentTarget.focus({preventScroll:true});}}
      className="flex-1 flex flex-col min-h-0 bg-[#0d121d] px-2 pb-1.5 pt-1 focus-visible:outline focus-visible:outline-cyan-400">
      <div className="flex-1 flex flex-col min-h-0 daw-panel rounded-lg overflow-hidden">
        {/* Window Header */}
        <div className="h-7 px-3 bg-[#151d2e] border-b border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-200">
            <Activity className="w-3.5 h-3.5 text-orange-400" />
            <span>Channel Rack • Step Sequencer &amp; JD Instruments</span>
          </div>
          <div className="flex items-center gap-2 text-[10px] font-mono-tabular text-slate-400">
            <button
              type="button"
              onClick={() => setToolsTab('tuner')}
              className="px-2 py-0.5 rounded bg-[#0c111b] border border-teal-400/35 text-teal-200 hover:bg-teal-500/20 cursor-pointer"
            >
              Tuner
            </button>
            <button
              type="button"
              onClick={() => setToolsTab('fifths')}
              className="px-2 py-0.5 rounded bg-[#0c111b] border border-cyan-400/35 text-cyan-200 hover:bg-cyan-500/20 cursor-pointer"
            >
              {uiEn.fifths}
            </button>
            <span>Step {currentStep + 1} / 32 • Swing {swing}%</span>
          </div>
        </div>

        {/* JD Playable Instruments Catalog Launcher */}
        <section aria-label={uiEn.addInstrument} className="shrink-0 border-b border-white/10 bg-[#101828] px-2.5 py-1.5 flex flex-wrap items-center gap-1.5 text-[10.5px]">
          <span className="text-[10px] uppercase tracking-wider text-teal-300 font-semibold mr-1">+ JD Instrument:</span>
          {destinations.length > 0 && (
            <label className="flex items-center gap-2 min-w-0 max-w-full">
              Mixer insert
              <select aria-label="Instrument folder and shared insert"
                className="min-w-0 max-w-full min-h-11 rounded bg-slate-800 px-2 text-xs text-white"
                value={target?.key ?? ''} onChange={event => chooseDestination(event.target.value)}>
                <option value="">Automatic insert</option>
                {destinations.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
              </select>
            </label>
          )}
          {target && <span role="status">Shares the insert, effects and sends with other tracks.</span>}
          {JD_INSTRUMENT_IDS.map((cid) => (
            <button
              key={cid}
              type="button"
              onClick={() => instantiateJDInstrument(cid)}
              className="px-2 py-0.5 rounded border border-white/15 bg-[#182336] text-slate-100 hover:border-teal-400 hover:text-teal-200 cursor-pointer"
            >
              + {INSTRUMENT_CATALOG[cid].name}
            </button>
          ))}
        </section>

        {!!midiClips.length&&<section aria-label="MIDI instruments" className="shrink-0 max-h-40 overflow-auto border-b border-white/10 bg-[#0f1726] p-2 text-slate-200">
          <h3 className="px-1 text-[10px] uppercase tracking-wider text-cyan-300">MIDI &amp; JD Instruments</h3>
          <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {midiClips.map(c=>{
              const track=playlistTracks.find(t=>t.id===c.trackId);
              const jdInst = c.midi?.jdInstrument;
              const label=[jdInst?.name, c.midi?.sampleName,...Object.values(c.midi?.drums??{}).map(v=>v.name)].filter(Boolean);
              const samples=[...new Set(label)].join(', ');
              return <div key={c.id} className="flex items-center gap-1 rounded border border-white/10 px-1">
                <button type="button" className="p-1 text-cyan-200" aria-label={(track?.muted?'Unmute ':'Mute ')+c.name+' MIDI'}
                  aria-pressed={track?.muted??false} onClick={()=>toggleTrack(c.trackId)}>{track?.muted?<VolumeX size={14}/>:<Volume2 size={14}/>}</button>
                <button type="button" className="min-w-0 flex-1 p-1 text-left" aria-label={'Piano Roll '+c.name}
                  onClick={()=>{const track=playlistTracks.find(t=>t.id===c.trackId);useDawStore.setState({selectedMidiClipId:c.id,...(track?{selectedMixerChannelId:track.mixerInsert}:{})});setActiveView('pianoRoll');}}>
                  <span className="block truncate text-[11px] font-medium">{c.name} • Piano Roll</span>
                  <span className="block truncate text-[9px] text-slate-400" title={samples}>{samples||'No instrument assigned'}</span>
                </button>
                <button
                  type="button"
                  aria-label={`Open instrument ${c.name}`}
                  onClick={() => {
                    if (!c.midi?.jdInstrument) {
                      updateClipInstrument(c.id, createInstrumentInstance('jd-electrik-piano'));
                    }
                    setActiveInstClipId(c.id);
                  }}
                  className="px-1.5 py-0.5 rounded text-[9.5px] bg-teal-500/20 border border-teal-400/40 text-teal-200 hover:bg-teal-500/30 cursor-pointer"
                >
                  {jdInst ? uiEn.play : '+ JD'}
                </button>
              </div>;
            })}
          </div>
        </section>}

        {activeInstClip?.midi?.jdInstrument && (
          <InstrumentWindow
            initial={activeInstClip.midi.jdInstrument}
            bpm={bpm}
            titleContext={`Production · Insert ${activeInstTrack?.mixerInsert ?? 9} · ${activeInstClip.name}`}
            getAudioHost={() => dawAudioEngine.getInstrumentHost(
              activeInstTrack?.mixerInsert ?? 9,
              activeInstClip.midi!.jdInstrument!.pads?.flatMap((pad) => pad.sampleAssetId ? [pad.sampleAssetId] : []) ?? [],
              activeInstClip.midi!.jdInstrument!.id === 'jd-pad-sampler' ? availableSamples.map((sample) => sample.id) : [],
            )}
            sampleResolver={(id) => dawAudioEngine.getSampleBuffer(id)}
            availableSamples={availableSamples}
            onImportSampleFile={async (file) => {
              const id = await dawAudioEngine.importRackSample(file);
              await dawAudioEngine.prepareRackSample(id);
              return { id, name: file.name.replace(/\.[^.]+$/, '') };
            }}
            onChange={(next) => updateClipInstrument(activeInstClip.id, next)}
            onRecordNotes={(notes, inst) => recordNotesToProductionClip(activeInstClip.id, notes, inst)}
            onCommitGrooveToMidi={(inst) => commitGrooveToProductionClip(activeInstClip.id, inst)}
            onClose={() => setActiveInstClipId(null)}
          />
        )}

        {toolsTab && (
          <StudioToolsModal
            initialTab={toolsTab}
            getAudioHost={async () => dawAudioEngine.getChannelHost(9)}
            onApplyProjectKey={(k) => {
              const s = useDawStore.getState();
              const cur = s.savedProjects.find((p) => p.id === s.activeProjectId);
              if (cur) {
                useDawStore.setState({
                  savedProjects: s.savedProjects.map((p) =>
                    p.id === s.activeProjectId ? { ...p, snapshot: { ...p.snapshot, pitchKey: k } } : p,
                  ),
                });
              }
            }}
            onClose={() => setToolsTab(null)}
          />
        )}

        {/* Sub Toolbar */}
        <div className="h-9 px-2.5 bg-[#121928] border-b border-white/10 flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center rounded bg-[#0c111b] p-0.5 border border-white/10">
              <button
                type="button"
                className="px-2.5 py-0.5 rounded text-[10px] font-semibold bg-cyan-500/20 text-cyan-200 border border-cyan-400/50 cursor-pointer"
              >
                Step
              </button>
              <button
                type="button"
                onClick={() => setActiveView('pianoRoll')}
                className="px-2.5 py-0.5 rounded text-[10px] font-medium text-slate-400 hover:text-white cursor-pointer"
              >
                Piano Roll
              </button>
            </div>

            <label className="flex items-center gap-1.5 text-[10px] text-slate-300">
              <span>Swing</span>
              <input
                type="range"
                min={0}
                max={100}
                value={swing}
                onChange={(e) => setSwing(Number(e.target.value))}
                aria-label="Swing percentage"
                className="w-20 accent-cyan-400 cursor-pointer"
              />
              <span className="font-mono-tabular text-cyan-300 w-7">{swing}%</span>
            </label>

            <span className="px-2 py-0.5 rounded bg-[#0c111b] border border-white/10 text-[10px] font-mono-tabular text-slate-300">
              32 Steps
            </span>

            <div className="hidden lg:flex items-center gap-1 text-[9px] font-mono-tabular text-slate-400">
              {['1 to 4', '5 to 8', '9 to 12', '13 to 16', '17 to 20', '21 to 24', '25 to 28', '29 to 32'].map(
                (pg, i) => {
                  const isCurrentPage = Math.floor(currentStep / 4) === i;
                  return (
                    <span
                      key={pg}
                      className={`px-1.5 py-0.5 rounded ${
                        isCurrentPage ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/40' : 'bg-[#0c111b]'
                      }`}
                    >
                      {pg}
                    </span>
                  );
                }
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleStepGraphOpen}
              className={`px-2 py-1 rounded text-[10px] font-medium flex items-center gap-1 border cursor-pointer ${
                stepGraphOpen
                  ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50'
                  : 'bg-[#0c111b] text-slate-400 border-white/10'
              }`}
            >
              <BarChart3 className="w-3 h-3" />
              Graph Editor
            </button>

            <button
              type="button"
              onClick={() => setActiveView('pianoRoll')}
              className="px-2 py-1 rounded text-[10px] font-medium bg-[#0c111b] text-slate-300 hover:text-white border border-white/10 flex items-center gap-1 cursor-pointer"
            >
              <Keyboard className="w-3 h-3" />
              Keyboard
            </button>

            <div className="flex items-center rounded bg-[#0c111b] p-0.5 border border-white/10 text-[9.5px]">
              {(['all', 'drums', 'synths', 'audio'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setStepFilterCategory(cat)}
                  className={`px-1.5 py-0.5 rounded capitalize cursor-pointer ${
                    filterCat === cat ? 'bg-white/15 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={toggleAiGrooveAssistant}
              className={`px-2 py-1 rounded text-[10px] font-semibold flex items-center gap-1 border cursor-pointer ${
                aiGrooveAssistant
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                  : 'bg-[#0c111b] text-slate-400 border-white/10'
              }`}
            >
              AI Groove
            </button>
          </div>
        </div>

        <div className="px-2.5 py-2 bg-[#121928] border-b border-white/10 flex flex-wrap items-center gap-2 shrink-0 text-[11px]">
          <label className="flex items-center gap-1 rounded border border-cyan-400/40 px-2 py-1 text-cyan-200 hover:bg-cyan-500/20 focus-within:ring-2 focus-within:ring-cyan-400">
            {importing ? 'Importing…' : 'Import sample'}
            <input type="file" accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a,.aiff" aria-label="Import rack sample"
              disabled={importing} className="sr-only" onChange={async (event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (!file) return;
                if (useDawStore.getState().stepRows.filter((row) => row.category === 'audio').length >= 16) {
                  setPatternMessage('The rack can hold up to 16 imported samples.');
                  return;
                }
                setImporting(true);
                try {
                  const assetId = await dawAudioEngine.importRackSample(file);
                  if (useDawStore.getState().activeProjectId !== activeProjectId) {
                    setPatternMessage('Project changed; reselect the sample to import it in this rack.');
                    return;
                  }
                  const name = file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Sample';
                  if (addRackSample(assetId, name)) setPatternMessage('Sample imported locally on mixer insert 18. Turn on its steps, then save your pattern and project.');
                } catch (error) {
                  setPatternMessage(error instanceof Error ? error.message : 'Sample import failed.');
                } finally {
                  setImporting(false);
                }
              }} />
          </label>
          <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => {
            event.preventDefault();
            const error = saveStepPattern(patternName);
            setPatternMessage(error ?? 'Pattern saved in this project. Place it from the Playlist picker.');
            if (!error) setPatternName('');
          }}>
            <input aria-label="Pattern name" placeholder="Pattern name" maxLength={40} value={patternName}
              onChange={(event) => setPatternName(event.target.value)}
              className="w-32 rounded border border-white/20 bg-[#0c111b] px-2 py-1 text-slate-100" />
            <button type="submit" className="flex items-center gap-1 rounded border border-cyan-400/40 px-2 py-1 text-cyan-200 hover:bg-cyan-500/20">
              <Plus className="h-3 w-3" /> Save pattern
            </button>
            <button type="button" className="jd-playlist-send"
              aria-label="Send to Playlist" title="Place the current rack pattern at the playhead or the next free slot"
              onClick={() => {
                const state = useDawStore.getState();
                const result = sendRackToPlaylist(patternName);
                if (!result.error) {
                  if (state.isPlaying) dawAudioEngine.stop();
                  if (state.lowLightSource === 'original') dawAudioEngine.switchLowLightSource('editable');
                }
                setPatternMessage(result.error ?? 'Placed at bar ' + result.bar + '.');
              }}>
              <Send className="h-3 w-3" /> Naar Playlist
            </button>
          </form>
          {stepPatterns.length > 0 && (
            <select aria-label="Copy saved pattern to Channel Rack" value={stepPatterns.some(p => p.id === rackPatternId) ? rackPatternId : ""} className="max-w-40 rounded border border-white/20 bg-[#0c111b] px-2 py-1 text-slate-100"
              onChange={(event) => {
                setRackPatternId(event.target.value);
                if (loadStepPattern(event.target.value)) setPatternMessage('Pattern loaded. Use Update pattern to apply edits to its Playlist clips.');
              }}>
              <option value="">Copy pattern into rack</option>
              {stepPatterns.map((pattern) => <option key={pattern.id} value={pattern.id}>{pattern.name}</option>)}
            </select>
          )}
          {stepPatterns.some(p => p.id === rackPatternId) && (
            <button type="button" className="rounded border border-white/20 px-2 py-1 text-slate-100"
              onClick={() => {
                if (replaceStepPattern(rackPatternId)) setPatternMessage('Pattern updated in its existing Playlist clips.');
              }}>Update pattern</button>
          )}
          <span role="status" className="text-slate-300">{patternMessage || (legacyRackInSong ? 'Demo keeps its backing sequence. Start a blank project for clip-only drums.' : 'Use PAT to audition. Save a pattern and place it in the Playlist for SONG playback.')}</span>
        </div>

        {/* Main Content: 12x32 Step Matrix + Right 4x4 Pad Matrix */}
        <div className="flex-1 flex flex-col md:flex-row min-h-0 p-2 gap-2.5 overflow-hidden">
          {/* Left & Center: Step Sequencer + Bottom Graph Editor */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0 gap-2">
            {/* Step Numbers Header + 12 Rows */}
            <div className="flex-1 overflow-auto daw-recessed rounded-md p-2 flex flex-col gap-1">
              {/* Step Index Row */}
              <div className="flex items-center gap-1.5 pl-[240px] pr-1 pb-0.5 shrink-0">
                <div className="grid grid-cols-32 gap-[3px] flex-1 min-w-[640px]">
                  {Array.from({ length: 32 }).map((_, i) => (
                    <div
                      key={i}
                      className={`text-center text-[8.5px] font-mono-tabular leading-none py-0.5 rounded-sm ${
                        i === currentStep
                          ? 'bg-[#52ff5a] text-[#0b0f17] font-bold shadow-[0_0_8px_#52ff5a]'
                          : i % 4 === 0
                            ? 'text-slate-200 font-semibold'
                            : 'text-slate-500'
                      }`}
                    >
                      {i + 1}
                    </div>
                  ))}
                </div>
              </div>

              {/* 12 Sequencer Rows */}
              <div className="flex flex-col gap-1 flex-1 justify-between">
                {visibleRows.map((row) => {
                  const isSelected = row.id === selectedRowId;
                  const lvl = Math.min(1, meterLevels[row.mixerInsert] || 0);
                  return (
                    <div key={row.id} className="flex items-center gap-1.5 min-h-[28px]">
                      {/* Row Controls */}
                      <div
                        onClick={() => selectStepRow(row.id)}
                        className={`w-[234px] shrink-0 h-7 rounded px-1.5 flex items-center gap-1.5 border cursor-pointer transition-colors ${
                          isSelected ? 'ring-1 ring-white/45' : 'hover:brightness-110'
                        }`}
                        style={{
                          background: `linear-gradient(90deg, ${row.color}2a 0%, rgba(19, 27, 43, 0.94) 72%, ${row.color}1e 100%)`,
                          borderColor: isSelected ? row.color : `${row.color}66`,
                          boxShadow: isSelected ? `0 0 12px ${row.color}44` : undefined,
                        }}
                      >
                        <button
                          type="button"
                          aria-label={`Mute ${row.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleStepRowMute(row.id);
                          }}
                          className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
                            row.muted ? 'bg-slate-700 text-slate-400' : 'text-emerald-400 bg-emerald-500/20'
                          }`}
                        >
                          {row.muted ? <VolumeX className="w-2.5 h-2.5" /> : <Volume2 className="w-2.5 h-2.5" />}
                        </button>
                        <RotaryKnob
                          value={(row.pan + 1) / 2}
                          onChange={(v) => setStepRowPan(row.id, v * 2 - 1)}
                          size={19}
                          color={row.color}
                          ariaLabel={`${row.name} pan`}
                        />
                        <RotaryKnob
                          value={row.volume}
                          onChange={(v) => setStepRowVolume(row.id, v)}
                          size={19}
                          color={row.color}
                          ariaLabel={`${row.name} volume`}
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            selectStepRow(row.id);
                            dawAudioEngine.triggerPad(row.id, 0.88);
                          }}
                          className="flex-1 min-w-0 text-left text-[9.5px] font-bold tracking-wide text-slate-100 truncate cursor-pointer"
                        >
                          {row.name}
                        </button>
                        <select aria-label={'Mixer insert for '+row.name} title={'Insert '+row.mixerInsert+' · '+(channels.find(c=>c.id===row.mixerInsert)?.name??'Unknown')}
                          value={row.mixerInsert} disabled={routeLocked} onClick={e=>e.stopPropagation()} onChange={e=>{
                            const insert=Number(e.target.value),state=useDawStore.getState();
                            if(state.setStepRowMixerInsert(row.id,insert))setPatternMessage(row.name+' routed to Insert '+insert+' across its saved patterns.');
                          }} className="max-w-[46px] shrink-0 rounded bg-[#0c111b] px-0.5 text-[9px] text-teal-200">
                          {channels.filter(c=>c.id>0).map(c=><option value={c.id} key={c.id}>FX {c.id}</option>)}
                        </select>
                        <button type="button" aria-label={`Solo ${row.name}`} aria-pressed={!!row.solo}
                          title="Solo channel"
                          onClick={e=>{e.stopPropagation();useDawStore.setState(s=>({stepRows:s.stepRows.map(r=>r.id===row.id?{...r,solo:!r.solo}:r)}));}}
                          className={`shrink-0 rounded px-1 text-[9px] ${row.solo?'bg-cyan-500/25 text-cyan-200':'text-slate-400 hover:text-white'}`}>S</button>
                        <div className="w-5 h-4 flex items-end gap-[1px] shrink-0">
                          {[0.3, 0.6, 0.85, 1].map((thresh, idx) => (
                            <div
                              key={idx}
                              className="w-1 rounded-t-xs transition-all duration-75"
                              style={{
                                height: `${(idx + 1) * 25}%`,
                                backgroundColor: lvl >= thresh * 0.6 ? row.color : 'rgba(255,255,255,0.1)',
                              }}
                            />
                          ))}
                        </div>
                      </div>

                      {/* 32 Tactile Step Pads */}
                      <div className="grid grid-cols-32 gap-[3px] flex-1 min-w-[640px] pr-1">
                        {row.steps.map((active, stepIdx) => {
                          const isBeatGroupAlt = Math.floor(stepIdx / 4) % 2 === 1;
                          const isPlayhead = stepIdx === currentStep;
                          return (
                            <button
                              key={stepIdx}
                              type="button"
                              aria-label={`${row.name} step ${stepIdx + 1}`}
                              aria-pressed={active}
                              onClick={() => {
                                toggleStep(row.id, stepIdx);
                                selectStepRow(row.id);
                                if (!active) dawAudioEngine.triggerPad(row.id, row.velocities[stepIdx] || 0.85);
                              }}
                              style={
                                active
                                  ? {
                                      backgroundColor: row.color,
                                      borderColor: '#ffffffaa',
                                      boxShadow: isPlayhead
                                        ? `0 0 14px #52ff5a, 0 0 8px ${row.color}`
                                        : `0 0 8px ${row.color}88`,
                                    }
                                  : undefined
                              }
                              className={`h-[22px] rounded-[3px] border transition-all cursor-pointer ${
                                active
                                  ? ''
                                  : isPlayhead
                                    ? 'bg-[#52ff5a]/25 border-[#52ff5a]/70'
                                    : isBeatGroupAlt
                                      ? 'bg-[#1a2234] border-white/10 hover:border-white/25'
                                      : 'bg-[#131a28] border-white/8 hover:border-white/25'
                              }`}
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Bottom Step Graph Editor */}
            {stepGraphOpen && selectedRow && (
              <div className="h-[132px] shrink-0 daw-recessed rounded-md p-2 flex flex-col justify-between">
                <div className="flex items-center justify-between text-[10px]">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-300">Step Graph Editor</span>
                    <span
                      className="px-2 py-0.5 rounded font-bold text-[9.5px] text-white"
                      style={{ backgroundColor: `${selectedRow.color}44`, border: `1px solid ${selectedRow.color}` }}
                    >
                      {selectedRow.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[9.5px] text-slate-400">AI Pattern Generation:</span>
                    <button
                      type="button"
                      onClick={() => mutateSelectedRowGroove('vary')}
                      className="daw-bevel-btn px-2 py-0.5 rounded text-[9.5px] font-semibold text-cyan-200 cursor-pointer"
                    >
                      Vary Groove
                    </button>
                    <button
                      type="button"
                      onClick={() => mutateSelectedRowGroove('syncopate')}
                      className="daw-bevel-btn px-2 py-0.5 rounded text-[9.5px] font-semibold text-amber-200 cursor-pointer"
                    >
                      Sync Syncopation
                    </button>
                    <button
                      type="button"
                      onClick={() => mutateSelectedRowGroove('roll')}
                      className="daw-bevel-btn px-2 py-0.5 rounded text-[9.5px] font-semibold text-emerald-200 cursor-pointer"
                    >
                      Generate Roll
                    </button>
                  </div>
                </div>

                {/* 32 Vertical Velocity Lollipops */}
                <div className="flex-1 flex items-end gap-1 pt-2 px-1">
                  {selectedRow.velocities.map((vel, idx) => {
                    const active = selectedRow.steps[idx];
                    const isPlay = idx === currentStep && isPlaying;
                    return (
                      <button
                        key={idx}
                        type="button"
                        aria-label={`Set velocity for step ${idx + 1}`}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const nextVel = Math.max(0.1, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
                          setStepVelocity(selectedRow.id, idx, nextVel);
                        }}
                        className={`flex-1 h-full relative flex flex-col items-center justify-end rounded-sm cursor-ns-resize ${
                          isPlay ? 'bg-[#52ff5a]/15' : 'hover:bg-white/5'
                        }`}
                      >
                        <div
                          className="w-[3px] rounded-full transition-all duration-100"
                          style={{
                            height: `${Math.round(vel * 88)}%`,
                            backgroundColor: active ? selectedRow.color : '#38bdf8',
                            opacity: active ? 1 : 0.35,
                          }}
                        />
                        <div
                          className="w-2.5 h-1.5 rounded-full -mt-1"
                          style={{
                            backgroundColor: active ? selectedRow.color : '#38bdf8',
                            boxShadow: active ? `0 0 6px ${selectedRow.color}` : undefined,
                          }}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right Panel: FRUITY PAD MATRIX v50 (4x4 Velocity Sensitive Pads) */}
          <aside className="order-first md:order-none max-h-[44dvh] md:max-h-none md:w-[310px] overflow-y-auto shrink-0 daw-recessed rounded-md p-2.5 flex flex-col gap-2">
            <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
              <div>
                <div className="text-[11px] font-bold tracking-wider text-slate-100">FRUITY PAD MATRIX v50</div>
                <div className="text-[8.5px] tracking-wider text-slate-400">VELOCITY & PRESSURE SENSITIVE</div>
              </div>
              <div className="flex items-center gap-1 text-slate-400">
                <Disc3 className="w-3.5 h-3.5 text-orange-400" />
                <Piano className="w-3.5 h-3.5 text-cyan-400" />
                <Mic className="w-3.5 h-3.5 text-violet-400" />
                <Zap className="w-3.5 h-3.5 text-emerald-400" />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 shrink-0">
              {pads.map(pad => {
                const triggered = activePads.includes(pad.id);
                return (
                  <div key={pad.id} className="rounded-md border overflow-hidden" style={{borderColor: pad.color + '99'}}>
                    <button type="button" aria-label={'Trigger pad ' + pad.name} onClick={e => handlePadTrigger(e, pad)}
                      className="w-full min-h-10 px-1 py-1 text-[9px] font-semibold truncate text-slate-100"
                      style={{ backgroundColor: pad.color + (triggered ? '88' : '28') }}>
                      <span className="block text-[8px] text-slate-300">{pad.number}</span>{pad.name}
                    </button>
                    <button type="button" aria-label={'Open pad settings for ' + pad.name}
                      aria-expanded={openPads.includes(pad.id)} onClick={() => togglePadEditor(pad.id)}
                      className="w-full min-h-8 flex justify-center items-center text-slate-300 hover:bg-white/10">
                      <SlidersHorizontal className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
            {openPads.length > 0 && <div className="grid grid-cols-1 gap-2" aria-label="Open pad editors">
              {openPads.map(id => {
                const row = stepRows.find(item => item.id === id);
                if (!row) return null;
                return (
                  <section key={id} aria-label={'Pad editor ' + row.name} className="rounded-lg border border-white/15 bg-slate-950/85 px-2 py-1.5">
                    <div className="flex items-center justify-between font-semibold text-slate-100" style={{color:row.color}}>
                      <span>{row.name}</span>
                      <button type="button" aria-label={'Close pad editor ' + row.name} className="p-1.5" onClick={() => togglePadEditor(id)}><X size={14} /></button>
                    </div>
                    <label className="grid grid-cols-[48px_1fr] items-center gap-1 text-[10px]">Volume
                      <input type="range" min="0" max="1" step=".01" value={row.volume} onChange={e => setStepRowVolume(id, Number(e.target.value))} aria-label={row.name + ' pad volume'} />
                    </label>
                    <label className="grid grid-cols-[48px_1fr] items-center gap-1 text-[10px]">Pan
                      <input type="range" min="-1" max="1" step=".01" value={row.pan} onChange={e => setStepRowPan(id, Number(e.target.value))} aria-label={row.name + ' pad pan'} />
                    </label>
                    <button type="button" aria-pressed={row.muted} className="min-h-7 text-[10px] text-slate-200" onClick={() => toggleStepRowMute(id)}>{row.muted ? 'Unmute pad' : 'Mute pad'}</button>
                  </section>
                );
              })}
            </div>}
            <div className="text-[9px] text-slate-400 flex items-center justify-between pt-1 border-t border-white/10">
              <span className="flex items-center gap-1">
                <AudioWaveform className="w-3 h-3 text-cyan-400" />
                Click higher on pad = louder velocity
              </span>
              <span className="font-mono-tabular text-cyan-300">{pads.length} PADS</span>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
