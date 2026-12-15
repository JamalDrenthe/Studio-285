import React, { useEffect, useRef, useState } from 'react';
import { AudioLines, ChevronDown } from 'lucide-react';
import { BPM_MAX, BPM_MIN, clampBpm, tapTempo, type TimeSignature } from '../../tempo/tempoMap';

export interface TempoControlProps {
  layout?: 'console';
  bpm: number;
  setBpm: (bpm: number) => void;
  beginTempoGesture: () => void;
  endTempoGesture: () => void;
  undoTempo: () => void;
  redoTempo: () => void;
  tempoUndoCount: number;
  tempoRedoCount: number;
  createTempoAutomation: () => void;
  metronomeEnabled: boolean;
  setMetronomeEnabled: (enabled: boolean) => void;
  timeSignature: TimeSignature;
  setTimeSignature: (signature: TimeSignature) => void;
}

const focusClass = 'focus-visible:outline-2 focus-visible:outline-cyan-300';
const buttonClass = 'rounded px-1 text-slate-200 hover:bg-white/10 disabled:opacity-40 ' + focusClass;
type Drag = { pointer: number; y: number; start: number; moved: boolean };

export function TempoControls(props: TempoControlProps) {
  const { bpm, setBpm, beginTempoGesture, endTempoGesture } = props;
  const consoleLayout = props.layout === 'console';
  const [signatureOpen, setSignatureOpen] = useState(false);
  const signatureToggle = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [menu, setMenu] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const display = useRef<HTMLDivElement>(null);
  const exact = useRef<HTMLInputElement>(null);
  const menuToggle = useRef<HTMLButtonElement>(null);
  const menuPanel = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const editActive = useRef(false);
  const taps = useRef<number[]>([]);
  const announcementTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const current = useRef(props);
  current.current = props;

  const announce = (value: string) => {
    if (announcementTimer.current) clearTimeout(announcementTimer.current);
    announcementTimer.current = setTimeout(() => setAnnouncement(value), 110);
  };
  const change = (input: unknown, speak = true) => {
    const value = clampBpm(input);
    if (value === undefined) {
      if (speak) announce('Invalid BPM. Tempo unchanged.');
      return;
    }
    const rounded = Math.round(value * 1000) / 1000;
    current.current.setBpm(rounded);
    if (speak) announce(`Tempo ${rounded} BPM`);
  };

  useEffect(() => {
    const el = display.current;
    if (!el || editing) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.deltaY || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      change(current.current.bpm + (event.deltaY < 0 ? 1 : -1) * (event.shiftKey ? 10 : 1));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [editing]);

  useEffect(() => () => {
    if (announcementTimer.current) clearTimeout(announcementTimer.current);
    if (drag.current?.moved) current.current.endTempoGesture();
  }, []);

  useEffect(() => {
    if (editing) exact.current?.select();
  }, [editing]);

  useEffect(() => {
    if (!menu && !signatureOpen) return;
    if (menu) menuPanel.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) { setMenu(false); setSignatureOpen(false); }
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [menu, signatureOpen]);

  const openExact = () => {
    setMenu(false);
    setSignatureOpen(false);
    setDraft(String(current.current.bpm));
    editActive.current = true;
    setEditing(true);
  };
  const closeExact = (input?: string, returnFocus = true) => {
    if (!editActive.current) return;
    editActive.current = false;
    if (input !== undefined) change(input);
    setEditing(false);
    if (returnFocus) requestAnimationFrame(() => display.current?.focus());
  };
  const finishDrag = () => {
    if (!drag.current) return;
    const { moved } = drag.current;
    drag.current = null;
    if (moved) {
      endTempoGesture();
      announce(`Tempo ${current.current.bpm} BPM`);
    }
  };
  const closeMenu = (action?: () => void) => {
    setMenu(false);
    action?.();
    requestAnimationFrame(() => menuToggle.current?.focus());
  };
  const tap = () => {
    const now = performance.now();
    const last = taps.current.at(-1);
    taps.current = last !== undefined && now - last <= 60_000 / BPM_MIN ? [...taps.current.slice(-7), now] : [now];
    const value = tapTempo(taps.current);
    if (value !== undefined) change(value);
    else announce('Keep tapping to set the tempo.');
  };

  const showMenu = () => { setSignatureOpen(false); setMenu(true); };
  const timeSignatureSelects = <div className="flex items-center gap-0.5 text-[9px]">
    <select className={'rounded bg-slate-950 text-slate-200 ' + focusClass} aria-label="Beats per measure" value={props.timeSignature.numerator}
      onChange={event => props.setTimeSignature({ ...props.timeSignature, numerator: Number(event.currentTarget.value) })}>
      {Array.from({ length: 32 }, (_, i) => <option key={i+1}>{i+1}</option>)}
    </select>
    <span aria-hidden="true">/</span>
    <select className={'rounded bg-slate-950 text-slate-200 ' + focusClass} aria-label="Beat unit" value={props.timeSignature.denominator}
      onChange={event => props.setTimeSignature({ ...props.timeSignature, denominator: Number(event.currentTarget.value) })}>
      {[1, 2, 4, 8, 16, 32].map(unit => <option key={unit}>{unit}</option>)}
    </select>
  </div>;

  return <div ref={root} className={'relative min-w-0 ' + (consoleLayout ? 'console-tempo' : '')} role="group" aria-label="Tempo controls"
    onKeyDown={event => {
      // Preserve native button activation instead of sending Space to the global transport shortcut.
      if (signatureOpen && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setSignatureOpen(false);
        signatureToggle.current?.focus();
      }
      if ((event.code === 'Space' || event.key === ' ') && event.target instanceof HTMLButtonElement) event.stopPropagation();
    }}
  >
    <div className="flex items-center justify-between gap-0.5 tempo-primary">
      <button type="button" aria-label="Decrease BPM" className={buttonClass + (consoleLayout ? " production-pad tempo-step" : "")} onClick={e => change(bpm - (e.shiftKey ? 10 : 1))}>−</button>
      {editing ? <input
        ref={exact}
        aria-label="Exact BPM"
        inputMode="decimal"
        className={'min-w-0 w-16 bg-slate-950/85 rounded text-center text-xs font-mono-tabular text-white tempo-value ' + focusClass}
        value={draft}
        onChange={event => setDraft(event.currentTarget.value)}
        onBlur={event => closeExact(event.currentTarget.value, false)}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            closeExact(event.key === 'Enter' ? event.currentTarget.value : undefined);
          }
        }}
      /> : <div
        ref={display}
        role="spinbutton"
        tabIndex={0}
        aria-label="BPM"
        aria-valuemin={BPM_MIN}
        aria-valuemax={BPM_MAX}
        aria-valuenow={bpm}
        data-fractional={!Number.isInteger(bpm)}
        title="Drag up or down; double-click for exact BPM; right-click for automation"
        className={'min-w-0 text-center touch-none select-none cursor-ns-resize rounded px-1 font-mono-tabular text-[13px] leading-none font-bold text-white tempo-value ' + focusClass}
        onDoubleClick={openExact}
        onContextMenu={event => { event.preventDefault(); showMenu(); }}
        onKeyDown={event => {
          const key = event.key;
          const direction = key === 'ArrowUp' || key === 'ArrowRight' || key === '+' ? 1 :
            key === 'ArrowDown' || key === 'ArrowLeft' || key === '-' ? -1 : 0;
          if (!direction && !['Enter', 'Home', 'End', 'ContextMenu'].includes(key) && !(event.shiftKey && key === 'F10')) return;
          event.preventDefault();
          event.stopPropagation();
          if (direction) change(bpm + direction * (event.shiftKey ? 10 : 1));
          else if (key === 'Enter') openExact();
          else if (key === 'Home') change(BPM_MIN);
          else if (key === 'End') change(BPM_MAX);
          else showMenu();
        }}
        onPointerDown={event => {
          if (event.button !== 0 || !event.isPrimary) return;
          drag.current = { pointer: event.pointerId, y: event.clientY, start: bpm, moved: false };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          const active = drag.current;
          if (!active || active.pointer !== event.pointerId) return;
          const steps = Math.trunc((active.y - event.clientY) / 4);
          if (!steps && !active.moved) return;
          if (!active.moved) {
            active.moved = true;
            beginTempoGesture();
          }
          change(active.start + steps * (event.shiftKey ? 10 : 1), false);
        }}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onLostPointerCapture={finishDrag}
      >{Number(bpm.toFixed(3))}</div>}
      <button type="button" aria-label="Increase BPM" className={buttonClass + (consoleLayout ? " production-pad tempo-step" : "")} onClick={e => change(bpm + (e.shiftKey ? 10 : 1))}>+</button>
      <button type="button" aria-label="Tempo options" aria-haspopup="menu" aria-expanded={menu} ref={menuToggle}
        title="Tempo options" className={buttonClass + ' tempo-units'}
        onClick={() => menu ? setMenu(false) : showMenu()}>{consoleLayout ? 'BPM' : <ChevronDown size={12}/>}</button>
    </div>
    <div className="mt-1 flex items-center justify-between gap-1 tempo-secondary">
      <button type="button" className={buttonClass + ' text-[9px] uppercase tracking-wider' + (consoleLayout ? ' production-pad tempo-tap' : '')} onClick={tap}>Tap</button>
      {consoleLayout ? <AudioLines className="tempo-meter-mark" aria-hidden="true"/> :
        <button type="button" className={buttonClass + (props.metronomeEnabled ? ' text-cyan-300 bg-cyan-500/15' : '')}
          aria-label="Metronome" aria-pressed={props.metronomeEnabled} onClick={() => {
            const enabled = !props.metronomeEnabled;
            props.setMetronomeEnabled(enabled);
            announce(enabled ? 'Metronome on' : 'Metronome off');
          }}><AudioLines size={13}/></button>}
      {consoleLayout ? <button type="button" aria-label="Time signature" aria-expanded={signatureOpen} ref={signatureToggle}
        title="Time signature" className={buttonClass + ' tempo-signature'}
        onClick={() => {setMenu(false); setSignatureOpen(open => !open);}}>
        {props.timeSignature.numerator}/{props.timeSignature.denominator}<ChevronDown aria-hidden="true"/>
      </button> : timeSignatureSelects}
    </div>
    {consoleLayout && signatureOpen && <div role="group" aria-label="Edit time signature" className="tempo-signature-editor">
      <span>Time signature</span>{timeSignatureSelects}
      <button type="button" className={buttonClass}
        onClick={() => {setSignatureOpen(false); signatureToggle.current?.focus();}}>Done</button>
    </div>}
    <div className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</div>
    {menu && <div ref={menuPanel} role="menu" aria-label="Tempo options" className={'absolute z-[110] flex min-w-[170px] flex-col gap-1 rounded border border-cyan-400/40 bg-slate-950 p-1.5 text-[11px] shadow-lg ' + (consoleLayout ? 'top-full right-0 mt-1' : 'top-5 left-0')}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          closeMenu();
        } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();
          event.stopPropagation();
          const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])'));
          const index = items.findIndex(item => item === document.activeElement);
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
            (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
          items[next]?.focus();
        }
      }}
    >
      <button type="button" role="menuitem" className={buttonClass + ' py-1 text-left'}
        onClick={() => closeMenu(props.createTempoAutomation)}>Create automation clip</button>
      <button type="button" role="menuitem" className={buttonClass + ' py-1 text-left'}
        onClick={openExact}>Set exact BPM</button>
      <button type="button" role="menuitem" className={buttonClass + ' py-1 text-left'} disabled={!props.tempoUndoCount}
        onClick={() => closeMenu(props.undoTempo)}>Undo tempo change</button>
      <button type="button" role="menuitem" className={buttonClass + ' py-1 text-left'} disabled={!props.tempoRedoCount}
        onClick={() => closeMenu(props.redoTempo)}>Redo tempo change</button>
    </div>}
  </div>;
}
