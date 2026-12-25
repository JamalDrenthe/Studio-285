import {Dock} from "../../booth/Dock";
import { ProductionRack } from '../../suite/ProductionRack';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Power, RotateCcw } from 'lucide-react';
import {useMixerStore as useDawStore,useMixerBindings} from './MixerBindings';
import { Visual3DHost } from '../visual3d/Visual3DHost';
import { DelayViewSelector, delayViews, useDelayVisualStyle } from '../visual3d/DelayViewSelector';
import type {
  Delay3DProps,
  DelayTap3D,
  Limiter3DProps,
  Reverb3DProps,
  Spatial3DProps,
} from '../visual3d/types';

const SIGNAL_FLOOR = 0.0005;
const dbFromLin = (x: number) => (x > 1e-6 ? 20 * Math.log10(x) : -Infinity);

export const MixerInspector: React.FC = () => {
  const {store: mixerStore,engine:dawAudioEngine,vocal}=useMixerBindings();
  const selectedId = useDawStore((s) => s.selectedMixerChannelId);
  const routed = useDawStore((s) => s.playlistTracks);
  const rows = useDawStore((s) => s.stepRows);
  const activeModal = useDawStore((s) => s.activeModal);
  const bpm = useDawStore((s) => s.bpm);
  const channel = useDawStore((s) => s.mixerChannels.find((c) => c.id === s.selectedMixerChannelId));
  const setChannelSpatial = useDawStore((s) => s.setChannelSpatial);
  const updateChannelEqBand = useDawStore((s) => s.updateChannelEqBand);
  const updateChannelCompressor = useDawStore((s) => s.updateChannelCompressor);
  const toggleChannelFxSlot = useDawStore((s) => s.toggleChannelFxSlot);
  const setChannelReverbWet = useDawStore((s) => s.setChannelReverbWet);
  const setChannelDelayWet = useDawStore((s) => s.setChannelDelayWet);

  const [expandedSlot, setExpandedSlot] = useState<number>(1);
  const [draggingEqBand, setDraggingEqBand] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState({
    level: 0,
    grDb: 0,
    reverbWetPeak: 0,
    reverbWetRms: 0,
    delayWetPeak: 0,
    hasSpectrum: false,
  });
  const grHistoryRef = useRef<number[]>([]);
  const dualSpecCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const specBufRef = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(64));
  const draggingSphereRef = useRef<number | null>(null);

  // Sync live mixer DSP when channel updates
  useEffect(() => {
    if(!vocal)dawAudioEngine.syncMixerState();
  }, [channel]);

  // Reset per-channel GR history when switching selected mixer channel (strict track isolation)
  useEffect(() => {
    grHistoryRef.current = [];
  }, [selectedId]);

  // Visibility-aware real telemetry sampler + real per-channel spectrum canvas (zero fake idle curves)
  useEffect(() => {
    let rafId = 0;
    let lastTick = 0;

    const render = (now: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      if (now - lastTick >= 50) {
        lastTick = now;
        dawAudioEngine.sampleMeters();
        const state = mixerStore.getState();
        const cid = state.selectedMixerChannelId;
        const level =
          cid === 0
            ? Math.max(dawAudioEngine.masterLevelL, dawAudioEngine.masterLevelR)
            : dawAudioEngine.channelLevels[cid] || 0;
        const grDb =
          cid === 0
            ? dawAudioEngine.masterGainReduction
            : dawAudioEngine.channelGainReduction[cid] || 0;

        if (level > SIGNAL_FLOOR || grDb > 0.05) {
          grHistoryRef.current = [...grHistoryRef.current.slice(-35), grDb];
        } else if (grHistoryRef.current.length) {
          grHistoryRef.current = [];
        }

        const specBuf = specBufRef.current;
        const sampled = dawAudioEngine.sampleChannelSpectrum(cid, specBuf);
        let maxBin = 0;
        if (sampled) {
          for (let i = 0; i < specBuf.length; i++) {
            if (specBuf[i] > maxBin) maxBin = specBuf[i];
          }
        }
        const hasSpectrum = sampled && maxBin > 2;

        setTelemetry({
          level,
          grDb: Number(grDb.toFixed(1)),
          reverbWetPeak: dawAudioEngine.reverbWetPeak,
          reverbWetRms: dawAudioEngine.reverbWetRms,
          delayWetPeak: dawAudioEngine.delayWetPeak,
          hasSpectrum,
        });

        // Bottom real per-channel spectral analyzer (honest silence state, no synthetic sine curves)
        const specCanvas = dualSpecCanvasRef.current;
        if (specCanvas) {
          const ctx = specCanvas.getContext('2d');
          if (ctx) {
            const w = specCanvas.width;
            const h = specCanvas.height;
            ctx.clearRect(0, 0, w, h);

            ctx.strokeStyle = 'rgba(255,255,255,0.06)';
            ctx.lineWidth = 1;
            for (let gx = 1; gx < 6; gx++) {
              ctx.beginPath();
              ctx.moveTo((gx / 6) * w, 0);
              ctx.lineTo((gx / 6) * w, h);
              ctx.stroke();
            }

            if (hasSpectrum) {
              const bins = 36;
              ctx.beginPath();
              for (let i = 0; i < bins; i++) {
                const v = (specBuf[i] || 0) / 255;
                const bh = v * (h - 10);
                const x = (i / bins) * w;
                ctx.fillStyle = 'rgba(94, 234, 212, 0.28)';
                ctx.fillRect(x, h - bh, w / bins - 1.5, bh);
                const py = h - bh;
                if (i === 0) ctx.moveTo(x + 2, py);
                else ctx.lineTo(x + 2, py);
              }
              ctx.strokeStyle = '#38bdf8';
              ctx.lineWidth = 1.5;
              ctx.stroke();
            } else {
              ctx.fillStyle = '#64748b';
              ctx.font = '10px ui-monospace, monospace';
              ctx.textAlign = 'center';
              ctx.fillText('Geen signaal · kanaalspectrum', w / 2, h / 2 + 3);
            }
          }
        }
      }
      rafId = requestAnimationFrame(render);
    };

    const onVis = () => {
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        rafId = requestAnimationFrame(render);
      }
    };

    document.addEventListener('visibilitychange', onVis);
    if (!document.hidden) rafId = requestAnimationFrame(render);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  // Enforce max 1 active WebGL context inside MixerInspector at all times (yield when Spatial 3D modal owns 3D)
  const modalOwns3D = activeModal === 'spatial3d';
  const fx3DSlot = expandedSlot === 2 || expandedSlot === 5 || expandedSlot === 7 ? expandedSlot : 0;

  const spatialEnabled = channel?.fxSlots[3]?.enabled ?? true;
  const compEnabled = channel?.fxSlots[1]?.enabled ?? true;
  const reverbEnabled = channel?.fxSlots[4]?.enabled ?? true;
  const delayEnabled = channel?.fxSlots[6]?.enabled ?? true;

  const spatialSceneProps = useMemo<Spatial3DProps>(
    () => ({
      kind: 'spatial',
      x: channel?.spatial.x ?? 0,
      y: channel?.spatial.y ?? 0.2,
      z: channel?.spatial.z ?? -0.3,
      level: telemetry.level,
      enabled: spatialEnabled,
    }),
    [channel?.spatial.x, channel?.spatial.y, channel?.spatial.z, telemetry.level, spatialEnabled],
  );

  const limiterSceneProps = useMemo<Limiter3DProps>(() => {
    const isMaster = selectedId === 0;
    const outDb = dbFromLin(telemetry.level); // Existing taps are post-fader / post-master compressor.
    return {
      kind: 'limiter',
      bypassed: !compEnabled && !isMaster,
      hasSignal: telemetry.level > SIGNAL_FLOOR || telemetry.grDb > 0.05,
      thresholdDb: isMaster ? -2.0 : (channel?.compressor.threshold ?? -18),
      ceilingDb: -Infinity, // A compressor threshold does not guarantee a hard ceiling.
      peakInDb: -Infinity, // No matching pre-compressor tap is available.
      peakOutDb: outDb,
      grDb: telemetry.grDb,
      truePeak: false,
      grHistory: grHistoryRef.current,
    };
  }, [selectedId, telemetry.level, telemetry.grDb, compEnabled, channel?.compressor.threshold]);

  const reverbSceneProps = useMemo<Reverb3DProps>(() => {
    const mixPct = Math.round((channel?.reverbWet ?? 0) * 100);
    const active = reverbEnabled && mixPct > 0 && telemetry.reverbWetPeak > SIGNAL_FLOOR;
    return {
      kind: 'reverb',
      bypassed: !reverbEnabled || mixPct === 0,
      hasSignal: active,
      decay: 2.4,
      preMs: 18,
      size: 62,
      width: 100,
      damping: 42,
      early: 52,
      tail: 76,
      mix: mixPct,
      wetRmsL: active ? telemetry.reverbWetRms : 0,
      wetRmsR: active ? telemetry.reverbWetRms : 0,
      wetPeakL: active ? telemetry.reverbWetPeak : 0,
      wetPeakR: active ? telemetry.reverbWetPeak : 0,
      dryPeak: telemetry.level,
      correlation: 0.35,
    };
  }, [channel?.reverbWet, reverbEnabled, telemetry.reverbWetPeak, telemetry.reverbWetRms, telemetry.level]);

  const delayMsVal = useMemo(() => Math.min(2000, (60 / bpm) * 0.75 * 1000), [bpm]);
  const delayTaps = useMemo<DelayTap3D[]>(() => {
    const mixScale = Math.max(0.15, channel?.delayWet ?? 0.2);
    const list: DelayTap3D[] = [];
    for (let i = 1; i <= 6; i++) {
      const amp = Math.pow(0.36, i - 1) * mixScale;
      if (amp < 0.03) break;
      list.push({ ms: delayMsVal * i, amp, side: 'C' });
    }
    return list;
  }, [delayMsVal, channel?.delayWet]);

  const [delayStyle,setDelayStyle] = useDelayVisualStyle('production');
  const delaySceneProps = useMemo<Delay3DProps>(() => {
    const mixPct = Math.round((channel?.delayWet ?? 0) * 100);
    const active = delayEnabled && mixPct > 0 && telemetry.delayWetPeak > SIGNAL_FLOOR;
    return {
      kind: 'delay',
      style: delayStyle,
      bypassed: !delayEnabled || mixPct === 0,
      hasSignal: active,
      mode: 0,
      leftMs: delayMsVal,
      rightMs: delayMsVal,
      feedback: 36,
      cross: 0,
      spread: 0,
      mod: 0,
      mix: mixPct,
      dryPeak: telemetry.level,
      wetPeakL: active ? telemetry.delayWetPeak : 0,
      wetPeakR: active ? telemetry.delayWetPeak : 0,
      taps: delayTaps,
    };
  }, [delayStyle, channel?.delayWet, delayEnabled, telemetry.delayWetPeak, telemetry.level, delayMsVal, delayTaps]);

  if(selectedId===0)return <aside className="jd-mixer-inspector w-[246px] shrink-0 bg-[#101624] border-l border-white/10 flex flex-col min-h-0 p-2 gap-2 overflow-y-auto" aria-label="Master mixer inspector">
    <h2 className="text-sm font-bold text-slate-100">Master effects</h2>
    <p className="text-xs text-slate-300">Summed audio from mixer inserts → Master effects → output.</p>
    <button type="button" className="rounded border border-white/20 p-2 text-xs" onClick={()=>window.dispatchEvent(new CustomEvent('jd-booth',{detail:{insertId:0}}))}>Studio Booth · Master</button>
    <ProductionRack key={0} channelId={0}/>
  </aside>;
  if (!channel) return null;

  const handleSpherePointer = (e: React.PointerEvent<HTMLDivElement>) => {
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

  const handleSphereKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const step = 0.08;
    let { x, y } = channel.spatial;
    if (e.key === 'ArrowLeft') x = Math.max(-0.92, x - step);
    else if (e.key === 'ArrowRight') x = Math.min(0.92, x + step);
    else if (e.key === 'ArrowUp') y = Math.min(0.92, y + step);
    else if (e.key === 'ArrowDown') y = Math.max(-0.92, y - step);
    else return;
    e.preventDefault();
    const len = Math.hypot(x, y);
    if (len > 0.92) {
      x = (x / len) * 0.92;
      y = (y / len) * 0.92;
    }
    const z = -Math.sqrt(Math.max(0.05, 1 - x * x - y * y));
    setChannelSpatial(selectedId, {
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      z: Number(z.toFixed(2)),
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

  const sp2dCx = 110;
  const sp2dCy = 64;
  const sp2dR = 50;
  const sp2dNx = sp2dCx + channel.spatial.x * (sp2dR * 0.78);
  const sp2dNy = sp2dCy - channel.spatial.y * (sp2dR * 0.78);

  return (
    <aside className="jd-mixer-inspector w-[246px] shrink-0 bg-[#101624] border-l border-white/10 flex flex-col min-h-0 p-2 gap-2 overflow-y-auto">
      <Dock name="Inspector"/>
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

      <p className="text-[10px] break-words text-slate-300">Routed to Insert {selectedId}: {[...new Set([
        ...routed.filter(t=>!t.isAutomation&&t.mixerInsert===selectedId).map(t=>t.name),
        ...rows.filter(r=>r.mixerInsert===selectedId).map(r=>r.name),
      ])].join(', ') || 'No assigned sources'} → Master</p>
      <button type="button" className="rounded border border-white/20 p-2 text-xs" onClick={()=>window.dispatchEvent(new CustomEvent('jd-booth',{detail:{insertId:0}}))}>Studio Booth · Insert {selectedId}</button>
      <ProductionRack key={channel.id} channelId={channel.id} />
      {/* Interactive 3D Spherical Spatial Panner (WebGL when no FX slot holds the single Inspector context) */}
      <div className="daw-recessed rounded-md p-1.5 flex flex-col items-center gap-1">
        <div
          data-testid="spatial-panner-sphere"
          role="slider"
          tabIndex={0}
          aria-label={`3D Spatial Panner ${channel.name}`}
          aria-valuetext={`X ${channel.spatial.x.toFixed(2)}, Y ${channel.spatial.y.toFixed(2)}, Z ${channel.spatial.z.toFixed(2)}`}
          onKeyDown={handleSphereKeyDown}
          onPointerDown={(e) => {
            if (e.button !== 0 || !e.isPrimary || (e.target instanceof Element && e.target.closest('button'))) return;
            draggingSphereRef.current = e.pointerId;
            e.currentTarget.setPointerCapture(e.pointerId);
            handleSpherePointer(e);
          }}
          onPointerMove={(e) => {
            if (draggingSphereRef.current === e.pointerId) handleSpherePointer(e);
          }}
          onLostPointerCapture={(e) => {
            if (draggingSphereRef.current === e.pointerId) draggingSphereRef.current = null;
          }}
          className="w-full cursor-crosshair select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded"
        >
          <Visual3DHost
            sceneProps={spatialSceneProps}
            ariaLabel={`3D Spatial Panner ${channel.name}`}
            height={126}
            allow3D={!modalOwns3D && fx3DSlot === 0}
            showToggle={!modalOwns3D && fx3DSlot === 0}
            fallback2D={
              <svg viewBox="0 0 220 128" className="w-full h-full block" role="img" aria-label="2D Spatial Panner">
                <circle cx={sp2dCx} cy={sp2dCy} r={sp2dR} fill="none" stroke="rgba(24,216,240,0.55)" strokeWidth="1.3" />
                <ellipse cx={sp2dCx} cy={sp2dCy} rx={sp2dR} ry={sp2dR * 0.34} fill="none" stroke="rgba(155,81,255,0.4)" />
                <ellipse cx={sp2dCx} cy={sp2dCy} rx={sp2dR * 0.38} ry={sp2dR} fill="none" stroke="rgba(24,216,240,0.3)" />
                <line x1={sp2dCx} y1={sp2dCy} x2={sp2dNx} y2={sp2dNy} stroke="#f038a8" strokeWidth="1.3" />
                <circle cx={sp2dCx} cy={sp2dCy} r="3.5" fill="#e2e8f0" />
                <circle cx={sp2dNx} cy={sp2dNy} r="6" fill="#38bdf8" opacity="0.45" />
                <circle cx={sp2dNx} cy={sp2dNy} r="4" fill="#ffffff" />
              </svg>
            }
          />
        </div>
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
          const wired=[1,2,4,5,7].includes(slot.slotIndex);
          return (
            <div
              key={slot.id}
              className="rounded border border-white/10 bg-[#131b2c] overflow-hidden"
            >
              <div className="flex items-center justify-between px-2 py-1 text-[10px]">
                <button
                  type="button"
                  onClick={() => slot.isEmpty?window.dispatchEvent(new CustomEvent('jd-booth',{detail:{}})):setExpandedSlot(isExpanded ? 0 : slot.slotIndex)}
                  className="flex items-center gap-1.5 text-left flex-1 min-w-0 cursor-pointer"
                >
                  <span className="font-mono-tabular text-[9px] text-slate-500 w-3">{slot.slotIndex}</span>
                  <span
                    className={`truncate font-medium ${
                      slot.isEmpty||!wired ? 'text-slate-500 italic' : slot.enabled ? 'text-slate-100' : 'text-slate-400'
                    }`}
                  >
                    {slot.name}{!wired&&!slot.isEmpty?' · Design only':''}
                  </span>
                </button>
                {!slot.isEmpty && wired && (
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

              {!wired&&!slot.isEmpty&&isExpanded&&<p className="px-2 py-1 text-[10px] text-slate-300">This legacy slot is an illustration, not a connected audio processor. Add an implemented JD Suite device to this insert instead.</p>}
              {/* Inline Editor 1: Fruity Neural EQ 50 (kept 2D for clear interactive node dragging) */}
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

              {/* Inline Editor 2: Quantum Compressor / Master Limiter 3D Gain Reduction */}
              {slot.slotIndex === 2 && isExpanded && (
                <div className="p-2 bg-[#0b101b] border-t border-white/5 flex flex-col gap-1.5 text-[9px] font-mono-tabular">
                  <Visual3DHost
                    sceneProps={limiterSceneProps}
                    ariaLabel={`3D Gain Reduction meter ${channel.name}`}
                    height={112}
                    allow3D={!modalOwns3D && fx3DSlot === 2}
                    signalBadge={{
                      text:
                        telemetry.level > SIGNAL_FLOOR || telemetry.grDb > 0.05
                          ? `GR −${telemetry.grDb.toFixed(1)} dB`
                          : 'Geen signaal',
                      tone: telemetry.grDb > 0.1 ? 'live' : 'idle',
                    }}
                    fallback2D={
                      <div className="p-2 h-full flex flex-col justify-center gap-1.5">
                        <div className="flex items-center justify-between text-slate-300">
                          <span>Gain Reduction</span>
                          <span className="text-amber-300">−{telemetry.grDb.toFixed(1)} dB</span>
                        </div>
                        <div className="h-2.5 bg-slate-900 rounded overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-cyan-400 via-amber-400 to-orange-500"
                            style={{ width: `${Math.min(100, (telemetry.grDb / 24) * 100)}%` }}
                          />
                        </div>
                      </div>
                    }
                  />
                  <div className="flex items-center justify-between text-slate-300">
                    <span>{selectedId === 0 ? 'Master Limiter GR' : 'Gain Reduction'}</span>
                    <span className="text-amber-300">−{telemetry.grDb.toFixed(1)} dB</span>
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

              {/* Inline Editor 5: Dimensional Reverb 50 — Shared 3D Reverb Chamber */}
              {slot.slotIndex === 5 && isExpanded && (
                <div className="p-2 bg-[#0b101b] border-t border-white/5 flex flex-col gap-1.5 text-[9px] font-mono-tabular">
                  <Visual3DHost
                    sceneProps={reverbSceneProps}
                    ariaLabel={`3D Reverb gedeelde return, send ${channel.name}`}
                    height={112}
                    allow3D={!modalOwns3D && fx3DSlot === 5}
                    signalBadge={{
                      text:
                        !reverbEnabled || channel.reverbWet === 0
                          ? 'BYPASS / 0%'
                          : telemetry.reverbWetPeak > SIGNAL_FLOOR
                            ? `Gedeelde return ${dbFromLin(telemetry.reverbWetPeak).toFixed(1)} dBFS`
                            : 'Gedeelde return stil',
                      tone:
                        !reverbEnabled || channel.reverbWet === 0
                          ? 'warn'
                          : telemetry.reverbWetPeak > SIGNAL_FLOOR
                            ? 'live'
                            : 'idle',
                    }}
                    fallback2D={
                      <svg viewBox="0 0 220 96" className="w-full h-full block" role="img" aria-label="2D Reverb staart">
                        <line x1="12" y1="48" x2="208" y2="48" stroke="rgba(148,163,184,0.2)" />
                        <polygon
                          points={`16,48 48,${48 - channel.reverbWet * 34} 204,48 48,${48 + channel.reverbWet * 34}`}
                          fill="rgba(94,234,212,0.22)"
                          stroke="#5eead4"
                          strokeWidth="1.2"
                        />
                      </svg>
                    }
                  />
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

              {/* Inline Editor 7: Fruity Delay 50 — Shared 3D Spatial Echo Corridor */}
              {slot.slotIndex === 7 && isExpanded && (
                <div className="p-2 bg-[#0b101b] border-t border-white/5 flex flex-col gap-1.5 text-[9px] font-mono-tabular">
                  <DelayViewSelector value={delayStyle} onChange={setDelayStyle} />
                  <Visual3DHost
                    sceneProps={delaySceneProps}
                    ariaLabel={`3D Delay ${delayViews[delayStyle]}, gedeelde return, send ${channel.name}`}
                    height={112}
                    allow3D={!modalOwns3D && fx3DSlot === 7}
                    signalBadge={{
                      text:
                        !delayEnabled || channel.delayWet === 0
                          ? 'BYPASS / 0%'
                          : telemetry.delayWetPeak > SIGNAL_FLOOR
                            ? `${Math.round(delayMsVal)} ms · Gedeelde return ${dbFromLin(telemetry.delayWetPeak).toFixed(1)} dBFS`
                            : `Gedeelde return stil · ${Math.round(delayMsVal)} ms`,
                      tone:
                        !delayEnabled || channel.delayWet === 0
                          ? 'warn'
                          : telemetry.delayWetPeak > SIGNAL_FLOOR
                            ? 'live'
                            : 'idle',
                    }}
                    fallback2D={
                      <svg viewBox="0 0 220 96" className="w-full h-full block" role="img" aria-label="2D Delay taps">
                        <line x1="8" y1="48" x2="212" y2="48" stroke="rgba(148,163,184,0.2)" />
                        {delayTaps.map((t, idx) => (
                          <rect
                            key={idx}
                            x={20 + idx * 30}
                            y={48 - t.amp * 38}
                            width="10"
                            height={Math.max(4, t.amp * 38 * 2)}
                            rx="2"
                            fill={t.side === 'R' ? '#fbbf24' : '#38bdf8'}
                          />
                        ))}
                      </svg>
                    }
                  />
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

      {/* Bottom Real Per-Channel Spectral Analyzer (zero fake idle waves) */}
      <div className="daw-recessed rounded-md p-1.5 mt-auto">
        <canvas ref={dualSpecCanvasRef} width={232} height={82} className="w-full h-[82px]" />
      </div>
    </aside>
  );
};
