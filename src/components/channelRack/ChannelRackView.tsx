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
  Sparkles,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { dawAudioEngine } from '../../audio/DawAudioEngine';
import { useDawStore } from '../../store/useDawStore';
import { generateDeterministicPeaks } from '../../utils/musicTheory';
import { RotaryKnob } from '../shared/RotaryKnob';

const PAD_SPECS = [
  { num: 1, label: 'KICK 01', rowId: 'row_kick', color: '#ff6b2b' },
  { num: 2, label: 'SUB KICK', rowId: 'row_subkick', color: '#ea580c' },
  { num: 3, label: 'SNARE 01', rowId: 'row_snare', color: '#f5b027' },
  { num: 4, label: 'CLAP', rowId: 'row_clap', color: '#eab308' },
  { num: 5, label: 'HAT CL', rowId: 'row_hat_cl', color: '#18d8f0' },
  { num: 6, label: 'HAT OP', rowId: 'row_hat_op', color: '#06b6d4' },
  { num: 7, label: 'PERC 01', rowId: 'row_perc1', color: '#22d3ee' },
  { num: 8, label: 'PERC 02', rowId: 'row_perc2', color: '#38bdf8' },
  { num: 9, label: 'SUB BASS', rowId: 'row_subbass', color: '#2b7cff' },
  { num: 10, label: 'LEAD CHOP', rowId: 'row_lead', color: '#f038a8' },
  { num: 11, label: 'VOCAL 01', rowId: 'row_vocal', color: '#9b51ff' },
  { num: 12, label: 'VOCAL 02', rowId: 'row_vocal', color: '#a855f7' },
  { num: 13, label: 'FX RISER', rowId: 'row_fx', color: '#52ff5a' },
  { num: 14, label: 'IMPACT', rowId: 'row_fx', color: '#84cc16' },
  { num: 15, label: 'GLITCH 01', rowId: 'row_perc1', color: '#18d8f0' },
  { num: 16, label: 'OUTRO PAD', rowId: 'row_lead', color: '#14b8a6' },
];

export const ChannelRackView: React.FC = () => {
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
  const [patternName, setPatternName] = useState('');
  const [patternMessage, setPatternMessage] = useState('');

  const [activePad, setActivePad] = useState<number | null>(null);
  const [meterLevels, setMeterLevels] = useState<number[]>(() => Array(21).fill(0));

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

  const handlePadTrigger = (e: React.MouseEvent<HTMLButtonElement>, pad: (typeof PAD_SPECS)[number]) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relY = Math.max(0.2, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    dawAudioEngine.triggerPad(pad.rowId, relY);
    selectStepRow(pad.rowId);
    setActivePad(pad.num);
    window.setTimeout(() => setActivePad((prev) => (prev === pad.num ? null : prev)), 140);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#0d121d] px-2 pb-1.5 pt-1">
      <div className="flex-1 flex flex-col min-h-0 daw-panel rounded-lg overflow-hidden">
        {/* Window Header */}
        <div className="h-7 px-3 bg-[#151d2e] border-b border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-200">
            <Activity className="w-3.5 h-3.5 text-orange-400" />
            <span>Channel Rack • Step Sequencer & Pads</span>
          </div>
          <div className="text-[10px] font-mono-tabular text-slate-400">
            Step {currentStep + 1} / 32 • Swing {swing}%
          </div>
        </div>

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
              <Sparkles className="w-3 h-3" />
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
          </form>
          {stepPatterns.length > 0 && (
            <select aria-label="Copy saved pattern to Channel Rack" value="" className="max-w-40 rounded border border-white/20 bg-[#0c111b] px-2 py-1 text-slate-100"
              onChange={(event) => {
                if (loadStepPattern(event.target.value)) setPatternMessage('Pattern copied to the rack. Placed clips are unchanged.');
              }}>
              <option value="">Copy pattern into rack</option>
              {stepPatterns.map((pattern) => <option key={pattern.id} value={pattern.id}>{pattern.name}</option>)}
            </select>
          )}
          <span role="status" className="text-slate-300">{patternMessage || (legacyRackInSong ? 'Demo keeps its backing sequence. Start a blank project for clip-only drums.' : 'Use PAT to audition. Save a pattern and place it in the Playlist for SONG playback.')}</span>
        </div>

        {/* Main Content: 12x32 Step Matrix + Right 4x4 Pad Matrix */}
        <div className="flex-1 flex min-h-0 p-2 gap-2.5 overflow-hidden">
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
          <aside className="w-[310px] shrink-0 daw-recessed rounded-md p-2.5 flex flex-col gap-2">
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

            <div className="grid grid-cols-4 gap-2 flex-1">
              {PAD_SPECS.map((pad) => {
                const peaks = generateDeterministicPeaks(pad.label, 14);
                const triggered = activePad === pad.num;
                return (
                  <button
                    key={pad.num}
                    type="button"
                    aria-label={`Trigger pad ${pad.label}`}
                    onClick={(e) => handlePadTrigger(e, pad)}
                    style={{
                      borderColor: triggered ? '#ffffff' : `${pad.color}aa`,
                      background: triggered
                        ? `linear-gradient(180deg, ${pad.color}66 0%, ${pad.color}33 100%)`
                        : `linear-gradient(180deg, ${pad.color}22 0%, rgba(11,15,23,0.92) 100%)`,
                      boxShadow: triggered
                        ? `0 0 18px ${pad.color}`
                        : `inset 0 0 14px ${pad.color}22`,
                    }}
                    className="rounded-md border p-1.5 flex flex-col justify-between transition-transform active:scale-95 cursor-pointer"
                  >
                    <div className="flex items-center justify-between w-full text-[8.5px] font-mono-tabular text-slate-300">
                      <span>{pad.num}</span>
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: pad.color, boxShadow: `0 0 5px ${pad.color}` }}
                      />
                    </div>
                    <div className="flex items-center justify-center gap-[1.5px] h-7 w-full">
                      {peaks.map((pk, idx) => (
                        <div
                          key={idx}
                          className="w-[2.5px] rounded-full"
                          style={{
                            height: `${Math.round(pk * 100)}%`,
                            backgroundColor: pad.color,
                            opacity: triggered ? 1 : 0.85,
                          }}
                        />
                      ))}
                    </div>
                    <div className="text-[8px] font-bold tracking-wide text-slate-100 text-center truncate w-full">
                      {pad.label}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="text-[9px] text-slate-400 flex items-center justify-between pt-1 border-t border-white/10">
              <span className="flex items-center gap-1">
                <AudioWaveform className="w-3 h-3 text-cyan-400" />
                Click higher on pad = louder velocity
              </span>
              <span className="font-mono-tabular text-cyan-300">16 PADS</span>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
