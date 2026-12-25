import { acceptsPaneKey,paneCode } from '../../utils/paneShortcuts';
import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  Cloud,
  Cpu,
  Disc3,
  Globe,
  Guitar,
  LayoutGrid,
  Mic,
  Piano,
  Sliders,
  Wind,
  Zap,
} from 'lucide-react';
import {useMixerStore as useDawStore,useMixerBindings} from './MixerBindings';
import { openStudioChat,startAiMix } from '../ai/copilotEvents';
import { MixerInspector } from './MixerInspector';
import { names } from '../../suite/spec';
import './sharedMixer.css';

function StripIcon({ icon, color }: { icon: string; color: string }) {
  const cls = 'w-3.5 h-3.5';
  switch (icon) {
    case 'drum':
    case 'kick':
      return <Disc3 className={cls} style={{ color }} />;
    case 'keys':
    case 'arp':
      return <Piano className={cls} style={{ color }} />;
    case 'mic':
    case 'chops':
      return <Mic className={cls} style={{ color }} />;
    case 'guitar':
      return <Guitar className={cls} style={{ color }} />;
    case 'riser':
      return <Wind className={cls} style={{ color }} />;
    case 'impact':
      return <Zap className={cls} style={{ color }} />;
    case 'cloud':
      return <Cloud className={cls} style={{ color }} />;
    case 'ai':
      return <Cpu className={cls} style={{ color }} />;
    case 'sphere':
      return <Globe className={cls} style={{ color }} />;
    default:
      return <AudioWaveform className={cls} style={{ color }} />;
  }
}

export const MixerView: React.FC = () => {
  const {store: mixerStore,engine:dawAudioEngine,vocal}=useMixerBindings();
  const channels = useDawStore((s) => s.mixerChannels);
  const tracks=useDawStore(s=>s.playlistTracks);
  const rows=useDawStore(s=>s.stepRows);
  const busy=useDawStore(s=>s.isPlaying||s.isRecording);
  const selectedId = useDawStore((s) => s.selectedMixerChannelId);
  const masterVolumeDb = useDawStore((s) => s.masterVolumeDb);
  const masterMuted = useDawStore((s) => s.masterMuted);
  const masterSolo = useDawStore((s) => s.masterSolo);
  const mixerCompact = useDawStore((s) => s.mixerCompact);
  const mixerShowInspector = useDawStore((s) => s.mixerShowInspector);

  const selectMixerChannel = useDawStore((s) => s.selectMixerChannel);
  const setChannelVolumeDb = useDawStore((s) => s.setChannelVolumeDb);
  const setChannelPan = useDawStore((s) => s.setChannelPan);
  const toggleChannelMute = useDawStore((s) => s.toggleChannelMute);
  const toggleChannelSolo = useDawStore((s) => s.toggleChannelSolo);
  const setMasterVolumeDb = useDawStore((s) => s.setMasterVolumeDb);
  const toggleMasterMute = useDawStore((s) => s.toggleMasterMute);
  const toggleMasterSolo = useDawStore((s) => s.toggleMasterSolo);
  const setMixerCompact = useDawStore((s) => s.setMixerCompact);
  const toggleMixerInspector = useDawStore((s) => s.toggleMixerInspector);
  const setActiveModal = useDawStore((s) => s.setActiveModal);

  const stripMenu=useRef<HTMLDialogElement>(null);
  const channel=channels.find(c=>c.id===selectedId);
  function openStrip(id:number){selectMixerChannel(id);stripMenu.current?.showModal()}
  const [masterMode, setMasterMode] = useState<'effects' | 'masters'>('effects');
  const [meterSnapshot, setMeterSnapshot] = useState({
    l: 0, r: 0, clip: false, mode: 'Analyser',
    ch: Array<number>(21).fill(0),
  });

  const waterfallRef = useRef<HTMLCanvasElement | null>(null);
  const stereoScopeRef = useRef<HTMLCanvasElement | null>(null);

  // Live meters + 3D Spectral Waterfall + Stereo Scope
  useEffect(() => {
    const history: number[][] = Array.from({ length: 14 }, () => Array(24).fill(0));

    const timer = window.setInterval(() => {
      if(vocal)dawAudioEngine.sampleMeters();
      setMeterSnapshot({
        l: dawAudioEngine.masterLevelL,
        r: dawAudioEngine.masterLevelR,
        clip: dawAudioEngine.masterClipping,
        mode: dawAudioEngine.meterMode,
        ch: Array.from(dawAudioEngine.channelLevels),
      });

      const slice = Array.from({ length: 24 }, (_, i) => dawAudioEngine.masterSpectrum[i * 2] / 255);
      history.pop();
      history.unshift(slice);

      const wfCanvas = waterfallRef.current;
      if (wfCanvas) {
        const ctx = wfCanvas.getContext('2d');
        if (ctx) {
          const w = wfCanvas.width;
          const h = wfCanvas.height;
          ctx.clearRect(0, 0, w, h);

          for (let row = history.length - 1; row >= 0; row--) {
            const vals = history[row];
            const depth = row / history.length;
            const yBase = h * (0.88 - depth * 0.48);
            const xOffset = depth * 14;
            const rowWidth = w - 22;

            ctx.beginPath();
            for (let i = 0; i < vals.length; i++) {
              const x = xOffset + (i / (vals.length - 1)) * rowWidth;
              const y = yBase - vals[i] * 28 * (1 - depth * 0.35);
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            const grad = ctx.createLinearGradient(0, 0, w, 0);
            grad.addColorStop(0, `rgba(155, 81, 255, ${0.85 - depth * 0.55})`);
            grad.addColorStop(0.5, `rgba(24, 216, 240, ${0.9 - depth * 0.55})`);
            grad.addColorStop(1, `rgba(82, 255, 90, ${0.8 - depth * 0.55})`);
            ctx.strokeStyle = grad;
            ctx.lineWidth = 1.25;
            ctx.stroke();
          }
        }
      }

      const stCanvas = stereoScopeRef.current;
      if (stCanvas) {
        const ctx = stCanvas.getContext('2d');
        if (ctx) {
          const w = stCanvas.width;
          const h = stCanvas.height;
          const cx = w / 2;
          const cy = h / 2;
          ctx.clearRect(0, 0, w, h);
          ctx.strokeStyle = 'rgba(255,255,255,0.12)';
          ctx.beginPath();
          ctx.moveTo(cx, 2);
          ctx.lineTo(cx, h - 2);
          ctx.moveTo(2, cy);
          ctx.lineTo(w - 2, cy);
          ctx.stroke();

          ctx.beginPath();
          for (let i = 0; i < dawAudioEngine.masterWaveform.length; i++) {
            const l = dawAudioEngine.masterWaveform[i];
            const r = dawAudioEngine.masterWaveformR[i];
            const x = cx + Math.max(-1, Math.min(1, (r - l) / Math.SQRT2)) * (w * 0.45);
            const y = cy - Math.max(-1, Math.min(1, (l + r) / Math.SQRT2)) * (h * 0.45);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = '#18d8f0';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }
    }, 65);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(()=>{
    function shortcut(event:KeyboardEvent){
      if(!acceptsPaneKey(event,'mixer'))return;
      const key=paneCode(event);
      const state=mixerStore.getState();
      const match=/^(mod\+)?([0-9])$/.exec(key);
      if(match){
        const id=(Number(match[2])+9)%10+1;
        if(!state.mixerChannels.some(ch=>ch.id===id))return;
        event.preventDefault();event.stopPropagation();
        if(event.repeat)return;
        if(match[1])state.toggleChannelSolo(id);else state.toggleChannelMute(id);
        return;
      }
      if(key!=='arrowup'&&key!=='arrowdown')return;
      const ids=[0,...state.mixerChannels.filter(ch=>ch.id>0).map(ch=>ch.id).sort((a,b)=>a-b)];
      const current=Math.max(0,ids.indexOf(state.selectedMixerChannelId));
      const target=Math.max(0,Math.min(ids.length-1,current+(key==='arrowdown'?1:-1)));
      event.preventDefault();event.stopPropagation();state.selectMixerChannel(ids[target]);
    }
    window.addEventListener('keydown',shortcut,true);
    return ()=>window.removeEventListener('keydown',shortcut,true);
  },[]);
  return (
    <div data-studio-shortcuts="mixer" tabIndex={0} aria-label="Mixer editor"
      onPointerDown={e=>{if(e.target instanceof Element&&!e.target.closest('button,input,textarea,select,[tabindex],a'))e.currentTarget.focus({preventScroll:true});}}
      className="jd-common-mixer flex-1 flex flex-col min-h-0 bg-[#0d121d] px-2 pb-1.5 pt-1 focus-visible:outline focus-visible:outline-cyan-400">
      <div className="flex-1 flex flex-col min-h-0 daw-panel rounded-lg overflow-hidden">
        <dialog className="jd-stack" ref={stripMenu} aria-label="Channel actions">
          <h2>{channel?.name}</h2>
          <button onClick={()=>{stripMenu.current?.close();window.dispatchEvent(new CustomEvent('jd-booth',{detail:{insertId:selectedId}}))}}>Studio Booth</button>
          <button onClick={()=>{stripMenu.current?.close();mixerStore.setState({mixerShowInspector:true})}}>Show inspector</button>
          <button aria-pressed={channel?.muted} onClick={()=>toggleChannelMute(selectedId)}>Mute</button>
          <button aria-pressed={channel?.solo} onClick={()=>toggleChannelSolo(selectedId)}>Solo</button>
          <button onClick={()=>stripMenu.current?.close()}>Close</button>
        </dialog>
        {/* Window Header */}
        <div className="h-7 px-3 bg-[#151d2e] border-b border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-200">
            <Sliders className="w-3.5 h-3.5 text-violet-400" />
            <span>Mixer • Master • Neural & Spatial Mix Console v50</span>
          </div>
          <div className="text-[10px] font-mono-tabular text-slate-400">
            20 Inserts • HRTF 3D Spatial Routing Matrix
          </div>
        </div>

        {/* Sub Toolbar */}
        <div className="h-9 px-2.5 bg-[#121928] border-b border-white/10 flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="flex items-center rounded bg-[#0c111b] p-0.5 border border-white/10 text-[10px]">
              <button
                type="button"
                onClick={() => setMixerCompact(true)}
                className={`px-2 py-0.5 rounded flex items-center gap-1 cursor-pointer ${
                  mixerCompact ? 'bg-cyan-500/20 text-cyan-200 font-semibold' : 'text-slate-400'
                }`}
              >
                <LayoutGrid className="w-3 h-3" />
                Compact
              </button>
              <button
                type="button"
                onClick={() => setMixerCompact(false)}
                className={`px-2 py-0.5 rounded cursor-pointer ${
                  !mixerCompact ? 'bg-cyan-500/20 text-cyan-200 font-semibold' : 'text-slate-400'
                }`}
              >
                Wide
              </button>
            </div>
            <button
              type="button"
              disabled={vocal} title={vocal?'Open 3D Wave from Production':'3D Wave'} onClick={() => setActiveModal('spatial3d')}
              className="px-2 py-1 rounded bg-[#0c111b] border border-white/10 text-[10px] text-cyan-300 hover:border-cyan-400/50 cursor-pointer"
            >
              3D Wave
            </button>
            <button
              type="button"
              onClick={toggleMixerInspector}
              className={`px-2 py-1 rounded border text-[10px] cursor-pointer ${
                mixerShowInspector
                  ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
                  : 'bg-[#0c111b] border-white/10 text-slate-400'
              }`}
            >
              Inspector
            </button>
            <span className="text-[10.5px] font-medium text-slate-300 ml-1 hidden md:inline">
              Mixer • Main Mix • 3D Spatial Routing Matrix
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={vocal} title={vocal?'AI Mix review is available in Production':undefined} onClick={()=>startAiMix()}
              className="px-2.5 py-1 rounded bg-gradient-to-r from-cyan-500/25 to-violet-500/25 border border-cyan-400/60 text-[10px] font-bold text-cyan-200 flex items-center gap-1.5 hover:brightness-110 cursor-pointer"
            >
              AI MIX CO PILOT
            </button>
            <span className="px-2 py-1 rounded bg-[#0c111b] border border-white/10 text-[10px] text-slate-300">
              Phase • Pan • Meter
            </span>
            <button
              type="button"
              onClick={()=>openStudioChat()}
              className="px-2 py-1 rounded bg-[#0c111b] border border-white/10 text-[10px] text-slate-200 hover:border-white/25 cursor-pointer"
            >
              Co-Pilot chat
            </button>
          </div>
        </div>

        <details className="shrink-0 bg-[#121928] border-b border-white/10 text-[11px] px-3 py-1">
          <summary className="cursor-pointer">Track & instrument routing · Shared mixer</summary>
          <div className="flex flex-wrap gap-2 max-h-32 overflow-auto py-1">
            {tracks.filter(row=>!row.isAutomation).map(row=><label key={'track-'+row.id} className="flex items-center gap-1">
              <span>{row.name}</span><select aria-label={'Mixer insert for '+row.name} value={row.mixerInsert} disabled={busy}
                onChange={e=>mixerStore.setState(s=>({playlistTracks:s.playlistTracks.map(t=>t.id===row.id?{...t,mixerInsert:Number(e.target.value)}:t)}))}>
                {channels.map(c=><option key={c.id} value={c.id}>Insert {c.id} · {c.name}</option>)}
              </select>
            </label>)}
            {rows.map(row=><label key={'instrument-'+row.id} className="flex items-center gap-1">
              <span>{row.name}</span><select aria-label={'Mixer insert for instrument '+row.name} value={row.mixerInsert} disabled={busy}
                onChange={e=>mixerStore.getState().setStepRowMixerInsert(row.id,Number(e.target.value))}>
                {channels.map(c=><option key={c.id} value={c.id}>Insert {c.id} · {c.name}</option>)}
              </select>
            </label>)}
          </div>
          <label><input type="checkbox" checked={channel?.routedToMaster??true} disabled={busy||!channel}
            onChange={e=>mixerStore.setState(s=>({mixerChannels:s.mixerChannels.map(c=>c.id===selectedId?{...c,routedToMaster:e.target.checked}:c)}))}/> Selected insert routed to Master</label>
        </details>

        {/* Main Console Area: Master Strip + 20 Strips + Right Inspector */}
        <div className="jd-mixer-layout flex-1 flex min-h-0 overflow-hidden">
          {/* Left Master Strip */}
          <div className="jd-mixer-master w-[116px] shrink-0 bg-[#111827] border-r border-white/10 p-1.5 flex flex-col justify-between gap-1.5">
            <button type="button" aria-label="Select Master effects" aria-pressed={selectedId===0} onClick={()=>{selectMixerChannel(0);mixerStore.setState({mixerShowInspector:true});}} className="text-center text-[10.5px] font-bold tracking-wider text-slate-100 bg-[#192338] py-1 rounded border border-white/10">
              MASTER FX
            </button>

            {/* Stereo sample peaks and scope */}
            <div className="flex items-stretch gap-1.5 h-[118px]">
              {/* Dual sample peak meter */}
              <div className="w-11 daw-recessed rounded p-1 flex flex-col items-center justify-between">
                <span className="text-[7.5px] text-slate-400">PEAK</span>
                <div className="flex-1 w-full flex items-end justify-center gap-1 py-0.5">
                  {[meterSnapshot.l, meterSnapshot.r].map((val, idx) => (
                    <div key={idx} className="w-2.5 h-full bg-[#070a10] rounded-xs overflow-hidden flex items-end">
                      <div
                        className="w-full rounded-t-xs transition-all duration-75"
                        style={{
                          height: `${Math.round(Math.min(1, val) * 100)}%`,
                          background: 'linear-gradient(180deg, #ff6b2b 0%, #f5b027 35%, #52ff5a 70%, #18d8f0 100%)',
                        }}
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Sample peak readout (not LUFS or oversampled true peak). */}
              <div className="flex-1 flex flex-col items-center justify-between">
                <div className="flex flex-col items-center">
                  <span className="text-[7.5px] text-slate-400">dBFS</span>
                  <span
                    data-testid="master-sample-peak"
                    data-meter-mode={meterSnapshot.mode}
                    className={`text-[8px] font-mono-tabular ${meterSnapshot.clip ? 'text-red-300' : 'text-cyan-300'}`}
                  >
                    {Math.max(meterSnapshot.l, meterSnapshot.r) > 0.00001
                      ? (20 * Math.log10(Math.max(meterSnapshot.l, meterSnapshot.r))).toFixed(1)
                      : '−∞'}
                    {meterSnapshot.clip ? ' CLIP' : ''}
                  </span>
                </div>
                <div className="w-full flex flex-col items-center">
                  <span className="text-[7.5px] text-slate-400">Stereo</span>
                  <canvas ref={stereoScopeRef} width={54} height={36} className="w-full h-[36px]" />
                </div>
              </div>
            </div>

            {/* Effects / Masters Toggle */}
            <div className="grid grid-cols-2 gap-1 text-[8.5px]">
              <button
                type="button"
                onClick={() => setMasterMode('effects')}
                className={`py-0.5 rounded border cursor-pointer ${
                  masterMode === 'effects'
                    ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200 font-semibold'
                    : 'bg-[#0c111b] border-white/10 text-slate-400'
                }`}
              >
                Effects
              </button>
              <button
                type="button"
                onClick={() => setMasterMode('masters')}
                className={`py-0.5 rounded border cursor-pointer ${
                  masterMode === 'masters'
                    ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200 font-semibold'
                    : 'bg-[#0c111b] border-white/10 text-slate-400'
                }`}
              >
                Masters
              </button>
            </div>

            {/* 3D Spectral Waterfall Canvas */}
            <div className="daw-recessed rounded p-1 h-[78px]">
              <canvas
                ref={waterfallRef}
                width={108}
                height={68}
                data-testid="spectral-waterfall-canvas"
                className="w-full h-full"
              />
            </div>

            {/* Master Fader + Mute/Solo */}
            <div className="flex-1 min-h-[120px] daw-recessed rounded p-1.5 flex items-center justify-between gap-1.5">
              {/* Vertical Stereo Bar */}
              <div className="w-2.5 h-full bg-[#070a10] rounded overflow-hidden flex items-end">
                <div
                  className="w-full transition-all duration-75"
                  style={{
                    height: `${Math.round(Math.min(1, meterSnapshot.l) * 100)}%`,
                    background: 'linear-gradient(180deg, #ff6b2b 0%, #52ff5a 60%, #18d8f0 100%)',
                  }}
                />
              </div>

              {/* Master Vertical Fader */}
              <div className="flex-1 h-full flex flex-col items-center justify-center relative">
                <input
                  type="range"
                  min={-40}
                  max={10}
                  step={0.5}
                  value={masterVolumeDb}
                  onChange={(e) => setMasterVolumeDb(Number(e.target.value))}
                  aria-label="Master Volume dB"
                  style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                  className="h-[108px] w-5 accent-cyan-400 cursor-ns-resize"
                />
              </div>

              <div className="flex flex-col items-center justify-between h-full py-1">
                <div className="flex flex-col gap-1">
                  <button
                    type="button"
                    aria-label="Mute Master"
                    onClick={toggleMasterMute}
                    className={`w-6 h-5 rounded text-[9px] font-bold border cursor-pointer ${
                      masterMuted
                        ? 'bg-red-500/30 border-red-400 text-red-200'
                        : 'bg-emerald-500/25 border-emerald-400/60 text-emerald-300'
                    }`}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    aria-label="Solo Master"
                    onClick={toggleMasterSolo}
                    className={`w-6 h-5 rounded text-[9px] font-bold border cursor-pointer ${
                      masterSolo
                        ? 'bg-amber-500/30 border-amber-400 text-amber-200'
                        : 'bg-[#172136] border-white/10 text-slate-300'
                    }`}
                  >
                    S
                  </button>
                </div>
                <span className="text-[8.5px] font-mono-tabular text-slate-200">{masterVolumeDb.toFixed(1)} dB</span>
              </div>
            </div>

            <div className="text-center text-[9.5px] font-bold tracking-wider text-slate-200 bg-[#192338] py-1 rounded border border-cyan-400/30">
              MASTER
            </div>
          </div>

          {/* Center 20 Channel Strips + Neon Bottom Routing Cables */}
          <div className="jd-mixer-strips flex-1 flex flex-col min-w-0 min-h-0 overflow-x-auto bg-[#0c111b]">
            <div className="flex-1 flex items-stretch gap-[3px] p-1 min-w-[960px]">
              {channels.map((ch) => {
                const isSelected = ch.id === selectedId;
                const lvl = Math.min(1, meterSnapshot.ch[ch.id] || 0);
                const rackBadges=(ch.jdRack??[]).map(d=>({key:d.uid,label:names[d.id],on:d.enabled&&!ch.jdBypass}));
                const builtins = [[0,'EQ',true],[1,'Comp',true],[3,'Spatial',true],[4,'Reverb',ch.reverbWet>0],[6,'Delay',ch.delayWet>0]] as const;
                const actualBadges=[...rackBadges,...builtins.filter(([index,,active])=>active&&ch.fxSlots[index]?.enabled).map(([index,label])=>({key:'builtin-'+index,label,on:true}))];
                return (
                  <div
                    key={ch.id}
                    data-jd-strip={ch.id} tabIndex={0} aria-label={'Channel '+ch.id+' '+ch.name}
                    onContextMenu={e=>{if((e.target as Element).closest('input,textarea,select'))return;e.preventDefault();openStrip(ch.id)}}
                    onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10'))){e.preventDefault();openStrip(ch.id)}}}
                    onClick={() => selectMixerChannel(ch.id)}
                    style={{
                      borderColor: isSelected ? '#ffffffcc' : `${ch.color}66`,
                      boxShadow: isSelected
                        ? `0 0 18px ${ch.color}66, inset 0 0 16px ${ch.color}25`
                        : `inset 0 0 12px ${ch.color}12`,
                      background: `linear-gradient(180deg, ${ch.color}24 0%, #101624 22%, #0e1420 100%)`,
                    }}
                    className={`flex-1 ${
                      mixerCompact ? 'min-w-[38px]' : 'min-w-[44px]'
                    } rounded-md border flex flex-col justify-between p-0.5 cursor-pointer transition-all`}
                  >
                    {/* Header Number & Name */}
                    <div className="flex flex-col items-center gap-0.5">
                      <div
                        className="w-full text-center text-[9px] font-bold font-mono-tabular rounded-xs py-0.5 text-[#0b0f17]"
                        style={{ backgroundColor: ch.color }}
                      >
                        {ch.id}
                      </div>
                      <div className="text-[7.5px] font-bold text-slate-100 text-center leading-tight h-[20px] flex items-center justify-center overflow-hidden">
                        {ch.name}
                      </div>
                      <div className="w-full text-center text-[7px] text-slate-400 bg-[#090d14] rounded-xs py-0.5 border border-white/5">
                        {ch.inputSource}
                      </div>
                    </div>

                    {/* Mini 3D Spatial Orbit Knob + Horizontal Pan */}
                    <div className="flex flex-col items-center gap-1 my-0.5">
                      <div
                        className="w-7 h-7 rounded-full border flex items-center justify-center relative"
                        style={{ borderColor: `${ch.color}88`, backgroundColor: '#090d14' }}
                      >
                        <div
                          className="w-2 h-2 rounded-full"
                          style={{
                            backgroundColor: ch.color,
                            transform: `translate(${ch.spatial.x * 7}px, ${-ch.spatial.y * 7}px)`,
                            boxShadow: `0 0 6px ${ch.color}`,
                          }}
                        />
                      </div>
                      <input
                        type="range"
                        min={-100}
                        max={100}
                        value={Math.round(ch.pan * 100)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setChannelPan(ch.id, Number(e.target.value) / 100)}
                        aria-label={`${ch.name} pan`}
                        className="w-full h-1 accent-cyan-400 cursor-ew-resize"
                      />
                    </div>

                    {/* Live Mini EQ Preview Box */}
                    <div className="h-6 w-full rounded-xs bg-[#080c13] border border-white/5 px-0.5 flex items-center justify-center">
                      <svg viewBox="0 0 40 20" className="w-full h-full">
                        <path
                          d={`M 0 ${10 - ch.eqBands[0].gain * 0.6} Q 20 ${10 - ch.eqBands[1].gain * 0.7}, 40 ${
                            10 - ch.eqBands[2].gain * 0.6
                          }`}
                          fill="none"
                          stroke={ch.color}
                          strokeWidth={1.5}
                        />
                      </svg>
                    </div>

                    {/* Active FX Indicators */}
                    <div className="flex flex-col gap-[1px] py-0.5 border-y border-white/5 min-h-[42px]">
                      {actualBadges.slice(0,4).map(b=>(
                        <div key={b.key} title={b.label+(b.on?' · Enabled':' · Bypassed')} className="text-[6.8px] text-slate-300 flex items-center gap-1 truncate">
                          <span className="w-1 h-1 rounded-full shrink-0" style={{backgroundColor:b.on?ch.color:'#475569'}}/>
                          <span className="truncate">{b.label}{b.on?'':' · Off'}</span>
                        </div>
                      ))}
                      {actualBadges.length>4&&<span className="text-[7px] text-slate-400">+{actualBadges.length-4} more</span>}
                      {!actualBadges.length&&<span className="text-[7px] text-slate-500">Dry insert</span>}
                    </div>

                    {/* Live Vertical dB Meter */}
                    <div className="h-[72px] w-full flex items-end justify-center gap-1 py-1 bg-[#080c13] rounded-xs border border-white/5 px-1">
                      <div className="w-2 h-full bg-[#0d1320] rounded-xs overflow-hidden flex items-end">
                        <div
                          className="w-full transition-all duration-75"
                          style={{
                            height: `${Math.round(lvl * 100)}%`,
                            backgroundColor: ch.color,
                            boxShadow: `0 0 6px ${ch.color}`,
                          }}
                        />
                      </div>
                    </div>

                    {/* Mute / Solo Buttons */}
                    <div className="grid grid-cols-2 gap-0.5 my-0.5">
                      <button
                        type="button"
                        aria-label={`Mute ${ch.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleChannelMute(ch.id);
                        }}
                        className={`h-4 rounded-xs text-[8px] font-bold border cursor-pointer ${
                          ch.muted
                            ? 'bg-red-500/35 border-red-400 text-red-200'
                            : 'bg-[#141c2d] border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        M
                      </button>
                      <button
                        type="button"
                        aria-label={`Solo ${ch.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleChannelSolo(ch.id);
                        }}
                        className={`h-4 rounded-xs text-[8px] font-bold border cursor-pointer ${
                          ch.solo
                            ? 'bg-amber-500/35 border-amber-400 text-amber-200'
                            : 'bg-[#141c2d] border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        S
                      </button>
                    </div>

                    {/* Instrument Icon */}
                    <div className="flex justify-center py-0.5">
                      <StripIcon icon={ch.icon} color={ch.color} />
                    </div>

                    {/* Color Coded Glow Vertical Fader */}
                    <div className="flex-1 min-h-[74px] flex flex-col items-center justify-center py-0.5">
                      <input
                        type="range"
                        min={-40}
                        max={10}
                        step={0.5}
                        value={ch.volumeDb}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setChannelVolumeDb(ch.id, Number(e.target.value))}
                        aria-label={`${ch.name} fader`}
                        style={{
                          writingMode: 'vertical-lr',
                          direction: 'rtl',
                          accentColor: ch.color,
                        }}
                        className="h-[68px] w-4 cursor-ns-resize"
                      />
                    </div>

                    {/* Bottom Label */}
                    <div
                      className="w-full text-center text-[7px] font-bold text-[#0b0f17] rounded-xs py-0.5 truncate px-0.5"
                      style={{ backgroundColor: ch.color }}
                    >
                      {ch.id}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Neon Green Routing Cables Bar along bottom edge */}
            <div className="h-6 shrink-0 px-2 bg-[#090d14] border-t border-white/10 flex items-center min-w-[960px]">
              <svg viewBox="0 0 1000 22" preserveAspectRatio="none" className="w-full h-full">
                {[30, 80, 140, 210, 290, 380, 470, 560, 660, 760, 860, 950].map((x, idx) => (
                  <path
                    key={idx}
                    d={`M ${x} 0 C ${x} 16, 480 18, 12 18`}
                    fill="none"
                    stroke={idx === 6 ? '#52ff5a' : 'rgba(82, 255, 90, 0.36)'}
                    strokeWidth={idx === 6 ? 1.8 : 1.1}
                  />
                ))}
              </svg>
            </div>
          </div>

          {/* Right Inspector Panel */}
          {mixerShowInspector && <MixerInspector />}
        </div>
      </div>
    </div>
  );
};
