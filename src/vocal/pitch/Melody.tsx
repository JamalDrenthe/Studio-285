import { useState } from 'react';
import { Keyboard } from './Keyboard';
import { readMidiOverlays, validateMidiOverlays, type MidiOverlay } from '../../utils/midiRows';
import { type Clip, type Session } from '../model';
import { audioMidi, follow, harmony, linking, midiBytes, projectClock } from './melody';
import type { Pitch } from './model';
export function Melody({
  p,
  c,
  d,
  a,
  b,
  change,
  finish,
  play,
  fail,
}: {
  p: Session;
  c: Clip;
  d: Pitch;
  a: number;
  b: number;
  change: (d: Pitch) => void;
  finish: (p: Session) => void;
  play: (d: Pitch, dry: boolean) => Promise<void>;
  fail: (s: string) => void;
}) {
  const [extra, imported] = useState<MidiOverlay[]>([]),
    [index, pick] = useState(0),
    [link, options] = useState(linking),
    [kind, choose] = useState('Third up');
  const [quantize, grid] = useState(0),
    [strength, amount] = useState(100),
    [info, status] = useState('');
  const overlays = [...(p.midiOverlays ?? []), ...extra],
    overlay = overlays[index];
  const clock = projectClock(p, c, d);
  const anchor = clock.seconds(Math.max(a, d.notes.find((n) => n.b > a && n.a < b)?.a ?? a));
  function addGuide(o: MidiOverlay) {
    let name = o.name.slice(0, 90),
      i = 1;
    while (overlays.some((q) => q.name === name)) name = o.name.slice(0, 90) + ' ' + ++i;
    const guide = { ...o, name, muted: true };
    if (!validateMidiOverlays([...(p.midiOverlays ?? []), guide])) throw Error('MIDI exceeds the project limits.');
    imported([...extra, guide]);
    pick(overlays.length);
    options(linking);
    status('Select Follow MIDI to preview. Save guide stores a muted Piano Roll copy.');
  }
  const num = (key: Exclude<keyof typeof linking, 'voice'>, title: string, min: number, max: number) => (
    <label>
      {title}{' '}
      <input
        type="number"
        aria-label={title}
        min={min}
        max={max}
        value={link[key]}
        onChange={(e) => options({ ...link, [key]: Math.max(min, Math.min(max, Number(e.target.value))) })}
      />
    </label>
  );
  function add(download = false) {
    try {
      const guide = audioMidi(d, p, c, a, b, quantize, strength);
      if (!guide.notes.length || !validateMidiOverlays([...(p.midiOverlays ?? []), guide]))
        throw Error('No eligible notes or MIDI limit reached.');
      if (download) {
        const url = URL.createObjectURL(new Blob([midiBytes(p, guide)], { type: 'audio/midi' }));
        const el = document.createElement('a');
        el.href = url;
        el.download = guide.name + '.mid';
        el.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      } else
        finish({ ...p, midiOverlays: [...(p.midiOverlays ?? []), guide], midiGridBpm: p.midiGridBpm ?? p.bpm });
    } catch (e) {
      fail(String(e));
    }
  }
  function match() {
    const result = follow(d, p, c, a, b, overlay, link);
    if (!result.matched) {
      status('No overlap. Align the first note, change track, offset or range.');
      return;
    }
    change(result.doc);
    status(
      result.matched +
        ' matched · ' +
        result.skipped +
        ' beyond limit · ' +
        result.protectedCount +
        ' protected · Unchanged pitches stay dry',
    );
  }
  return (
    <>
      <div className="jd-row">
        <button onClick={() => add()}>Send to Piano Roll</button>
        <button onClick={() => add(true)}>Download .mid</button>
        <select aria-label="Quantize" value={quantize} onChange={(e) => grid(+e.target.value)}>
          <option value={0}>Original timing</option>
          {[4, 8, 16, 32].map((g) => (
            <option key={g} value={g}>
              1/{g}
            </option>
          ))}
        </select>
        {!!quantize && (
          <label>
            Strength {strength}%
            <input type="range" min={0} max={100} value={strength} onChange={(e) => amount(+e.target.value)} />
          </label>
        )}
        <label>
          Import MIDI{' '}
          <input
            type="file"
            accept=".mid,.midi"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try {
                const tracks = await readMidiOverlays([file]);
                const o = tracks[0];
                if (!o) throw Error('No MIDI notes');
                const { map, factor } = projectClock(p, c, d);
                o.notes = o.notes.map(([pitch, ch, v, t, len]) => {
                  const first = map.secondsToTicks(t / 1000);
                  return [
                    pitch,
                    ch,
                    v,
                    Math.round(first / factor),
                    Math.max(1, Math.round((map.secondsToTicks((t + len) / 1000) - first) / factor)),
                  ];
                });
                addGuide(o);
              } catch (e) {
                fail(String(e));
              }
            }}
          />
        </label>
        <Keyboard
          toGridMs={(ms) => clock.map.secondsToTicks(anchor + ms / 1000) / clock.factor}
          received={(notes) => addGuide({ name: 'Keyboard guide', notes })}
          fail={fail}
        />
        <i />
        <select value={kind} aria-label="Harmony" onChange={(e) => choose(e.target.value)}>
          {['Third up', 'Third down', 'Fifth', 'Octave', 'Wide Doubles', 'MIDI'].map((q) => (
            <option key={q}>{q}</option>
          ))}
        </select>
        <button
          onClick={() => {
            try {
              if (kind === 'MIDI' && !d.notes.some((n) => n.midi !== undefined))
                throw Error('Link a changed MIDI note first');
              finish(harmony(p, c, d, a, b, kind));
            } catch (e) {
              fail(String(e));
            }
          }}
        >
          Create Harmony
        </button>
      </div>
      {overlay && (
        <div className="jd-row">
          <select aria-label="Guide track" value={index} onChange={(e) => pick(+e.target.value)}>
            {overlays.map((o, i) => (
              <option key={i} value={i}>
                {o.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Channel"
            value={link.channel}
            onChange={(e) => options({ ...link, channel: +e.target.value })}
          >
            <option value="-1">All channels</option>
            {Array.from(new Set(overlay.notes.map((n) => n[1]))).map((ch) => (
              <option value={ch} key={ch}>
                Ch {ch + 1}
              </option>
            ))}
          </select>
          <select
            aria-label="Chord voice"
            value={link.voice}
            onChange={(e) => options({ ...link, voice: e.target.value })}
          >
            {['closest', 'highest', 'lowest'].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          {num('offset', 'Offset ms', -600000, 600000)}
          {num('octave', 'Octave', -4, 4)}
          {num('overlap', 'Overlap %', 0, 100)}
          {num('maxShift', 'Max shift', 0, 24)}
          {num('low', 'Low', 0, 127)}
          {num('high', 'High', 0, 127)}
          {num('timing', 'Follow timing %', 0, 100)}
          <button
            onClick={() => {
              const clock = projectClock(p, c, d),
                first = d.notes.find((n) => n.b > a);
              if (first)
                options({
                  ...link,
                  offset: Math.round(
                    (clock.seconds(first.a) -
                      clock.map.ticksToSeconds(
                        ((overlay.startMs ?? 0) + Math.min(...overlay.notes.map((n) => n[3]))) * clock.factor,
                      )) *
                      1000,
                  ),
                });
            }}
          >
            Align first
          </button>
          {extra.includes(overlay) && (
            <button
              onClick={() =>
                finish({
                  ...p,
                  midiGridBpm: p.midiGridBpm ?? p.bpm,
                  midiOverlays: [...(p.midiOverlays ?? []), overlay],
                })
              }
            >
              Save guide
            </button>
          )}
          <button onClick={match}>Follow MIDI</button>
          <button onClick={() => void play(d, false)}>Listen</button>
          <small>{info}</small>
        </div>
      )}
    </>
  );
}
