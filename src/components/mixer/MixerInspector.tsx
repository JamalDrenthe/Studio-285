import React, { useEffect, useRef, useState } from 'react';
import { Power, RotateCcw } from 'lucide-react';
import { dawAudioEngine } from '../../audio/DawAudioEngine';
import { useDawStore } from '../../store/useDawStore';

export const MixerInspector: React.FC = () => {
  const selectedId = useDawStore((s) => s.selectedMixerChannelId);
  const channel = useDawStore((s) => s.mixerChannels.find((c) => c.id === s.selectedMixerChannelId));
  const setChannelSpatial = useDawStore((s) => s.setChannelSpatial);
  const updateChannelEqBand = useDawStore((s) => s.updateChannelEqBand);
  const updateChannelCompressor = useDawStore((s) => s.updateChannelCompressor);
  const toggleChannelFxSlot = useDawStore((s) => s.toggleChannelFxSlot);
  const setChannelReverbWet = useDawStore((s) => s.setChannelReverbWet);
  const setChannelDelayWet = useDawStore((s) => s.setChannelDelayWet);

  const [expandedSlot, setExpandedSlot] = useState<number>(1);
  const [draggingEqBand, setDraggingEqBand] = useState<string | null>(null);
  const [grDb, setGrDb] = useState(0);

  const sphereCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dualSpecCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingSphereRef = useRef(false);

  // Sync live mixer DSP when channel updates
  useEffect(() => {
    dawAudioEngine.syncMixerState();
  }, [channel]);

  // Animate 3D Spatial Panner Sphere + Bottom Dual Curve Spectral Comparison + Live GR Meter
  useEffect(() => {
    let rafId = 0;
    let angle = 0;

    const render = () => {
      angle += 0.012;
      const state = useDawStore.getState();
      const ch = state.mixerChannels.find((c) => c.id === state.selectedMixerChannelId);
      const spatial = ch?.spatial ?? { x: 0, y: 0.2, z: -0.3 };

      setGrDb(Number((dawAudioEngine.channelGainReduction[state.selectedMixerChannelId] || 0).toFixed(1)));

      // 1. 3D Spherical Spatial Panner
      const spCanvas = sphereCanvasRef.current;
      if (spCanvas) {
        const ctx = spCanvas.getContext('2d');
        if (ctx) {
          const w = spCanvas.width;
          const h = spCanvas.height;
          const cx = w / 2;
          const cy = h / 2;
          const r = 54;
          ctx.clearRect(0, 0, w, h);

          // Soft halo
          const bg = ctx.createRadialGradient(cx, cy, 6, cx, cy, r + 14);
          bg.addColorStop(0, 'rgba(155, 81, 255, 0.22)');
          bg.addColorStop(0.65, 'rgba(24, 216, 240, 0.14)');
          bg.addColorStop(1, 'rgba(11, 15, 23, 0)');
          ctx.fillStyle = bg;
          ctx.beginPath();
          ctx.arc(cx, cy, r + 14, 0, Math.PI * 2);
          ctx.fill();

          // Latitude rings
          ctx.strokeStyle = 'rgba(24, 216, 240, 0.35)';
          ctx.lineWidth = 1;
          for (const lat of [-0.55, 0, 0.55]) {
            const yr = cy + lat * r;
            const rx = Math.sqrt(Math.max(0.05, 1 - lat * lat)) * r;
            ctx.beginPath();
            ctx.ellipse(cx, yr, rx, rx * 0.32, 0, 0, Math.PI * 2);
            ctx.stroke();
          }

          // Longitude rings
          for (let i = 0; i < 4; i++) {
            const rot = angle + (i * Math.PI) / 4;
            ctx.beginPath();
            ctx.ellipse(cx, cy, Math.abs(Math.cos(rot)) * r, r, 0, 0, Math.PI * 2);
            ctx.strokeStyle = i % 2 === 0 ? 'rgba(155, 81, 255, 0.38)' : 'rgba(24, 216, 240, 0.25)';
            ctx.stroke();
          }

          // Outer boundary circle
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(24, 216, 240, 0.6)';
          ctx.lineWidth = 1.4;
          ctx.stroke();

          // Orbiting luminous source node from real spatial XYZ
          const nx = cx + spatial.x * (r * 0.78);
          const ny = cy - spatial.y * (r * 0.78);

          // Vector line from center to node
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(nx, ny);
          ctx.strokeStyle = '#f038a8';
          ctx.lineWidth = 1.3;
          ctx.stroke();

          // Center listener anchor
          ctx.beginPath();
          ctx.arc(cx, cy, 4, 0, Math.PI * 2);
          ctx.fillStyle = '#e2e8f0';
          ctx.fill();

          // Draggable 3D sound source orb
          const orbGlow = ctx.createRadialGradient(nx, ny, 1, nx, ny, 13);
          orbGlow.addColorStop(0, '#ffffff');
          orbGlow.addColorStop(0.4, '#18d8f0');
          orbGlow.addColorStop(1, 'rgba(24, 216, 240, 0)');
          ctx.fillStyle = orbGlow;
          ctx.beginPath();
          ctx.arc(nx, ny, 13, 0, Math.PI * 2);
          ctx.fill();

          ctx.beginPath();
          ctx.arc(nx, ny, 5, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
        }
      }

      // 2. Bottom Dual Curve Spectral Analyzer
      const specCanvas = dualSpecCanvasRef.current;
      if (specCanvas) {
        const ctx = specCanvas.getContext('2d');
        if (ctx) {
          const w = specCanvas.width;
          const h = specCanvas.height;
          ctx.clearRect(0, 0, w, h);

          // Subtle grid
          ctx.strokeStyle = 'rgba(255,255,255,0.06)';
          ctx.lineWidth = 1;
          for (let gx = 1; gx < 6; gx++) {
            ctx.beginPath();
            ctx.moveTo((gx / 6) * w, 0);
            ctx.lineTo((gx / 6) * w, h);
            ctx.stroke();
          }

          // Real spectrum bars
          const bins = 36;
          for (let i = 0; i < bins; i++) {
            const live = (dawAudioEngine.masterSpectrum[i] || 0) / 255;
            const idle = Math.max(0.08, Math.sin(angle * 2 + i * 0.25) * 0.25 + 0.25);
            const v = state.isPlaying ? Math.max(live, idle * 0.4) : idle * 0.7;
            const bh = v * (h - 8);
            ctx.fillStyle = 'rgba(24, 216, 240, 0.22)';
            ctx.fillRect((i / bins) * w, h - bh, w / bins - 1.5, bh);
          }

          // Curve 1 (Orange Warm)
          ctx.beginPath();
          for (let x = 0; x <= w; x += 4) {
            const t = x / w;
            const y = h * (0.65 - Math.sin(t * Math.PI * 1.6 + angle * 0.4) * 0.22 - Math.cos(t * Math.PI * 3) * 0.12);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = '#ff6b2b';
          ctx.lineWidth = 1.6;
          ctx.stroke();

          // Curve 2 (Cyan / Violet)
          ctx.beginPath();
          for (let x = 0; x <= w; x += 4) {
            const t = x / w;
            const y = h * (0.52 - Math.cos(t * Math.PI * 2.1 - angle * 0.5) * 0.2 - Math.sin(t * Math.PI * 4) * 0.08);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = '#9b51ff';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  if (!channel) return null;

  const handleSpherePointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    const len = Math.hypot(nx, ny);
    const cx = len > 0.92 ? (nx / len) * 0.92 : nx;
    const cy = len > 0.92 ? (ny / len) * 0.92 : ny;
    const cz = -Math.sqrt(Math.max(0.05, 1 - cx * cx - cy * cy));
    setChannelSpatial(selectedId, {
      x: Number(cx.toFixed(2)),
      y: Number(cy.toFixed(2)),
      z: Number(cz.toFixed(2)),
    });
  };

  const handleEqPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingEqBand) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width));
    const relY = Math.max(0.05, Math.min(0.95, (e.clientY - rect.top) / rect.height));
    const freq = Math.round(40 * Math.pow(16000 / 40, relX));
    const gain = Number(((0.5 - relY) * 24).toFixed(1));
    updateChannelEqBand(selectedId, draggingEqBand, { freq, gain });
  };

  const eqX = (freq: number) => (Math.log(Math.max(40, freq) / 40) / Math.log(16000 / 40)) * 224;
  const eqY = (gain: number) => 38 - (gain / 15) * 30;

  return (
    <aside className="w-[246px] shrink-0 bg-[#101624] border-l border-white/10 flex flex-col min-h-0 p-2 gap-2 overflow-y-auto">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
        <div className="min-w-0">
          <div className="text-[11px] font-bold tracking-wider text-slate-100">INSPECTOR</div>
          <div className="text-[9.5px] font-mono-tabular text-violet-300 truncate">
            Selected: Insert {channel.id} • {channel.name}
          </div>
        </div>
        <button
          type="button"
          aria-label="Reset 3D spatial position"
          onClick={() => setChannelSpatial(selectedId, { x: 0, y: 0.2, z: -0.35 })}
          className="p-1 rounded bg-[#182134] hover:bg-[#222f4a] text-slate-300 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
        </button>
      </div>

      {/* Interactive 3D Spherical Spatial Panner */}
      <div className="daw-recessed rounded-md p-1.5 flex flex-col items-center">
        <canvas
          ref={sphereCanvasRef}
          width={220}
          height={128}
          data-testid="spatial-panner-sphere"
          onPointerDown={(e) => {
            draggingSphereRef.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            handleSpherePointer(e);
          }}
          onPointerMove={(e) => {
            if (draggingSphereRef.current) handleSpherePointer(e);
          }}
          onPointerUp={() => {
            draggingSphereRef.current = false;
          }}
          className="w-full h-[126px] cursor-crosshair"
        />
        <div className="w-full flex items-center justify-between text-[8.5px] font-mono-tabular text-slate-400 px-1">
          <span>X: {channel.spatial.x.toFixed(2)}</span>
          <span>Y: {channel.spatial.y.toFixed(2)}</span>
          <span>Z: {channel.spatial.z.toFixed(2)}</span>
        </div>
      </div>

      {/* 10 FX Insert Slots */}
      <div className="flex flex-col gap-1">
        {channel.fxSlots.map((slot) => {
          const isExpanded = expandedSlot === slot.slotIndex;
          return (
            <div
              key={slot.id}
              className="rounded border border-white/10 bg-[#131b2c] overflow-hidden"
            >
              <div className="flex items-center justify-between px-2 py-1 text-[10px]">
                <button
                  type="button"
                  onClick={() => setExpandedSlot(isExpanded ? 0 : slot.slotIndex)}
                  className="flex items-center gap-1.5 text-left flex-1 min-w-0 cursor-pointer"
                >
                  <span className="font-mono-tabular text-[9px] text-slate-500 w-3">{slot.slotIndex}</span>
                  <span
                    className={`truncate font-medium ${
                      slot.isEmpty ? 'text-slate-500 italic' : slot.enabled ? 'text-slate-100' : 'text-slate-400'
                    }`}
                  >
                    {slot.name}
                  </span>
                </button>
                {!slot.isEmpty && (
                  <button
                    type="button"
                    aria-label={`Toggle ${slot.name}`}
                    onClick={() => toggleChannelFxSlot(selectedId, slot.slotIndex)}
                    className={`w-4 h-4 rounded-full flex items-center justify-center cursor-pointer ${
                      slot.enabled
                        ? 'text-cyan-300 bg-cyan-500/20 shadow-[0_0_6px_rgba(24,216,240,0.45)]'
                        : 'text-slate-500 bg-slate-800'
                    }`}
                  >
                    <Power className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>

              {/* Inline Editor 1: Fruity Neural EQ 50 */}
              {slot.slotIndex === 1 && isExpanded && (
                <div className="px-1.5 pb-1.5 bg-[#0b101b] border-t border-white/5">
                  <svg
                    width={228}
                    height={76}
                    viewBox="0 0 228 76"
                    onPointerMove={handleEqPointer}
                    onPointerUp={() => setDraggingEqBand(null)}
                    onPointerLeave={() => setDraggingEqBand(null)}
                    className="w-full h-[76px] select-none"
                  >
                    <line x1={0} y1={38} x2={228} y2={38} stroke="rgba(255,255,255,0.12)" strokeDasharray="2 2" />
                    {(() => {
                      const b0 = channel.eqBands[0];
                      const b1 = channel.eqBands[1];
                      const b2 = channel.eqBands[2];
                      const p0 = { x: eqX(b0.freq), y: eqY(b0.gain) };
                      const p1 = { x: eqX(b1.freq), y: eqY(b1.gain) };
                      const p2 = { x: eqX(b2.freq), y: eqY(b2.gain) };
                      const path = `M 0 ${p0.y} C ${p0.x * 0.6} ${p0.y}, ${p0.x} ${p0.y}, ${p0.x} ${p0.y} S ${p1.x - 24} ${p1.y}, ${p1.x} ${p1.y} S ${p2.x - 24} ${p2.y}, ${p2.x} ${p2.y} L 228 ${p2.y}`;
                      return (
                        <>
                          <path d={`${path} L 228 76 L 0 76 Z`} fill="rgba(24,216,240,0.12)" />
                          <path d={path} fill="none" stroke="#18d8f0" strokeWidth={1.8} />
                          {channel.eqBands.map((band) => (
                            <circle
                              key={band.id}
                              cx={eqX(band.freq)}
                              cy={eqY(band.gain)}
                              r={4.5}
                              fill={band.color}
                              stroke="#ffffff"
                              strokeWidth={1.2}
                              className="cursor-move"
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setDraggingEqBand(band.id);
                              }}
                            />
                          ))}
                        </>
                      );
                    })()}
                  </svg>
                </div>
              )}

              {/* Inline Editor 2: Quantum Compressor */}
              {slot.slotIndex === 2 && isExpanded && (
                <div className="p-2 bg-[#0b101b] border-t border-white/5 flex flex-col gap-1.5 text-[9px] font-mono-tabular">
                  <div className="flex items-center justify-between text-slate-300">
                    <span>Gain Reduction</span>
                    <span className="text-amber-300">-{grDb.toFixed(1)} dB</span>
                  </div>
                  <div className="h-2 bg-slate-900 rounded overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-cyan-400 via-amber-400 to-orange-500 transition-all duration-75"
                      style={{ width: `${Math.min(100, grDb * 8 + 10)}%` }}
                    />
                  </div>
                  <label className="flex items-center justify-between gap-2 text-slate-400">
                    <span>Thresh {channel.compressor.threshold}dB</span>
                    <input
                      type="range"
                      min={-40}
                      max={0}
                      value={channel.compressor.threshold}
                      onChange={(e) =>
                        updateChannelCompressor(selectedId, { threshold: Number(e.target.value) })
                      }
                      className="w-24 accent-cyan-400"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 text-slate-400">
                    <span>Ratio {channel.compressor.ratio.toFixed(1)}:1</span>
                    <input
                      type="range"
                      min={1}
                      max={16}
                      step={0.5}
                      value={channel.compressor.ratio}
                      onChange={(e) =>
                        updateChannelCompressor(selectedId, { ratio: Number(e.target.value) })
                      }
                      className="w-24 accent-violet-400"
                    />
                  </label>
                </div>
              )}

              {/* Inline Editor 5: Dimensional Reverb 50 */}
              {slot.slotIndex === 5 && isExpanded && (
                <div className="p-2 bg-[#0b101b] border-t border-white/5 text-[9px] font-mono-tabular">
                  <label className="flex items-center justify-between text-slate-300">
                    <span>Wet Mix {Math.round(channel.reverbWet * 100)}%</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(channel.reverbWet * 100)}
                      onChange={(e) => setChannelReverbWet(selectedId, Number(e.target.value) / 100)}
                      className="w-24 accent-cyan-400"
                    />
                  </label>
                </div>
              )}

              {/* Inline Editor 7: Fruity Delay 50 */}
              {slot.slotIndex === 7 && isExpanded && (
                <div className="p-2 bg-[#0b101b] border-t border-white/5 text-[9px] font-mono-tabular">
                  <label className="flex items-center justify-between text-slate-300">
                    <span>Delay Send {Math.round(channel.delayWet * 100)}%</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(channel.delayWet * 100)}
                      onChange={(e) => setChannelDelayWet(selectedId, Number(e.target.value) / 100)}
                      className="w-24 accent-violet-400"
                    />
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom Dual Curve Spectral Analyzer */}
      <div className="daw-recessed rounded-md p-1.5 mt-auto">
        <canvas ref={dualSpecCanvasRef} width={232} height={82} className="w-full h-[82px]" />
      </div>
    </aside>
  );
};
