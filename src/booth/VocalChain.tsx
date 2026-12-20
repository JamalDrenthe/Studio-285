import { useEffect, useRef, useState } from 'react';
import { preset, styles, type Clip, type Session, type Track } from '../vocal/model';
import type { VocalAudio } from '../vocal/audio';
import { mix } from '../suite/preview';

export function shapeVoice(t: Track, base: Track['mix'], air: number, space: number): Track {
  return {
    ...t,
    mix: {
      ...base,
      bypass: false,
      eq: true,
      sends: true,
      live: {
        ...base.live,
        high: air,
        room: space,
        echo: space === base.live.room ? base.live.echo : Math.round(space / 2),
      },
    },
  };
}
function rms(b: AudioBuffer) {
  let sum = 0;
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const x = b.getChannelData(ch);
    for (let i = 0; i < x.length; i++) sum += x[i] * x[i];
  }
  return Math.sqrt(sum / (b.length * b.numberOfChannels));
}
export async function voicePair(p: Session, clip: Clip, next: Track, audio: VocalAudio) {
  const range = { start: clip.start, end: clip.start + clip.length };
  async function render(bypass: boolean) {
    const session = {
      ...p,
      clips: [{ ...clip, muted: false }],
      midiOverlays: [],
      tracks: p.tracks.map((t) =>
        t.id === next.id
          ? { ...next, solo: true, mute: false, mix: { ...next.mix, bypass } }
          : { ...t, solo: false, mute: true },
      ),
    };
    return (await mix(session, audio, range, false)).b;
  }
  const a = await render(true),
    b = await render(false);
  const levels = [rms(a), rms(b)],
    target = Math.min(...levels);
  if (!(target > 1e-6)) throw Error('No signal · check the clip and master');
  return [a, b].map((buffer, i) => ({ buffer, level: target / levels[i] }));
}

export function VocalChain({
  p,
  t,
  clip,
  audio,
  choose,
  apply,
  close,
  importer,
}: {
  p: Session;
  t: Track;
  clip?: Clip;
  audio: VocalAudio;
  choose: (id: string) => void;
  apply: (track: Track) => void;
  close: () => void;
  importer: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    source = useRef<AudioBufferSourceNode | null>(null),
    version = useRef(0);
  const [base, set] = useState(t.mix),
    [air, brighten] = useState(base.live.high),
    [space, room] = useState(base.live.room);
  const [status, tell] = useState('Changes are a preview until you apply.'),
    [busy, wait] = useState(false);
  const pair = useRef<Awaited<ReturnType<typeof voicePair>> | null>(null);
  const next = shapeVoice(t, base, air, space);
  function stop() {
    version.current++;
    const node = source.current;
    source.current = null;
    if (node) {
      node.onended = null;
      node.stop();
      node.disconnect();
    }
  }
  function invalidate() {
    stop();
    pair.current = null;
    tell('Preview settings changed');
  }
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => {
      stop();
      el.close();
    };
  }, []);
  async function listen(i: number) {
    if (!clip || busy) return;
    stop();
    const token = version.current;
    wait(true);
    tell('Rendering locally…');
    try {
      const ctx = await audio.init();
      if (token !== version.current) return;
      const rendered = pair.current ?? (await voicePair(p, clip, next, audio));
      if (token !== version.current) return;
      pair.current = rendered;
      const { buffer, level } = rendered[i],
        node = ctx.createBufferSource(),
        gain = ctx.createGain();
      gain.gain.value = level;
      node.buffer = buffer;
      source.current = node;
      node.connect(gain).connect(ctx.destination);
      node.onended = () => {
        node.disconnect();
        gain.disconnect();
        source.current = null;
        tell('Preview complete');
      };
      node.start();
      tell((i ? 'B · Processed' : 'A · Track bypass') + ' · RMS matched');
    } catch (e) {
      if (token === version.current) tell(String(e));
    } finally {
      if (token === version.current) wait(false);
    }
  }
  return (
    <dialog
      ref={ref}
      className="js-editor"
      style={{ width: 'fit-content', height: 'fit-content' }}
      aria-label="Vocal Chain"
      onCancel={close}
    >
      <div style={{ padding: 18, overflow: 'auto', maxHeight: '82dvh', width: 'min(440px,86vw)' }}>
        <h2>Vocal Chain · {t.name}</h2>
        <fieldset disabled={busy}>
          <details open>
            <summary>1 · Choose source</summary>
            <select
              aria-label="Vocal source"
              value={clip?.id ?? ''}
              onChange={(e) => {
                invalidate();
                choose(e.target.value);
              }}
            >
              <option value="" disabled>
                Choose a clip
              </option>
              {p.clips
                .filter((c) => c.track === t.id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
            <button
              onClick={() => {
                close();
                importer();
              }}
            >
              Import audio
            </button>
          </details>
          <details open>
            <summary>2 · Shape your voice</summary>
            <select
              aria-label="Chain preset"
              value={base === t.mix ? '' : base.style}
              onChange={(e) => {
                invalidate();
                const b = e.target.value ? preset(e.target.value) : t.mix;
                set(b);
                brighten(b.live.high);
                room(b.live.room);
              }}
            >
              <option value="">Current settings</option>
              {Object.keys(styles)
                .filter((x) => x !== 'JD Legacy Vocal')
                .map((x) => (
                  <option key={x}>{x}</option>
                ))}
            </select>
            <label style={{ display: 'block' }}>
              Air · high EQ {air} dB
              <input
                aria-label="Chain air"
                type="range"
                min="-15"
                max="15"
                step=".5"
                value={air}
                onChange={(e) => {
                  invalidate();
                  brighten(+e.target.value);
                }}
              />
            </label>
            <label style={{ display: 'block' }}>
              Space · room {space}% · delay {next.mix.live.echo}%
              <input
                aria-label="Chain space"
                type="range"
                min="0"
                max="100"
                value={space}
                onChange={(e) => {
                  invalidate();
                  room(+e.target.value);
                }}
              />
            </label>
            <p>Enables EQ and sends. Inserts and their automation stay in place.</p>
            {t.plugins?.some((d) => d.id === 'room-and-delay' && !d.enabled) && (
              <p>Room and delay are bypassed in the rack.</p>
            )}
          </details>
          <details open>
            <summary>3 · Listen and apply</summary>
            <p>Solo preview of the selected clip. Both versions use your master. Apply affects this track.</p>
            <button disabled={!clip} onClick={() => void listen(0)}>
              A · Track bypass
            </button>
            <button disabled={!clip} onClick={() => void listen(1)}>
              B · Processed
            </button>
            <button
              onClick={() => {
                stop();
                tell('Stopped');
              }}
            >
              Stop preview
            </button>
            <button
              disabled={!clip}
              onClick={() => {
                stop();
                apply(next);
                close();
              }}
            >
              Apply to track
            </button>
          </details>
        </fieldset>
        <p role="status">{status}</p>
        <button onClick={close}>Cancel</button>
      </div>
    </dialog>
  );
}
