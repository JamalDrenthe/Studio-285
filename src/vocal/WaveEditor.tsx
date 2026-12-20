import { Band } from '../booth/Band';
import { useEffect, useRef, useState } from 'react';
import { AudioWaveform, Play, Square, X, ZoomIn } from 'lucide-react';
import { VocalAudio, channelData } from './audio';
import { time } from './Controls';
import { clamp, type Clip, type Session, type Track } from './model';
import { auditionSession, type Region, type RegionAction } from './regions';

function Scope({
  source,
  clip,
  view,
  color,
}: {
  source: AudioBuffer;
  clip: Clip;
  view: Region;
  color: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const paint = () => {
      const w = (canvas.width = Math.max(1, Math.round(canvas.clientWidth * devicePixelRatio)));
      const height = (canvas.height = Math.max(1, Math.round(canvas.clientHeight * devicePixelRatio)));
      const ctx = canvas.getContext('2d')!;
      const h = height / source.numberOfChannels;
      const step = ((view.end - view.start) * (clip.vocalFx?.tempo??1)* source.sampleRate) / w;
      const from = (clip.offset + view.start) * (clip.vocalFx?.tempo??1)*source.sampleRate;
      channelData(source).forEach((data, channel) => {
        const mid = h * (channel + 0.5);
        ctx.fillStyle = '#41485b';
        ctx.fillRect(0, mid, w, 1);
        ctx.fillStyle = color;
        for (let x = 0; x < w; x++) {
          const a = Math.floor(from + x * step);
          const b = Math.min(data.length, Math.max(a + 1, Math.floor(from + (x + 1) * step)));
          let hi = 0,
            lo = 0;
          for (let i = a; i < b; i++) {
            hi = Math.max(hi, data[i]);
            lo = Math.min(lo, data[i]);
          }
          ctx.fillRect(
            x,
            mid - Math.min(1, hi) * h * 0.48,
            1,
            Math.max(1, (Math.min(1, hi) - Math.max(-1, lo)) * h * 0.48),
          );
        }
      });
    };
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [source, view, clip, color]);
  return <canvas ref={ref} />;
}

export function WaveEditor({
  p,
  track,
  clip,
  source,
  audio,
  onClose,onPitch,onSuite,onCycle,onBand,
  apply,
}: {
  p: Session;
  track: Track;
  clip: Clip;
  source: AudioBuffer;
  audio: VocalAudio;
  onSuite:(id:import('../suite/spec').DeviceId,span:Region)=>void;
  onCycle:(span:Region)=>void;
  onPitch:(span:Region)=>void;
  onClose: () => void;
  onBand?:(b:AudioBuffer,label:string,valid:()=>boolean)=>Promise<void>;
  apply: (span: Region, action: RegionAction, db: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const anchor = useRef(0);
  const preview = useRef<VocalAudio | null>(null);
  const full = { start: 0, end: clip.length };
  const [view, setView] = useState(full);
  const [span, select] = useState(full);
  const [gain, setGain] = useState(-3);
  const [state, setState] = useState('');
  const [playhead, setPlayhead] = useState(-1);
  const [error, fail] = useState('');
  const duration = view.end - view.start;
  const fraction = (n: number) => ((n - view.start) * 100) / duration + '%';
  const position = (element: HTMLElement, x: number) => {
    const box = element.getBoundingClientRect();
    const relative = clamp((x - box.left) / box.width, 0, 1);
    return clamp(
      Math.round((view.start + relative * duration) * source.sampleRate) / source.sampleRate,
      view.start,
      view.end,
    );
  };
  const valid = span.end - span.start >= 0.001;
  const busy = !!state;
  const locked = !valid || busy;
  const stop = () => {
    const player = preview.current;
    preview.current = null;
    player?.cancel?.();
    void player?.stop();
    setState('');
    setPlayhead(-1);
  };
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => {
      const player = preview.current;
      preview.current = null;
      player?.cancel?.();
      void player?.stop();
      el.close();
    };
  }, []);
  useEffect(() => {
    if (!busy) return;
    const frame = setInterval(() => {
      const player = preview.current;
      if (!player?.graph) return;
      const at = player.position();
      if (at >= player.until) stop();
      else setPlayhead(at < span.end - span.start ? span.start + Math.max(0, at) : -1);
    }, 30);
    return () => clearInterval(frame);
  }, [busy, span]);
  async function audition(dry: boolean,edited?:AudioBuffer) {
    stop();
    fail('');
    const player = new VocalAudio();
    preview.current = player;
    setState('Preparing…');
    try {
      player.ctx = await audio.init();
      if (preview.current !== player) return;
      player.ready = audio.ready;
      player.assets = edited ? new Map(audio.assets).set(clip.asset,edited) : audio.assets;
      player.progress = (text) => {
        if (preview.current === player) setState(text);
      };
      await player.play(auditionSession(p, track, clip, span, dry), 0);
      if (preview.current !== player) return void player.stop();
      setState(dry ? 'A · Dry' : 'B · Mix');
    } catch (e) {
      if (preview.current !== player) return;
      stop();
      fail(e instanceof Error ? e.message : String(e));
    }
  }
  function change(action: RegionAction) {
    if (!locked) apply(span, action, gain);
  }
  return (
    <dialog
      ref={dialog}
      className="v-editor"
      aria-label="Waveform editor"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.code !== 'Space' || e.target instanceof HTMLInputElement || e.repeat) return;
        e.preventDefault();
        if (busy) stop();
        else if (valid) void audition(false);
      }}
    >
      <div className="v-row">
        <AudioWaveform size={20} />
        <h3 className="v-grow">Waveform editor</h3>
        <small>
          {source.numberOfChannels === 1 ? 'MONO' : 'STEREO'} · {source.sampleRate} Hz
        </small>
        <button aria-label="Close waveform editor" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <p>
        {track.name} / {clip.name} {clip.muted && ' · MUTED TAKE'}
      </p>
      <div className="v-edit-bar">
        <button
          disabled={busy}
          onClick={() => {
            setView(full);
            select(full);
          }}
        >
          Select all
        </button>
        <button disabled={locked} onClick={() => setView(span)}>
          <ZoomIn size={14} />
          Zoom selection
        </button>
        <button disabled={busy} onClick={() => setView(full)}>
          Fit clip
        </button>
        {([['jd-key','Analyze Selection'],['jd-clean','Learn Noise'],['jd-echo','Echo Throw'],['jd-grid','Stop Before Drop']] as const).map(([id,title])=><button key={id} disabled={locked||!valid} onClick={()=>onSuite(id,span)}>{title}</button>)}
        <button disabled={locked||!valid||span.end-span.start<.01} onClick={()=>onCycle(span)}>Cycle Selected Region</button>
        <button disabled={locked} onClick={()=>onPitch(span)}>Fix a Note</button>
        <button disabled={locked} onClick={()=>onPitch(span)}>Edit Pitch</button>
        <small>Source audio · drag to select</small>
      </div>
      <div className="v-edit-times">
        {[0, 1, 2, 3, 4].map((x) => (
          <small key={x}>{time(clip.start + view.start + (duration * x) / 4)}</small>
        ))}
      </div>
      <div
        className="v-scope"
        onPointerDown={(e) => {
          if (busy || e.button !== 0 || !e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          anchor.current = position(e.currentTarget, e.clientX);
          select({ start: anchor.current, end: anchor.current });
        }}
        onPointerMove={(e) => {
          if (busy || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const to = position(e.currentTarget, e.clientX);
          select({ start: Math.min(anchor.current, to), end: Math.max(anchor.current, to) });
        }}
      >
        <Scope source={source} view={view} clip={clip} color={track.color} />
        <div
          className="v-selection"
          style={{ left: fraction(span.start), width: ((span.end - span.start) * 100) / duration + '%' }}
        />
        {playhead >= 0 && <div className="v-edit-head" style={{ left: fraction(playhead) }} />}
      </div>
      <div className="v-edit-bar">
        {(['start', 'end'] as const).map((key) => (
          <label key={key}>
            {key === 'start' ? 'In (s)' : 'Out (s)'}
            <input
              type="number"
              step=".001"
              min={0}
              max={clip.length}
              disabled={busy}
              key={span[key]}
              defaultValue={+span[key].toFixed(5)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              onBlur={(e) => {
                const value = clamp(
                  +e.currentTarget.value,
                  key === 'start' ? 0 : span.start,
                  key === 'start' ? span.end : clip.length,
                );
                if (Math.abs(value - span[key]) < 0.00001) {
                  e.currentTarget.value = String(+span[key].toFixed(5));
                  return;
                }
                select({ ...span, [key]: value });
                if (value < view.start || value > view.end) setView(full);
              }}
            />
          </label>
        ))}
        <output>{time(span.end - span.start)} selected</output>
      </div>
      <div className="v-edit-bar">
        <button disabled={!valid} aria-pressed={state === 'A · Dry'} onClick={() => void audition(true)}>
          <Play size={13} />
          Audition dry
        </button>
        <button disabled={!valid} aria-pressed={state === 'B · Mix'} onClick={() => void audition(false)}>
          <Play size={13} />
          Audition mix
        </button>
        <button disabled={!busy} onClick={stop}>
          <Square size={13} />
          Stop preview
        </button>
        <small role="status">{error || state || 'Solo · includes track level and master'}</small>
      </div>
      {onBand && <Band source={source} span={span} select={select} offset={clip.offset}
        tempo={clip.vocalFx?.tempo??1} length={clip.length} locked={locked}
        preview={b=>void audition(false,b)} save={onBand}/>}
      <div className="v-edit-bar v-edit-actions">
        <button disabled={locked} className="v-primary" onClick={() => change('comp')}>
          Use this take
        </button>
        <button disabled={locked} onClick={() => change('split')}>
          Separate
        </button>
        <button disabled={locked} onClick={() => change('crop')}>
          Crop
        </button>
        <button disabled={locked} onClick={() => change('silence')}>
          Silence
        </button>
        <label>
          Gain dB
          <input
            type="number"
            step=".5"
            min="-36"
            max="18"
            defaultValue={gain}
            onChange={(e) => setGain(clamp(+e.target.value, -36, 18))}
          />
        </label>
        <button disabled={locked} onClick={() => change('gain')}>
          Apply gain
        </button>
      </div>
      <p>
        Use this take replaces just the selection on {track.name}. Other edits affect this clip only. Undo
        with Ctrl Z.
      </p>
    </dialog>
  );
}
