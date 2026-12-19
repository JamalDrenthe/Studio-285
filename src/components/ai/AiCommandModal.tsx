import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AudioWaveform,
  CheckCircle2,
  Clock,
  Cpu,
  Globe,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Terminal,
  X,
} from 'lucide-react';
import { dawAudioEngine } from '../../audio/DawAudioEngine';
import { useDawStore } from '../../store/useDawStore';
import type { AiAsset } from '../../types/daw';
import { Visual3DHost } from '../visual3d/Visual3DHost';
import type { Spatial3DProps } from '../visual3d/types';

export const AiCommandModal: React.FC = () => {
  const activeModal = useDawStore((s) => s.activeModal);
  const bpm = useDawStore((s) => s.bpm);
  const timeWarpRatio = useDawStore((s) => s.timeWarpRatio);
  const sunoStatus = useDawStore((s) => s.sunoStatus);
  const aiJob = useDawStore((s) => s.aiJob);
  const aiAssets = useDawStore((s) => s.aiAssets);
  const selectedMixerChannelId = useDawStore((s) => s.selectedMixerChannelId);
  const selectedChannel = useDawStore((s) =>
    s.mixerChannels.find((c) => c.id === s.selectedMixerChannelId)
  );

  const setActiveModal = useDawStore((s) => s.setActiveModal);
  const setTimeWarpRatio = useDawStore((s) => s.setTimeWarpRatio);
  const setSunoStatus = useDawStore((s) => s.setSunoStatus);
  const setAiJob = useDawStore((s) => s.setAiJob);
  const addAiAsset = useDawStore((s) => s.addAiAsset);
  const commitAssetToPlaylist = useDawStore((s) => s.commitAssetToPlaylist);
  const setChannelSpatial = useDawStore((s) => s.setChannelSpatial);

  const [tab, setTab] = useState<'suno' | 'diagnostics'>('suno');
  const musicalKey = 'C Minor';
  const targetTrackId = 18;
  const sampleTools = sunoStatus.tools.filter(t=>/^sounds[-_]create$/.test(t.name));
  const [selectedSunoTool, setSelectedSunoTool] = useState('');
  const [sunoArgsJson, setSunoArgsJson] = useState('{}');
  const [reconnecting, setReconnecting] = useState(false);
  const [spatialLevel, setSpatialLevel] = useState(0);
  const draggingSpatialRef = useRef<number | null>(null);

  useEffect(() => {
    if (activeModal === 'mcpInspector') setTab('diagnostics');
    else if (activeModal === 'aiStem') setTab('suno');
  }, [activeModal]);

  useEffect(() => {
    if (sampleTools.length > 0 && !sampleTools.some(tool=>tool.name===selectedSunoTool)) {
      setSelectedSunoTool(sampleTools[0].name);
    }
  }, [sunoStatus.tools, selectedSunoTool]);

  useEffect(() => {
    if (activeModal !== 'spatial3d') return;
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      if (document.hidden) {
        raf = 0;
        return;
      }
      if (now - last >= 50) {
        last = now;
        dawAudioEngine.sampleMeters();
        const cid = useDawStore.getState().selectedMixerChannelId;
        const lvl =
          cid === 0
            ? Math.max(dawAudioEngine.masterLevelL, dawAudioEngine.masterLevelR)
            : dawAudioEngine.channelLevels[cid] || 0;
        setSpatialLevel(lvl);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
  }, [activeModal]);

  const modalSpatialProps = useMemo<Spatial3DProps>(
    () => ({
      kind: 'spatial',
      x: selectedChannel?.spatial.x ?? 0,
      y: selectedChannel?.spatial.y ?? 0.2,
      z: selectedChannel?.spatial.z ?? -0.35,
      level: spatialLevel,
      enabled: selectedChannel?.fxSlots[3]?.enabled ?? true,
    }),
    [selectedChannel?.spatial.x, selectedChannel?.spatial.y, selectedChannel?.spatial.z, selectedChannel?.fxSlots, spatialLevel],
  );

  if (!activeModal || ['copilot','neuralSynth','morph'].includes(activeModal)) return null;

  const handleReconnectSuno = async () => {
    setReconnecting(true);
    try {
      const resp = await fetch('/api/suno/reconnect', { method: 'POST' });
      const data = await resp.json();
      setSunoStatus(data);
    } catch (err) {
      setSunoStatus({
        connected: false,
        lastError: err instanceof Error ? err.message : 'Reconnect failed',
      });
    } finally {
      setReconnecting(false);
    }
  };

  const handleInvokeSunoTool = async () => {
    if (!sampleTools.some(tool=>tool.name===selectedSunoTool)) return;
    let parsedArgs: Record<string, unknown> = {};
    try {
      parsedArgs = JSON.parse(sunoArgsJson || '{}');
    } catch {
      setAiJob({
        status: 'error',
        engine: 'suno',
        error: 'Invalid JSON arguments payload.',
        message: 'Fix JSON syntax before invoking tool.',
      });
      return;
    }

    setAiJob({
      status: 'running',
      engine: 'suno',
      progress: 35,
      message: `Calling verified Suno MCP tool "${selectedSunoTool}"...`,
      error: undefined,
    });

    try {
      const resp = await fetch('/api/suno/invoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolName: selectedSunoTool,
          args: parsedArgs,
          bpm,
          musicalKey,
        }),
      });
      const data = await resp.json();
      if (data.suno) setSunoStatus(data.suno);
      if (!resp.ok) {
        setAiJob({
          status: 'error',
          progress: 0,
          message: 'Suno MCP tool call returned an error.',
          error: data.error || 'Suno MCP invocation failed',
        });
        return;
      }
      if (data.asset) {
        addAiAsset(data.asset);
        void dawAudioEngine.loadAudioAsset(data.asset.id, data.asset.audioUrl);
      }
      setAiJob({
        status: 'completed',
        progress: 100,
        message: `Suno MCP tool "${selectedSunoTool}" completed in ${data.latencyMs}ms.`,
        asset: data.asset,
        error: undefined,
      });
    } catch (err) {
      setAiJob({
        status: 'error',
        progress: 0,
        message: 'Failed to reach Suno MCP bridge.',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="FL STUDIO 50 AI Command and DSP Panel"
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
        activeModal === 'spatial3d' ? 'bg-black/75' : 'bg-black/65 backdrop-blur-xs'
      }`}
      onClick={() => setActiveModal(null)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[740px] max-h-[86vh] daw-panel rounded-xl overflow-hidden flex flex-col border border-cyan-400/35"
      >
        {/* Modal Header */}
        <div className="px-4 py-2.5 bg-[#151d2e] border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {activeModal === 'timeWarp' ? (
              <Clock className="w-4 h-4 text-emerald-400" />
            ) : activeModal === 'spatial3d' ? (
              <Globe className="w-4 h-4 text-violet-400" />
            ) : (
              null
            )}
            <h2 className="text-xs font-bold tracking-wider uppercase text-slate-100">
              {activeModal === 'timeWarp'
                ? 'Time Warp Engine • Tempo & Groove Ratio'
                : activeModal === 'spatial3d'
                  ? `Spatial 3D Soundfield • Insert ${selectedMixerChannelId}`
                  : activeModal === 'mcpInspector'
                    ? 'Suno Samples en Verbindingen'
                    : 'Suno Samples'}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={() => setActiveModal(null)}
            className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Specialized compact modal for Time Warp */}
        {activeModal === 'timeWarp' && (
          <div className="p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300">Warp Ratio Multiplier</span>
              <span className="font-mono-tabular text-emerald-300 font-bold">
                {timeWarpRatio.toFixed(2)}x ({bpm.toFixed(1)} BPM)
              </span>
            </div>
            <input
              type="range"
              min={50}
              max={150}
              value={Math.round(timeWarpRatio * 100)}
              onChange={(e) => setTimeWarpRatio(Number(e.target.value) / 100)}
              aria-label="Time warp speed ratio"
              className="w-full accent-emerald-400 cursor-pointer"
            />
            <div className="flex items-center gap-2">
              {[0.75, 0.9, 1.0, 1.1, 1.25].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setTimeWarpRatio(r)}
                  className={`daw-bevel-btn flex-1 py-1.5 rounded text-xs font-mono-tabular cursor-pointer ${
                    Math.abs(timeWarpRatio - r) < 0.02 ? 'text-emerald-300 border-emerald-400/60' : 'text-slate-300'
                  }`}
                >
                  {r.toFixed(2)}x
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Specialized interactive modal for Spatial 3D Soundfield */}
        {activeModal === 'spatial3d' && selectedChannel && (
          <div className="p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>
                Active Insert:{' '}
                <span className="font-bold text-violet-300">
                  Insert {selectedChannel.id} • {selectedChannel.name}
                </span>
              </span>
              <span className="font-mono-tabular text-[11px] text-cyan-300">
                X {selectedChannel.spatial.x.toFixed(2)} · Y {selectedChannel.spatial.y.toFixed(2)} · Z{' '}
                {selectedChannel.spatial.z.toFixed(2)}
              </span>
            </div>

            <div
              role="slider"
              tabIndex={0}
              aria-label={`Interactieve 3D Spatial Soundfield ${selectedChannel.name}`}
              aria-valuetext={`X ${selectedChannel.spatial.x.toFixed(2)}, Y ${selectedChannel.spatial.y.toFixed(2)}, Z ${selectedChannel.spatial.z.toFixed(2)}`}
              onPointerDown={(e) => {
                if (e.button !== 0 || !e.isPrimary || (e.target instanceof Element && e.target.closest('button'))) return;
                draggingSpatialRef.current = e.pointerId;
                e.currentTarget.setPointerCapture(e.pointerId);
                const rect = e.currentTarget.getBoundingClientRect();
                const nx = Math.max(-0.92, Math.min(0.92, ((e.clientX - rect.left) / rect.width) * 2 - 1));
                const ny = Math.max(-0.92, Math.min(0.92, -(((e.clientY - rect.top) / rect.height) * 2 - 1)));
                setChannelSpatial(selectedChannel.id, {
                  x: Number(nx.toFixed(2)),
                  y: Number(ny.toFixed(2)),
                  z: selectedChannel.spatial.z,
                });
                dawAudioEngine.syncMixerState();
              }}
              onPointerMove={(e) => {
                if (draggingSpatialRef.current !== e.pointerId) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const nx = Math.max(-0.92, Math.min(0.92, ((e.clientX - rect.left) / rect.width) * 2 - 1));
                const ny = Math.max(-0.92, Math.min(0.92, -(((e.clientY - rect.top) / rect.height) * 2 - 1)));
                setChannelSpatial(selectedChannel.id, {
                  x: Number(nx.toFixed(2)),
                  y: Number(ny.toFixed(2)),
                  z: selectedChannel.spatial.z,
                });
                dawAudioEngine.syncMixerState();
              }}
              onPointerUp={(e) => {
                if (draggingSpatialRef.current === e.pointerId) draggingSpatialRef.current = null;
              }}
              onLostPointerCapture={(e) => {
                if (draggingSpatialRef.current === e.pointerId) draggingSpatialRef.current = null;
              }}
              className="w-full cursor-crosshair select-none rounded-lg"
            >
              <Visual3DHost
                sceneProps={modalSpatialProps}
                ariaLabel={`3D Spatial Soundfield ${selectedChannel.name}`}
                height={240}
                signalBadge={{
                  text:
                    spatialLevel > 0.0005
                      ? `LIVE HRTF · X ${selectedChannel.spatial.x.toFixed(2)} Y ${selectedChannel.spatial.y.toFixed(2)} Z ${selectedChannel.spatial.z.toFixed(2)}`
                      : 'Sleep voor X/Y plaatsing · gebruik diepteschuif voor Z',
                  tone: spatialLevel > 0.0005 ? 'live' : 'idle',
                }}
                fallback2D={
                  <svg viewBox="0 0 320 180" className="w-full h-full block" role="img" aria-label="2D Spatial Soundfield">
                    <circle cx="160" cy="90" r="68" fill="none" stroke="rgba(56,189,248,0.45)" strokeWidth="1.4" />
                    <ellipse cx="160" cy="90" rx="68" ry="24" fill="none" stroke="rgba(167,139,250,0.4)" />
                    <line
                      x1="160"
                      y1="90"
                      x2={160 + selectedChannel.spatial.x * 54}
                      y2={90 - selectedChannel.spatial.y * 54}
                      stroke="#f472b6"
                      strokeWidth="1.6"
                    />
                    <circle cx="160" cy="90" r="4.5" fill="#5eead4" />
                    <circle
                      cx={160 + selectedChannel.spatial.x * 54}
                      cy={90 - selectedChannel.spatial.y * 54}
                      r="7"
                      fill="#f8fafc"
                    />
                  </svg>
                }
              />
            </div>

            <label className="flex items-center gap-3 text-xs text-slate-300">
              <span className="shrink-0 w-24 font-mono-tabular text-[11px] text-slate-400">
                Depth Z ({selectedChannel.spatial.z.toFixed(2)})
              </span>
              <input
                type="range"
                min={-100}
                max={100}
                value={Math.round(selectedChannel.spatial.z * 100)}
                onChange={(e) => {
                  setChannelSpatial(selectedChannel.id, {
                    x: selectedChannel.spatial.x,
                    y: selectedChannel.spatial.y,
                    z: Number((Number(e.target.value) / 100).toFixed(2)),
                  });
                  dawAudioEngine.syncMixerState();
                }}
                aria-label="Spatial depth Z"
                className="flex-1 accent-cyan-400 cursor-pointer"
              />
            </label>

            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Center Front', coords: { x: 0, y: 0.1, z: -0.4 } },
                { label: 'Wide Left Orbit', coords: { x: -0.82, y: 0.35, z: -0.35 } },
                { label: 'Wide Right Orbit', coords: { x: 0.82, y: 0.35, z: -0.35 } },
                { label: 'Overhead Halo', coords: { x: 0, y: 0.88, z: -0.25 } },
                { label: 'Rear Immersive', coords: { x: 0.25, y: 0.15, z: 0.78 } },
                { label: 'Sub Floor Anchor', coords: { x: 0, y: -0.75, z: -0.2 } },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setChannelSpatial(selectedChannel.id, preset.coords);
                    dawAudioEngine.syncMixerState();
                  }}
                  className="daw-bevel-btn px-3 py-2 rounded text-xs text-slate-200 hover:border-violet-400/60 cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Main Dual AI + MCP Diagnostics Interface */}
        {activeModal !== 'timeWarp' && activeModal !== 'spatial3d' && (
          <>
            {/* Engine Tabs */}
            <div className="px-4 pt-2.5 bg-[#101624] border-b border-white/10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTab('suno')}
                  className={`px-3 py-1.5 rounded-t text-xs font-semibold flex items-center gap-1.5 border-b-2 cursor-pointer ${
                    tab === 'suno'
                      ? 'border-violet-400 text-violet-200 bg-violet-500/10'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Cpu className="w-3.5 h-3.5" />
                  Suno MCP
                </button>
                <button
                  type="button"
                  onClick={() => setTab('diagnostics')}
                  className={`px-3 py-1.5 rounded-t text-xs font-semibold flex items-center gap-1.5 border-b-2 cursor-pointer ${
                    tab === 'diagnostics'
                      ? 'border-emerald-400 text-emerald-200 bg-emerald-500/10'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Terminal className="w-3.5 h-3.5" />
                  MCP Inspector & Cache ({aiAssets.length})
                </button>
              </div>

              <div className="flex items-center gap-3 text-[10px] font-mono-tabular pb-1.5">
                <span className={sunoStatus.connected ? 'text-emerald-400' : 'text-amber-400'}>
                  Suno MCP: {sunoStatus.connected ? `${sunoStatus.tools.length} Tools` : 'Disconnected'}
                </span>
              </div>
            </div>

            {/* Body */}
            <div className="p-4 overflow-y-auto flex flex-col gap-3">
              {/* Suno Sounds sample tools only */}
              {tab === 'suno' && (
                <>
                  <div className="flex items-center justify-between daw-recessed rounded-md p-2.5 text-xs">
                    <div className="flex items-center gap-2">
                      <Radio className={`w-4 h-4 ${sunoStatus.connected ? 'text-emerald-400' : 'text-amber-400'}`} />
                      <div>
                        <div className="font-semibold text-slate-100">
                          Endpoint: <span className="font-mono-tabular text-violet-300">{sunoStatus.endpoint}</span>
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {sunoStatus.connected
                            ? `Connected • ${sunoStatus.tools.length} verified MCP tools discovered`
                            : sunoStatus.lastError || 'Not connected to Suno MCP'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={reconnecting}
                      onClick={() => void handleReconnectSuno()}
                      className="daw-bevel-btn px-3 py-1.5 rounded text-xs text-slate-100 flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${reconnecting ? 'animate-spin' : ''}`} />
                      Discover Tools
                    </button>
                  </div>

                  {sampleTools.length === 0 ? (
                    <div className="rounded-md bg-[#0b101b] border border-white/10 p-4 text-xs text-slate-300 flex flex-col gap-2">
                      <div className="font-semibold text-amber-300">No Verified Suno MCP Tools Discovered Yet</div>
                      <p className="text-slate-400 leading-relaxed">
                        This bridge strictly queries <code className="text-violet-300">listTools()</code> against{' '}
                        <code className="text-violet-300">{sunoStatus.endpoint}</code> and never fabricates tool names or
                        schemas. Configure <code className="text-cyan-300">SUNO_MCP_API_KEY</code> in server environment
                        secrets and click Discover Tools to inspect live schemas and generate samples or loops.
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2.5">
                      <label className="flex flex-col gap-1 text-xs">
                        <span className="text-[10px] text-slate-400">Verified MCP Tool (from listTools)</span>
                        <select
                          value={selectedSunoTool}
                          onChange={(e) => setSelectedSunoTool(e.target.value)}
                          className="bg-[#0b101b] border border-white/15 rounded px-2 py-1.5 text-slate-100"
                        >
                          {sampleTools.map((t) => (
                            <option key={t.name} value={t.name}>
                              {t.name} {t.description ? `• ${t.description.slice(0, 60)}` : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-1 text-xs">
                        <span className="text-[10px] text-slate-400">Tool Arguments (JSON Schema Input)</span>
                        <textarea
                          rows={4}
                          value={sunoArgsJson}
                          onChange={(e) => setSunoArgsJson(e.target.value)}
                          className="bg-[#0b101b] border border-white/15 rounded px-2.5 py-2 font-mono-tabular text-xs text-cyan-200"
                        />
                      </label>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => void handleInvokeSunoTool()}
                          className="px-4 py-2 rounded-md bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white cursor-pointer"
                        >
                          Invoke Verified Suno Tool
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* TAB 3: MCP INSPECTOR & AUDIO ASSET CACHE */}
              {tab === 'diagnostics' && (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-semibold text-slate-200">Cached Audio Assets ({aiAssets.length})</div>
                    <button
                      type="button"
                      disabled={reconnecting}
                      onClick={() => void handleReconnectSuno()}
                      className="daw-bevel-btn px-2.5 py-1 rounded text-[10px] text-cyan-200 flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${reconnecting ? 'animate-spin' : ''}`} />
                      Refresh MCP Handshake
                    </button>
                  </div>

                  {aiAssets.length === 0 ? (
                    <div className="daw-recessed rounded p-3 text-[11px] text-slate-400">
                      No generated stems cached yet. Generated Suno samples appear here for instant
                      preview and Playlist drop.
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5 max-h-[140px] overflow-y-auto">
                      {aiAssets.map((asset) => (
                        <div
                          key={asset.id}
                          className="daw-recessed rounded px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-100 truncate">{asset.name}</div>
                            <div className="text-[9.5px] font-mono-tabular text-slate-400">
                              {asset.engine.toUpperCase()} • {asset.bpm} BPM • {asset.musicalKey}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => dawAudioEngine.previewAsset(asset.id, asset.audioUrl, 18)}
                              className="daw-bevel-btn px-2 py-1 rounded text-[10px] text-cyan-200 flex items-center gap-1 cursor-pointer"
                            >
                              <Play className="w-3 h-3" />
                              Audition
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                commitAssetToPlaylist(asset, targetTrackId);
                                setActiveModal(null);
                              }}
                              className="daw-bevel-btn px-2 py-1 rounded text-[10px] text-emerald-300 flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              Commit
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="text-xs font-semibold text-slate-200 pt-1">Live Suno MCP Request & Response Logs</div>
                  <div className="daw-recessed rounded p-2 max-h-[180px] overflow-y-auto font-mono-tabular text-[10px] flex flex-col gap-1">
                    {sunoStatus.logs.length === 0 ? (
                      <div className="text-slate-500">No MCP traffic recorded yet.</div>
                    ) : (
                      sunoStatus.logs.map((log) => (
                        <div key={log.id} className="border-b border-white/5 pb-1">
                          <span className="text-slate-500">{log.timestamp.slice(11, 19)} </span>
                          <span
                            className={
                              log.direction === 'error'
                                ? 'text-red-400 font-bold'
                                : log.direction === 'response'
                                  ? 'text-emerald-400 font-bold'
                                  : 'text-cyan-400 font-bold'
                            }
                          >
                            [{log.direction.toUpperCase()}]
                          </span>{' '}
                          <span className="text-slate-200">{log.summary}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* Job Status / Error / Result Banner */}
              {aiJob.error && (
                <div className="rounded-md bg-red-500/10 border border-red-400/40 px-3 py-2 text-xs text-red-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                  <span>{aiJob.error}</span>
                </div>
              )}

              {aiJob.status === 'completed' && aiJob.asset && (
                <div className="rounded-md bg-emerald-500/10 border border-emerald-400/40 px-3 py-2 text-xs text-emerald-200 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                    <span className="truncate">{aiJob.asset.name} ready for Playlist & AI BUSS</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => dawAudioEngine.previewAsset(aiJob.asset!.id, aiJob.asset!.audioUrl, 18)}
                      className="daw-bevel-btn px-2 py-1 rounded text-[10px] text-cyan-200 flex items-center gap-1 cursor-pointer"
                    >
                      <AudioWaveform className="w-3 h-3" />
                      Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        commitAssetToPlaylist(aiJob.asset!, targetTrackId);
                        setActiveModal(null);
                      }}
                      className="px-2.5 py-1 rounded bg-emerald-500 text-[#0b0f17] font-bold text-[10px] cursor-pointer"
                    >
                      Commit to Track {targetTrackId}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
