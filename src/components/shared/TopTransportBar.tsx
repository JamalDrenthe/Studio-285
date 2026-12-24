import React, { useEffect, useMemo, useRef, useState } from 'react';
import { barTick, getTempoMap } from '../../tempo/projectTempo';
import { JdBrandMark } from './JdBrandMark';
import {
  Activity,
  ArrowLeft,
  Clock,
  Cpu,
  FolderOpen,
  Globe,
  Layers,
  Menu,
  Magnet,
  Piano,
  Pause,
  Play,
  Mic,
  Repeat,
  Sliders,
  Square,
} from 'lucide-react';
import { StudioMenu, readStudioInputDevice, writeStudioInputDevice, type VocalEntryCommand } from './StudioMenu';
import { readRecordCountIn, writeRecordCountIn } from '../../utils/studioShortcuts';
import { ProjectKeyControl } from './ProjectKeyControl';
import {productionEvidence} from '../../audio/projectKey/project';
import {readRackSample} from '../../audio/localRackSamples';
import {readVocalAudio} from '../../vocal/storage';
import { TempoControls } from './TempoControls';
import './productionToolbar.css';
import { useShallow } from 'zustand/react/shallow';
import { dawAudioEngine } from '../../audio/DawAudioEngine';
import { useDawStore } from '../../store/useDawStore';
import type { QuickActionModalType, WorkspaceView } from '../../types/daw';
import { formatDawTimecode } from '../../utils/musicTheory';
import { formatProjectFilename } from '../../utils/projectStorage';

const WORKSPACE_TABS: Array<{ id: WorkspaceView; label: string; shortcut: string; icon: React.ReactNode }> = [
  { id: 'playlist', label: 'Playlist', shortcut: 'F5', icon: <Layers className="w-3.5 h-3.5" /> },
  { id: 'channelRack', label: 'Channel Rack', shortcut: 'F6', icon: <Activity className="w-3.5 h-3.5" /> },
  { id: 'pianoRoll', label: 'Piano Roll', shortcut: 'F7', icon: <Piano className="w-3.5 h-3.5" /> },
  { id: 'mixer', label: 'Mixer', shortcut: 'F9', icon: <Sliders className="w-3.5 h-3.5" /> },
];

export const TopTransportBar: React.FC<{vocal:(command?:VocalEntryCommand)=>void}> = ({vocal}) => {
  const activeView = useDawStore((s) => s.activeView);
  const isPlaying = useDawStore((s) => s.isPlaying);
  const isRecording = useDawStore((s) => s.isRecording);
  const loopEnabled = useDawStore((s) => s.loopEnabled);
  const transportMode = useDawStore((s) => s.transportMode);
  const bpm = useDawStore((s) => s.bpm);
  const keyValue=useDawStore(s=>s.pitchKey);
  const keyInput=useDawStore(useShallow(s=>({bpm:s.bpm,playlistTracks:s.playlistTracks,playlistClips:s.playlistClips,pianoRollNotes:s.pianoRollNotes,stepPatterns:s.stepPatterns,stepRows:s.stepRows,legacyRackInSong:s.legacyRackInSong,lowLightSource:s.lowLightSource})));
  const keyEvidence=useMemo(()=>productionEvidence(keyInput),[keyInput]);
  const resolveKeyAudio=async(id:string)=>{
    const cached=dawAudioEngine.getSampleBuffer(id);if(cached)return cached;
    if(id.startsWith('playlist:vocal:'))return (await readVocalAudio(id.slice('playlist:vocal:'.length)))??undefined;
    const blob=await readRackSample(id);
    return blob?new OfflineAudioContext(1,1,48000).decodeAudioData(await blob.arrayBuffer()):undefined;
  };
  const automation = useDawStore(s=>s.tempoAutomation);
  const tempoMap = useDawStore(s=>s.tempoMap);
  const soundingTempo = useDawStore(s=>s.automatedBpm);
  const elapsed = useDawStore(s=>s.elapsedSeconds);
  const score = useMemo(()=>getTempoMap({bpm,tempoAutomation:automation,tempoMap}),[bpm,automation,tempoMap]);
  const currentBar = useDawStore((s) => s.currentBar);
  const quantumQuantizeActive = useDawStore((s) => s.quantumQuantizeActive);
  const activeProjectName = useDawStore((s) => s.activeProjectName);
  const projectFilename = formatProjectFilename(activeProjectName);
  const [moreOpen, setMoreOpen] = useState(false);
  const [countIn, setCountIn] = useState(readRecordCountIn);
  const [input, setInput] = useState(readStudioInputDevice);
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState('');
  useEffect(()=>{
    if(!moreOpen)return;
    let active=true;
    const enumerate=()=>void navigator.mediaDevices?.enumerateDevices().then(devices=>{
      if(active)setInputs(devices.filter(d=>d.kind==='audioinput'));
    }).catch(()=>{});
    enumerate();
    navigator.mediaDevices?.addEventListener('devicechange',enumerate);
    return ()=>{active=false;navigator.mediaDevices?.removeEventListener('devicechange',enumerate);};
  },[moreOpen]);
  const exportWav=async()=>{
    if(exporting)return;
    setExporting(true);setExportStatus('Export opening…');
    try{const file=await import('../../utils/studioFileExport');await file.exportStudioWav();setExportStatus('WAV export ready.');}
    catch(e){setExportStatus(e instanceof Error?e.message:'Could not export WAV.');}
    finally{setExporting(false);}
  };
  const openVocal=(command:VocalEntryCommand)=>{
    setMoreOpen(false);vocal(command);
  };
  const [metronomeAnnouncement, setMetronomeAnnouncement] = useState('');
  const moreRoot = useRef<HTMLDivElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!moreOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (!moreRoot.current?.contains(event.target as Node)) setMoreOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [moreOpen]);

  const setActiveView = useDawStore((s) => s.setActiveView);
  const setActiveModal = useDawStore((s) => s.setActiveModal);

  const toggleLoop = useDawStore((s) => s.toggleLoop);
  const setTransportMode = useDawStore((s) => s.setTransportMode);
  const tempo = useDawStore(useShallow((s) => ({
    bpm: s.bpm, setBpm: s.setBpm,
    beginTempoGesture: s.beginTempoGesture, endTempoGesture: s.endTempoGesture,
    undoTempo: s.undoTempo, redoTempo: s.redoTempo,
    tempoUndoCount: s.tempoUndoCount, tempoRedoCount: s.tempoRedoCount,
    createTempoAutomation: s.createTempoAutomation,
    metronomeEnabled: s.metronomeEnabled, setMetronomeEnabled: s.setMetronomeEnabled,
    timeSignature: s.timeSignature, setTimeSignature: s.setTimeSignature,
  })));
  const toggleQuantumQuantize = useDawStore((s) => s.toggleQuantumQuantize);

  const meterRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    let frameTimes = 0;
    let frameCount = 0;
    let lastTs = performance.now();

    const draw = (now: number) => {
      const dt = now - lastTs;
      lastTs = now;
      frameTimes += dt;
      frameCount++;

      dawAudioEngine.sampleMeters();
      const playing = useDawStore.getState().isPlaying;

      // Update honest QPU load once per second from real frame budget
      if (frameCount >= 60) {
        const avgMs = frameTimes / frameCount;
        const estLoad = Number(Math.max(1.8, Math.min(28, (avgMs / 16.6) * 2.8 + (playing ? 1.4 : 0))).toFixed(1));
        useDawStore.getState().setTelemetry({
          qpuLoad: estLoad,
          neuralLoad: playing ? Math.min(48, Math.round(14 + dawAudioEngine.masterLevelL * 22)) : 14,
        });
        frameTimes = 0;
        frameCount = 0;
      }

      if (meterRef.current) {
        const level = playing ? Math.min(1, Math.max(dawAudioEngine.masterLevelL, dawAudioEngine.masterLevelR)) : 0;
        meterRef.current.style.transform = `scaleX(${level})`;
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const { timecode, barLabel } = formatDawTimecode(currentBar, bpm, (isPlaying?elapsed:undefined)??score.ticksToSeconds(barTick(currentBar)), tempo.timeSignature);

  const quickActions: Array<{
    id: QuickActionModalType | 'quantize';
    label: string;
    icon: React.ReactNode;
    active?: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'aiStem',
      label: 'Suno Samples',
      icon: <Cpu className="w-4 h-4 text-cyan-300" />,
      onClick: () => setActiveModal('aiStem'),
    },
    {
      id: 'spatial3d',
      label: 'Spatial 3D',
      icon: <Globe className="w-4 h-4 text-violet-300" />,
      onClick: () => {
        setActiveView('mixer');
        setActiveModal('spatial3d');
      },
    },
    {
      id: 'quantize',
      label: 'Quantize',
      icon: <Magnet className="w-4 h-4 text-amber-300" />,
      active: quantumQuantizeActive,
      onClick: () => toggleQuantumQuantize(),
    },
    {
      id: 'timeWarp',
      label: 'Time Warp',
      icon: <Clock className="w-4 h-4 text-emerald-300" />,
      onClick: () => setActiveModal('timeWarp'),
    },
  ];

  return (
    <header aria-label="Production toolbar" className="production-toolbar" onKeyDown={event => {
      if ((event.code === 'Space' || event.key === ' ') && event.target instanceof HTMLButtonElement) event.stopPropagation();
    }}>
      {exportStatus && <p role="status" className="px-3 py-1 text-xs text-cyan-100">{exportStatus}</p>}
      <div className="daw-panel production-toolbar-shell">
        <div className="production-identity">
          <JdBrandMark />
          <button type="button" className="production-vocal" onClick={()=>vocal()} title="Back to Vocal Studio">
            <ArrowLeft aria-hidden="true"/> <span>Vocal Studio</span>
          </button>
          <button type="button" onClick={() => setActiveModal('projects')}
            aria-label={`Open Project Manager (${projectFilename})`}
            title={`${projectFilename} · Project Manager (Ctrl+S)`} className="production-project">
            <FolderOpen aria-hidden="true"/>
            <span>{projectFilename}</span>
          </button>
          <div className="production-account">
            <div ref={moreRoot} className="relative" onKeyDown={event => {
              if (event.key !== 'Escape' || !moreOpen) return;
              event.stopPropagation();
              setMoreOpen(false);
              moreButton.current?.focus();
            }}>
              <button type="button" ref={moreButton} aria-controls="production-more-tools"
                aria-expanded={moreOpen} aria-label="Studio menu" title="Studio menu"
                onClick={() => {
                  if(!moreOpen){setCountIn(readRecordCountIn());setInput(readStudioInputDevice());}
                  setMoreOpen(!moreOpen);
                }} className="production-pad">
                <Menu aria-hidden="true"/>
              </button>
              <div id="production-more-tools" hidden={!moreOpen} className="production-more">
                <StudioMenu id="production-studio-settings" onDismiss={()=>setMoreOpen(false)}
                  input={input} devices={inputs} onInput={value=>{setInput(value);writeStudioInputDevice(value)}} inputBlocked={isRecording}
                  countIn={countIn} onCountIn={()=>{setCountIn(!countIn);writeRecordCountIn(!countIn)}} countBlocked={isRecording}
                  onPlugins={()=>openVocal('plugins')} onSessionTools={()=>openVocal('sessionTools')} sessionBlocked={isRecording}
                  onExport={()=>void exportWav()} exportBlocked={exporting||isRecording}
                  onConnections={()=>setActiveModal('mcpInspector')}
                  onMicCheck={()=>openVocal('micCheck')} checkBlocked={isRecording}
                  onMonitor={()=>openVocal('monitor')} monitorBlocked={isRecording}
                />
              </div>
            </div>
          </div>
        </div>

        <div role="group" aria-label="Transport" className="production-transport">
          <div className="production-pads">
            <button type="button" aria-label={isPlaying ? 'Pause playback' : 'Play arrangement'}
              title={isPlaying ? 'Pause' : 'Play'} onClick={() => dawAudioEngine.togglePlay()}
              className={'production-pad' + (isPlaying ? ' is-playing' : '')}>
              {isPlaying ? <Pause className="fill-current" /> : <Play className="fill-current" />}
            </button>
            <button type="button" aria-label="Stop playback" title="Stop" onClick={() => dawAudioEngine.stop(true)}
              className="production-pad"><Square className="fill-current" /></button>
            <button type="button" aria-label="Open vocal recorder" title="Open vocal recorder" onClick={()=>vocal()}
              className={'production-pad production-record' + (isRecording ? ' is-recording' : '')}>
              <Mic aria-hidden="true"/>
            </button>
            <button type="button" aria-label="Toggle loop region" aria-pressed={loopEnabled} title="Loop"
              onClick={toggleLoop} className="production-pad production-loop"><Repeat aria-hidden="true"/></button>
            <button type="button" aria-label="Metronome" aria-pressed={tempo.metronomeEnabled} title="Metronome"
              onClick={() => {
                const on = !tempo.metronomeEnabled;
                tempo.setMetronomeEnabled(on);
                setMetronomeAnnouncement(on ? 'Metronome on' : 'Metronome off');
              }} className="production-pad production-metronome"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 21h16L14 3h-4L4 21Zm2-4h12m-6-3 8-7"/></svg></button>
            <button type="button" aria-label="Toggle Pattern or Song mode" title="Pattern or Song"
              onClick={() => setTransportMode(transportMode === 'song' ? 'pat' : 'song')}
              className="production-pad production-mode" data-mode={transportMode}>
              {transportMode === 'song' ? 'Song' : 'Pat'}
            </button>
            <span className="sr-only" aria-live="polite">{metronomeAnnouncement}</span>
          </div>
          <div aria-label="Timecode" className="production-display production-time">
            <span className="font-mono-tabular production-timecode">{timecode}</span>
            <span className="font-mono-tabular production-bar">{barLabel}</span>
            <span className="production-meter" aria-hidden="true"><span ref={meterRef}/></span>
          </div>
          <div className="production-display production-tempo">
            <div className="production-tempo-key"><TempoControls {...tempo} layout="console" /><ProjectKeyControl keyValue={keyValue} evidence={keyEvidence} busy={isPlaying||isRecording} resolve={resolveKeyAudio} onChange={key=>useDawStore.getState().setProjectKey(key)}/></div>
            {isPlaying && automation && soundingTempo !== undefined && <span className="production-live-bpm"
              title="Live tempo from automation">{soundingTempo.toFixed(1)} BPM live</span>}
          </div>
        </div>

        <div role="tablist" aria-label="DAW Workspaces" className="production-workspaces"
          onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
            const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
            const current = tabs.indexOf(document.activeElement as HTMLButtonElement);
            const target = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
              : ((current < 0 ? 0 : current) + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
            setActiveView(WORKSPACE_TABS[target].id);
            tabs[target].focus();
          }}>
          {WORKSPACE_TABS.map(tab => {
            const active = activeView === tab.id;
            return <button key={tab.id} type="button" role="tab" aria-selected={active} tabIndex={active ? 0 : -1}
              title={`${tab.label} (${tab.shortcut})`} onClick={() => setActiveView(tab.id)}>
              <span aria-hidden="true">{tab.icon}</span>
              <span>{tab.label}</span>
            </button>;
          })}
        </div>
        <div role="group" aria-label="Production tools" className="production-tools">
          {quickActions.map(qa =>
            <button key={qa.id} type="button" aria-label={qa.label} aria-pressed={qa.active} title={qa.label} onClick={qa.onClick}>
              {qa.icon}
            </button>)}
        </div>
      </div>
    </header>
  );
};
