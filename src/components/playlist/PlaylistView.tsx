import {TrackActions} from './TrackActions';
import { uiEn } from '../../i18n/en';
import {Dock} from "../../booth/Dock";
import {useFolded} from '../../booth/Stacks';
import { TempoLane, TempoLaneHeader, TEMPO_LANE_HEIGHT } from './TempoLane';
import { audioMode, barTick, GRID_BAR_TICKS, getTempoMap, playlistVisibleBars, offsetSeconds, sourceSeconds, stretchClipBars, visualAudioLength, type StretchMode } from '../../tempo/projectTempo';
import { clampBpm } from '../../tempo/tempoMap';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioWaveform,
  MoveHorizontal,
  Box,
  Cpu,
  Disc3,
  Globe,
  Guitar,
  Layers,
  Mic,
  MousePointer2,
  Music,
  Paintbrush,
  Pencil,
  Piano,
  Plus,
  Scissors,
  Sliders,
  Volume2,
  VolumeX,
  Wind,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PrivateSamplePacks, type SplicedDropTarget } from '../shared/PrivateSamplePacks';
import { dawAudioEngine, lowLightClipInSource } from '../../audio/DawAudioEngine';
import { PICKER_ITEMS, SECTION_MARKERS } from '../../data/demoProject';
import { STARTER_ASSET_ID, STARTER_MARKERS, STARTER_TITLE } from '../../data/starterBeat';
import { useDawStore } from '../../store/useDawStore';
import type { PlaylistClip, PlaylistTrack } from '../../types/daw';
import { capturePlaylist, movePlaylistSelection, pastePlaylist, slidePlaylistAudio, type PlaylistClipboard } from '../../utils/playlistKeys';
import { generateDeterministicPeaks } from '../../utils/musicTheory';

const PICKER_CATEGORIES = ['Patterns', 'Audio', 'Automation', 'AI Generative Stems', 'Spatial 3D', 'Spliced'];

const ROW_HEIGHT = 34;

function TrackIcon({ icon, color }: { icon: string; color: string }) {
  const cls = 'w-3.5 h-3.5 shrink-0';
  switch (icon) {
    case 'drum':
    case 'sub':
      return <Disc3 className={cls} style={{ color }} />;
    case 'perc':
      return <AudioWaveform className={cls} style={{ color }} />;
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
    case 'auto':
      return <Sliders className={cls} style={{ color }} />;
    case 'ai':
      return <Cpu className={cls} style={{ color }} />;
    default:
      return <Music className={cls} style={{ color }} />;
  }
}

function ClipWaveform({ clip, width, bpm }: { clip: PlaylistClip; width: number; bpm: number }) {
  const peaks = clip.waveformPeaks;
  if (!peaks?.length) return <span className="text-[8px] text-slate-400 truncate">Audio</span>;
  const source = clip.waveformSourceSeconds;
  const bins = Math.max(1, Math.min(512, Math.floor(width / 2)));
  const start = source ? offsetSeconds(clip,bpm) / source : 0;
  const length = source ? sourceSeconds(clip,bpm) / source : 1;
  const envelopePeak = Math.max(.12, ...peaks);
  const segments = Array.from({ length: bins }, (_, i) => {
    const a = Math.floor((start + i * length / bins) * peaks.length);
    const b = Math.ceil((start + (i + 1) * length / bins) * peaks.length);
    let peak = 0;
    for (let j = Math.max(0, a); j < Math.min(peaks.length, b); j++) peak = Math.max(peak, peaks[j] ?? 0);
    const x = i + .5;
    const y = Math.max(.18, Math.sqrt(Math.min(1, peak / envelopePeak)) * 7.7);
    return `M${x},${8 - y} V${8 + y}`;
  }).join(' ');
  return <svg data-audio-waveform={clip.id} role="img" aria-label="Audio waveform"
    className="w-full h-full" viewBox={`0 0 ${bins} 16`} preserveAspectRatio="none">
    <path d={segments} stroke={clip.color} strokeWidth=".82" fill="none" />
  </svg>;
}

export const PlaylistView: React.FC<{editPitch?:(id:string)=>void}> = ({editPitch}) => {
  const [actions,setActions]=useState<number>();
  const allTracks = useDawStore((s) => s.playlistTracks);
  const stackChannels=useDawStore(s=>s.mixerChannels);
  const folded=useFolded(stackChannels[0]?.jdSuite?.stacks);
  const actionTrack=allTracks.find(t=>t.id===actions);
  const tracks=allTracks.filter(t=>t.isAutomation||!folded.has(stackChannels.find(ch=>ch.id===t.mixerInsert)?.jdSourceId??'insert:'+t.mixerInsert));
  const clips = useDawStore((s) => s.playlistClips);
  const lowLightSource = useDawStore(s => s.lowLightSource);
  const revealId = useDawStore(s => s.playlistRevealClipId);
  useEffect(() => {
    if (!revealId) return;
    document.querySelector<HTMLElement>('[data-playlist-clip="' + CSS.escape(revealId) + '"]')
      ?.scrollIntoView({block:'nearest',inline:'center'});
    useDawStore.setState({playlistRevealClipId:null});
  }, [revealId]);
  const hasStarter = clips.some((clip) => clip.audioAssetId === STARTER_ASSET_ID || clip.id.startsWith('low-light-private-') || clip.id.startsWith('low-light-native-') || clip.lowLightOriginal);
  const currentBar = useDawStore((s) => s.currentBar);
  const bpm = useDawStore((s) => s.bpm);
  const tempoAutomation=useDawStore(s=>s.tempoAutomation);
  const tempoMap=useDawStore(s=>s.tempoMap);
  const map=useMemo(()=>getTempoMap({bpm,tempoAutomation,tempoMap}),[bpm,tempoAutomation,tempoMap]);
  const globalStretch=useDawStore(s=>s.globalStretch);
  const signature=useDawStore(s=>s.timeSignature);
  const rulerMeasure=signature.numerator/signature.denominator;
  const [stretchTool,setStretchTool]=useState(false);
  const stretchDrag=useRef<{id:string;pointer:number;x:number;length:number;changed:boolean}|null>(null);
  const [slideTool,setSlideTool]=useState(false);
  const [selectedIds,setSelectedIds]=useState<Set<string>>(()=>new Set());
  const clipboard=useRef<PlaylistClipboard|null>(null);
  const consolidating=useRef(false);
  const pane=useRef<HTMLDivElement>(null);
  const slideDrag=useRef<{clip:PlaylistClip;pointer:number;x:number;bpm:number;changed:boolean}|null>(null);
  useEffect(()=>{
    const visible=new Set(tracks.map(t=>t.id));
    if(clips.some(c=>selectedIds.has(c.id)&&!visible.has(c.trackId)))setSelectedIds(new Set());
  },[tracks,clips,selectedIds]);
  const [shortcutMessage,setShortcutMessage]=useState('');
  const [stretchMenu,setStretchMenu]=useState<{id:string;x:number;y:number}|null>(null);
  const [clipBpm,setClipBpm]=useState('');
  const chosenAudio=stretchMenu?clips.find(c=>c.id===stretchMenu.id):undefined;
  useEffect(()=>{
    if(!stretchMenu)return;
    const close=(e:KeyboardEvent)=>{if(e.key==='Escape')setStretchMenu(null);};
    document.addEventListener('keydown',close);
    return ()=>document.removeEventListener('keydown',close);
  },[stretchMenu]);
  const loopEnabled = useDawStore((s) => s.loopEnabled);
  const loopStartBar = useDawStore((s) => s.loopStartBar);
  const loopEndBar = useDawStore((s) => s.loopEndBar);
  const playlistTool = useDawStore((s) => s.playlistTool);
  const playlistZoom = useDawStore((s) => s.playlistZoom);
  const stepPatterns = useDawStore((s) => s.stepPatterns);
  const selectedPickerCategory = useDawStore((s) => s.selectedPickerCategory);
  const aiAssets = useDawStore((s) => s.aiAssets);

  const setPlaylistTool = useDawStore((s) => s.setPlaylistTool);
  const setPlaylistZoom = useDawStore((s) => s.setPlaylistZoom);
  const setSelectedPickerCategory = useDawStore((s) => s.setSelectedPickerCategory);
  const toggleTrackMute = useDawStore((s) => s.toggleTrackMute);
  const addPlaylistClip = useDawStore((s) => s.addPlaylistClip);
  const movePlaylistClip = useDawStore((s) => s.movePlaylistClip);
  const resizePlaylistClip = useDawStore((s) => s.resizePlaylistClip);
  const toggleClipMute = useDawStore((s) => s.toggleClipMute);
  const deletePlaylistClip = useDawStore((s) => s.deletePlaylistClip);
  const updateAutomationPoint = useDawStore((s) => s.updateAutomationPoint);
  const commitAssetToPlaylist = useDawStore((s) => s.commitAssetToPlaylist);

  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState('');
  const exportInProgress = useRef(false);

  const handleExport = async () => {
    if (exportInProgress.current) return;
    exportInProgress.current = true;
    setExporting(true);
    setExportMessage('');
    try {
      const file = await dawAudioEngine.exportArrangementWav();
      const url = URL.createObjectURL(file);
      const download = document.createElement('a');
      download.href = url;
      download.download = 'Studio-285-Arrangement.wav';
      document.body.append(download);
      download.click();
      download.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      setExportMessage('WAV exported · stereo PCM · 44.1 kHz');
    } catch (error) {
      setExportMessage(error instanceof Error ? error.message : 'The WAV export failed.');
    } finally {
      exportInProgress.current = false;
      setExporting(false);
    }
  };

  const [draggingAuto, setDraggingAuto] = useState<{ trackId: number; pointIndex: number } | null>(null);
  const [draggingClip, setDraggingClip] = useState<{
    clipId: string;
    mode: 'move' | 'resize';
    startX: number;
    origBar: number;
    origLen: number;
    origTrackId: number;
  } | null>(null);
  const [meterLevels, setMeterLevels] = useState<number[]>(() => Array(21).fill(0));
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const trackScrollRef = useRef<HTMLDivElement | null>(null);
  function syncRows(source: HTMLDivElement, target: HTMLDivElement | null) {
    if (target && target.scrollTop !== source.scrollTop) target.scrollTop = source.scrollTop;
  }

  const barWidth = Math.round(13.2 * playlistZoom);
  const otherEndBar = Math.max(loopEndBar, currentBar, 1,
    ...allTracks.flatMap(t => t.automationPoints?.map(p=>p.bar) ?? []),
    ...(tempoAutomation?.points.map(p=>1+p.tick/GRID_BAR_TICKS) ?? []));
  const totalBars = playlistVisibleBars(clips,map,globalStretch,otherEndBar);
  const timelineWidth = totalBars * barWidth;
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(e.defaultPrevented||e.repeat||e.isComposing)return;
      const target=e.target instanceof Element?e.target:null;
      if(!target||target.closest('input, textarea, select, dialog, [role="dialog"], [contenteditable]:not([contenteditable=false]), [role="slider"]'))return;
      const inside=target.closest('[data-studio-shortcuts="playlist"]')===pane.current;
      if(!inside)return;
      const consume=()=>{e.preventDefault();e.stopImmediatePropagation();};
      const state=useDawStore.getState();
      if(e.key==='Escape'&&(stretchDrag.current||slideDrag.current)){
        consume();const slide=slideDrag.current;slideDrag.current=null;stretchDrag.current=null;
        if(slide?.changed)useDawStore.setState(s=>({playlistClips:s.playlistClips.map(c=>c.id===slide.clip.id?slide.clip:c)}));
        state.cancelTempoGesture();return;
      }
      const accelerator=e.ctrlKey||e.metaKey;
      const k=e.key.toLowerCase();
      if(e.shiftKey&&!accelerator&&!e.altKey&&(k==='m'||k==='s')){
        consume();
        if(k==='m'){setSlideTool(false);setStretchTool(x=>!x);}
        else {setStretchTool(false);setSlideTool(x=>!x);}
        return;
      }
      if(e.shiftKey&&!accelerator&&!e.altKey&&(k==='arrowup'||k==='arrowdown')){
        if(!selectedIds.size)return;
        consume();
        const moved=movePlaylistSelection(state.playlistClips,state.playlistTracks,selectedIds,k==='arrowup'?-1:1);
        if(moved)useDawStore.setState({playlistClips:moved});
        else setShortcutMessage('The selection cannot move to that track.');
        return;
      }
      if(accelerator&&e.altKey&&!e.shiftKey&&k==='r'){
        consume();void dawAudioEngine.refreshAllClipStretch().then(()=>setShortcutMessage('Audio stretch refreshed; clip modes and lengths preserved.')).catch(()=>setShortcutMessage('Could not refresh audio stretch.'));
        return;
      }
      if(accelerator&&e.altKey&&!e.shiftKey&&k==='c'){
        if(!selectedIds.size||consolidating.current)return;
        consume();consolidating.current=true;setShortcutMessage('Rendering selected audio…');
        const expected=state.playlistClips;
        void dawAudioEngine.consolidatePlaylistAudio(selectedIds).then(clip=>{
          if(useDawStore.getState().historyEpoch!==state.historyEpoch||useDawStore.getState().playlistClips!==expected)throw Error('The project changed. No clips were replaced.');
          useDawStore.setState(s=>({playlistClips:[...s.playlistClips.filter(c=>!selectedIds.has(c.id)),clip]}));
          setSelectedIds(new Set([clip.id]));setShortcutMessage('Selected audio consolidated before mixer effects. Ctrl+Z restores the sources.');
        }).catch(e=>setShortcutMessage(e instanceof Error?e.message:'Could not consolidate the selection.')).finally(()=>{consolidating.current=false;});
        return;
      }
      if(!accelerator||!['a','b','c','d','v','x'].includes(k)||(e.altKey&&k!=='c'))return;
      if(e.shiftKey&&k!=='c')return;
      if(e.altKey)return;
      if(k==='a'||k==='d'){
        consume();setSelectedIds(k==='a'?new Set(state.playlistClips.map(c=>c.id)):new Set());return;
      }
      const data=capturePlaylist(state.playlistClips,state.pianoRollNotes,state.stepPatterns,selectedIds);
      const projectTempo=getTempoMap(state);
      const span=(c:PlaylistClip)=>visualAudioLength(c,projectTempo,state.globalStretch);
      if(k==='v'){
        if(!clipboard.current?.clips.length)return;
        consume();
        const source=clipboard.current;
        const output=pastePlaylist(source,Math.max(1,Math.round((state.currentBar-1)*16)/16+1),span);
        if(!output||source.clips.some(c=>!state.playlistTracks.some(t=>t.id===c.trackId))||
            source.patterns.some(p=>!state.stepPatterns.some(active=>active.id===p.id))){
          setShortcutMessage('Cannot paste: source tracks or patterns are missing, or the clips exceed the timeline.');return;
        }
        useDawStore.setState({playlistClips:[...state.playlistClips,...output.clips],pianoRollNotes:[...state.pianoRollNotes,...output.notes]});
        setSelectedIds(new Set(output.clips.map(c=>c.id)));return;
      }
      if(!data.clips.length)return;
      consume();
      if(k==='b'||(k==='c'&&e.shiftKey)){
        const source=e.shiftKey?{...data,clips:data.clips.filter(c=>c.patternId||c.midi)}:data;
        if(!source.clips.length){setShortcutMessage('Select a Channel Rack or imported MIDI pattern to clone.');return;}
        const accepted=new Set(source.clips.map(c=>c.id));
        if(e.shiftKey){const links=new Set(source.clips.map(c=>c.patternId));source.patterns=source.patterns.filter(p=>links.has(p.id));}
        source.notes=source.notes.filter(n=>accepted.has(n.midiClipId!));
        const first=Math.max(...source.clips.map(c=>c.startBar+span(c)));
        const output=pastePlaylist(source,first,span,e.shiftKey);
        if(!output){setShortcutMessage('The duplicate does not fit on the timeline.');return;}
        useDawStore.setState({playlistClips:[...state.playlistClips,...output.clips],pianoRollNotes:[...state.pianoRollNotes,...output.notes],
          ...(output.patterns.length?{stepPatterns:[...state.stepPatterns,...output.patterns]}:{})});
        setSelectedIds(new Set(output.clips.map(c=>c.id)));return;
      }
      clipboard.current=data;
      if(k==='x'){
        useDawStore.setState({playlistClips:state.playlistClips.filter(c=>!selectedIds.has(c.id)),
          pianoRollNotes:state.pianoRollNotes.filter(n=>!n.midiClipId||!selectedIds.has(n.midiClipId))});
        setSelectedIds(new Set());
      }
      setShortcutMessage(data.clips.length+' clip(s) '+(k==='x'?'cut':'copied')+'.');
    }
    window.addEventListener('keydown',key,true);
    return ()=>window.removeEventListener('keydown',key,true);
  },[selectedIds]);
  useEffect(()=>()=>{if(stretchDrag.current||slideDrag.current)useDawStore.getState().cancelTempoGesture();},[]);
  const [sampleTarget, setSampleTarget] = useState<SplicedDropTarget | null>(null);
  function locateSampleTarget(clientX: number, clientY: number): SplicedDropTarget | null {
    const timeline = timelineRef.current;
    const lane = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-spliced-lane]');
    if (!timeline || !lane || !timeline.contains(lane)) return null;
    const trackId = Number(lane.dataset.splicedLane);
    const bar = 1 + Math.floor((clientX - lane.getBoundingClientRect().left) / barWidth);
    return bar >= 1 && bar <= totalBars && tracks.some((track) => track.id === trackId && !track.isAutomation)
      ? { trackId, bar } : null;
  }

  // Refresh track mini meters smoothly at ~20fps for crisp look without over-rendering
  useEffect(() => {
    const id = window.setInterval(() => {
      const next: number[] = [];
      for (let i = 0; i <= 20; i++) {
        next.push(dawAudioEngine.channelLevels[i] || 0);
      }
      setMeterLevels(next);
    }, 55);
    return () => window.clearInterval(id);
  }, []);

  const handleRulerSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const bar = Math.max(1, Math.min(totalBars, 1 + x / barWidth));
    dawAudioEngine.seek(bar);
  };

  const handleDropPickerItem = (item: (typeof PICKER_ITEMS)[number]) => {
    const targetTrack =
      item.type === 'automation' ? 13 : item.category === 'Audio' ? 8 : item.category === 'Spatial 3D' ? 11 : 1;
    const clip: PlaylistClip = {
      id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      trackId: targetTrack,
      name: item.name,
      startBar: Math.max(1, Math.floor(currentBar)),
      lengthBars: item.lengthBars,
      color: item.color,
      type: item.type,
      waveformPeaks: item.type === 'audio' ? generateDeterministicPeaks(item.name, 48) : undefined,
    };
    addPlaylistClip(clip);
  };

  const handleTimelinePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingClip) {
      const dx = e.clientX - draggingClip.startX;
      const deltaBars = Math.round(dx / barWidth);
      if (draggingClip.mode === 'move') {
        movePlaylistClip(draggingClip.clipId, draggingClip.origTrackId, draggingClip.origBar + deltaBars);
      } else {
        resizePlaylistClip(draggingClip.clipId, Math.max(1, draggingClip.origLen + deltaBars));
      }
      return;
    }
    if (draggingAuto && timelineRef.current) {
      const rect = timelineRef.current.getBoundingClientRect();
      const scrollLeft = timelineRef.current.scrollLeft;
      const trackIndex = tracks.findIndex((t) => t.id === draggingAuto.trackId);
      if (trackIndex < 0) return;
      const x = e.clientX - rect.left + scrollLeft;
      const trackTop = 36 + trackIndex * ROW_HEIGHT + (tempoAutomation?TEMPO_LANE_HEIGHT:0);
      const yInTrack = e.clientY - rect.top + timelineRef.current.scrollTop - trackTop;
      const bar = Math.max(1, Math.min(totalBars, 1 + x / barWidth));
      const val = Math.max(0.05, Math.min(0.98, 1 - yInTrack / ROW_HEIGHT));
      updateAutomationPoint(draggingAuto.trackId, draggingAuto.pointIndex, { bar, value: val });
    }
  };

  const handleTimelinePointerUp = () => {
    setDraggingClip(null);
    setDraggingAuto(null);
  };

  const handleClipClick = (e: React.MouseEvent, clip: PlaylistClip) => {
    e.stopPropagation();
    if (playlistTool === 'mute') {
      toggleClipMute(clip.id);
    } else if (playlistTool === 'slice' && clip.lengthBars >= 2) {
      const visualLength=visualAudioLength(clip,map,globalStretch);
      const half=Math.floor(visualLength/2);
      if(half<1)return;
      const sourceSplit=clip.type==='audio'?
        (audioMode(clip,globalStretch)==='none'?
          map.ticksToSeconds(barTick(clip.startBar+half))-map.ticksToSeconds(barTick(clip.startBar)):
          sourceSeconds(clip,bpm)*half/clip.lengthBars):0;
      resizePlaylistClip(clip.id, half);
      if(clip.type==='audio'){
        useDawStore.setState(s=>({playlistClips:s.playlistClips.map(c=>c.id===clip.id?{...c,sourceDurationSeconds:sourceSplit}:c)}));
      }
      addPlaylistClip({
        ...clip,
        id: `${clip.id}_s_${Date.now()}`,
        startBar: clip.startBar + half,
        lengthBars: visualLength - half,
        ...(clip.type==='audio'?{sourceDurationSeconds:Math.max(.001,sourceSeconds(clip,bpm)-sourceSplit),sourceOffsetSeconds:offsetSeconds(clip,bpm)+sourceSplit}:{}),
        audioOffsetBars: clip.audioAssetId ? (clip.audioOffsetBars ?? 0) + half : undefined,
        patternOffsetSteps: (clip.patternId || clip.pianoRoll) ? (clip.patternOffsetSteps ?? 0) + half * 16 : undefined,
      });
    } else if (e.altKey) {
      deletePlaylistClip(clip.id);
    }
  };

  const filteredPickerItems = PICKER_ITEMS.filter(
    (item) => selectedPickerCategory === 'Patterns' || item.category === selectedPickerCategory
  );

  const renderAutomationTrack = (track: PlaylistTrack) => {
    const pts = track.automationPoints ?? [];
    if (pts.length < 2) return null;
    const coords = pts.map((p) => ({
      x: (p.bar - 1) * barWidth,
      y: (1 - p.value) * (ROW_HEIGHT - 8) + 4,
    }));

    let d = `M ${coords[0].x} ${coords[0].y}`;
    for (let i = 0; i < coords.length - 1; i++) {
      const c0 = coords[i];
      const c1 = coords[i + 1];
      const mx = (c0.x + c1.x) / 2;
      d += ` C ${mx} ${c0.y}, ${mx} ${c1.y}, ${c1.x} ${c1.y}`;
    }

    const fillD = `${d} L ${coords[coords.length - 1].x} ${ROW_HEIGHT} L ${coords[0].x} ${ROW_HEIGHT} Z`;

    return (
      <svg
        width={timelineWidth}
        height={ROW_HEIGHT}
        className="absolute inset-0 overflow-visible pointer-events-none"
      >
        <path d={fillD} fill={track.color} fillOpacity={0.14} />
        <path
          d={d}
          fill="none"
          stroke={track.color}
          strokeWidth={1.8}
          style={{ filter: `drop-shadow(0 0 4px ${track.color})` }}
        />
        {coords.map((pt, idx) => (
          <circle
            key={idx}
            cx={pt.x}
            cy={pt.y}
            r={3.5}
            fill="#0b0f17"
            stroke={track.color}
            strokeWidth={1.6}
            className="pointer-events-auto cursor-ns-resize touch-none"
            role="slider" tabIndex={0} aria-label={track.name + ' point ' + (idx + 1)}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pts[idx].value * 100)}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
              e.preventDefault();
              const point = pts[idx];
              updateAutomationPoint(track.id, idx, {...point, value:Math.max(0, Math.min(1, point.value + (e.key === 'ArrowUp' ? .05 : -.05)))});
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              setDraggingAuto({ trackId: track.id, pointIndex: idx });
            }}
          />
        ))}
      </svg>
    );
  };

  return (
    <div ref={pane} data-studio-shortcuts="playlist" tabIndex={0} aria-label="Playlist workspace" className="flex-1 flex flex-col min-h-0 bg-[#0d121d] px-2 pb-1.5 pt-1">
      <div className="flex-1 flex flex-col min-h-0 daw-panel rounded-lg overflow-hidden">
        {actionTrack&&<TrackActions track={actionTrack} close={()=>setActions(undefined)}/>}
        {/* Window Header */}
        <div className="min-h-7 gap-2 px-3 py-1 bg-[#151d2e] border-b border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-200">
            <Layers className="w-3.5 h-3.5 text-cyan-400" />
            <span className="min-w-0 break-words">{lowLightSource ? 'Playlist • Low Light 92' : 'Playlist • Arrangement 1 • Quantum Multiverse Arrangement'}</span>
          </div>
          <div className="flex items-center gap-1.5 text-[10px] font-mono-tabular text-slate-400">
            <button type="button" onClick={handleExport} disabled={exporting}
              title="Render the arrangement once from bar 1 through the current mixer"
              className="whitespace-nowrap rounded border border-cyan-400/40 px-2 py-0.5 text-cyan-200 disabled:opacity-50">
              {exporting ? 'Rendering WAV…' : 'Export WAV'}
            </button>
            <span className="hidden sm:inline">Bars 1 to {totalBars}</span>
            <span>•</span>
            <span className="hidden sm:inline text-orange-400">Loop {loopStartBar} to {loopEndBar}</span>
          </div>
        </div>

        {lowLightSource && (
          <div className="shrink-0 flex flex-wrap items-center gap-1.5 border-b border-white/10 bg-[#151d2e] px-2 py-1.5 text-xs" role="group" aria-label="Low Light weergave">
            <button type="button" aria-pressed={lowLightSource === 'editable'} onClick={() => dawAudioEngine.switchLowLightSource('editable')}
              className={'min-h-8 rounded px-2 ' + (lowLightSource === 'editable' ? 'bg-teal-300/25 text-teal-100' : 'text-slate-300')}>Bewerkbare versie</button>
            <button type="button" aria-pressed={lowLightSource === 'original'} onClick={() => dawAudioEngine.switchLowLightSource('original')}
              className={'min-h-8 rounded px-2 ' + (lowLightSource === 'original' ? 'bg-teal-300/25 text-teal-100' : 'text-slate-300')}>Originele stems</button>
            <button type="button" aria-pressed={lowLightSource === 'both'} onClick={() => dawAudioEngine.switchLowLightSource('both')}
              title={uiEn.both}
              className={'min-h-8 rounded px-2 ' + (lowLightSource === 'both' ? 'bg-teal-300/25 text-teal-100' : 'text-slate-300')}>Beide</button>
          </div>
        )}
        {shortcutMessage&&<p role="status" className="px-3 py-1 text-[10px] text-slate-200">{shortcutMessage}</p>}
        {exportMessage && <p role="status" className="shrink-0 px-3 py-1 text-[10px] text-slate-200">{exportMessage}</p>}

        {/* Main Split: Picker Panel + Arrangement Canvas */}
        <div className="flex-1 flex min-h-0">
          {/* Left Picker Panel */}
          <aside aria-label="Panel Picker" className={`shrink-0 bg-[#101624] border-r border-white/10 flex flex-col min-h-0 ${selectedPickerCategory === 'Spliced' ? 'w-[43%] max-w-[290px] sm:w-[275px]' : 'w-[32%] max-w-[188px] sm:w-[188px]'}`}>
            <Dock name="Browser"/>
            <div className="px-2.5 py-1.5 text-[10px] font-bold tracking-wider uppercase text-slate-400 border-b border-white/10">
              Panel Picker
            </div>
            <div className="p-1.5 flex flex-col gap-1 border-b border-white/10">
              {PICKER_CATEGORIES.map((cat) => {
                const active = selectedPickerCategory === cat;
                const Icon =
                  cat === 'Patterns'
                    ? Piano
                    : cat === 'Audio'
                      ? AudioWaveform
                      : cat === 'Automation'
                        ? Sliders
                        : cat === 'AI Generative Stems'
                          ? Cpu
                          : cat === 'Spliced' ? Disc3 : Globe;
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedPickerCategory(cat)}
                    className={`w-full px-2 py-1.5 rounded text-left text-[10.5px] font-medium flex items-center gap-2 transition-colors cursor-pointer ${
                      active
                        ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
                        : 'text-slate-300 hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                    <span className="truncate">{cat}</span>
                  </button>
                );
              })}
            </div>

            {selectedPickerCategory === 'Spliced' ? (
              <PrivateSamplePacks panel={{ locate: locateSampleTarget, highlight: setSampleTarget }} />
            ) : <div className="flex-1 overflow-y-auto p-1.5 flex flex-col gap-1">
              {aiAssets.map((asset) => (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => commitAssetToPlaylist(asset, 18)}
                  className="w-full px-2 py-1.5 rounded bg-[#172136] hover:bg-[#1e2c47] border border-cyan-400/30 text-left flex items-center justify-between gap-1.5 group cursor-pointer"
                  title="Click to drop AI stem onto Track 18"
                >
                  <div className="min-w-0">
                    <div className="text-[10px] font-semibold text-cyan-200 truncate">{asset.name}</div>
                    <div className="text-[8.5px] text-slate-400 font-mono-tabular">
                      {asset.engine.toUpperCase()} • {asset.bpm} BPM
                    </div>
                  </div>
                  <Plus className="w-3 h-3 text-cyan-300 shrink-0 opacity-70 group-hover:opacity-100" />
                </button>
              ))}

              {selectedPickerCategory === 'Patterns' && stepPatterns.map((pattern) => (
                <button key={pattern.id} type="button" aria-label={`Place pattern ${pattern.name} at playhead`}
                  onClick={() => addPlaylistClip({
                    id: crypto.randomUUID(),
                    type: 'pattern',
                    patternId: pattern.id,
                    name: pattern.name,
                    startBar: Math.max(1, Math.min(totalBars - 1, Math.floor(currentBar))),
                    lengthBars: 2,
                    color: '#18d8f0',
                    trackId: tracks.find((track) => !track.isAutomation)?.id ?? 1,
                  })}
                  className="w-full rounded border border-cyan-400/40 bg-cyan-500/10 px-2 py-1.5 text-left text-[10px] text-cyan-100 hover:bg-cyan-500/20">
                  {pattern.name} · 2 bars
                </button>
              ))}

              {filteredPickerItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleDropPickerItem(item)}
                  className="w-full px-2 py-1.5 rounded bg-[#141c2c] hover:bg-[#1b263d] border border-white/5 hover:border-white/15 text-left flex items-center gap-2 transition-colors cursor-pointer"
                  title="Click to insert clip at playhead"
                >
                  <span className="w-1.5 h-4 rounded-sm shrink-0" style={{ backgroundColor: item.color }} />
                  <span className="text-[10px] text-slate-200 truncate flex-1">{item.name}</span>
                  <Plus className="w-3 h-3 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>}
          </aside>

          {/* Right Arrangement Workspace */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0">
            {/* Playlist Sub Toolbar */}
            <div className="production-playlist-tools min-h-8 px-2 py-1 bg-[#131a29] border-b border-white/10 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 shrink-0" role="group" aria-label="Playlist tools">
              <div className="min-w-0 flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'draw', label: 'Draw clip', icon: Pencil },
                    { id: 'paint', label: 'Paint clip', icon: Paintbrush },
                    { id: 'slice', label: 'Slice clip', icon: Scissors },
                    { id: 'mute', label: 'Mute clip', icon: VolumeX },
                    { id: 'select', label: 'Select clip', icon: MousePointer2 },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    aria-label={label}
                    onClick={() => {setSlideTool(false);setStretchTool(false);setPlaylistTool(id);}}
                    className={`w-6 h-6 rounded flex items-center justify-center cursor-pointer transition-colors ${
                      playlistTool === id
                        ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/60'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                ))}
                <button type="button" aria-pressed={stretchTool} aria-label="Stretch audio" title="Stretch audio · Shift+M"
                  onClick={()=>{setSlideTool(false);setStretchTool(!stretchTool);}}
                  className={`inline-flex h-6 items-center gap-1 rounded px-1.5 text-[10px] focus-visible:outline ${stretchTool?'bg-teal-400 text-slate-950':'text-teal-200 hover:bg-white/10'}`}>
                  <MoveHorizontal size={13} aria-hidden="true"/>Stretch
                </button>
                <button type="button" aria-pressed={slideTool} aria-label="Slide clip content" title="Slide trimmed audio content · Shift+S"
                  onClick={()=>{setStretchTool(false);setSlideTool(!slideTool);}}
                  className={`rounded px-1.5 text-[10px] focus-visible:outline ${slideTool?'bg-teal-400 text-slate-950':'text-teal-200'}`}>Slide</button>
                <button type="button" aria-pressed={globalStretch} aria-label="Stretch all audio clips"
                  onClick={()=>useDawStore.getState().setGlobalStretch(!globalStretch)}
                  className={`rounded px-1.5 text-[10px] focus-visible:outline ${globalStretch?'bg-teal-400 text-slate-950':'text-teal-200'}`} title="Global pitch-preserving override">Stretch all</button>
                <div className="w-px h-4 bg-white/10 mx-1" />
                <button
                  type="button"
                  aria-label="Zoom out timeline"
                  onClick={() => setPlaylistZoom(playlistZoom - 0.15)}
                  className="w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Zoom in timeline"
                  onClick={() => setPlaylistZoom(playlistZoom + 0.15)}
                  className="w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="hidden text-[10px] text-slate-400 sm:flex items-center gap-2">
                <Box className="w-3 h-3 text-cyan-400" />
                <span className="hidden sm:inline">Drag clips to move • Drag automation dots to shape live DSP</span>
              </div>
            </div>

            {/* Track Headers + Timeline Scroll Area */}
            <div className="flex-1 flex min-h-0 overflow-hidden">
              {/* Left 18 Track Headers */}
              <div className="w-[62px] sm:w-[150px] lg:w-[186px] shrink-0 bg-[#111725] border-r border-white/10 overflow-y-hidden flex flex-col">
                <div className="h-9 border-b border-white/10 px-2 flex items-center text-[9.5px] font-mono-tabular text-slate-400 uppercase tracking-wider shrink-0">
                  <span className="sm:hidden">Sporen</span><span className="hidden sm:inline">{tracks.length} Tracks</span>
                </div>
                <div ref={trackScrollRef} onScroll={(e) => syncRows(e.currentTarget, timelineRef.current)} className="flex-1 overflow-y-auto">
                  {tempoAutomation&&<TempoLaneHeader automation={tempoAutomation}/>}
                  {tracks.map((track) => {
                    const lvl = Math.min(1, meterLevels[track.mixerInsert] || 0);
                    return (
                      <div
                        key={track.id}
                        onContextMenu={e=>{e.preventDefault();setActions(track.id)}}
                        style={{ height: ROW_HEIGHT }}
                        className={`flex items-center border-b border-white/5 pr-1.5 transition-colors ${
                          track.muted ? 'opacity-45' : 'hover:bg-white/[0.03]'
                        }`}
                      >
                        <button type="button" aria-label={'Track actions '+track.name} onClick={()=>setActions(track.id)}
                          className="w-5 h-full flex items-center justify-center text-[10px] font-bold font-mono-tabular text-[#0b0f17] shrink-0"
                          style={{ backgroundColor: track.color }}
                        >
                          {track.numberLabel}
                        </button>
                        <div className="flex-1 min-w-0 px-1.5 flex flex-col justify-center">
                          <div className="flex items-center justify-between gap-1">
                            <button type="button" onClick={()=>setActions(track.id)} className="text-[9px] font-bold tracking-wide text-slate-100 truncate">
                              {track.name}
                            </button>
                            <TrackIcon icon={track.icon} color={track.color} />
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <button
                              type="button"
                              aria-label={`Mute ${track.name}`}
                              aria-pressed={track.muted}
                              onClick={() => toggleTrackMute(track.id)}
                              className={`w-6 h-4 shrink-0 rounded-full flex items-center justify-center cursor-pointer ${
                                track.muted ? 'bg-slate-700 text-slate-400' : 'bg-emerald-400/20 text-emerald-400'
                              }`}
                            >
                              {track.muted ? (
                                <VolumeX className="w-2 h-2" />
                              ) : (
                                <Volume2 className="w-2 h-2" />
                              )}
                            </button>
                            <div className="flex-1 h-1.5 bg-[#090d14] rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all duration-75"
                                style={{
                                  width: `${Math.max(12, Math.round(lvl * 100))}%`,
                                  backgroundColor: track.color,
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right Scrollable Timeline Grid */}
              <div
                ref={timelineRef}
                onPointerDown={(e)=>{if(e.target instanceof Element&&!e.target.closest('[data-playlist-clip], button, [role="slider"]')){pane.current?.focus({preventScroll:true});setSelectedIds(new Set());}}}
                onScroll={(e) => syncRows(e.currentTarget, trackScrollRef.current)}
                onPointerMove={handleTimelinePointerMove}
                onPointerUp={handleTimelinePointerUp}
                onPointerLeave={handleTimelinePointerUp}
                className="flex-1 overflow-auto relative bg-[#0c111b]"
              >
                <div style={{ width: timelineWidth, minHeight: 36 + tracks.length * ROW_HEIGHT + (tempoAutomation?TEMPO_LANE_HEIGHT:0) }} className="relative">
                  {/* Bar Ruler & Section Markers */}
                  <div
                    onClick={handleRulerSeek}
                    className="sticky top-0 z-20 h-9 bg-[#121928]/95 border-b border-white/10 cursor-pointer select-none"
                  >
                    {/* Bar numbers every 4 bars */}
                    {Array.from({ length: Math.ceil(totalBars / (4*rulerMeasure)) }).map((_, i) => {
                      const bar = i * 4 + 1;
                      return (
                        <div
                          key={bar}
                          style={{ left: (bar - 1) * barWidth * rulerMeasure }}
                          className="absolute top-0.5 text-[9px] font-mono-tabular text-slate-400 pl-1 border-l border-white/10 h-4"
                        >
                          {bar}
                        </div>
                      );
                    })}
                    {/* Named Section Markers */}
                    {(hasStarter ? STARTER_MARKERS : SECTION_MARKERS).map((m) => (
                      <div
                        key={m.bar}
                        style={{ left: (m.bar - 1) * barWidth }}
                        className={`absolute bottom-0.5 pl-1 text-[8.5px] font-bold tracking-wider uppercase whitespace-nowrap flex items-center gap-1 ${
                          m.highlight ? 'text-orange-400' : 'text-slate-300/90'
                        }`}
                      >
                        <span className="text-[7px]">▸</span>
                        <span>{m.label}</span>
                      </div>
                    ))}
                  </div>

                  {/* Vertical Bar Grid Lines */}
                  <div className="absolute inset-0 top-9 pointer-events-none">
                    {Array.from({ length: Math.ceil(totalBars/rulerMeasure) }).map((_, idx) => (
                      <div
                        key={idx}
                        style={{ left: idx * barWidth * rulerMeasure }}
                        className={`absolute top-0 bottom-0 border-l ${
                          idx % 4 === 0 ? 'border-white/[0.08]' : 'border-white/[0.03]'
                        }`}
                      />
                    ))}
                  </div>

                  {tempoAutomation&&<TempoLane automation={tempoAutomation} width={timelineWidth} barWidth={barWidth}/>}
                  {/* Track Lanes & Clips */}
                  {tracks.map((track) => {
                    const rowClips = clips.filter((c) => c.trackId === track.id);
                    return (
                      <div
                        key={track.id}
                        data-spliced-lane={track.isAutomation ? undefined : track.id}
                        style={{ height: ROW_HEIGHT }}
                        className={'relative border-b border-white/[0.05] ' + (sampleTarget?.trackId === track.id ? 'bg-teal-400/10' : '')}
                      >
                        {sampleTarget?.trackId === track.id && <div aria-hidden className="pointer-events-none absolute inset-y-0 z-10 rounded-sm border-l-2 border-teal-300 bg-teal-300/25" style={{ left: (sampleTarget.bar - 1) * barWidth, width: barWidth }} />}
                        {track.isAutomation && renderAutomationTrack(track)}
                        {rowClips.map((clip) => {
                          const left = (clip.startBar - 1) * barWidth;
                          const clipBars=visualAudioLength(clip,map,globalStretch);
                          const width = Math.max(12, clipBars * barWidth - 2);
                          const mode=audioMode(clip,globalStretch);
                          const showMenu=(x:number,y:number)=>{
                            setClipBpm(clip.sourceBpm===undefined?'':String(Math.round(clip.sourceBpm*100)/100));
                            setStretchMenu({id:clip.id,x:Math.max(4,Math.min(window.innerWidth-226,x)),y:Math.max(4,Math.min(window.innerHeight-395,y))});
                          };
                          return (
                            <div
                              key={clip.id}
                              data-playlist-clip={clip.id}
                              onClick={(e) => {if(stretchTool||slideTool){e.stopPropagation();return;}handleClipClick(e, clip);}}
                              tabIndex={0}
                              aria-label={clip.name+(selectedIds.has(clip.id)?' · selected':'')}
                              data-selected={selectedIds.has(clip.id)||undefined}
                              onContextMenu={clip.type==='audio'?e=>{e.preventDefault();e.stopPropagation();showMenu(e.clientX,e.clientY);}:undefined}
                              onKeyDown={clip.type==='audio'?e=>{
                                if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){
                                  e.preventDefault();e.stopPropagation();const r=e.currentTarget.getBoundingClientRect();showMenu(r.left,r.bottom);
                                }
                              }:undefined}
                              onDoubleClick={(e) => {
                                if (stretchTool || slideTool || (playlistTool !== 'draw' && playlistTool !== 'select')) return;
                                e.stopPropagation();
                                const state = useDawStore.getState();
                                if (clip.midi) {
                                  useDawStore.setState({selectedMidiClipId:clip.id,selectedMixerChannelId:track.mixerInsert});
                                  state.setActiveView('pianoRoll');
                                } else if (clip.pianoRoll) {
                                  useDawStore.setState({selectedMidiClipId:'native',selectedMixerChannelId:track.mixerInsert});
                                  state.setActiveView('pianoRoll');
                                }
                                else if (clip.patternId && state.loadStepPattern(clip.patternId)) state.setActiveView('channelRack');
                              }}
                              onPointerDown={(e) => {
                                if (e.button!==0) return;
                                e.currentTarget.focus({preventScroll:true});
                                if(e.shiftKey){e.stopPropagation();setSelectedIds(ids=>{const next=new Set(ids);if(!next.delete(clip.id))next.add(clip.id);return next;});return;}
                                if(!selectedIds.has(clip.id))setSelectedIds(new Set([clip.id]));
                                if(slideTool&&clip.type==='audio'){
                                  e.stopPropagation();
                                  if(!clip.waveformSourceSeconds||clip.waveformSourceSeconds<=sourceSeconds(clip,bpm)+1e-8){setShortcutMessage('Trim this audio clip first to make room for sliding.');return;}
                                  const state=useDawStore.getState();if(state.tempoGesture)return;
                                  e.currentTarget.setPointerCapture(e.pointerId);
                                  slideDrag.current={clip,pointer:e.pointerId,x:e.clientX,bpm,changed:false};state.beginTempoGesture();return;
                                }
                                if (stretchTool || slideTool || (playlistTool !== 'draw' && playlistTool !== 'select')) return;
                                e.stopPropagation();
                                setDraggingClip({
                                  clipId: clip.id,
                                  mode: 'move',
                                  startX: e.clientX,
                                  origBar: clip.startBar,
                                  origLen: clipBars,
                                  origTrackId: clip.trackId,
                                });
                              }}
                              onPointerMove={e=>{
                                const g=slideDrag.current;if(!g||g.pointer!==e.pointerId||g.clip.id!==clip.id)return;
                                e.stopPropagation();
                                const bars=Math.round((e.clientX-g.x)/barWidth*16)/16;
                                const next=slidePlaylistAudio(g.clip,g.bpm,bars);
                                if(next===clip||(next===g.clip&&!g.changed))return;
                                g.changed=true;useDawStore.setState(s=>({playlistClips:s.playlistClips.map(c=>c.id===next.id?next:c)}));
                              }}
                              onPointerUp={e=>{
                                const g=slideDrag.current;if(!g||g.pointer!==e.pointerId)return;
                                e.stopPropagation();slideDrag.current=null;useDawStore.getState().endTempoGesture();
                              }}
                              onLostPointerCapture={e=>{
                                const g=slideDrag.current;if(!g||g.pointer!==e.pointerId)return;slideDrag.current=null;
                                if(g.changed)useDawStore.setState(s=>({playlistClips:s.playlistClips.map(c=>c.id===g.clip.id?g.clip:c)}));
                                useDawStore.getState().cancelTempoGesture();
                              }}
                              style={{
                                left,
                                width,
                                top: 2,
                                height: ROW_HEIGHT - 4,
                                backgroundColor: `${clip.color}22`,
                                borderColor: clip.muted ? 'rgba(148,163,184,0.3)' : `${clip.color}cc`,
                                boxShadow: clip.muted ? 'none' : `inset 0 0 12px ${clip.color}30`,
                              }}
                              className={`absolute rounded-[4px] border overflow-hidden cursor-grab active:cursor-grabbing select-none ${selectedIds.has(clip.id)?'z-10 ring-1 ring-cyan-100':''} ${
                                (track.muted || clip.muted || !lowLightClipInSource(clip,lowLightSource)) ? 'opacity-40 grayscale' : ''
                              }`}
                            >
                              <div
                                className="h-[11px] px-1 flex items-center text-[7.5px] font-bold tracking-wide text-white truncate"
                                style={{ backgroundColor: `${clip.color}66` }}
                              >
                                {clip.type==='audio'&&<button type="button" className="inline-flex items-center gap-0.5 pr-1 shrink-0 focus-visible:outline"
                                  aria-label={`Tempo options for ${clip.name}`} title="Audio sync mode" data-stretch-mode={mode}
                                  onPointerDown={e=>e.stopPropagation()}
                                  onClick={e=>{e.stopPropagation();const r=e.currentTarget.getBoundingClientRect();showMenu(r.left,r.bottom);}}>
                                  <AudioWaveform size={9} aria-hidden="true"/>{mode==='none'?'Free':mode==='resample'?'Resample':mode==='slice'?'Slices':'Stretch'}
                                </button>}
                                <span className="truncate">{clip.name}</span>
                              </div>
                              {/* Clip Content: Waveform or Pattern bars */}
                              <div className="h-[18px] px-0.5 flex items-center gap-[1px] overflow-hidden">
                                {clip.type === 'audio' ? (
                                  <ClipWaveform clip={clip} width={width} bpm={bpm} />
                                ) : (
                                  <div className="w-full h-full relative">
                                    {[0.15, 0.45, 0.72, 0.3, 0.6].map((yPos, idx) => (
                                      <div
                                        key={idx}
                                        className="absolute h-[2.5px] rounded-full"
                                        style={{
                                          left: `${idx * 19 + 3}%`,
                                          width: '15%',
                                          top: `${yPos * 75}%`,
                                          backgroundColor: clip.color,
                                        }}
                                      />
                                    ))}
                                  </div>
                                )}
                              </div>
                              {stretchTool&&clip.type==='audio'&&<span className="pointer-events-none absolute bottom-0 right-3 rounded-sm bg-slate-950/85 px-1 text-[8px] tabular-nums text-teal-200">
                                {Number((clipBars*4).toFixed(2))} beats
                              </span>}
                              {/* Pointer capture keeps dragging alive over adjacent clips. */}
                              {(!slideTool&&(!stretchTool || clip.type==='audio'))&&<div
                                title={stretchTool?'Drag to stretch · Alt+right click to reset':'Resize clip'}
                                onContextMenu={e=>{
                                  if(clip.type!=='audio'||!e.altKey)return;
                                  e.preventDefault();e.stopPropagation();useDawStore.getState().resetClipStretch(clip.id);
                                }}
                                onClick={e=>e.stopPropagation()}
                                onPointerDown={(e) => {
                                  if(e.button!==0)return;
                                  e.stopPropagation();
                                  if(stretchTool){
                                    const state=useDawStore.getState();
                                    if(state.tempoGesture)return;
                                    e.currentTarget.setPointerCapture(e.pointerId);
                                    stretchDrag.current={id:clip.id,pointer:e.pointerId,x:e.clientX,length:clipBars,changed:false};
                                    state.beginTempoGesture();return;
                                  }
                                  setDraggingClip({clipId:clip.id,mode:'resize',startX:e.clientX,origBar:clip.startBar,origLen:clipBars,origTrackId:clip.trackId});
                                }}
                                onPointerMove={e=>{
                                  const g=stretchDrag.current;
                                  if(!g||g.id!==clip.id||g.pointer!==e.pointerId)return;
                                  e.stopPropagation();
                                  const next=stretchClipBars(g.length,e.clientX-g.x,barWidth,clip.startBar,e.altKey);
                                  if(!g.changed&&Math.abs(next-g.length)<1e-8)return;
                                  g.changed=true;useDawStore.getState().stretchClip(g.id,next);
                                }}
                                onPointerUp={e=>{
                                  const g=stretchDrag.current;
                                  if(!g||g.pointer!==e.pointerId)return;
                                  e.stopPropagation();stretchDrag.current=null;
                                  const state=useDawStore.getState();
                                  const current=state.playlistClips.find(c=>c.id===g.id);
                                  if(!current||Math.abs(visualAudioLength(current,map,globalStretch)-g.length)<1e-8)state.cancelTempoGesture();
                                  else state.endTempoGesture();
                                }}
                                onLostPointerCapture={e=>{
                                  if(stretchDrag.current?.pointer!==e.pointerId)return;
                                  stretchDrag.current=null;useDawStore.getState().cancelTempoGesture();
                                }}
                                className={`absolute inset-y-0 right-0 cursor-ew-resize hover:bg-white/40 ${stretchTool?'w-2.5 touch-none border-l border-teal-200/80 bg-teal-300/25':'w-1.5'}`}
                              />}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}

                  {/* Glowing Orange Loop Region Frame (Bar 41 to Bar 61: QUANTUM DROP) */}
                  {loopEnabled && (
                    <div
                      style={{
                        left: (loopStartBar - 1) * barWidth,
                        width: (loopEndBar - loopStartBar) * barWidth,
                        top: 2,
                        height: 34 + tracks.length * ROW_HEIGHT,
                      }}
                      className="absolute pointer-events-none z-20 rounded-md border-2 border-orange-500/85 shadow-[0_0_22px_rgba(255,107,43,0.4),inset_0_0_26px_rgba(255,107,43,0.12)]"
                    />
                  )}

                  {/* Neon Lime Green Playhead */}
                  <div
                    data-testid="playlist-playhead"
                    style={{
                      left: (currentBar - 1) * barWidth,
                      top: 0,
                      height: 36 + tracks.length * ROW_HEIGHT,
                    }}
                    className="absolute z-30 w-[2px] bg-[#52ff5a] shadow-[0_0_12px_#52ff5a] pointer-events-none"
                  >
                    <div className="w-0 h-0 border-l-[5px] border-r-[5px] border-t-[7px] border-l-transparent border-r-transparent border-t-[#52ff5a] -ml-[4px]" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      {stretchMenu&&chosenAudio&&<div className="fixed inset-0 z-[70]" onPointerDown={()=>setStretchMenu(null)}>
        <div role="dialog" aria-label="Audio clip tempo" onPointerDown={e=>e.stopPropagation()}
          className="fixed w-52 max-h-[92dvh] overflow-y-auto space-y-1 rounded-lg border border-teal-500/60 bg-slate-950 p-2 text-sm text-slate-100 shadow-xl"
          style={{left:stretchMenu.x,top:stretchMenu.y}}>
          <label className="flex justify-between gap-2 text-xs">Source BPM
            <input autoFocus aria-label="Audio source BPM" type="number" min={10} max={522} step="any" value={clipBpm}
              onChange={e=>setClipBpm(e.currentTarget.value)} className="w-20 rounded bg-slate-800 px-1"/>
          </label>
          <button type="button" className="block rounded bg-teal-800 px-2 py-1 text-left" onClick={()=>{
            if(clipBpm.trim()&&clampBpm(clipBpm)===undefined)return;
            useDawStore.getState().fitClipTempo(chosenAudio.id,clampBpm(clipBpm));setStretchMenu(null);
          }}>Fit to tempo</button>
          {editPitch&&chosenAudio.audioAssetId?.startsWith('playlist:')&&<button type="button" className="block rounded px-2 py-1 text-left hover:bg-teal-900" onClick={()=>{setStretchMenu(null);editPitch('jd-key|'+chosenAudio.id)}}>JD Suite · Key & BPM</button>}
          {editPitch&&chosenAudio.audioAssetId?.startsWith('playlist:')&&[['jd-echo','Echo Throw · mark word'],['jd-grid','Stop Before Drop']].map(([key,title])=><button key={key} type="button" className="block rounded px-2 py-1 text-left hover:bg-teal-900" onClick={()=>{setStretchMenu(null);editPitch(key+'|'+chosenAudio.id)}}>{title}</button>)}
          {editPitch&&chosenAudio.audioAssetId?.startsWith('playlist:')&&<button type="button" className="block rounded px-2 py-1 text-left hover:bg-teal-900" onClick={()=>{setStretchMenu(null);editPitch(chosenAudio.id)}}>Edit Pitch</button>}
          {chosenAudio.stretchReset&&<button type="button" className="block rounded px-2 py-1 text-left hover:bg-teal-900" onClick={()=>{useDawStore.getState().resetClipStretch(chosenAudio.id);setStretchMenu(null);}}>Reset stretch</button>}
          {([['none','Free · fixed duration'],['resample','Resample · pitch follows'],['stretch','Stretch · preserve pitch'],['slice','Slice Stretch']] as const).map(([m,label])=>
            <button type="button" key={m} className="block rounded px-2 py-1 text-left hover:bg-teal-900 focus-visible:outline"
              aria-pressed={(chosenAudio.stretchMode??'none')===m}
              onClick={()=>{useDawStore.getState().setClipStretchMode(chosenAudio.id,m as StretchMode);setStretchMenu(null);}}>{label}</button>)}
        </div>
      </div>}
    </div>
  );
};
