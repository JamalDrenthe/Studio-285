import {readVocalAudio} from './storage';
import {readRackSample} from '../audio/localRackSamples';
import {ProjectKeyControl} from '../components/shared/ProjectKeyControl';
import {vocalEvidence} from '../audio/projectKey/project';
import {VocalSharedMixer} from '../components/mixer/VocalSharedMixer';
import {initSharedMixer,reconcileSharedMixer,projectSharedMixer} from '../audio/sharedMixerState';
import {vocalToProduction,productionToVocal} from './sharedArrangement';
import {sourceKey} from '../suite/detector';
import { accountEn } from '../i18n/en';
import { uiEn } from '../i18n/en';
import {followVocalClips} from './anchors';
import {Dock} from "../booth/Dock";
import {useFolded} from '../booth/Stacks';
import {History as EditHistory} from '../booth/History';
import {VocalChain} from '../booth/VocalChain';
import {Commands} from '../booth/Commands';
import {Host} from "../booth/Host";
import {Editor as SuiteEditor} from '../suite/Editor'
import {rackAction,type Request as SuiteRequest} from '../suite/edit'
import {deviceIds,type DeviceId} from '../suite/spec'
import { canRouteStudioKey, editShortcut, readRecordCountIn, writeRecordCountIn } from '../utils/studioShortcuts';
import { clampBpm, PPQN } from '../tempo/tempoMap';
import { getTempoMap } from '../tempo/projectTempo';
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { JdBrandMark } from '../components/shared/JdBrandMark';
import {
  AudioWaveform,
  ChevronDown,
  Circle,
  Cloud,
  Download,
  FolderOpen,
  Import,
  Layers,
  Mic2,
  Menu,
  Timer,
  Minus,
  Music2,
  Pause,
  Play,
  Plus,
  Redo2,
  Save,
  Scissors,
  SkipBack,
  SlidersVertical,
  Square,
  Trash2,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  balance,
  punch,
  db,
  clamp,
  id,
  liveParams,
  measure,
  preset,
  session,
  styles,
  track,
  trackGlueDefaults,
  type TrackPluginId,
  type ClassicSlot,
  validPreset,
  syncFolders, type CycleRange, type TakeFolder, type Take,
  type Clip,
  type Session,
  type Track,
  type Preset,
  type Live,
} from './model';
import { midiOverlayEnd, validateMidiOverlays } from '../utils/midiRows';
import { VocalAudio, decodeVocalFile, end } from './audio';
import { MAX_RACK_SAMPLE_BYTES, MAX_RACK_SAMPLE_SECONDS } from '../audio/localRackSamples';
import {
  packSession, assets, checkSession,
  unpack,
  backup,
  saveMidiBackup,
  floatWav,
  presets,
  recall,
  restore,
  save as saveSession,
  savePreset,
  sessions,
  storeAudio,
} from './storage';
import type { VocalDocument } from '../firebase/studioCloud';
import { AiCommandModal } from '../components/ai/AiCommandModal';
import { StudioMenu, readStudioInputDevice, writeStudioInputDevice, type VocalEntryCommand } from '../components/shared/StudioMenu';
import { PrivateSamplePacks } from '../components/shared/PrivateSamplePacks';
import { dawAudioEngine } from '../audio/DawAudioEngine';
import { Recording, LegacyPanel, LivePanel, Meter, Range, time, tint, Wave } from './Controls';
import type { Loop } from './sections'
import {cycleDefaults,cycleGrid,validCycle} from './cycle'
import {CycleButtons,CycleRail,CycleOptions,CycleRecording,type RecStatus} from './CycleBar'
import {startCycleRun} from './CycleRecorder'
import {isFolder,replaceFolder} from './takes'
import {FolderBadge,FolderLanes,stopAudition} from './FolderLanes'
import {activate,projectComp,source as takeSource} from './compAudio'
import {SessionTools} from './SessionTools'
import {FxPanel} from './pitch/FxPanel';
import { Panel as PitchPanel } from './pitch/Panel';
import { TuneXWindow, type TuneXTargetKind } from './pitch/tunex/TuneXWindow';
import { defaultTuneX } from './pitch/tuneX';
import type { Region } from './regions';
import { WaveEditor } from './WaveEditor';
import { MasterPluginPanel } from './MasterPluginPanel';
import { PluginCatalog, TrackPluginRack, pluginHeading, type ClipPluginId } from './PluginCatalog';
import { editRegion } from './regions';
import { canLoadPrivateStarter, getPrivateStarter } from './privateStarter';
import { readMidiRecovery, recoverMidiMetadata } from './privateMidiRecovery';
import { useDawStore } from '../store/useDawStore';
import { createInstrumentInstance, defaultGroovePatterns, INSTRUMENT_CATALOG } from '../instruments/catalog';
import { InstrumentWindow, type RecordedInstrumentNote } from '../instruments/InstrumentWindow';
import { StudioToolsModal } from '../instruments/StudioToolsModal';
import type { JDInstrumentId, JDInstrumentInstance } from '../instruments/types';
import './vocal.css';
import './cycle.css';

function download(blob: Blob, name: string, extension = '.wav') {
  const url = URL.createObjectURL(blob),
    el = document.createElement('a');
  el.href = url;
  el.download = name + extension;
  el.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
type Mode = 'idle' | 'busy' | 'play' | 'record';
export default function Studio({ produce, initialCommand, initialPitch, initialHubProject, entryAudio }: { initialHubProject?:string; entryAudio?:VocalAudio; initialPitch?:string;  produce: () => void; initialCommand?:VocalEntryCommand }) {
  const [audio] = useState(() => entryAudio ?? new VocalAudio()),
    [p, set] = useState(session),
    [selected, select] = useState(''),
    [cid, pick] = useState('');
  const [mode, setMode] = useState<Mode>('busy'),
    [cursor, seek] = useState(0),
    [status, message] = useState('Opening session…');
  const nativeKeyProject=useDawStore(s=>s.savedProjects.find(x=>x.snapshot.vocalSessionId===p.id)?.snapshot);
  const keyEvidence=useMemo(()=>vocalEvidence(p,nativeKeyProject),[p.clips,p.tracks,p.midiOverlays,nativeKeyProject]);
  const [tab, panel] = useState('Live FX'),
    [zoom, setZoom] = useState(48),
    [input, device] = useState(readStudioInputDevice),
    [devices, inputs] = useState<MediaDeviceInfo[]>([]);
  const [studioMenu, setStudioMenu] = useState(false);
  const showConnections = useDawStore(s=>s.activeModal==='mcpInspector');
  const [hiddenRackFor, setHiddenRackFor] = useState('');
  const pluginCatalog = useRef<HTMLDialogElement>(null);
  const pluginDestination = useRef<TrackPluginId | null>(null);
  const clipPluginLaunch = useRef<(() => void) | null>(null);
  const pluginOpener = useRef<HTMLElement | null>(null);
  const chromeMenu = useRef<HTMLDivElement>(null);
  const menuToggle = useRef<HTMLButtonElement>(null);
  const [chainOpen,guide]=useState(false);
  const [autoVisible,showAuto] = useState(true);
  const [mixerVisible, setMixerVisible] = useState(true);
  const [sharedMixerOpen,setSharedMixerOpen]=useState(false);
  const [sharedFocus,setSharedFocus]=useState<{insertId:number;uid?:string}>();
  useEffect(()=>{const open=(e:Event)=>{setSharedFocus((e as CustomEvent).detail);setSharedMixerOpen(true);};window.addEventListener('jd-open-shared-mixer',open);return()=>window.removeEventListener('jd-open-shared-mixer',open);},[]);
  const mixerToggle = useRef<HTMLButtonElement>(null);
  const mixerHeading = useRef<HTMLHeadingElement>(null);
  const focusMixerOnOpen = useRef(false);
  useEffect(() => {
    if (mixerVisible && focusMixerOnOpen.current) mixerHeading.current?.focus();
    focusMixerOnOpen.current = false;
  }, [mixerVisible]);
  const [masterVisible, setMasterVisible] = useState(false);
  const masterToggle = useRef<HTMLButtonElement>(null);
  const masterHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (masterVisible) masterHeading.current?.focus();
  }, [masterVisible]);
  useEffect(() => {
    if (!studioMenu) return;
    const dismiss = (event: PointerEvent) => {
      if (!chromeMenu.current?.contains(event.target as Node)) setStudioMenu(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [studioMenu]);
  const [toolsOpen,tools]=useState(false)
  const cycleRun=useRef<ReturnType<typeof startCycleRun>|null>(null)
  const stopping=useRef(false)
  const [recStatus,showRec]=useState<RecStatus>()
  const [selectedRegion,setRegion]=useState<Region>()
  const [fullFolder,fullscreen]=useState('')
  const [takePitch,pitchTake]=useState<{folder:TakeFolder;take:Take;source:AudioBuffer}>()
  const [fxPanel,openFx]=useState(false)
  const [pitchPanel,openPitch]=useState<{span?:Region;tune:boolean}>()
  const [tuneXPanel, openTuneX] = useState<{
    trackId: string;
    clipId?: string;
    take?: Take;
    span?: Region;
    view?: 'auto' | 'graph' | 'harmony';
    kind: TuneXTargetKind;
    name: string;
  }>();
  const [instOverlayIdx, setInstOverlayIdx] = useState<number | null>(null);
  const [vocalToolsTab, setVocalToolsTab] = useState<'tuner' | 'fifths' | null>(null);

  function instantiateVocalInstrument(instId: JDInstrumentId = 'jd-electrik-piano') {
    const inst = createInstrumentInstance(instId);
    const existing = p.midiOverlays ?? [];
    const baseName = inst.name;
    let uniqueName = baseName;
    let suffix = 2;
    while (existing.some((o) => o.name === uniqueName)) {
      uniqueName = `${baseName} ${suffix++}`;
    }
    const nextOverlays = [
      ...existing,
      { name: uniqueName, instrument: { ...inst, name: uniqueName }, muted: false, startMs: Math.round(cursor * 1000), notes: [] as [number, number, number, number, number, (1 | undefined)?][] },
    ];
    change({ ...p, midiOverlays: nextOverlays });
    setInstOverlayIdx(nextOverlays.length - 1);
    message(`${uniqueName} toegevoegd in Vocal Studio · Ctrl Z om ongedaan te maken`);
  }

  function openVocalOverlayInstrument(idx: number) {
    const overlays = p.midiOverlays ?? [];
    const target = overlays[idx];
    if (!target) return;
    if (!target.instrument) {
      const def = createInstrumentInstance('jd-electrik-piano');
      change({
        ...p,
        midiOverlays: overlays.map((o, j) => (j === idx ? { ...o, instrument: def } : o)),
      });
    }
    setInstOverlayIdx(idx);
  }

  function updateVocalInstrument(idx: number, nextInst: JDInstrumentInstance) {
    const overlays = p.midiOverlays ?? [];
    if (!overlays[idx]) return;
    change({
      ...p,
      midiOverlays: overlays.map((o, j) =>
        j === idx ? { ...o, instrument: nextInst } : o,
      ),
    });
  }

  function recordVocalInstrumentNotes(idx: number, captured: RecordedInstrumentNote[], inst: JDInstrumentInstance) {
    const overlays = p.midiOverlays ?? [];
    const target = overlays[idx];
    if (!target || !captured.length) return;
    const appended: [number, number, number, number, number][] = captured.map((n) => [
      Math.max(0, Math.min(127, Math.round(n.pitch))),
      0,
      Math.max(1, Math.min(127, Math.round(n.velocity * 127))),
      Math.max(0, Math.min(600000, Math.round(n.startSec * 1000))),
      Math.max(40, Math.min(600000, Math.round(n.durationSec * 1000))),
    ]);
    change({
      ...p,
      midiOverlays: overlays.map((o, j) =>
        j === idx ? { ...o, instrument: inst, notes: [...o.notes, ...appended] } : o,
      ),
    });
    message(`${appended.length} MIDI-noten opgenomen in ${target.name} · Ctrl Z om ongedaan te maken`);
  }

  function commitVocalGrooveToMidi(idx: number, inst: JDInstrumentInstance) {
    const overlays = p.midiOverlays ?? [];
    const target = overlays[idx];
    if (!target) return;
    const slots = inst.groovePatterns ?? defaultGroovePatterns();
    const slot = slots[Math.max(0, Math.min(slots.length - 1, inst.grooveSlot ?? 0))] ?? slots[0];
    const stepMs = Math.round(15000 / p.bpm);
    const generated: [number, number, number, number, number][] = [];
    for (let bar = 0; bar < 2; bar++) {
      for (let step = 0; step < 16; step++) {
        for (const part of ['lead', 'chord', 'bass', 'perc'] as const) {
          const val = slot.steps[part]?.[step] ?? 0;
          if (val <= 0) continue;
          const pitch = part === 'perc' ? (val === 1 ? 36 : val === 2 ? 42 : 38) : Math.max(0, Math.min(127, val));
          const startMs = Math.max(0, Math.min(600000, (bar * 16 + step) * stepMs));
          const durMs = Math.max(40, Math.round(stepMs * (part === 'chord' ? 2 : part === 'perc' ? 0.5 : 1)));
          const intervals = part === 'chord' ? [0, 3, 7] : [0];
          const velocity = part === 'perc' ? (val === 2 ? 57 : 86) : part === 'chord' ? 63 : 108;
          for (const interval of intervals) generated.push([Math.min(127,pitch+interval), part === 'perc' ? 9 : 0, velocity, startMs, durMs]);
        }
      }
    }
    if (!generated.length) return;
    change({
      ...p,
      midiOverlays: overlays.map((o, j) =>
        j === idx ? { ...o, instrument: inst, notes: [...o.notes, ...generated] } : o,
      ),
    });
    message(`ChipGroove Pattern ${slot.name} (${generated.length} noten) opgeslagen in ${target.name}.`);
  }
  const [suitePanel,suite]=useState<SuiteRequest>()
  const requestedPitch=useRef(initialPitch)
  const [editing, showEditor] = useState(false);
  const [checking, check] = useState(false);
  const [armedId, setArmedId] = useState('');
  const [monitorId, setMonitorId] = useState('');
  const [monitorBusy, setMonitorBusy] = useState(false);
  const recordingTarget = useRef<Track | null>(null);
  const [count, setCount] = useState(readRecordCountIn),
    [snap, grid] = useState(false),
    [writing, setWriting] = useState('');
  const waiting=useRef<AbortController|null>(null);
  const startedByShortcut=useRef(false);
  function setCountBars(n:0|1|2) {
    setCount(n>0);writeRecordCountIn(n>0);
    if(p.cycle||n===2)setCycle({...range,countIn:n,preRoll:n>0&&range.preRoll});
  }
  const leadIn=(value:boolean)=>setCountBars(value?1:0);
  const [ownerUid, setOwnerUid] = useState('');
  const [backupAccess,setBackupAccess]=useState<{uid:string;allowed:boolean;used?:number;limit?:number}|null>(null);
  const [user, account] = useState(''),
    [cloud, docs] = useState<VocalDocument[]>([]),
    [rights, consent] = useState(false);
  const [projects, list] = useState<Session[]>([]),
    [saved, catalog] = useState<{ name: string; mix: Preset }[]>([]),
    [title, name] = useState('My vocal');
  const [autoDb, level] = useState(0),
    [offset, latency] = useState(0);
  const [historyOpen,showHistory]=useState(false);
  const editLabels=useRef(new WeakMap<Session,string>());
  const history = useRef<Session[]>([]),
    future = useRef<Session[]>([]),
    last = useRef(0),
    current = useRef(p);
  const untouchedStarter = useRef<Session | null>(null);
  const starterAttempt = useRef('');
  const midiRecovery = useRef<{uid:string; id:string; name:string; docs:ReturnType<typeof readMidiRecovery>} | null>(null);
  const currentOwner = useRef('');
  const appliedMidiRecoveries = useRef(new Set<string>());
  const [midiSwitch, setMidiSwitch] = useState<'pending' | 'unavailable' | null>(null);
  const midiSwitchDecision = useRef<((decision: 'without' | 'cancel') => void) | null>(null);
  useEffect(() => () => midiSwitchDecision.current?.('cancel'), []);
  const requestMidiRecovery = (next:Session) => {
    const owner = currentOwner.current;
    const existing = midiRecovery.current;
    if (existing?.uid===owner && existing.id===next.id && existing.name===next.name) return existing.docs;
    const docs=readMidiRecovery(owner,next.name);
    midiRecovery.current={uid:owner,id:next.id,name:next.name,docs};
    void docs.catch(()=>{if(midiRecovery.current?.docs===docs) midiRecovery.current=null;});
    return docs;
  };
  const existingProductionMidi = (next:Session) => useDawStore.getState().savedProjects.some(project=>
    project.snapshot.vocalSessionId===next.id&&project.snapshot.playlistClips.some(clip=>clip.midi));
  const shouldRecoverMidi = (next:Session) =>
    !!currentOwner.current&&next.midiOverlays===undefined&&next.clips.length>0&&!appliedMidiRecoveries.current.has(next.id)&&
    next!==untouchedStarter.current&&!existingProductionMidi(next);
  const zipInput = useRef<HTMLInputElement>(null);
  const archive = useRef<HTMLInputElement>(null),
    dialog = useRef<HTMLDialogElement>(null),
    file = useRef<HTMLInputElement>(null),
    lane = useRef<HTMLDivElement>(null),
    relink = useRef('');
  const t = p.tracks.find((t) => t.id === selected) ?? p.tracks[0],
    m = t.mix,
    c = p.clips.find((c) => c.id === cid && c.track === t.id);
  const src = c && audio.assets.get(c.asset);
  const foldedSources=useFolded(p.suite?.stacks);
  const foldedInsert=(insert:number|undefined)=>{
    const channel=p.sharedMixer?.channels.find(c=>c.id===insert);
    return !!channel&&foldedSources.has(sourceKey(channel));
  };
  const rackVisible = !!t.plugins?.length && hiddenRackFor !== t.id;
  const armed = p.tracks.find(track => track.id === armedId);
  const recordTarget = armed ?? t;
  const running = mode === 'record' || mode === 'play',
    locked = mode === 'busy' || mode === 'record';
  const timelineTempo=getTempoMap({...p.productionTempo,bpm:p.bpm});
  const midiScale=(p.midiGridBpm??p.bpm)*PPQN/60;
  const range=p.cycle??cycleDefaults(p,cursor,count);
  const gridMap=cycleGrid(p), seconds=gridMap.seconds(gridMap.bar);
  const duration=Math.max(32,end(p)+seconds,cursor+seconds,(p.cycle?.end??0)+seconds,...(p.takeFolders??[]).map(f=>f.end));
  const bars=Math.ceil(gridMap.ticks(duration)/gridMap.bar);
  const width=gridMap.seconds(bars*gridMap.bar)*zoom;
  const activeFolder=p.takeFolders?.find(f=>f.clipId===c?.id);
  const gridStep=Math.max(1,Math.ceil(bars/1200));
  const barWidths=Array.from({length:Math.ceil(bars/gridStep)},(_,i)=>(
    gridMap.seconds(Math.min((i+1)*gridStep,bars)*gridMap.bar)-gridMap.seconds(i*gridStep*gridMap.bar))*zoom);
  function setCycle(value:CycleRange){
    if(!validCycle(value))return message('Choose a cycle from 10 ms to 9:50 within the 20 minute timeline.');
    change({...p,cycle:value});
    if(value.enabled)seek(value.start);
  }
  function toggleCycle(){
    setCycle({...range,enabled:!range.enabled});
  }
  function toggleClick(){
    change({...p,productionTempo:{...p.productionTempo,metronomeEnabled:!p.productionTempo?.metronomeEnabled}});
  }
  function focusCycle(r:CycleRange,trackId:string){
    const scroller=lane.current;
    if(!scroller)return;
    const gutter=scroller.querySelector('.v-audio-header')?.clientWidth??200;
    const available=Math.max(64,scroller.clientWidth-gutter-24);
    const scale=clamp(available/(r.end-r.start),.1,600);
    setZoom(scale);
    requestAnimationFrame(()=>{
      scroller.scrollLeft=Math.max(0,r.start*scale-12);
      const row=Array.from(scroller.querySelectorAll<HTMLElement>('.v-track')).find(el=>el.dataset.track===trackId);
      if(row)scroller.scrollTop=Math.max(0,row.offsetTop-64);
    });
  }
  const error = (e: unknown) => message(e instanceof Error ? e.message || e.name : String(e));
  function change(next: Session, group = false, label?:string) {
    try{next=reconcileSharedMixer(current.current,followVocalClips(current.current,syncFolders(next)));}catch(e){error(e);return;}
    if(label)editLabels.current.set(next,label);
    if(next.takeFolders?.some(f=>f.end>1200.0001)){
      message('Keep the full take folder within the 20 minute timeline.');return;
    }
    if (!group || performance.now() - last.current > 450)
      history.current = [...history.current.slice(-69), current.current];
    last.current = group ? performance.now() : 0;
    future.current = [];
    current.current = next;
    set(next);
  }
  function toggleFolder(f:TakeFolder){
    if(locked)return;
    const updated={...f,expanded:!f.expanded};
    select(f.track);pick(f.clipId);
    change(replaceFolder(p,updated));
  }
  const coldComps=useRef(new Set<string>());
  function saveFolder(next:Session,f:TakeFolder){
    if(current.current!==p||cycleRun.current)throw Error('The session changed during the edit. Try again.');
    checkSession(next);
    const old=p.clips.find(c=>c.id===f.clipId)?.asset;
    if(old&&!next.clips.some(c=>c.asset===old)&&!unpersisted.current.has(old)){
      // Undo stores recipes, not a decoded waveform for every swipe.
      coldComps.current.add(old);
      audio.assets.delete(old);
    }
    change(next);select(f.track);pick(f.clipId);
  }
  function more(f:TakeFolder){
    setArmedId(f.track);select(f.track);pick(f.clipId);
    void play(true,f.start,p,false,{start:f.start,length:f.end-f.start,passes:range.passes},p.tracks.find(x=>x.id===f.track));
  }
  function undo(redo = false) {
    const [a, b] = redo ? [future, history] : [history, future];
    const next = a.current.at(-1);
    if (next) {
      const keys=next.clips.map(c=>c.asset).filter(k=>coldComps.current.has(k)&&!audio.assets.has(k));
      if(keys.length){
        void Promise.all(keys.map(async k=>[k,await takeSource(audio.assets,k)] as const)).then(entries=>{
          if(current.current!==p||a.current.at(-1)!==next)return;
          for(const [k,b] of entries)audio.assets.set(k,b);
          undo(redo);
        }).catch(error);
        return;
      }
      stopAudition(audio);
      a.current.pop();
      b.current.push(p);
      if (!next.clips.some((x) => x.track === t.id && x.id === cid)) {
        const track = next.tracks.find((a) => a.id === t.id) ?? next.tracks[0];
        const candidates = next.clips.filter((x) => x.track === track.id);
        const focus =
          candidates.find((x) => !x.muted && x.start <= cursor && x.start + x.length > cursor) ??
          candidates.find((x) => !x.muted) ??
          candidates[0];
        select(track.id);
        pick(focus?.id ?? '');
      }
      current.current = next;
      set(next);
      last.current = 0;
    }
  }
  function update(partial: Partial<Track>, target = t, group = false) {
    change({ ...p, tracks: p.tracks.map((a) => (a === target ? { ...a, ...partial } : a)) }, group);
  }
  const mix = (patch: Partial<Preset>) => update({ mix: { ...m, ...patch } }, t, !!patch.live);
  const edit = (patch: Partial<Clip>, group = true) => {
    if(activeFolder&&(patch.length!==undefined||patch.offset!==undefined)){
      if(isFolder(activeFolder))return message('Flatten the comp first to trim individual regions.');
      // A single, trimmed take becomes an ordinary clip.
      change({...p,takeFolders:p.takeFolders?.filter(f=>f!==activeFolder),clips:p.clips.map(x=>x===c?{...x,...patch}:x)},group);
      return;
    }
    if(activeFolder&&patch.muted===false){change(activate(p,activeFolder));return}
    change({ ...p, clips: p.clips.map((a) => (a === c ? { ...a, ...patch } : a)) }, group);
  };
  function choose(a: Track) {
    select(a.id);
    pick(
      [...p.clips].reverse().find((b) => b.track === a.id && !b.muted)?.id ??
        p.clips.find((b) => b.track === a.id)?.id ??
        '',
    );
  }
  // A metadata-only save would replace the last recoverable version with dangling clip references.
  const unpersisted = useRef(new Set<string>());
  async function save(next: Session, retryAudio = true) {
    for (const asset of unpersisted.current) {
      if (!assets(next).includes(asset)) continue;
      const source = audio.assets.get(asset);
      if (retryAudio && source) {
        try {
          await storeAudio(asset, source);
          unpersisted.current.delete(asset);
          continue;
        } catch {
          // Keep the entire take available for a session download and another save attempt.
        }
      }
      throw Error('Audio unsaved · download session or free space and retry Save');
    }
    if (next !== untouchedStarter.current) await saveSession(next);
  }
  useEffect(()=>consent(false),[p.id]);
  async function open(next: Session, lib = undefined as Awaited<ReturnType<typeof restore>> | undefined) {
    next=projectSharedMixer(next);
    lib ??= await restore(next);
    audio.stopMonitoring();
    setMonitorId('');
    setArmedId('');
    setHiddenRackFor('');
    unpersisted.current.clear();
    coldComps.current.clear();
    audio.assets = lib;
    setRegion(undefined);fullscreen('');pitchTake(undefined);stopAudition(audio);
    audio.cache.clear();
    history.current = [];
    future.current = [];
    current.current = next;
    set(next);
    select(next.tracks[0].id);
    pick(next.clips.find((a) => a.track === next.tracks[0].id && !a.muted)?.id ?? '');
    seek(0);
    openPitch(undefined)
    const [prefix,chosen]=requestedPitch.current?.split('|')??[]
    const request=next.clips.find(x=>x.id===(chosen??prefix))
    if(request){select(request.track);pick(request.id);seek(request.start);if(chosen&&prefix==='jd-echo')showEditor(true);else if(chosen&&deviceIds.includes(prefix as DeviceId))suite({id:prefix as DeviceId,span:prefix==='jd-grid'?{start:0,end:request.length}:undefined});else openPitch({tune:false});requestedPitch.current=undefined}
    message(next.clips.some((a) => !lib.has(a.asset)) ? 'Missing audio · select a clip to relink' : 'Ready');
    dialog.current?.close();
  }
  async function run(fn: () => Promise<void>) {
    setMode('busy');
    try {
      await fn();
    } catch (e) {
      error(e);
    } finally {
      setMode('idle');
    }
  }
  async function refresh() {
    list(await sessions());
    catalog(await presets());
  }
  function enumerate() {
    navigator.mediaDevices
      ?.enumerateDevices()
      .then((d) => inputs(d.filter((x) => x.kind === 'audioinput')))
      .catch(() => {});
  }
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (mode !== 'record' && writing !== 'Save failed' && writing !== 'Saving…') return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [mode, writing]);
  useEffect(() => {
    audio.progress = message;
    enumerate();
    navigator.mediaDevices?.addEventListener('devicechange', enumerate);
    let active = true;
    let unwatch = () => {};
    import('../firebase/studioCloud')
      .then(({ watchStudioAccount }) => {
        if (active)
          unwatch = watchStudioAccount((a) => {
            account(a?.uid ?? '');
            currentOwner.current = canLoadPrivateStarter(a) ? a!.uid : '';
            setOwnerUid(currentOwner.current);
            docs([]);
            setBackupAccess(null);
            consent(false);
          });
      })
      .catch(() => message('Cloud unavailable · local sessions only'));
    void run(async () => {
      await refresh();
      const recent = (await sessions()).find((x) => x.id === localStorage.getItem('vocal.last'));
      if (recent) await open(recent);
      else message('Ready');
      setReady(true);
    });
    return () => {
      active = false;
      navigator.mediaDevices?.removeEventListener('devicechange', enumerate);
      unwatch();
      waiting.current?.abort();
      void audio.stop();
      void audio.ctx?.close();
    };
  }, []);
  useEffect(() => {
    if (!ownerUid) {
      starterAttempt.current = '';
      if (current.current === untouchedStarter.current) {
        untouchedStarter.current = null;
        void audio.stop();
        setMode('idle');
        void open(session());
      }
      return;
    }
    if (!ready || mode !== 'idle' || starterAttempt.current === ownerUid) return;
    const before = current.current;
    if (before.clips.length || before.name !== 'Midnight Session' || history.current.length || dialog.current?.open) return;
    let active = true;
    message('Opening private starter…');
    void getPrivateStarter(ownerUid).then(async (starter) => {
      if (!active || current.current !== before || dialog.current?.open) return;
      starterAttempt.current = ownerUid;
      if (!starter) { message('Ready'); return; }
      untouchedStarter.current = starter.project;
      await open(starter.project, starter.library);
    }).catch(() => {
      if (active && current.current === before) {
        starterAttempt.current = ownerUid;
        message('Private starter unavailable · your sessions are unchanged');
      }
    });
    return () => { active = false; };
  }, [ready, ownerUid, mode]);
  useEffect(() => {
    if (!ready || mode!=='idle' || !shouldRecoverMidi(p)) return;
    let active=true;
    const owner=currentOwner.current;
    void requestMidiRecovery(p).then(docs=>{
      const latest=current.current;
      if(!active||owner!==currentOwner.current||latest.id!==p.id||latest.name!==p.name||!shouldRecoverMidi(latest)) return;
      const next=recoverMidiMetadata(latest,docs);
      if(!next) return;
      appliedMidiRecoveries.current.add(next.id);
      change(next);
      message('MIDI recovered from private backup. Your WAV clips are unchanged.');
    }).catch(()=>{ /* Keep the local copy usable when cloud metadata is unavailable. */ });
    return ()=>{active=false;};
  }, [ready,mode,p.id,p.name,p.midiOverlays,ownerUid]);
  useEffect(() => {
    if (!ready || p === untouchedStarter.current || cycleRun.current) return;
    setWriting('Saving…');
    void save(p, false)
      .then(() => {
        if (current.current === p) setWriting('Saved locally');
      })
      .catch((e) => {
        if (current.current !== p) return;
        setWriting('Save failed');
        error(e);
      });
  }, [p, ready, !!recStatus]);
  useEffect(() => {
    audio.sync(p);
  }, [p]);
  const projection = (p.takeFolders??[]).map(f=>{
    const clip=p.clips.find(c=>c.id===f.clipId);
    return [clip?.asset,clip?.muted].join('/');
  }).join('|');
  useEffect(()=>{
    if(mode!=='play')return;
    if(p.cycle?.enabled)void audio.refreshCycle(p,p.cycle).catch(error);
    else {
      const point=audio.position();
      void audio.stop().then(()=>play(false,point,p)).catch(error);
    }
  },[projection]);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      const now = audio.position();
      if (
        (mode === 'play' && now >= audio.until) ||
        (mode === 'record' && (now - audio.from >= 589 && !cycleRun.current || audio.mic?.mediaStream.active === false))
      ) {
        void stop(true);
        return;
      }
      seek(Math.max(0, now));
      if (cycleRun.current||p.cycle?.enabled) return;
      if (lane.current && now * zoom > lane.current.scrollLeft + lane.current.clientWidth - 220)
        lane.current.scrollLeft = Math.max(0, now * zoom - 80);
    }, 35);
    return () => clearInterval(timer);
  }, [running, mode, zoom]);
  async function add(b: AudioBuffer, label: string, target: Track, start: number, recorded = false, skip = 0) {
    if (b.duration > 590 || b.numberOfChannels > 2 || b.duration < 0.01)
      throw Error('Use mono or stereo audio between 10 ms and 9:50');
    const old = relink.current;
    if (old && p.clips.some((x) => x.asset === old && (x.length + x.offset) * (x.vocalFx?.tempo ?? 1) > b.duration + 0.001))
      throw Error('Replacement too short');
    if (old && p.clips.some(x => x.asset === old && x.pitch && Math.abs(x.pitch.length / x.pitch.rate - b.duration) > .002))
      throw Error('Relink the original recording of the same length to preserve pitch edits.');
    const key = id();
    audio.assets.set(key, b);
    let storageError = '';
    try {
      await storeAudio(key, b);
    } catch {
      unpersisted.current.add(key);
      storageError = ' · Storage full — download original now';
    }
    if (old) {
      change({ ...p, clips: p.clips.map((x) => (x.asset === old ? { ...x, asset: key } : x)) });
      message('Relinked' + storageError);
      return;
    }
    const analysis = measure(b.getChannelData(0).subarray(Math.round(skip*b.sampleRate)));
    const clip: Clip = {
      id: id(),
      asset: key,
      track: target.id,
      name: label,
      start,
      offset: skip,
      length: b.duration - skip,
      trim: target.auto ? analysis.trim : 0,
      fadeIn: 0.003,
      fadeOut: 0.008,
      muted: false,
    };
    const clips = recorded ? punch(current.current.clips, clip) : current.current.clips;
    const next = { ...current.current, clips: [...clips, clip] };
    if (!storageError)
      try {
        await save(next, false);
      } catch {
        storageError = ' · Session save failed — download original now';
      }
    change(next);
    pick(clip.id);
    select(target.id);
    seek(start);
    message(
      (analysis.peak < -60
        ? 'Low input'
        : analysis.peak >= -0.1
          ? 'Hot input'
          : 'Peak ' + analysis.peak.toFixed(1) + ' dB') +
        ' · Trim ' +
        clip.trim +
        ' dB' +
        storageError,
    );
  }
  async function load(f: File, target = t, start = cursor, key = '') {
    relink.current = key;
    await add(await decodeVocalFile(f), f.name, target, start);
  }
  function importer(target = t, key = '') {
    relink.current = key;
    choose(target);
    file.current?.click();
  }
  async function toggleMonitor(target: Track) {
    if (locked || monitorBusy) return;
    if (monitorId === target.id) {
      audio.stopMonitoring();
      setMonitorId('');
      message('Monitoring off');
      return;
    }
    setMonitorBusy(true);
    setMonitorId('');
    message('Opening microphone · use headphones');
    try {
      if (await audio.startMonitoring(() => current.current, target.id, input, () => {
        setMonitorId('');
        message('Microphone disconnected');
      })) {
        setMonitorId(target.id);
        enumerate();
        message('Monitoring · ' + target.name + ' · use headphones');
      }
    } catch (e) {
      error(e);
    } finally {
      setMonitorBusy(false);
    }
  }
  async function testMic() {
    audio.stopMonitoring();
    setMonitorId('');
    setMode('busy');
    message('Opening microphone…');
    try {
      await audio.openInput(input);
      enumerate();
      check(true);
    } catch (e) {
      await audio.stop();
      error(e);
      setMode('idle');
    }
  }
  useEffect(() => {
    if (!checking) return;
    let peak = 0;
    const samples = new Float32Array(2048),
      start = Date.now();
    const timer = setInterval(() => {
      audio.input?.getFloatTimeDomainData(samples);
      for (const v of samples) peak = Math.max(peak, Math.abs(v));
      const left = 8 - Math.floor((Date.now() - start) / 1000);
      message(
        'Mic check · ' +
          left +
          ' s · Peak ' +
          db(peak).toFixed(1) +
          ' dB · ' +
          (peak > 0.9 ? 'Reduce input gain' : peak < 0.03 ? 'Low signal' : 'Signal detected'),
      );
      if (left <= 0) check(false);
    }, 60);
    return () => {
      clearInterval(timer);
      void audio.stop();
      setMode('idle');
    };
  }, [checking]);
  async function play(record = false, point = cursor, next = p, waitForInput=false,loop?:Loop,recordOn?:Track) {
    if (mode === 'busy' || monitorBusy) return;
    stopAudition(audio);
    const target = record ? recordOn??recordTarget : null;
    if(loop){
      const chosen={...range,start:loop.start,end:loop.start+loop.length,passes:loop.passes,enabled:true,musical:!recordOn};
      if(!validCycle(chosen))return message('Choose a shorter cycle within the timeline.');
      next={...next,cycle:chosen};
      change(next);
    }
    const cycle=next.cycle?.enabled?next.cycle:undefined;
    if(cycle){
      point=cycle.start;
      seek(point);
      if(target){
        focusCycle(cycle,target.id);
        const capture=startCycleRun({audio,range:cycle,target,shiftMs:offset,current:()=>current.current,
          show:showRec,unpersisted:unpersisted.current,stop:()=>void stop(),
          publish:(session,clipId,first)=>{
            if(first)change(session);
            else {current.current=session;set(session)}
            select(target.id);pick(clipId);
          }});
        cycleRun.current=capture;
      }
    }
    const monitorTake = target !== null && monitorId === target.id;
    if (target) {
      audio.stopMonitoring();
      if (!monitorTake) setMonitorId('');
      recordingTarget.current = target;
      choose(target);
    }
    setMode('busy');
    message(record ? 'Opening input…' : 'Preparing audio…');
    const controller=waitForInput&&!cycle?new AbortController():null;
    waiting.current=controller;
    try {
      const from = !cycle && !record && point >= end(next) && end(next) > 0 ? 0 : point;
      await audio.play(
        next,
        from,
        target ? {track:target,monitor:monitorTake,device:input,leadIn:!cycle&&range.countIn&&!controller?seconds*range.countIn:0,countBars:range.countIn,awaitInput:controller?.signal} : undefined,
        cycle?(cycleRun.current??{range:cycle,shiftMs:0}):undefined,
      );
      enumerate();
      setMode(record ? 'record' : 'play');
      message((record ? 'Recording · ' + target?.name : 'Playback')+(audio.stretchFallback?' · One or more sources use Resample fallback':''));
    } catch (e) {
      await audio.stop();
      setMonitorId('');
      recordingTarget.current = null;
      setMode('idle');
      cycleRun.current=null;showRec(undefined);
      if(controller?.signal.aborted)message('Recording arm cancelled');else error(e);
    } finally { if(waiting.current===controller)waiting.current=null; }
  }
  async function stop(rewind = false) {
    if(stopping.current)return;
    stopping.current=true;
    const capture=cycleRun.current;
    setMode('busy');
    try {
      const target = recordingTarget.current;
      recordingTarget.current = null;
      const b = await audio.stop();
      setMonitorId('');
      if(capture){
        const info=await capture.drain();
        const latest=current.current;
        const f=latest.takeFolders?.find(f=>f.id===capture.folderId);
        if(f&&f.takes.length>1){
          const expanded=replaceFolder(latest,{...f,expanded:true});
          current.current=expanded;set(expanded);
        }
        seek(capture.range.start);
        message(info.error??(info.completed+' complete'+(f?.takes.at(-1)?.partial?' · Partial recovered':'')+' · '+(info.saved===info.completed?'Saved locally':'Saving…')));
      } else if (b && target) {
        // A take shifted before grid zero keeps its original asset and trims the leading delay.
        const skip = Math.max(0, offset / 1000 - audio.from);
        if (b.duration - skip < .01) throw Error('Take too short for Rec shift. Record a longer take.');
        relink.current = '';
        await add(
          b,
          target.name + ' · ' + String(current.current.clips.filter((x) => x.track === target.id).length + 1).padStart(2, '0'),
          target,
          Math.max(0, audio.from - offset / 1000),
          true, skip,
        );
      } else {
        message('Ready');
        if (rewind) {
          seek(0);
          if (lane.current) lane.current.scrollLeft = 0;
        }
      }
    } catch (e) {
      error(e);
    } finally {
      stopping.current=false;cycleRun.current=null;showRec(undefined);
      setMode('idle');
    }
  }
  function autoMix() {
    try {
      const next = balance(p, (c) => {
        const b = audio.assets.get(c.asset);
        if (!b) throw Error('Relink ' + c.name + ' first');
        return b
          .getChannelData(0)
          .subarray(Math.round(c.offset * (c.vocalFx?.tempo??1)*b.sampleRate), Math.round((c.offset + c.length) * (c.vocalFx?.tempo??1)*b.sampleRate));
      });
      change(next);
      message('Auto Mix · clip gain, faders, compression & backing ducking · Ctrl Z to undo');
    } catch (e) {
      error(e);
    }
  }
  function split() {
    if(activeFolder&&isFolder(activeFolder))return message('Use Comp actions → Flatten before splitting a folder.');
    if (!c || cursor <= c.start + 0.01 || cursor >= c.start + c.length - 0.01) return;
    const n = cursor - c.start,
      right = { ...c, id: id(), start: cursor, offset: c.offset + n, length: c.length - n, fadeIn: 0.002 };
    change({
      ...p,
      takeFolders:p.takeFolders?.filter(f=>f!==activeFolder),
      clips: [...p.clips.map((x) => (x === c ? { ...x, length: n, fadeOut: 0.002 } : x)), right],
    });
    pick(right.id);
  }
  function remove() {
    if (c) {
      change({ ...p, clips: p.clips.filter((x) => x !== c) });
      pick('');
    }
  }
  async function toggleAB() {
    const next = {
      ...p,
      tracks: p.tracks.map((x) => (x === t ? { ...t, mix: { ...m, bypass: !m.bypass } } : x)),
    };
    if (running && m.legacy) {
      // The offline rack changes the source itself. Live inserts are switched on the existing graph.
      if (mode === 'record') return;
      await audio.stop();
      setMonitorId('');
      change(next);
      await play(false, cursor, next);
    } else change(next);
  }
  function locate(x: number) {
    const step = snap ? seconds / 16 : 0.001;
    return clamp(Math.round(x / zoom / step) * step, 0, 1199);
  }
  function write() {
    void save(p)
      .then(() => {
        if (current.current !== p) return;
        setWriting('Saved locally');
        message('Session saved');
      })
      .catch((e) => {
        if (current.current !== p) return;
        setWriting('Save failed');
        error(e);
      });
  }
  useEffect(() => {
    if(!initialCommand||startedByShortcut.current||!ready||mode!=='idle')return;
    startedByShortcut.current=true;
    if(initialCommand==='count')leadIn(!count);
    else if(initialCommand==='plugins')openPluginCatalog(menuToggle.current);
    else if(initialCommand==='sessionTools')tools(true);
    else if(initialCommand==='micCheck')void testMic();
    else if(initialCommand==='monitor')void toggleMonitor(recordTarget);
    else void play(true,cursor,p,initialCommand==='input');
  },[initialCommand,ready,mode]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if(!canRouteStudioKey(e)||document.querySelector('dialog[open]')||takePitch)return;
      const primary=e.ctrlKey||e.metaKey;
      const code=e.code;
      if(waiting.current&&(e.key==='Escape'||(!e.altKey&&code==='KeyR'&&!primary)||(primary&&['KeyI','KeyH'].includes(code)))){
        e.preventDefault();waiting.current.abort();return;
      }
      if(mode==='busy'||e.repeat)return;
      const edit=editShortcut(e);
      if(edit&&!running){e.preventDefault();undo(edit==='redo');return;}
      if(e.altKey)return;
      const shortcut=(action:()=>void)=>{e.preventDefault();action();};
      if(primary){
        if(!e.shiftKey&&code==='Space')return shortcut(()=>running?void stop():void play());
        if(!e.shiftKey&&code==='KeyS')return shortcut(write);
        if(!e.shiftKey&&code==='KeyO'&&!running)return shortcut(showFiles);
        if(!e.shiftKey&&code==='KeyH')return shortcut(()=>{if(running)void stop(true);else { setMonitorId(''); void audio.stop(); }});
        if(!e.shiftKey&&code==='KeyP'&&!running)return shortcut(()=>leadIn(!range.countIn));
        if(!e.shiftKey&&code==='KeyM'&&!(running&&range.enabled))return shortcut(()=>{
          const tempo={...p.productionTempo,metronomeEnabled:!p.productionTempo?.metronomeEnabled};
          change({...p,productionTempo:tempo});
        });
        if(!e.shiftKey&&code==='KeyI'&&!running)return shortcut(()=>void play(true,cursor,p,true));
        if(!e.shiftKey&&code==='KeyN'&&!running)return shortcut(()=>void run(async()=>{
          await save(p);await open({...p,id:id(),name:p.name.slice(0,58)+' copy'});await save(current.current);
        }));
        if(e.shiftKey&&code==='KeyS'&&!running)return shortcut(showFiles);
        if(code==='KeyR'&&!running)return shortcut(()=>void run(async()=>{
          const wav=await audio.export(p);
          if(e.shiftKey){
            const { encodeStudioMp3 }=await import('../utils/studioFileExport');
            download(await encodeStudioMp3(wav),p.name,'.mp3');message('Mix exported · stereo MP3');
          }else{download(wav,p.name);message('Mix exported · stereo WAV');}
        }));
        return;
      }
      if(e.shiftKey)return;
      if(code==='Space')return shortcut(()=>running?void stop(true):void play());
      if(code==='KeyR')return shortcut(()=>running?void stop():void play(true));
      if(running)return;
      if(code==='KeyC')return shortcut(toggleCycle);
      if(e.key==='Delete')remove();
      else if(code==='KeyS')split();
      else if(code==='Home')seek(0);
    };
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  });
  const pickPreset = (v: Preset) => {
    if (!validPreset(v)) throw Error('Invalid preset');
    mix(v);
    panel(v.legacy ? 'Legacy' : 'Live FX');
  };
  const refreshBackupAccess=async(expected:string)=>{
    const storage=await import('../firebase/studioRecordings');
    try{
      const data=await storage.listRecordings(expected);
      setBackupAccess({uid:expected,allowed:data.canUpload===true,used:data.usedBytes,limit:data.quotaBytes});
    }catch{setBackupAccess({uid:expected,allowed:false});}
  };
  useEffect(()=>{
    if(user&&user!==ownerUid)void refreshBackupAccess(user);
  },[user,ownerUid]);
  const canBackup=!!user&&(ownerUid===user||backupAccess?.uid===user&&backupAccess.allowed);
  const showFiles = () => {
    dialog.current?.showModal();
    void refresh().catch(error);
    if(user&&user!==ownerUid)void refreshBackupAccess(user);
  };
  const pendingHub = useRef(initialHubProject && /^[a-zA-Z0-9]{20}$/.test(initialHubProject) ? initialHubProject : '');
  const [hubLaunch,setHubLaunch]=useState(pendingHub.current);
  useEffect(()=>{
    if(ready && pendingHub.current && mode === 'idle' && !dialog.current?.open){
      showFiles();
      pendingHub.current='';
    }
  },[ready,mode]);
  async function loadHubProject(){
    if(!user||locked||running||!hubLaunch)return;
    const expected=user;
    const projectId=hubLaunch;
    await run(async()=>{
      const cloudModule=await import('../firebase/studioCloud');
      const document=await cloudModule.getVocalDocument(expected,projectId);
      const data=JSON.parse(document.payload);
      if(document.kind==='preset'){
        await cloudModule.studioAudioToken(expected);
        pickPreset(data);
        dialog.current?.close();
      }else{
        await save(current.current);
        const restored=await recall(data,expected,await audio.init());
        await cloudModule.studioAudioToken(expected);
        await open(restored);
      }
      setHubLaunch('');
      const url=new URL(location.href);
      url.searchParams.delete('hubProject');
      window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);
      message('Hub project loaded');
    });
  }
  const master = (key: keyof Session['master'], value: number) =>
    change({ ...p, master: { ...p.master, [key]: value } }, true);
  const switchMode = async () => {
    let next = current.current;
    const owner=currentOwner.current;
    if(shouldRecoverMidi(next)) {
      let choose: ((decision: 'without' | 'cancel') => void) | undefined;
      const decision = new Promise<'without' | 'cancel'>(resolve => { choose = resolve; midiSwitchDecision.current = resolve; });
      setMidiSwitch('pending');
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        timer = setTimeout(() => setMidiSwitch('unavailable'), 12000);
        const result = await Promise.race([
          requestMidiRecovery(next).catch(() => {
            if (midiSwitchDecision.current === choose) setMidiSwitch('unavailable');
            return decision;
          }),
          decision,
        ]);
        if (result === 'cancel') return;
        if (Array.isArray(result) && owner === currentOwner.current && current.current === next && shouldRecoverMidi(next)) {
          const recovered = recoverMidiMetadata(next,result);
          if (recovered) {
            next = recovered;
            appliedMidiRecoveries.current.add(next.id);
            change(next);
            message('MIDI recovered from private backup.');
          }
        }
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        midiSwitchDecision.current = null;
        setMidiSwitch(null);
      }
    }
    next=current.current;
    await save(next);
    // Leave the unrelated Production arrangement untouched when opening the untouched factory starter.
    if ((next.clips.length || next.midiOverlays?.length || next.sharedMixer || next.pitchKey&&next.pitchKey.mode!=='chromatic') && next !== untouchedStarter.current && (next.name !== 'Low Light 92'||next.takeFolders?.length)) {
      if (next.clips.some(c=>!audio.assets.has(c.asset))) throw Error('Relink missing audio before opening Production.');
      const { openLinkedProduction } = await import('./linkedProduction');
      openLinkedProduction(next, audio.assets);
    }
    produce();
  };
  function showSharedMixer(){
    try {
      if(!current.current.sharedMixer){
        if(running||locked||monitorId){message('Stop playback or monitoring before opening the shared mixer.');return;}
        const project=current.current;
        const linked=useDawStore.getState().savedProjects.find(x=>x.snapshot.vocalSessionId===project.id);
        // Earlier sessions may already have a saved Production mix. Migrate
        // using that exact linked arrangement, not a fresh default rack.
        change(linked?productionToVocal(vocalToProduction(project,linked.snapshot),project):initSharedMixer(project));
      }
      setMasterVisible(false);
      setSharedMixerOpen(true);
    } catch(e){error(e);}
  }
  function updateBpm(value: string | number) {
    const next = current.current;
    if(next.suite?.lockedBpm){message('Unlock BPM in JD Key & BPM first.');return next.bpm}
    if(running&&range.enabled)return next.bpm;
    const bpm = clampBpm(value) ?? next.bpm;
    if (bpm !== next.bpm) {
      const cy=next.cycle, newMap=cycleGrid({...next,bpm});
      const moved=cy?.musical?{...cy,start:newMap.seconds(gridMap.ticks(cy.start)),end:newMap.seconds(gridMap.ticks(cy.end))}:cy;
      if(moved&&!validCycle(moved))return next.bpm;
      change({ ...next,cycle:moved, midiGridBpm: next.midiOverlays?.length ? next.midiGridBpm ?? next.bpm : undefined, bpm });
    }
    return bpm;
  }
  function openPluginCatalog(opener: HTMLElement | null) {
    clipPluginLaunch.current = null;
    pluginOpener.current = opener;
    pluginDestination.current = null;
    pluginCatalog.current?.showModal();
  }
  function launchTuneX(view: 'auto' | 'graph' | 'harmony' = 'auto', span?: Region) {
    const activeClip = c && c.track === t.id ? c : p.clips.find((x) => x.track === t.id && !x.muted);
    const folder = activeClip ? p.takeFolders?.find((f) => f.clipId === activeClip.id) : undefined;
    const activeComp = folder?.comps.find((cp) => cp.id === folder.activeComp);
    const kind: TuneXTargetKind = folder && activeComp ? 'Comp' : activeClip ? 'Clip' : 'Track';
    const name = folder && activeComp ? `${t.name} · ${activeComp.name}` : activeClip ? activeClip.name : t.name;
    openTuneX({ trackId: t.id, clipId: activeClip?.id, span, view, kind, name });
  }
  function pickStudioPlugin(id: TrackPluginId) {
    pluginDestination.current = id;
    const slots = t.plugins ?? [];
    if(slots.length>=16&&!slots.some(slot=>slot.id===id)){message('Rack full · remove a slot first');pluginCatalog.current?.close();return}
    if (!slots.some(slot => slot.id === id)) {
      const slot: ClassicSlot = id === 'glue-limiter'
        ? { id, enabled: true, params: { ...trackGlueDefaults } }
        : { id, enabled: true };
      const tuneX = id === 'jd-tune-x' ? (t.tuneX ?? defaultTuneX(p.pitchKey)) : t.tuneX;
      change({ ...p, tracks: p.tracks.map(a => a.id === t.id ? { ...a, plugins: [...slots, slot], tuneX } : a) });
    }
    setHiddenRackFor('');
    if (id === 'jd-tune-x') {
      clipPluginLaunch.current = () => launchTuneX('auto');
    }
    pluginCatalog.current?.close();
  }
  function updateTrackPlugin(slot: ClassicSlot) {
    const next = current.current;
    const previous = next.tracks.find(a => a.id === t.id)?.plugins?.find(existing => existing.id === slot.id);
    change({ ...next, tracks: next.tracks.map(a => a.id === t.id
      ? { ...a, plugins: a.plugins?.map(existing => existing.id === slot.id ? slot : existing) } : a) },
      previous?.enabled === slot.enabled);
  }
  function pickClipPlugin(id: ClipPluginId) {
    if (!c || !src || locked || running) return;
    clipPluginLaunch.current = () => {
      if (id === 'realtime-fx') openFx(true);
      else if (id === 'jd-tune-x') launchTuneX('graph');
      else openPitch({tune:id === 'tune-to-beat'});
    };
    pluginCatalog.current?.close();
  }
  function finishPluginCatalog() {
    const launch = clipPluginLaunch.current;
    clipPluginLaunch.current = null;
    if (launch) {
      requestAnimationFrame(launch);
      return;
    }
    const target = pluginDestination.current;
    pluginDestination.current = null;
    requestAnimationFrame(() => {
      if (target) {
        const heading = document.getElementById(pluginHeading(target));
        // Don't steal focus if the user already reached a control in the new slot.
        if (heading && !heading.closest('section')?.contains(document.activeElement)) heading.focus();
      } else if (pluginOpener.current?.isConnected) pluginOpener.current.focus();
      else menuToggle.current?.focus();
    });
  }
  return (
    <div className="v-studio" style={tint(t.color)}>
      <Commands name={p.name} mode="vocal" mixerControls={[
        {name:'Mixer',expanded:sharedMixerOpen,run:()=>{setSharedFocus(undefined);showSharedMixer();}},
        {name:'Master',ref:masterToggle,expanded:masterVisible||(sharedMixerOpen&&sharedFocus?.insertId===0),controls:p.sharedMixer?undefined:'v-master-panel',run:()=>{if(current.current.sharedMixer){setSharedFocus({insertId:0});showSharedMixer();}else setMasterVisible(v=>!v);}},
      ]} layout={i=>{
        setMixerVisible([0,2,3].includes(i));setMasterVisible(i===3);showAuto(i!==5);
        setHiddenRackFor(i===5?t.id:'');
      }} actions={[
        ['File','Open session',showFiles,'Mod O',running||locked?'Stop transport':undefined],
        ['File','Save session',write,'Mod S',locked?'Busy':undefined],
        ['Edit','Session history',()=>showHistory(true),'H',running||locked?'Stop transport':undefined],
        ['Edit','Undo',()=>undo(),'Mod Z',running||locked||!history.current.length?'Unavailable':undefined],
        ['Edit','Redo',()=>undo(true),'Mod Shift Z',running||locked||!future.current.length?'Unavailable':undefined],
        ['Track','JD Instrument',()=>instantiateVocalInstrument('jd-electrik-piano'),undefined,running||locked?'Stop transport':undefined],
        ['Clip','Split at playhead',split,'S',running||locked||!src?'Select clip and stop':undefined],
        ['Clip','Waveform editor',()=>showEditor(true),'E',running||locked||!src?'Select clip and stop':undefined],
        ['Mix','Vocal Chain',()=>guide(true),undefined,running||locked||monitorId?'Stop transport and monitoring':undefined],
        ['Mix','Mixer rack',()=>setMixerVisible(v=>!v),'X'],
        ['Mix','Master rack',()=>setMasterVisible(v=>!v)],
        ['View','Plugin browser',()=>openPluginCatalog(menuToggle.current),'B',running||locked?'Stop transport':undefined],
        ['View','Track inserts',()=>setHiddenRackFor(rackVisible?t.id:''),'I',!t.plugins?.length?'No inserts':undefined],
        ['View','Volume automation',()=>{setMixerVisible(true);showAuto(v=>!v)},'A'],
        ['Window','Production',()=>void run(switchMode),undefined,running||locked?'Stop transport':undefined],
        ['Help','Session tools',()=>tools(true),undefined,running||locked?'Stop transport':undefined]
      ]}/>
      {historyOpen&&<EditHistory p={p} past={history.current} future={future.current} labels={editLabels.current} step={undo} close={()=>showHistory(false)}/> }
      {chainOpen&&<VocalChain p={p} t={t} audio={audio} clip={c} choose={pick} importer={()=>importer(t)} close={()=>guide(false)}
        apply={next=>{change({...p,tracks:p.tracks.map(row=>row===t?next:row)},false,'Vocal Chain · '+t.name+' · '+next.mix.style);message('Vocal Chain applied · '+next.mix.style)}}/>}
      <Host vocal={{p,selected:t.id,audio,locked:running||locked||!!monitorId,change,
        edit:(track,d,master)=>{
          if(!master&&track!==t.id){select(track);pick(p.clips.find(x=>x.track===track)?.id??'')}
          suite({id:d.id,existing:d,target:master?'master':'insert'});
        }}} />
      <PluginCatalog onSuite={req=>{pluginCatalog.current?.close();suite(req)}} panel={pluginCatalog} track={t} onPick={pickStudioPlugin} onClip={pickClipPlugin}
        clipUnavailable={!c || !src ? 'Selecteer eerst een audioclip om deze effecten te openen.' : locked || running ? 'Stop de opname of wacht tot de bewerking klaar is.' : ''} onDismiss={finishPluginCatalog} />
      <header className="v-head" aria-label="Vocal Studio project">
        <div className="v-brand">
          <JdBrandMark />
          <span>STUDIO <strong>285</strong></span>
        </div>
        <button className="v-project" disabled={running || locked} onClick={showFiles} title={p.name}>
          <FolderOpen size={20} />
          <span>{p.name}</span>
          <ChevronDown size={14} />
        </button>
        <div className="v-history">
          <button title="Save session · Ctrl S" onClick={write}><Save size={19} /></button>
          <button title="Undo" disabled={!history.current.length || running || locked} onClick={() => undo()}><Undo2 size={19} /></button>
          <button title="Redo" disabled={!future.current.length || running || locked} onClick={() => undo(true)}><Redo2 size={19} /></button>
        </div>
        <button className="v-production-link" disabled={running || locked} onClick={() => void run(switchMode)}>
          <Layers size={19} /> Production
        </button>
        <div className="v-chrome-menu" ref={chromeMenu} onKeyDown={(event) => {
          if (studioMenu && event.key === 'Escape') {
            event.stopPropagation();
            setStudioMenu(false);
            menuToggle.current?.focus();
          }
        }}>
          <button className="v-menu-toggle" ref={menuToggle} type="button" aria-label="Studio menu"
            aria-expanded={studioMenu} aria-controls="v-studio-menu" onClick={() => setStudioMenu(!studioMenu)}>
            <Menu size={22} />
          </button>
          <div className="v-menu-panel" id="v-studio-menu" hidden={!studioMenu}>
            {audio.inputSettings && <p role="status">Input · {audio.inputSettings.sampleRate ?? 'Unknown'} Hz · Browser processing {(['echoCancellation','autoGainControl','noiseSuppression'] as const).map(key=>{
              const enabled = audio.inputSettings?.[key];
              return key + ' ' + (enabled === undefined ? 'unknown' : enabled ? 'on' : 'off');
            }).join(' · ')}</p>}
            <StudioMenu id="v-studio-settings" onDismiss={() => setStudioMenu(false)}
              input={input} devices={devices} onInput={value=>{if(value!==input) latency(0);device(value);writeStudioInputDevice(value)}}
              inputBlocked={running||locked||monitorBusy||!!monitorId} meter={<Meter node={() => audio.input} />}
              countIn={!!range.countIn} countBlocked={running} onCountIn={()=>leadIn(!range.countIn)}
              onPlugins={()=>openPluginCatalog(menuToggle.current)}
              sessionBlocked={running||locked} onSessionTools={()=>tools(true)}
              exportBlocked={running||locked||!p.clips.length} onExport={()=>void run(async()=>{
                download(await audio.export(p),p.name);
                message('Mix exported · stereo WAV');
              })}
              onConnections={()=>useDawStore.getState().setActiveModal('mcpInspector')}
              checking={checking} checkBlocked={monitorBusy||running||(locked&&!checking)}
              calibration={<button type="button" disabled={mode!=='idle'||monitorBusy||!!monitorId}
                onClick={()=>{
                  if(!confirm('Cable loopback only. Disconnect speakers and headphones, disable direct monitoring and connect line output to line input. Play two quiet test pulses?'))return;
                  setStudioMenu(false);
                  void run(async()=>{
                    stopAudition(audio);
                    message('Measuring round trip…');
                    const ms=await audio.measureLatency(input);
                    latency(ms);
                    message('Loopback · Rec shift '+ms+' ms');
                  });
                }}>Measure latency</button>}
              onMicCheck={()=>checking?check(false):void testMic()}
              monitoring={monitorId===recordTarget.id} monitorBlocked={locked||monitorBusy}
              onMonitor={()=>void toggleMonitor(recordTarget)}
            />
          </div>
        </div>
      </header>
      {showConnections&&<AiCommandModal />}
      <div className="v-transport" aria-label="Vocal transport" role="group">
        <div className="v-row">
          <button disabled={locked} title="Return to start" onClick={() => void stop(true)}>
            <SkipBack />
          </button>
          <button
            title="Stop"
            disabled={mode === 'busy' && !checking}
            onClick={() => (checking ? check(false) : void stop(true))}
          >
            <Square size={17} fill="currentColor" />
          </button>
          <button
            className="v-play"
            title="Play / pause · Space"
            disabled={locked}
            onClick={() => (running ? void stop() : void play())}
          >
            {running ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          </button>
          <button
            className="v-rec"
            aria-label={mode === 'record' ? 'Stop take' : 'Record'}
            title={mode === 'record' ? 'Stop take' : 'Record · ' + recordTarget.name}
            aria-pressed={mode === 'record'}
            disabled={monitorBusy || mode === 'busy' || mode === 'play'}
            onClick={() => (running ? void stop() : void play(true))}
          >
            <Circle size={16} fill="currentColor" />
          </button>
        </div>
        <CycleButtons p={p} r={range} toggle={toggleCycle} count={setCountBars} locked={locked||running} click={toggleClick}/>
        <div className="v-time">
          {time(cursor)}
          {mode === 'record' && audio.position() < audio.from && <small>COUNT IN</small>}
        </div>
        <div className="v-bpm-key"><div className="v-bpm" role="group" aria-label="Tempo">
          <div className="v-tempo-stepper">
            <button type="button" aria-label="Decrease BPM" disabled={mode === 'busy'||running&&range.enabled} onClick={() => updateBpm(current.current.bpm - 1)}><Minus size={17} /></button>
            <input
              disabled={mode==='busy'||running&&range.enabled}
              type="number"
              aria-label="BPM"
              key={p.bpm}
              defaultValue={p.bpm}
              min="10"
              max="522"
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              onBlur={(e) => {
                e.target.value = String(updateBpm(e.target.value));
              }}
            />
            <button type="button" aria-label="Increase BPM" disabled={mode === 'busy'||running&&range.enabled} onClick={() => updateBpm(current.current.bpm + 1)}><Plus size={17} /></button>
          </div>
          <span>BPM</span>
        </div><ProjectKeyControl keyValue={p.pitchKey} evidence={keyEvidence} busy={running||locked||!ready}
          resolve={async id=>{const b=audio.assets.get(id)??(await readVocalAudio(id));if(b)return b;
            const blob=await readRackSample(id);return blob?new OfflineAudioContext(1,1,48000).decodeAudioData(await blob.arrayBuffer()):undefined;}}
          onChange={(pitchKey,manual)=>{if(manual){change({...current.current,pitchKey});return;}
            const next={...current.current,pitchKey};current.current=next;set(next);
          }}/></div>
        <div className="v-transport-views">
          <button type="button" ref={mixerToggle} aria-expanded={mixerVisible} aria-controls="v-mixer-panel" onClick={() => {
            focusMixerOnOpen.current = !mixerVisible;
            setMixerVisible(!mixerVisible);
          }}><SlidersVertical size={17} /> Track FX</button>
        </div>
      </div>
      {recStatus&&cycleRun.current?<CycleRecording status={recStatus} track={recordingTarget.current?.name??recordTarget.name}
        monitor={monitorId===recordingTarget.current?.id} mic={!!audio.mic?.mediaStream.active}
        progress={audio.position()-range.start} duration={range.end-range.start}
        finish={()=>cycleRun.current?.finish()} keep={()=>cycleRun.current?.keep()}/>:
        range.enabled&&<CycleOptions p={p} r={range} set={setCycle} locked={running||locked} count={setCountBars} cursor={cursor} clip={c} region={selectedRegion}/>}
      {midiSwitch && <div className="v-midi-switch">
        <span role="status">{midiSwitch === 'pending' ? 'Looking for MIDI in your private backup…' : 'MIDI is not available yet. Your WAV clips are ready.'}</span>
        <div>
          <button type="button" onClick={() => midiSwitchDecision.current?.('cancel')}>Stay in Vocal Studio</button>
          <button type="button" onClick={() => midiSwitchDecision.current?.('without')}>Open Production without MIDI</button>
        </div>
      </div>}
      <div className={"v-body" + (!mixerVisible && !masterVisible && !rackVisible ? " v-timeline-only" : "")}>
        <main>
          <div className="v-tools">
            <h3>
              <AudioWaveform size={16} />
              Vocal Playlist
            </h3>
            <button disabled={running || locked} onClick={() => importer()}>
              <Import size={14} />
              Import
            </button>
            <input
              hidden
              ref={file}
              type="file"
              accept="audio/*,.wav,.mp3,.flac,.m4a"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void run(() => load(f, t, cursor, relink.current));
              }}
            />
            <button
              disabled={locked || running || !src}
              title="Waveform editor"
              onClick={() => showEditor(true)}
            >
              <AudioWaveform size={15} /> Edit
            </button>
            <button disabled={running||locked} className="jd-launch" onClick={()=>suite({id:'jd-key'})}>JD Suite</button>
            <button disabled={running||locked} className="jd-launch" onClick={()=>instantiateVocalInstrument('jd-electrik-piano')}>+ JD Instrument</button>
            <button disabled={running||locked} onClick={()=>setVocalToolsTab('tuner')}>Tuner</button>
            <button disabled={running||locked} onClick={()=>setVocalToolsTab('fifths')}>{uiEn.fifthsShort}</button>
            <button disabled={locked || running || !c} title="Split at cursor · S" onClick={split}>
              <Scissors size={15} />
            </button>
            <button disabled={locked || running || !c} title="Remove clip" onClick={remove}>
              <Trash2 size={14} />
            </button>
            <i />
            <button aria-pressed={snap} onClick={() => grid(!snap)}>
              Snap 1/16
            </button>
            <button title="Zoom out" onClick={() => setZoom(Math.max(4, zoom / 1.5))}>
              <ZoomOut size={15} />
            </button>
            <button title="Zoom in" onClick={() => setZoom(Math.min(600, zoom * 1.5))}>
              <ZoomIn size={15} />
            </button>
          </div>
          <div className="v-lanes" ref={lane}>
            <div style={{ width: `calc(${width}px + var(--v-track-header))`, minHeight: '100%', position: 'relative' }}>
              <CycleRail p={p} r={range} set={setCycle} locked={running||locked} zoom={zoom}/>
              {range.enabled&&<div className="cy-band" style={{left:'calc(var(--v-track-header) + '+range.start*zoom+'px)',width:(range.end-range.start)*zoom}}/>}
              <div className="v-ruler">
                <button
                  disabled={running || locked || p.tracks.length >= 48}
                  onClick={() => {
                    const a = track('Vocal ' + (p.tracks.length + 1), p.tracks.length);
                    change({ ...p, tracks: [...p.tracks, a] });
                    choose(a);
                  }}
                >
                  <Plus size={14} />
                  Add track
                </button>
                <div
                  onPointerDown={(e) => {
                    if (!running) seek(locate(e.clientX - e.currentTarget.getBoundingClientRect().left));
                  }}
                >
                  {barWidths.map((w,i) => (
                    <span key={i} style={{ width:w }}>
                      {i % Math.max(1,Math.ceil(36 / w)) === 0 ? i*gridStep + 1 : ''}
                    </span>
                  ))}
                </div>
              </div>
              {p.tracks.map((a, i) => (foldedSources.has(a.id)||foldedInsert(a.mixerInsert))?null:(
                <Fragment key={a.id}>
                <div data-track={a.id} className={'v-track ' + (a === t ? 'focus' : '')} style={tint(a.color)}>
                  <div
                    className="v-label v-audio-header"
                    role="group"
                    aria-label={a.name + ' track controls'}
                  >
                    <button className="v-track-select" type="button" aria-label={'Select ' + a.name}
                      aria-pressed={a === t} disabled={locked} onClick={() => choose(a)}>
                      <span className="v-track-index" aria-hidden="true">{i + 1}</span>
                      <span className="v-track-icon">{a.bus === 'Music' ? <Music2 size={16} /> : <AudioWaveform size={17} />}</span>
                      <b title={a.name}>{a.name}</b>
                    </button>
                    <div className="v-track-switches">
                      <button type="button" title="Mute" aria-label={'Mute ' + a.name}
                        aria-pressed={a.mute} onClick={() => update({ mute: !a.mute }, a)}>M</button>
                      <button type="button" title="Solo" aria-label={'Solo ' + a.name}
                        aria-pressed={a.solo} onClick={() => update({ solo: !a.solo }, a)}>S</button>
                      <button type="button" className="v-track-input" title="Input monitoring · use headphones"
                        aria-label={'Input monitoring ' + a.name} aria-pressed={monitorId === a.id}
                        disabled={locked || monitorBusy} onClick={() => void toggleMonitor(a)}>I</button>
                      <button type="button" className="v-track-arm" title="Record enable" aria-label={'Record enable ' + a.name}
                        aria-pressed={armed?.id === a.id} disabled={locked}
                        onClick={() => setArmedId(armed?.id === a.id ? '' : a.id)}>R</button>
                    </div>
                    <div className="v-track-faders">
                      <input type="range" className="v-track-volume" aria-label={(p.sharedMixer?'Source trim: ':'Track volume: ') + a.name}
                        aria-valuetext={a.volume + ' dB'} title={a.volume + ' dB'}
                        min="-60" max="10" step=".5" value={a.volume}
                        onDoubleClick={() => update({ volume: 0 }, a)}
                        onChange={(e) => update({ volume: +e.target.value }, a, true)} />
                      <label className="v-track-pan" title={a.pan === 0 ? 'Pan center' : 'Pan ' + a.pan}
                        style={{ '--v-pan-angle': a.pan * 1.35 + 'deg' } as CSSProperties}>
                        <span aria-hidden="true" />
                        <input type="range" aria-label={(p.sharedMixer?'Source pan: ':'Track pan: ') + a.name}
                          aria-valuetext={a.pan === 0 ? 'Center' : Math.abs(a.pan) + (a.pan < 0 ? ' left' : ' right')}
                          min="-100" max="100" step="1" value={a.pan}
                          onDoubleClick={() => update({ pan: 0 }, a)}
                          onChange={(e) => update({ pan: +e.target.value }, a, true)} />
                      </label>
                    </div>
                  </div>
                  <div
                    className="v-lane"
                    style={{
                      backgroundSize: seconds * zoom + 'px 100%, ' + (seconds * zoom) / (p.productionTempo?.timeSignature?.numerator??4) + 'px 100%',
                      ...(p.productionTempo?.tempoMap?.length&&p.productionTempo.tempoMap.length>1?{backgroundImage:'none'}:{}),
                    }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (locked || running) return;
                      const f = e.dataTransfer.files[0],
                        at = locate(e.clientX - e.currentTarget.getBoundingClientRect().left);
                      if (f) {
                        relink.current = '';
                        void run(() => load(f, a, at));
                      } else {
                        const [key, x] = e.dataTransfer.getData('text/plain').split('|');
                        const target = p.clips.find((b) => b.id === key);
                        if (target && Number.isFinite(+x)) {
                          change({
                            ...p,
                            clips: p.clips.map((b) =>
                              b === target
                                ? { ...b, track: a.id, start: locate((at - Number(x)) * zoom) }
                                : b,
                            ),
                          });
                          select(a.id);
                          pick(key);
                        }
                      }
                    }}
                    onPointerDown={(e) => {
                      if (!running) {
                        choose(a);
                        seek(locate(e.clientX - e.currentTarget.getBoundingClientRect().left));
                      }
                    }}
                  >
                    {p.productionTempo?.tempoMap&&p.productionTempo.tempoMap.length>1&&<div className="cy-grid">
                      {barWidths.map((width,i)=><i key={i} style={{width,backgroundSize:(100/(p.productionTempo?.timeSignature?.numerator??4))+'% 100%'}}/>)}
                    </div>}
                    {!p.clips.some((b) => b.track === a.id) && i === 0 && mode !== 'record' && (
                      <button
                        className="v-empty"
                        disabled={locked || running}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => importer(a)}
                      >
                        <Upload size={15} />
                        Drop a vocal or import audio
                      </button>
                    )}
                    {p.clips
                      .filter((b) => b.track === a.id)
                      .map((b) => {
                        const asset = audio.assets.get(b.asset);
                        const folder=p.takeFolders?.find(f=>f.clipId===b.id&&isFolder(f));
                        return (
                          <div
                            key={b.id}
                            className={'v-clip ' + (b === c ? 'chosen ' : '') + (b.muted ? 'muted' : '')}
                            draggable={!running}
                            onDragStart={(e) =>
                              e.dataTransfer.setData(
                                'text/plain',
                                b.id +
                                  '|' +
                                  (e.clientX - e.currentTarget.getBoundingClientRect().left) / zoom,
                              )
                            }
                            style={{ left: b.start * zoom, width: Math.max(3, b.length * zoom) }}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              if (mode !== 'record') {
                                select(a.id);
                                pick(b.id);
                                if (!running)
                                  seek(
                                    locate(
                                      e.clientX - e.currentTarget.parentElement!.getBoundingClientRect().left,
                                    ),
                                  );
                              }
                            }}
                            onDoubleClick={() => {
                              if(folder)return toggleFolder(folder);
                              panel('Clip');
                              if (asset && !running && !locked) showEditor(true);
                            }}
                          >
                            {folder?<FolderBadge f={folder} disabled={locked} toggle={()=>toggleFolder(folder)}/>:<b>{asset ? b.name : 'Missing · ' + b.name}</b>}
                            {asset && <Wave b={asset} c={b} w={b.length * zoom} color={a.color} />}
                          </div>
                        );
                      })}
                    {mode === 'record' && a.id === recordingTarget.current?.id && (
                      <div
                        className="v-recording"
                        style={{ left: audio.from * zoom, width: Math.max(1, (cursor - audio.from) * zoom) }}
                      >
                        <Recording peaks={audio.wave} zoom={zoom} />
                      </div>
                    )}
                  </div>
                </div>
                {p.takeFolders?.filter(f=>f.track===a.id&&f.expanded).map(f=><FolderLanes key={f.id}
                  p={p} f={f} zoom={zoom} zoomTo={setZoom} audio={audio} locked={locked} playing={running}
                  full={fullFolder===f.id} fullscreen={fullscreen} record={()=>more(f)}
                  cycle={()=>setCycle({...range,start:f.start,end:f.end,enabled:true,musical:false})}
                  transport={()=>{
                    if(running)return void stop();
                    const cycle={...range,start:f.start,end:f.end,enabled:true,musical:false};
                    setCycle(cycle);void play(false,f.start,{...p,cycle});
                  }}
                  save={next=>saveFolder(next,f)} undo={undo} error={error} download={download}
                  pitch={(take,source)=>{audio.assets.set(take.asset,source);pitchTake({folder:f,take,source})}}/>)}
                </Fragment>
              ))}
              {p.midiOverlays?.map((o,i)=>(o.stackSource && foldedSources.has(o.stackSource)||foldedInsert(o.mixerInsert)) ? null : (
                <div className="v-track v-midi-row" style={tint(o.instrument ? INSTRUMENT_CATALOG[o.instrument.id].color : '#60d7cd')} data-vocal-midi={o.name} key={i}>
                  <div className="v-label">
                    <span><Music2 size={16}/></span>
                    <div><b>{o.name}</b><small>{o.instrument ? o.instrument.name : o.sample?.name || (o.drums ? `${Object.keys(o.drums).length} drum samples` : 'MIDI overlay')}</small></div>
                    <button type="button" disabled={running||locked} aria-label={`${uiEn.playInstrument} ${o.name}`} onClick={()=>openVocalOverlayInstrument(i)}>{uiEn.play}</button>
                    <button aria-pressed={o.muted ?? false} aria-label={`Mute MIDI ${o.name}`} onClick={()=>change({...p,
                      midiOverlays:p.midiOverlays?.map((v,j)=>j===i?{...v,muted:!(v.muted ?? false)}:v)})}>M</button>
                  </div>
                  <div className="v-lane" style={{backgroundSize:`${seconds*zoom}px 100%, ${seconds*zoom/4}px 100%`}}>
                    <button className={'v-clip v-midi-clip '+((o.muted ?? false)?'muted':'')} disabled={running||locked}
                      style={{left:timelineTempo.ticksToSeconds((o.startMs??0)*midiScale/1000)*zoom,
                        width:Math.max(48,(timelineTempo.ticksToSeconds(Math.max(midiOverlayEnd(o), (o.startMs??0)/1000 + seconds*2)*midiScale)
                          -timelineTempo.ticksToSeconds((o.startMs??0)*midiScale/1000))*zoom)}}
                      onClick={()=>o.instrument?openVocalOverlayInstrument(i):void run(switchMode)}
                      title={o.instrument?uiEn.instrument:'Edit the notes in Production'}>
                      <Music2 size={12}/><b>{o.instrument ? `${o.instrument.name} · ` : ''}{o.notes.length} noten</b>
                    </button>
                    {o.instrument&&<button type="button" className="v-clip v-midi-clip" style={{left:Math.max(timelineTempo.ticksToSeconds((o.startMs??0)*midiScale/1000)*zoom+48,(timelineTempo.ticksToSeconds(Math.max(midiOverlayEnd(o),(o.startMs??0)/1000+seconds*2)*midiScale))*zoom)+8,width:84,opacity:.78}}
                      disabled={running||locked} onClick={()=>void run(switchMode)} title="Bewerk noten in Production Piano Roll">
                      <b>Piano Roll →</b>
                    </button>}
                  </div>
                </div>
              ))}
              <div className="v-headline" style={{ left: `calc(var(--v-track-header) + ${cursor * zoom}px)` }} />
            </div>
          </div>
        </main>
        <aside className="v-rack-dock" hidden={!mixerVisible && !masterVisible && !rackVisible} aria-label="Vocal Studio racks">
          <Dock name="Vocal racks"/>
          {rackVisible && <TrackPluginRack track={t} onSuite={suite} onOpenTuneX={view => launchTuneX(view)} onAction={(d,which)=>{if(locked||running)return message('Stop playback first.');change({...p,tracks:p.tracks.map(row=>row===t?{...row,plugins:rackAction(t,d,which)}:row)})}} apply={mix} updateSlot={updateTrackPlugin}
            onAdd={() => openPluginCatalog(document.activeElement as HTMLElement)}
            onClose={() => {
              setHiddenRackFor(t.id);
              menuToggle.current?.focus();
            }} />}
          {masterVisible&&!p.sharedMixer&&<button disabled={running||locked} onClick={()=>suite({id:'jd-guard',target:'master'})}>JD PeakGuard {p.suite?.master.find(x=>x.id==='jd-guard')?'· replaces Glue & Limiter':''}</button>}
          <MasterPluginPanel guard={p.suite?.master.find(x=>x.id==='jd-guard')} values={p.master} update={master} source={() => audio.masterStereo}
            heading={masterHeading} open={masterVisible&&!p.sharedMixer}
            onClose={() => {
              setMasterVisible(false);
              masterToggle.current?.focus();
            }} />
          <section className="v-mixer-panel" id="v-mixer-panel" aria-labelledby="v-mixer-title" hidden={!mixerVisible}>
            <header className="v-rack-header">
              <div><small>{p.sharedMixer?'BEFORE THE SHARED INSERT':'TRACK PROCESSING'}</small><h3 id="v-mixer-title" ref={mixerHeading} tabIndex={-1}>{p.sharedMixer?'Track FX':'Mixer rack'}</h3></div>
              <button type="button" className="v-auto" title="Balance active clips, faders and compression around the lead"
                disabled={!p.clips.length || locked || running} onClick={autoMix}>Auto Mix</button>
              <button type="button" aria-label="Hide Mixer controls" onClick={() => {
                setMixerVisible(false);
                mixerToggle.current?.focus();
              }}><X size={15} /></button>
            </header>
          <div className="v-sidebar">
            <button type="button" className="jd-launch" disabled={running||locked||!!monitorId} onClick={()=>guide(true)}>Vocal Chain</button>
            <div className="v-row">
              <h3 className="v-grow">
                <Mic2 size={16} />
                {t.name}
              </h3>
              <button
                aria-pressed={m.bypass}
                title="A · dry / B · processed"
                disabled={mode === 'busy' || (mode === 'record' && m.legacy)}
                onClick={() => void toggleAB()}
              >
                {m.bypass ? 'A · Dry' : 'B · Mix'}
              </button>
            </div>
            <div className="v-style">
              <select
                aria-label="Mix preset"
                disabled={mode === 'busy' || (running && m.legacy)}
                value={m.style}
                onChange={(e) => {
                  const key = e.target.value;
                  if (key.startsWith('@')) pickPreset(saved[Number(key.slice(1))].mix);
                  else pickPreset(preset(key));
                }}
              >
                {Object.keys(styles).map((key) => (
                  <option key={key} disabled={running && key === 'JD Legacy Vocal'}>
                    {key}
                  </option>
                ))}
                {saved.map((a, i) => (
                  <option key={a.name} value={'@' + i} disabled={running && a.mix.legacy}>
                    ★ {a.name}
                  </option>
                ))}
              </select>
              <button onClick={showFiles} disabled={running || locked} title="Save preset">
                <Save size={15} />
              </button>
            </div>
            <div className="v-row">
              <button aria-pressed={t.auto} onClick={() => update({ auto: !t.auto })}>
                Auto level
              </button>
              <small>ON NEW TAKES</small>
              <i />
              <button disabled={locked || running} onClick={() => pickPreset(preset(m.style))}>
                Reset
              </button>
            </div>
          </div>
          <nav aria-label="Mixer sections">
            {['Live FX', 'Legacy', 'Clip', 'Routing'].map((a) => (
              <button key={a} aria-pressed={tab === a} onClick={() => panel(a)}>
                {a}
                {a === 'Legacy' && m.legacy ? ' •' : ''}
              </button>
            ))}
          </nav>
          <div className="v-inspector" aria-label="Vocal mixer inspector">
            {tab === 'Live FX' && (
              <>{c&&src&&<button className="jd-launch" disabled={locked||running} onClick={()=>openFx(true)}>JD Real-TimeFX · {c.vocalFx?.engine??'Clip'}</button>}
              <LivePanel
                t={t}
                lead={t === p.tracks[0]}
                apply={mix}
                meter={audio.graph?.strips[p.tracks.indexOf(t)]?.meter}
              /></>
            )}
            {tab === 'Legacy' && (
              <fieldset disabled={running || locked}>
                <LegacyPanel mix={m} apply={mix} />
              </fieldset>
            )}
            {tab === 'Clip' && (
              <fieldset disabled={running || locked}>
                <section>
                  <h4>Take editor</h4>
                  <select aria-label="Select take" value={c?.id ?? ''} onChange={(e) => pick(e.target.value)}>
                    <option value="">Select take</option>
                    {p.clips
                      .filter((x) => x.track === t.id)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.muted ? 'Muted · ' : ''}
                          {x.name}
                        </option>
                      ))}
                  </select>
                  {c && (
                    <>
                      {activeFolder&&<button disabled={locked} onClick={()=>toggleFolder(activeFolder)}>
                        {activeFolder.expanded?'Collapse':'Open'} Take Folder · {activeFolder.takes.length}
                      </button>}
                      <input
                        aria-label="Clip name"
                        value={c.name}
                        onChange={(e) => edit({ name: e.target.value })}
                      />
                      <div className="v-row">
                        <button aria-pressed={c.muted} onClick={() => edit({ muted: !c.muted })}>
                          Mute
                        </button>
                        <button
                          disabled={c.start + c.length >= 1200}
                          onClick={() => {
                            const copy = { ...c, id: id(), start: c.start + c.length };
                            change({ ...p, clips: [...p.clips, copy] });
                            pick(copy.id);
                          }}
                        >
                          Duplicate
                        </button>
                        <button onClick={() => importer(t, c.asset)}>Relink</button>
                      </div>
                      {src && (
                        <>
                          <button onClick={() => showEditor(true)}>
                            <AudioWaveform size={14} />
                            Edit waveform
                          </button>
                          <Wave b={src} c={c} w={600} color={t.color} />
                          <p>
                            {src.numberOfChannels === 1 ? 'Mono' : 'Stereo'} · {src.sampleRate} Hz ·{' '}
                            {time(c.length)}
                          </p>
                          {(['start', 'offset', 'length', 'fadeIn', 'fadeOut', 'trim'] as const).map(
                            (key, i) => (
                              <Range
                                key={key}
                                param={[
                                  ['Start s', 'In s', 'Length s', 'Fade in', 'Fade out', 'Trim dB'][i],
                                  key === 'length' ? src.duration/(c.vocalFx?.tempo??1) - c.offset : 0,
                                  key === 'trim' ? -36 : key === 'length' ? 0.001 : 0,
                                  [
                                    Math.min(1199, Math.max(end(p) + 30, 60)),
                                    src.duration/(c.vocalFx?.tempo??1) - 0.001,
                                    src.duration/(c.vocalFx?.tempo??1) - c.offset,
                                    c.length,
                                    c.length,
                                    18,
                                  ][i],
                                  key === 'trim' ? 0.1 : 0.001,
                                ]}
                                value={c[key]}
                                set={(n) =>
                                  edit(
                                    key === 'offset'
                                      ? { offset: n, length: Math.min(c.length, src.duration/(c.vocalFx?.tempo??1) - n) }
                                      : { [key]: n },
                                  )
                                }
                              />
                            ),
                          )}
                          <div className="v-row">
                            <button
                              onClick={() =>
                                edit({
                                  trim: measure(
                                    src
                                      .getChannelData(0)
                                      .subarray(
                                        Math.round(c.offset * (c.vocalFx?.tempo??1)*src.sampleRate),
                                        Math.round((c.offset + c.length) * (c.vocalFx?.tempo??1)*src.sampleRate),
                                      ),
                                  ).trim,
                                })
                              }
                            >
                              Auto level
                            </button>
                            <button onClick={() => edit({ offset: 0, length: src.duration/(c.vocalFx?.tempo??1), trim: 0 })}>
                              Restore
                            </button>
                            <button onClick={() => download(floatWav(src), c.name + ' dry')}>Dry WAV</button>
                          </div>
                        </>
                      )}
                    </>
                  )}
                </section>
              </fieldset>
            )}
            {tab === 'Routing' && (
              <>
                <section>
                  <h4>Insert · {t.name}</h4>
                  <input
                    aria-label="Track name"
                    value={t.name}
                    maxLength={24}
                    onChange={(e) => update({ name: e.target.value }, t, true)}
                  />
                  {p.sharedMixer&&<label>Shared mixer insert <select aria-label="Shared mixer insert" value={t.mixerInsert??1} disabled={running||locked||!!monitorId} onChange={e=>update({mixerInsert:Number(e.target.value)})}>{p.sharedMixer.channels.map(ch=><option key={ch.id} value={ch.id}>Insert {ch.id} · {ch.name}</option>)}</select></label>}
                  <select
                    aria-label={p.sharedMixer?'Source group':'Route to'}
                    value={t.bus}
                    onChange={(e) => update({ bus: e.target.value })}
                  >
                    {['Vocals', 'Music', 'Master'].map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                  <Range
                    param={['Pan', 0, -100, 100]}
                    value={t.pan}
                    set={(n) => update({ pan: n }, t, true)}
                  />
                  <Range param={['Rec shift ms', 0, -250, 250]} value={offset} set={latency} />
                </section>
                <section>
                  <button
                    disabled={running || locked || !p.clips.some((x) => x.track === t.id && !x.muted)}
                    onClick={() =>
                      void run(async () => {
                        const solo = {
                          ...p,
                          tracks: p.tracks.map((a) => ({ ...a, solo: a === t, mute: a !== t })),
                        };
                        download(await audio.export(solo), p.name + ' - ' + t.name);
                        message('Solo stem exported · includes FX & master');
                      })
                    }
                  >
                    <Download size={14} />
                    Export solo stem
                  </button>
                </section>
                <section hidden={!autoVisible}>
                  <h4>Volume automation</h4>
                  <Range param={['Gain dB', 0, -36, 10, 0.5]} value={autoDb} set={level} />
                  <button
                    disabled={running}
                    onClick={() =>
                      update({
                        automation: [
                          ...t.automation.filter((a) => Math.abs(a.time - cursor) > 0.001),
                          { time: cursor, db: autoDb },
                        ].sort((a, b) => a.time - b.time),
                      })
                    }
                  >
                    + Point at {time(cursor)}
                  </button>
                  {t.automation.map((x, i) => (
                    <button
                      key={i}
                      disabled={running}
                      onClick={() => update({ automation: t.automation.filter((y) => y !== x) })}
                    >
                      {time(x.time)} · {x.db} dB <X size={12} />
                    </button>
                  ))}
                </section>
                <section>
                  <h4>Buses & FX returns</h4>
                  {(['vocals', 'music', 'room', 'echo'] as const).map((k) => (
                    <Range
                      key={k}
                      param={[k + ' dB', 0, -60, 10, 0.5]}
                      value={p.master[k]}
                      set={(n) => master(k, n)}
                    />
                  ))}
                </section>
              </>
            )}
          </div>
          </section>
        </aside>
      </div>
      <footer>
        <span role="status">{status}</span>
        {audio.cancel && <button onClick={() => audio.cancel?.()}>Cancel render</button>}
        <i />
        <span role={writing === 'Save failed' ? 'alert' : undefined}>{writing}</span>
        {(checking || monitorId || mode === 'record' || waiting.current) &&
          <div role="group" aria-label="Microphone level" style={{width:72, flexShrink:0}}>
            <Meter node={() => audio.input} />
          </div>}
        <span>{audio.ctx ? audio.ctx.sampleRate / 1000 + ' kHz' : '48 kHz export'} · Stereo</span>
        <span>Vocal Studio 2</span>
      </footer>
      {sharedMixerOpen&&p.sharedMixer&&<VocalSharedMixer key={p.id} p={p} audio={audio} busy={running||locked||!!monitorId} focus={sharedFocus} onChange={next=>change(next,true)} onClose={()=>{setSharedMixerOpen(false);setSharedFocus(undefined);}}/>}
      {toolsOpen&&<SessionTools launch={(clip,req)=>{pick(clip.id);select(clip.track);seek(clip.start);tools(false);suite(req)}} p={p} c={c} t={t} audio={audio} target={recordTarget} close={()=>tools(false)} change={next=>{change(next);tools(false)}}
      jump={n=>{seek(n);tools(false)}} savePoint={async title=>{await save(p);await saveSession({...p,id:id(),name:title});await saveSession(p)}}
      select={clip=>{pick(clip.id);select(clip.track);seek(clip.start);tools(false)}} download={download}
      record={loop=>{tools(false);void play(true,loop.start,p,false,loop)}}/>}
      {suitePanel&&<SuiteEditor request={suitePanel} p={p} t={t} c={c} audio={audio} seek={seek} close={()=>suite(undefined)} apply={next=>{if(monitorId){audio.stopMonitoring();setMonitorId('')}change(next);suite(undefined);setHiddenRackFor('');message(monitorId?'Monitoring stopped · restart Monitor to hear changes':'JD Suite · applied · Ctrl Z to undo')}}/>}
      {instOverlayIdx !== null && p.midiOverlays?.[instOverlayIdx]?.instrument && (() => {
        const overlay = p.midiOverlays![instOverlayIdx];
        const seen = new Set<string>();
        const availableSamples = p.clips
          .filter((clip) => {
            if (seen.has(clip.asset)) return false;
            seen.add(clip.asset);
            const sample = audio.assets.get(clip.asset);
            return !!sample && sample.duration <= MAX_RACK_SAMPLE_SECONDS && sample.numberOfChannels <= 2;
          })
          .map((clip) => ({ id: clip.asset, name: clip.name }));
        return (
          <InstrumentWindow
            initial={overlay.instrument!}
            bpm={p.bpm}
            titleContext={`Vocal Studio · ${overlay.name}`}
            getAudioHost={async () => {
              const ctx = await audio.init();
              return { ctx, dest: ctx.destination };
            }}
            sampleResolver={(assetId) => audio.assets.get(assetId)}
            availableSamples={availableSamples}
            onImportSampleFile={async (file) => {
              if (!file.size || file.size > MAX_RACK_SAMPLE_BYTES) throw new Error('Kies een audiobestand tot 16 MiB.');
              const buf = await decodeVocalFile(file);
              if (buf.duration > MAX_RACK_SAMPLE_SECONDS || buf.numberOfChannels > 2) throw new Error('Kies een mono- of stereosample tot 30 seconden.');
              const assetId = `pad-${id()}`;
              await storeAudio(assetId, buf);
              audio.assets.set(assetId, buf);
              return { id: assetId, name: file.name };
            }}
            onChange={(nextInst) => updateVocalInstrument(instOverlayIdx, nextInst)}
            onRecordNotes={(notes, inst) => recordVocalInstrumentNotes(instOverlayIdx, notes, inst)}
            onCommitGrooveToMidi={(inst) => commitVocalGrooveToMidi(instOverlayIdx, inst)}
            onClose={() => setInstOverlayIdx(null)}
          />
        );
      })()}
      {vocalToolsTab && (
        <StudioToolsModal
          initialTab={vocalToolsTab}
          projectKey={p.pitchKey}
          getAudioHost={async () => {
            const ctx = await audio.init();
            return { ctx, dest: ctx.destination };
          }}
          onApplyProjectKey={(nextKey) => {
            change({ ...p, pitchKey: nextKey });
            message('Toonsoort bijgewerkt in Vocal Studio · Ctrl Z om ongedaan te maken');
          }}
          onClose={() => setVocalToolsTab(null)}
        />
      )}
      {fxPanel&&c&&src&&<FxPanel p={p} c={c} source={src} audio={audio} close={()=>openFx(false)} apply={next=>{change(next);openFx(false);message('JD Real-TimeFX · Ctrl Z to undo')}}/>}
      {takePitch&&<PitchPanel p={{...p,clips:p.clips.map(x=>x.id===takePitch.folder.clipId?takePitch.take:x)}}
       c={takePitch.take} source={takePitch.source} audio={audio} tune={false} close={()=>pitchTake(undefined)}
       apply={result=>{
         const {folder,take}=takePitch;
         const adjusted=result.clips.find(x=>x.id===take.id);
         if(!adjusted)return message('Apply pitch to the selected take.');
         const next={...folder,takes:folder.takes.map(t=>t.id===take.id?{...t,pitch:adjusted.pitch}:t)};
         pitchTake(undefined);
         void projectComp({...p,pitchKey:result.pitchKey},next,audio.assets).then(s=>saveFolder(s,next)).catch(error);
       }}/>}
      {pitchPanel&&c&&src&&<PitchPanel {...pitchPanel} p={p} c={c} source={src} audio={audio} close={()=>openPitch(undefined)} apply={next=>{change(next);openPitch(undefined);message('Vocal edit applied · Ctrl Z to undo')}}/>}
      {tuneXPanel && (() => {
        const txTrack = p.tracks.find((tr) => tr.id === tuneXPanel.trackId) ?? t;
        const txClip = tuneXPanel.clipId ? p.clips.find((x) => x.id === tuneXPanel.clipId) : undefined;
        const txSrc = txClip ? audio.assets.get(txClip.asset) : undefined;
        return (
          <TuneXWindow
            session={p}
            track={txTrack}
            clip={txClip}
            take={tuneXPanel.take}
            source={txSrc}
            span={tuneXPanel.span}
            targetKind={tuneXPanel.kind}
            targetName={tuneXPanel.name}
            initialView={tuneXPanel.view}
            audio={audio}
            monitoring={monitorId === txTrack.id}
            onToggleMonitor={() => void toggleMonitor(txTrack)}
            onLiveSync={(next) => {
              change(next, true);
            }}
            onUpdateSession={(next, note) => {
              change(next);
              if (note) message(note);
            }}
            onClose={() => openTuneX(undefined)}
          />
        );
      })()}
      {editing && c && src && (
        <WaveEditor
          clip={c}
          p={p}
          track={t}
          audio={audio}
          source={src}
          onBand={activeFolder || c.frozenFrom || locked || running ? undefined : async (buffer,label,valid)=>{
            const key=id();
            await storeAudio(key,buffer);
            if(!valid())return;
            if(current.current!==p)throw Error('Session changed. Select the region again.');
            audio.assets.set(key,buffer);
            change({...p,clips:p.clips.map(row=>row.id===c.id?{...row,asset:key}:row)},false,label);
            showEditor(false);
            message(label+' · Ctrl Z to undo');
          }}
          onSuite={(id,span)=>{showEditor(false);suite({id,span})}}
          onCycle={span=>{const region={start:c.start+span.start,end:c.start+span.end};setRegion(region);setCycle({...range,...region,enabled:true,musical:false});showEditor(false)}}
          onPitch={span=>{showEditor(false);openPitch({span,tune:false})}}
          onClose={() => showEditor(false)}
          apply={(span, action, gain) => {
            const { clips, part } = editRegion(p, c, span, action, gain);
            if(activeFolder){
              const outputs=clips.filter(x=>x.asset===c.asset&&!p.clips.some(old=>old.id===x.id)).map(x=>x.id);
              if(!clips.some(x=>x.id===c.id))clips.push({...c,muted:true});
              change(replaceFolder({...p,clips},{...activeFolder,outputs:[...activeFolder.outputs??[],...outputs]}));
            }else change({ ...p, clips });
            pick(part.id);
            seek(part.start);
            panel('Clip');
            showEditor(false);
            message('Selection · ' + time(part.length) + ' · ' + action + ' · Ctrl Z to undo');
          }}
        />
      )}
      <dialog ref={dialog} className="v-files" onClose={()=>consent(false)}>
        <div className="v-row">
          <h3 className="v-grow">Vocal sessions</h3>
          <button onClick={() => dialog.current?.close()}>
            <X size={16} />
          </button>
        </div>
        {writing === 'Save failed' && (
          <strong role="alert">Unsaved · download this session before closing or switching.</strong>
        )}
        <section>
          <input
            aria-label="Session name"
            maxLength={64}
            value={p.name}
            onChange={(e) => change({ ...p, name: e.target.value }, true)}
          />
          <div className="v-row">
            <button
              disabled={locked}
              onClick={() =>
                void run(async () => {
                  await save(p);
                  await open(session());
                })
              }
            >
              New session
            </button>
            <button
              disabled={locked}
              onClick={() =>
                void run(async () => {
                  await save(p);
                  await open({ ...p, id: id(), name: p.name.slice(0, 58) + ' copy' });
                })
              }
            >
              Save copy
            </button>
            <button
              disabled={locked}
              onClick={() =>
                void run(async () => {
                  await save(p);
                  await refresh();
                  setWriting('Saved locally');
                  message('Saved locally');
                })
              }
            >
              Save
            </button>
          </div>
          <div className="v-row">
            <button
              disabled={locked}
              onClick={async () => {
                try {
                  download(await packSession(p, audio.assets), p.name, '.s285');
                } catch (e) {
                  error(e);
                }
              }}
            >
              <Download size={13} />
              Download session
            </button>
            <button disabled={locked} onClick={() => archive.current?.click()}>
              <FolderOpen size={13} />
              Open .s285
            </button>
            <input
              hidden
              ref={archive}
              type="file"
              accept=".s285"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f)
                  void run(async () => {
                    await save(p);
                    await open(await unpack(f));
                  });
              }}
            />
          </div>
          <div className="v-row">
            <button disabled={locked||running} onClick={()=>zipInput.current?.click()}><FolderOpen size={13}/> Open ZIP (WAV + MIDI)</button>
            <input ref={zipInput} hidden type="file" accept=".zip,application/zip" onChange={e=>{
              const f=e.target.files?.[0];
              e.target.value='';
              if(f) void run(async()=>{
                await save(p);
                const {openZipSession} = await import('./zipSession');
                const {next,library} = await openZipSession(f,p.bpm,message);
                await save(next);
                await open(next,library);
                const missing=next.midiOverlays?.filter(o=>!o.sample&&!o.drums).length??0;
                message(`${next.clips.length} WAV · ${next.midiOverlays?.length??0} MIDI patterns ready`+
                  (missing?` · ${missing} need a Spliced instrument`:''));
              });
            }}/>
          </div>
          <label className="v-row">
            Add private MIDI overlay (.json)
            <input type="file" aria-label="Add private MIDI overlay" accept=".json,application/json" disabled={locked||running}
              onChange={e=>{
                const f=e.target.files?.[0];
                e.target.value='';
                if(f) void run(async()=>{
                  if(f.size>170000) throw Error('MIDI overlay is too large.');
                  const parsed:unknown=JSON.parse(await f.text());
                  if(!validateMidiOverlays(parsed)) throw Error('Invalid Studio MIDI overlay.');
                  const overlays=new Map((p.midiOverlays??[]).map(o=>[o.name,o]));
                  parsed.forEach(o=>overlays.set(o.name,o));
                  const next={...p,midiOverlays:[...overlays.values()]};
                  await save(next);
                  change(next);
                  dialog.current?.close();
                  message(`${parsed.length} MIDI patterns attached · edit in Production`);
                });
              }}/>
          </label>
          {projects.map((a) => (
            <button
              key={a.id}
              disabled={locked || p.id === a.id}
              onClick={() =>
                void run(async () => {
                  await save(p);
                  await open(a);
                })
              }
            >
              {a.name} · {a.clips.length} clips
            </button>
          ))}
        </section>
        <section>
          <h4>Mix preset V2 · {t.name}</h4>
          <input
            aria-label="Preset name"
            value={title}
            maxLength={64}
            onChange={(e) => name(e.target.value)}
          />
          <div className="v-row">
            <button
              disabled={locked || !title.trim()}
              onClick={() =>
                void run(async () => {
                  await savePreset(title, m);
                  await refresh();
                  message('Preset saved');
                  dialog.current?.close();
                })
              }
            >
              Save preset
            </button>
            <button
              disabled={!user || locked}
              onClick={() =>
                void run(async () => {
                  await (await import('../firebase/studioCloud')).saveVocalDocument(user, title, 'preset', m);
                  message('Preset synced');
                })
              }
            >
              Save to Firebase
            </button>
          </div>
          {saved.map((a) => (
            <button
              key={a.name}
              onClick={() => {
                pickPreset(a.mix);
                dialog.current?.close();
              }}
            >
              ★ {a.name}
            </button>
          ))}
        </section>
        <section>
          <h4>Backing track</h4>
          <button
            disabled={locked}
            onClick={() =>
              void run(async () => {
                const wav = await dawAudioEngine.exportArrangementWav();
                await load(
                  new File([wav], 'Production mix.wav'),
                  p.tracks.find((a) => a.bus === 'Music') ?? t,
                  0,
                );
                dialog.current?.close();
              })
            }
          >
            Import Production playlist mix
          </button>
          <PrivateSamplePacks projectBpm={p.bpm}
            onVocal={async (f) => {
              await load(f);
              dialog.current?.close();
            }}
          />
        </section>
        <section>
          <h4>
            <Cloud size={14} />
            Private cloud
          </h4>
          {!user ? (
            <p>{accountEn.guest}{hubLaunch&&' Sign in through the Member Hub using the account that owns this project, then retry.'}</p>
          ) : (
            <>
              {hubLaunch&&<button disabled={locked||running} onClick={()=>void loadHubProject()}>Load selected Hub project or preset</button>}
              {canBackup ? <label>
                <input type="checkbox" checked={rights} onChange={(e) => consent(e.target.checked)} /> I own
                this audio and want a private R2 backup
              </label> : <p>{accountEn.restricted}</p>}
              {backupAccess?.uid===user&&typeof backupAccess.used==='number'&&typeof backupAccess.limit==='number'&&<p>Backup usage: {(backupAccess.used/1000000000).toFixed(2)} / {(backupAccess.limit/1000000000).toFixed(2)} GB</p>}
              <div className="v-row">
                {canBackup && <button
                  disabled={locked || !rights}
                  onClick={() =>
                    void run(async () => {
                      consent(false);
                      await backup(p, audio.assets, user);
                      if(user!==ownerUid)await refreshBackupAccess(user);
                      message('Session backed up');
                    })
                  }
                >
                  Back up session
                </button>}
                {p.midiOverlays?.length && ownerUid ? <button disabled={locked}
                  onClick={()=>void run(async()=>{
                    await saveMidiBackup(p,ownerUid);
                    docs(await (await import('../firebase/studioCloud')).vocalDocuments(ownerUid));
                    message('MIDI backed up · original private WAV files reused');
                  })}>Back up MIDI only</button> : null}
                <button
                  disabled={locked}
                  onClick={() =>
                    void run(async () => {
                      docs(await (await import('../firebase/studioCloud')).vocalDocuments(user));
                      message('Cloud refreshed');
                    })
                  }
                >
                  Load cloud library
                </button>
              </div>
              {cloud.map((a) => (
                <button
                  key={a.id}
                  disabled={locked}
                  onClick={() =>
                    void run(async () => {
                      const data = JSON.parse(a.payload);
                      if (a.kind === 'preset') {
                        pickPreset(data);
                        dialog.current?.close();
                      } else {
                        await save(p);
                        await open(await recall(data, user, await audio.init()));
                      }
                    })
                  }
                >
                  {a.kind} · {a.name}
                </button>
              ))}
            </>
          )}
        </section>
        <p>{status}</p>
      </dialog>
    </div>
  );
}
