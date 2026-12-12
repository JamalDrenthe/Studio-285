import React, { useEffect, useState } from 'react';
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
  Sparkles,
  Terminal,
  Waypoints,
  X,
} from 'lucide-react';
import { dawAudioEngine } from '../../audio/DawAudioEngine';
import { useDawStore } from '../../store/useDawStore';
import type { AiAsset } from '../../types/daw';

export const AiCommandModal: React.FC = () => {
  const activeModal = useDawStore((s) => s.activeModal);
  const bpm = useDawStore((s) => s.bpm);
  const timeWarpRatio = useDawStore((s) => s.timeWarpRatio);
  const sunoStatus = useDawStore((s) => s.sunoStatus);
  const lyriaStatus = useDawStore((s) => s.lyriaStatus);
  const aiJob = useDawStore((s) => s.aiJob);
  const aiAssets = useDawStore((s) => s.aiAssets);
  const selectedMixerChannelId = useDawStore((s) => s.selectedMixerChannelId);
  const selectedChannel = useDawStore((s) =>
    s.mixerChannels.find((c) => c.id === s.selectedMixerChannelId)
  );

  const setActiveModal = useDawStore((s) => s.setActiveModal);
  const setTimeWarpRatio = useDawStore((s) => s.setTimeWarpRatio);
  const setSunoStatus = useDawStore((s) => s.setSunoStatus);
  const setLyriaStatus = useDawStore((s) => s.setLyriaStatus);
  const setAiJob = useDawStore((s) => s.setAiJob);
  const addAiAsset = useDawStore((s) => s.addAiAsset);
  const commitAssetToPlaylist = useDawStore((s) => s.commitAssetToPlaylist);
  const setChannelSpatial = useDawStore((s) => s.setChannelSpatial);

  const [tab, setTab] = useState<'lyria' | 'suno' | 'diagnostics'>('lyria');
  const [prompt, setPrompt] = useState(
    'Futuristic melodic neuro bass and shimmering cyber synth arpeggio stem'
  );
  const [stemLabel, setStemLabel] = useState('Lyria_Neural_Stem');
  const [lyriaModel, setLyriaModel] = useState<'lyria-3-clip-preview' | 'lyria-3-pro-preview'>(
    'lyria-3-clip-preview'
  );
  const [musicalKey, setMusicalKey] = useState('C Minor');
  const [targetTrackId, setTargetTrackId] = useState(18);
  const [selectedSunoTool, setSelectedSunoTool] = useState('');
  const [sunoArgsJson, setSunoArgsJson] = useState('{}');
  const [reconnecting, setReconnecting] = useState(false);

  useEffect(() => {
    if (activeModal === 'mcpInspector') setTab('diagnostics');
    else if (activeModal === 'aiStem') setTab('suno');
    else if (activeModal === 'neuralSynth' || activeModal === 'morph' || activeModal === 'copilot') {
      setTab('lyria');
    }
  }, [activeModal]);

  useEffect(() => {
    if (sunoStatus.tools.length > 0 && !selectedSunoTool) {
      setSelectedSunoTool(sunoStatus.tools[0].name);
    }
  }, [sunoStatus.tools, selectedSunoTool]);

  if (!activeModal) return null;

  const handleGenerateLyria = async () => {
    setAiJob({
      status: 'running',
      engine: 'lyria',
      prompt,
      progress: 10,
      message: 'Contacting server Lyria 3 bridge...',
      error: undefined,
    });
    try {
      const resp = await fetch('/api/lyria/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          model: lyriaModel,
          bpm,
          musicalKey,
          stemLabel,
          weights: activeModal === 'morph' ? lyriaStatus.activeWeights : undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAiJob({
          status: 'error',
          progress: 0,
          message: 'Lyria request returned an error.',
          error: data.error || 'Lyria generation failed',
        });
        return;
      }
      const asset = data.asset as AiAsset;
      addAiAsset(asset);
      void dawAudioEngine.loadAudioAsset(asset.id, asset.audioUrl);
      setAiJob({
        status: 'completed',
        progress: 100,
        message: `Generated ${asset.name} in ${data.latencyMs}ms`,
        asset,
        error: undefined,
      });
    } catch (err) {
      setAiJob({
        status: 'error',
        progress: 0,
        message: 'Network error calling Lyria endpoint.',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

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
    if (!selectedSunoTool) return;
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

  const updateMorphWeight = (idx: number, weight: number) => {
    const next = lyriaStatus.activeWeights.map((w, i) => (i === idx ? { ...w, weight } : w));
    setLyriaStatus({ activeWeights: next });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="FL STUDIO 50 AI Command and DSP Panel"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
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
              <Sparkles className="w-4 h-4 text-cyan-400" />
            )}
            <h2 className="text-xs font-bold tracking-wider uppercase text-slate-100">
              {activeModal === 'timeWarp'
                ? 'Time Warp Engine • Tempo & Groove Ratio'
                : activeModal === 'spatial3d'
                  ? `Spatial 3D Soundfield • Insert ${selectedMixerChannelId}`
                  : activeModal === 'mcpInspector'
                    ? 'Suno MCP & Lyria Diagnostics Inspector'
                    : 'Dual AI Studio Co Pilot • Google Lyria 3 & Suno MCP'}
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

        {/* Specialized compact modal for Spatial 3D Quick Presets */}
        {activeModal === 'spatial3d' && selectedChannel && (
          <div className="p-5 flex flex-col gap-4">
            <div className="text-xs text-slate-300">
              Active Insert:{' '}
              <span className="font-bold text-violet-300">
                Insert {selectedChannel.id} • {selectedChannel.name}
              </span>
            </div>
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
            <div className="text-[11px] font-mono-tabular text-slate-400">
              HRTF PannerNode XYZ: ({selectedChannel.spatial.x.toFixed(2)}, {selectedChannel.spatial.y.toFixed(2)},{' '}
              {selectedChannel.spatial.z.toFixed(2)})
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
                  onClick={() => setTab('lyria')}
                  className={`px-3 py-1.5 rounded-t text-xs font-semibold flex items-center gap-1.5 border-b-2 cursor-pointer ${
                    tab === 'lyria'
                      ? 'border-cyan-400 text-cyan-200 bg-cyan-500/10'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Waypoints className="w-3.5 h-3.5" />
                  Google Lyria 3
                </button>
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
                <span className={lyriaStatus.configured ? 'text-emerald-400' : 'text-amber-400'}>
                  Lyria: {lyriaStatus.configured ? 'Configured' : 'Key Missing'}
                </span>
                <span className={sunoStatus.connected ? 'text-emerald-400' : 'text-amber-400'}>
                  Suno MCP: {sunoStatus.connected ? `${sunoStatus.tools.length} Tools` : 'Disconnected'}
                </span>
              </div>
            </div>

            {/* Body */}
            <div className="p-4 overflow-y-auto flex flex-col gap-3">
              {/* TAB 1: GOOGLE LYRIA */}
              {tab === 'lyria' && (
                <>
                  {!lyriaStatus.configured && (
                    <div className="rounded-md bg-amber-500/10 border border-amber-400/35 px-3 py-2 text-xs text-amber-200 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                      <div>
                        Google Lyria API key is not configured yet in server Secrets. Local Web Audio synthesis,
                        sequencing, and 20 channel 3D mixing continue running at full fidelity.
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <label className="flex flex-col gap-1">
                      <span className="text-[10px] text-slate-400">Lyria Model</span>
                      <select
                        value={lyriaModel}
                        onChange={(e) =>
                          setLyriaModel(e.target.value as 'lyria-3-clip-preview' | 'lyria-3-pro-preview')
                        }
                        className="bg-[#0b101b] border border-white/15 rounded px-2 py-1.5 text-slate-100"
                      >
                        <option value="lyria-3-clip-preview">lyria-3-clip-preview (30s Stem)</option>
                        <option value="lyria-3-pro-preview">lyria-3-pro-preview (Full Track)</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[10px] text-slate-400">Stem Label</span>
                      <input
                        type="text"
                        value={stemLabel}
                        onChange={(e) => setStemLabel(e.target.value)}
                        className="bg-[#0b101b] border border-white/15 rounded px-2 py-1.5 text-slate-100"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[10px] text-slate-400">Key & Target Track</span>
                      <div className="flex gap-1">
                        <input
                          type="text"
                          value={musicalKey}
                          onChange={(e) => setMusicalKey(e.target.value)}
                          className="w-1/2 bg-[#0b101b] border border-white/15 rounded px-2 py-1.5 text-slate-100"
                        />
                        <select
                          value={targetTrackId}
                          onChange={(e) => setTargetTrackId(Number(e.target.value))}
                          className="w-1/2 bg-[#0b101b] border border-white/15 rounded px-1.5 py-1.5 text-slate-100"
                        >
                          <option value={18}>Track 18 (AI BUSS)</option>
                          <option value={5}>Track 5 (Chord)</option>
                          <option value={6}>Track 6 (Holo Arp)</option>
                          <option value={11}>Track 11 (Risers)</option>
                        </select>
                      </div>
                    </label>
                  </div>

                  <label className="flex flex-col gap-1 text-xs">
                    <span className="text-[10px] text-slate-400">Instrumental Prompt (Synced to {bpm} BPM)</span>
                    <textarea
                      rows={2}
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      className="bg-[#0b101b] border border-white/15 rounded px-2.5 py-2 text-slate-100 resize-none"
                    />
                  </label>

                  {/* Weighted Prompt Morph Sliders */}
                  <div className="daw-recessed rounded-md p-2.5 flex flex-col gap-2">
                    <div className="text-[10px] font-semibold text-cyan-300 uppercase tracking-wider">
                      Weighted Prompt Morph Steering (Routed to Mixer Insert 18 • AI BUSS)
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      {lyriaStatus.activeWeights.map((w, idx) => (
                        <label key={idx} className="flex flex-col gap-1 text-[10px]">
                          <div className="flex justify-between text-slate-300">
                            <span className="truncate">{w.prompt}</span>
                            <span className="font-mono-tabular text-cyan-300">{Math.round(w.weight * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={Math.round(w.weight * 100)}
                            onChange={(e) => updateMorphWeight(idx, Number(e.target.value) / 100)}
                            className="w-full accent-cyan-400 cursor-pointer"
                          />
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] text-slate-400">{aiJob.message}</span>
                    <button
                      type="button"
                      disabled={aiJob.status === 'running'}
                      onClick={() => void handleGenerateLyria()}
                      className="px-4 py-2 rounded-md bg-gradient-to-r from-cyan-500 to-violet-600 text-xs font-bold text-white hover:brightness-110 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {aiJob.status === 'running' ? 'Generating...' : 'Generate via Lyria 3'}
                    </button>
                  </div>
                </>
              )}

              {/* TAB 2: SUNO MCP */}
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

                  {sunoStatus.tools.length === 0 ? (
                    <div className="rounded-md bg-[#0b101b] border border-white/10 p-4 text-xs text-slate-300 flex flex-col gap-2">
                      <div className="font-semibold text-amber-300">No Verified Suno MCP Tools Discovered Yet</div>
                      <p className="text-slate-400 leading-relaxed">
                        This bridge strictly queries <code className="text-violet-300">listTools()</code> against{' '}
                        <code className="text-violet-300">{sunoStatus.endpoint}</code> and never fabricates tool names or
                        schemas. Configure <code className="text-cyan-300">SUNO_MCP_API_KEY</code> in server environment
                        secrets and click Discover Tools to inspect live schemas and invoke vocal or stem workflows.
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
                          {sunoStatus.tools.map((t) => (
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
                      No generated stems cached yet. Generated Google Lyria or Suno audio stems appear here for instant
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
