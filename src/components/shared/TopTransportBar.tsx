import React, { useEffect, useRef } from 'react';
import {
  Activity,
  AudioWaveform,
  Clock,
  Cpu,
  FolderOpen,
  Globe,
  Layers,
  Magnet,
  Piano,
  Play,
  Radio,
  Repeat,
  Sliders,
  Sparkles,
  Square,
  Waypoints,
} from 'lucide-react';
import { StudioRecordings } from './StudioRecordings';
import { PrivateSamplePacks } from './PrivateSamplePacks';
import { StudioAccountCenter } from './StudioAccountCenter';
import { dawAudioEngine } from '../../audio/DawAudioEngine';
import { DAW_BRAND } from '../../config/brand';
import { useDawStore } from '../../store/useDawStore';
import type { QuickActionModalType, WorkspaceView } from '../../types/daw';
import { formatDawTimecode } from '../../utils/musicTheory';
import { formatProjectFilename } from '../../utils/projectStorage';

const MENU_ITEMS: Array<{ label: string; action: (store: ReturnType<typeof useDawStore.getState>) => void }> = [
  { label: 'FILE', action: (s) => s.setActiveModal('projects') },
  { label: 'EDIT', action: (s) => s.toggleQuantumQuantize() },
  { label: 'ADD', action: (s) => s.setActiveModal('neuralSynth') },
  { label: 'PATTERNS', action: (s) => s.setActiveView('channelRack') },
  { label: 'VIEW', action: (s) => s.setActiveView(s.activeView === 'playlist' ? 'mixer' : 'playlist') },
  { label: 'OPTIONS', action: (s) => s.setActiveModal('mcpInspector') },
  { label: 'TOOLS', action: (s) => s.setActiveModal('timeWarp') },
  { label: 'NEURAL/AI', action: (s) => s.setActiveModal('copilot') },
  { label: 'SPATIAL', action: (s) => s.setActiveModal('spatial3d') },
  { label: 'HELP', action: (s) => s.setActiveModal('mcpInspector') },
];

const WORKSPACE_TABS: Array<{ id: WorkspaceView; label: string; shortcut: string; icon: React.ReactNode }> = [
  { id: 'playlist', label: 'Playlist', shortcut: 'F5', icon: <Layers className="w-3.5 h-3.5" /> },
  { id: 'channelRack', label: 'Channel Rack', shortcut: 'F6', icon: <Activity className="w-3.5 h-3.5" /> },
  { id: 'pianoRoll', label: 'Piano Roll', shortcut: 'F7', icon: <Piano className="w-3.5 h-3.5" /> },
  { id: 'mixer', label: 'Mixer', shortcut: 'F9', icon: <Sliders className="w-3.5 h-3.5" /> },
];

export const TopTransportBar: React.FC<{vocal:()=>void}> = ({vocal}) => {
  const activeView = useDawStore((s) => s.activeView);
  const isPlaying = useDawStore((s) => s.isPlaying);
  const isRecording = useDawStore((s) => s.isRecording);
  const loopEnabled = useDawStore((s) => s.loopEnabled);
  const transportMode = useDawStore((s) => s.transportMode);
  const bpm = useDawStore((s) => s.bpm);
  const currentBar = useDawStore((s) => s.currentBar);
  const quantumQuantizeActive = useDawStore((s) => s.quantumQuantizeActive);
  const telemetry = useDawStore((s) => s.telemetry);
  const sunoConnected = useDawStore((s) => s.sunoStatus.connected);
  const lyriaConfigured = useDawStore((s) => s.lyriaStatus.configured);
  const activeProjectName = useDawStore((s) => s.activeProjectName);
  const savedProjectCount = useDawStore((s) => s.savedProjects.length);

  const setActiveView = useDawStore((s) => s.setActiveView);
  const setActiveModal = useDawStore((s) => s.setActiveModal);

  const toggleLoop = useDawStore((s) => s.toggleLoop);
  const setTransportMode = useDawStore((s) => s.setTransportMode);
  const setBpm = useDawStore((s) => s.setBpm);
  const toggleQuantumQuantize = useDawStore((s) => s.toggleQuantumQuantize);

  const oscCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const orbCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    let phase = 0;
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
      phase += playing ? 0.08 : 0.025;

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

      // 1. Mini Dual Color Oscilloscope (under BPM)
      const oscCanvas = oscCanvasRef.current;
      if (oscCanvas) {
        const ctx = oscCanvas.getContext('2d');
        if (ctx) {
          const w = oscCanvas.width;
          const h = oscCanvas.height;
          ctx.clearRect(0, 0, w, h);
          const mid = h / 2;
          for (let i = 0; i < 36; i++) {
            const x = (i / 36) * w;
            const liveVal = Math.abs(dawAudioEngine.masterWaveform[i * 3] || 0);
            const idleAmp = Math.abs(Math.sin(phase + i * 0.45)) * Math.sin((i / 35) * Math.PI);
            const amp = playing ? Math.min(1, liveVal * 2.5 + idleAmp * 0.35) : idleAmp * 0.65;
            const barH = Math.max(2, amp * (h * 0.85));
            ctx.fillStyle = i < 18 ? '#ff6b2b' : '#18d8f0';
            ctx.fillRect(x, mid - barH / 2, 2, barH);
          }
        }
      }

      // 2. Live Cyan Waveform (under Timecode)
      const waveCanvas = waveCanvasRef.current;
      if (waveCanvas) {
        const ctx = waveCanvas.getContext('2d');
        if (ctx) {
          const w = waveCanvas.width;
          const h = waveCanvas.height;
          ctx.clearRect(0, 0, w, h);
          ctx.beginPath();
          for (let x = 0; x <= w; x += 2) {
            const idx = Math.floor((x / w) * 64);
            const sample = playing ? dawAudioEngine.masterWaveform[idx] || 0 : 0;
            const synth = Math.sin(x * 0.14 + phase * 1.3) * Math.sin((x / w) * Math.PI) * 0.55;
            const y = h / 2 + (playing ? sample * 10 + synth * 5 : synth * 6);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = '#18d8f0';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      // 3. Animated 3D Glowing Neural Sphere Visualizer
      const orbCanvas = orbCanvasRef.current;
      if (orbCanvas) {
        const ctx = orbCanvas.getContext('2d');
        if (ctx) {
          const w = orbCanvas.width;
          const h = orbCanvas.height;
          const cx = w / 2;
          const cy = h / 2;
          ctx.clearRect(0, 0, w, h);

          const energy = playing ? Math.min(1, (dawAudioEngine.masterLevelL + dawAudioEngine.masterLevelR) * 0.8) : 0.25;
          const baseR = 20 + energy * 4;

          const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, baseR + 10);
          glow.addColorStop(0, 'rgba(24, 216, 240, 0.35)');
          glow.addColorStop(0.55, 'rgba(155, 81, 255, 0.22)');
          glow.addColorStop(1, 'rgba(11, 15, 23, 0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(cx, cy, baseR + 10, 0, Math.PI * 2);
          ctx.fill();

          const colors = ['#18d8f0', '#f038a8', '#ff6b2b', '#9b51ff'];
          for (let ring = 0; ring < 4; ring++) {
            ctx.beginPath();
            const tilt = ring * 0.72 + phase * (0.4 + ring * 0.12);
            for (let a = 0; a <= Math.PI * 2 + 0.1; a += 0.18) {
              const wobble = Math.sin(a * 3 + phase * 2 + ring) * (2.2 + energy * 4.2);
              const r = baseR + wobble;
              const x = cx + Math.cos(a) * r;
              const y = cy + Math.sin(a) * r * Math.cos(tilt) * 0.68;
              if (a === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = colors[ring];
            ctx.lineWidth = 1.15;
            ctx.globalAlpha = 0.82;
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const { timecode, barLabel } = formatDawTimecode(currentBar, bpm);

  const quickActions: Array<{
    id: QuickActionModalType | 'quantize';
    label: string;
    icon: React.ReactNode;
    active?: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'aiStem',
      label: 'AI Stem',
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
      id: 'neuralSynth',
      label: 'Neural Synth',
      icon: <AudioWaveform className="w-4 h-4 text-cyan-300" />,
      onClick: () => setActiveModal('neuralSynth'),
    },
    {
      id: 'morph',
      label: 'Morph',
      icon: <Waypoints className="w-4 h-4 text-pink-300" />,
      onClick: () => setActiveModal('morph'),
    },
    {
      id: 'timeWarp',
      label: 'Time Warp',
      icon: <Clock className="w-4 h-4 text-emerald-300" />,
      onClick: () => setActiveModal('timeWarp'),
    },
  ];

  return (
    <header className="w-full shrink-0 px-2 pt-1.5 pb-1 bg-[#0b0f17] border-b border-white/10">
      <div className="flex items-stretch gap-1.5 h-[72px]">
        {/* Left Brand Block */}
        <div className="daw-panel rounded-lg px-2 py-1.5 flex items-center gap-2 w-[324px] shrink-0">
          <div className="shrink-0 relative flex items-center justify-center w-9 h-11">
            <svg viewBox="0 0 40 48" className="w-9 h-11">
              <defs>
                <linearGradient id="flFruit" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#ff6b2b" />
                  <stop offset="45%" stopColor="#f5b027" />
                  <stop offset="78%" stopColor="#f038a8" />
                  <stop offset="100%" stopColor="#9b51ff" />
                </linearGradient>
                <linearGradient id="flLeaf" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#52ff5a" />
                  <stop offset="100%" stopColor="#18d8f0" />
                </linearGradient>
              </defs>
              <path d="M18 4 C22 2 28 5 29 9 C24 10 20 8 18 4 Z" fill="url(#flLeaf)" />
              <path
                d="M19 10 C11 11 7 19 8 29 C9 38 14 45 20 45 C27 45 33 36 33 25 C33 15 27 10 19 10 Z"
                fill="url(#flFruit)"
              />
              <ellipse cx="16" cy="21" rx="3.2" ry="7" fill="rgba(255,255,255,0.28)" transform="rotate(-14 16 21)" />
            </svg>
          </div>
          <div className="min-w-0 flex-1 flex flex-col justify-between h-full">
            <div className="flex items-baseline justify-between gap-1">
              <span className="text-[15px] font-bold tracking-wide text-slate-100 leading-none whitespace-nowrap">
                <button type="button" className="text-teal-300 cursor-pointer" onClick={vocal}>← Vocal Studio</button>
              </span>
              <span className="text-[8px] font-mono-tabular text-cyan-400/90 whitespace-nowrap">
                {lyriaConfigured || sunoConnected ? 'AI LINK LIVE' : 'LOCAL AUDIO'}
              </span>
            </div>
            <nav aria-label="Studio menu" className="flex items-center gap-[3px]">
              {MENU_ITEMS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => item.action(useDawStore.getState())}
                  className="text-[7px] font-semibold tracking-tight text-slate-400 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </nav>
            <button
              type="button"
              onClick={() => setActiveModal('projects')}
              aria-label={`Open Project Manager (${formatProjectFilename(activeProjectName)})`}
              title="Save, load, or manage browser-saved project arrangements (Ctrl+S)"
              className="text-left text-[9px] text-slate-300/90 hover:text-cyan-200 truncate leading-tight flex items-center gap-1 group cursor-pointer"
            >
              <FolderOpen className="w-2.5 h-2.5 text-cyan-400/80 group-hover:text-cyan-300 shrink-0" />
              <span className="truncate">
                Project:{' '}
                <span className="text-slate-100 group-hover:text-cyan-200 font-medium">
                  {formatProjectFilename(activeProjectName)}
                </span>
              </span>
              {savedProjectCount > 0 && (
                <span className="text-[7.5px] font-mono-tabular text-cyan-300/90 shrink-0">
                  [{savedProjectCount}]
                </span>
              )}
            </button>
            <div className="flex items-center justify-between gap-1"><span className="truncate text-[8px] text-slate-400">{DAW_BRAND.engineTag}</span><StudioAccountCenter /></div>
          </div>
        </div>

        {/* Center Transport & Telemetry Cluster */}
        <div className="daw-panel rounded-lg px-2 py-1.5 flex-1 flex items-center justify-between gap-1.5 min-w-0">
          {/* Play/Stop/Rec/Loop/Pat-Song */}
          <div className="flex flex-col gap-1 shrink-0">
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label={isPlaying ? 'Pause playback' : 'Play arrangement'}
                onClick={() => dawAudioEngine.togglePlay()}
                className={`daw-bevel-btn w-7 h-7 rounded flex items-center justify-center cursor-pointer ${
                  isPlaying
                    ? 'border-emerald-400/80 shadow-[0_0_12px_rgba(82,255,90,0.45)] text-emerald-300'
                    : 'text-slate-100'
                }`}
              >
                <Play className="w-3.5 h-3.5 fill-current" />
              </button>
              <button
                type="button"
                aria-label="Stop playback"
                onClick={() => dawAudioEngine.stop()}
                className="daw-bevel-btn w-7 h-7 rounded flex items-center justify-center text-slate-200 cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" />
              </button>
              <button
                type="button"
                aria-label="Open vocal recorder"
                onClick={vocal}
                className={`daw-bevel-btn w-7 h-7 rounded flex items-center justify-center cursor-pointer ${
                  isRecording
                    ? 'border-red-500 shadow-[0_0_12px_rgba(239,68,68,0.65)] text-red-400'
                    : 'text-red-400/80'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
              </button>
              <StudioRecordings />
              <PrivateSamplePacks />
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Toggle loop region"
                onClick={toggleLoop}
                className={`daw-bevel-btn px-1.5 h-5 rounded text-[8.5px] font-semibold flex items-center gap-1 cursor-pointer ${
                  loopEnabled ? 'text-amber-300 border-amber-400/60' : 'text-slate-400'
                }`}
              >
                <Repeat className="w-2.5 h-2.5" />
                LOOP
              </button>
              <button
                type="button"
                aria-label="Toggle Pattern or Song mode"
                onClick={() => setTransportMode(transportMode === 'song' ? 'pat' : 'song')}
                className={`daw-bevel-btn px-1.5 h-5 rounded text-[8.5px] font-bold tracking-wide cursor-pointer ${
                  transportMode === 'song' ? 'text-cyan-300 border-cyan-400/60' : 'text-orange-300 border-orange-400/60'
                }`}
              >
                {transportMode === 'song' ? 'SONG' : 'PAT'}
              </button>
            </div>
          </div>

          {/* BPM + Dual Color Oscilloscope */}
          <div className="daw-recessed rounded-md px-2 py-1 flex flex-col justify-between h-full w-[108px] shrink-0">
            <div className="flex items-baseline justify-between gap-0.5">
              <button
                type="button"
                aria-label="Decrease BPM"
                onClick={() => setBpm(useDawStore.getState().bpm - 1)}
                className="text-[10px] text-slate-400 hover:text-white px-0.5 cursor-pointer"
              >
                −
              </button>
              <span className="font-mono-tabular text-[13.5px] font-bold text-slate-100 leading-none">
                {bpm.toFixed(3)}
              </span>
              <button
                type="button"
                aria-label="Increase BPM"
                onClick={() => setBpm(useDawStore.getState().bpm + 1)}
                className="text-[10px] text-slate-400 hover:text-white px-0.5 cursor-pointer"
              >
                +
              </button>
            </div>
            <span className="text-[7px] tracking-wider text-slate-400 text-center uppercase whitespace-nowrap">
              DYNAMIC NEURAL SYNC
            </span>
            <canvas ref={oscCanvasRef} width={96} height={16} className="w-full h-[16px]" />
          </div>

          {/* Timecode + Cyan Waveform */}
          <div className="daw-recessed rounded-md px-2 py-1 flex flex-col justify-between h-full w-[106px] shrink-0">
            <div className="font-mono-tabular text-[13px] font-semibold text-slate-100 leading-none text-center">
              {timecode}
            </div>
            <div className="font-mono-tabular text-[8.5px] text-cyan-300/90 text-center leading-none">
              {barLabel}
            </div>
            <canvas ref={waveCanvasRef} width={96} height={16} className="w-full h-[16px]" />
          </div>

          {/* 3D Glowing Neural Sphere */}
          <div className="shrink-0 flex items-center justify-center w-[52px] h-[52px]">
            <canvas
              ref={orbCanvasRef}
              width={56}
              height={56}
              data-testid="neural-sphere-canvas"
              className="w-[52px] h-[52px]"
            />
          </div>

          {/* Telemetry & AI Co Pilot Card */}
          <button
            type="button"
            onClick={() => setActiveModal('copilot')}
            className="daw-recessed rounded-md px-2 py-1 h-full w-[114px] shrink-0 text-left flex flex-col justify-between hover:border-cyan-400/40 transition-colors cursor-pointer"
          >
            <div className="font-mono-tabular text-[10.5px] font-semibold text-slate-200 leading-none">
              QPU: <span className="text-cyan-300">{telemetry.qpuLoad.toFixed(1)}%</span>
            </div>
            <div className="text-[8px] font-mono-tabular text-slate-400 leading-none">
              NEURAL LOAD: {telemetry.neuralLoad}%
            </div>
            <div className="w-full h-1 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 via-violet-400 to-emerald-400 transition-all duration-300"
                style={{ width: `${Math.min(100, telemetry.neuralLoad * 2)}%` }}
              />
            </div>
            <div className="text-[8px] font-semibold text-emerald-400 tracking-tight flex items-center gap-0.5 leading-none whitespace-nowrap">
              <Sparkles className="w-2.5 h-2.5 shrink-0" />
              AI CO PILOT: ACTIVE
            </div>
          </button>

          {/* Workspace View Switcher (F5, F6, F7, F9) */}
          <div
            role="tablist"
            aria-label="DAW Workspaces"
            className="hidden xl:flex flex-col justify-center shrink-0 pl-1.5 border-l border-white/10"
          >
            <div className="grid grid-cols-2 gap-1">
              {WORKSPACE_TABS.map((tab) => {
                const active = activeView === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveView(tab.id)}
                    className={`px-1.5 py-1 rounded text-[9px] font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer transition-all ${
                      active
                        ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/60 shadow-[0_0_8px_rgba(24,216,240,0.25)]'
                        : 'bg-[#111725] text-slate-400 border border-white/10 hover:text-slate-100'
                    }`}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Quick Action Bar (6 Icon Buttons) */}
        <div className="daw-panel rounded-lg px-1.5 py-1 flex items-center gap-1 shrink-0">
          {quickActions.map((qa) => (
            <button
              key={qa.label}
              type="button"
              onClick={qa.onClick}
              className={`w-[46px] h-full rounded-md flex flex-col items-center justify-center gap-1 px-0.5 transition-all cursor-pointer border ${
                qa.active
                  ? 'bg-amber-500/15 border-amber-400/60 shadow-[0_0_10px_rgba(245,176,39,0.25)]'
                  : 'bg-[#121928]/80 border-white/5 hover:border-cyan-400/40 hover:bg-[#192338]'
              }`}
            >
              {qa.icon}
              <span className="text-[7.5px] font-medium text-slate-300 leading-tight text-center whitespace-nowrap">
                {qa.label}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Compact Workspace Bar for viewports < xl */}
      <div className="flex xl:hidden items-center gap-1.5 mt-1">
        {WORKSPACE_TABS.map((tab) => {
          const active = activeView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveView(tab.id)}
              className={`px-2.5 py-1 rounded text-[10px] font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/60'
                  : 'bg-[#111725] text-slate-400 border border-white/10 hover:text-slate-100'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              <span className="text-[9px] opacity-60">{tab.shortcut}</span>
            </button>
          );
        })}
      </div>
    </header>
  );
};
