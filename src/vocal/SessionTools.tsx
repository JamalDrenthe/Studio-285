import {TakeLanes} from './TakeLanes'
import { useEffect, useRef, useState } from 'react';
import { Layers, X } from 'lucide-react';
import { clamp, id, track, type Clip, type Session, type Track } from './model';
import { VocalAudio, buffer, channelData } from './audio';
import { checkSession, storeAudio } from './storage';
import { tint } from './Controls';
import { sectionSpan, duplicateSection, type Loop, type Section } from './sections';
import { stemArchive } from './stems';
import { detect, measureVoice } from './pitch/client';
import { defaultKey, names, settings, within } from './pitch/model';
import { follow, harmony } from './pitch/melody';

type Props = {
  launch:(c:Clip,req:import('../suite/edit').Request)=>void;
  p: Session;
  t: Track;
  target: Track;
  c?: Clip;
  audio: VocalAudio;
  close: () => void;
  select: (c: Clip) => void;
  change: (p: Session) => void;
  jump: (time: number) => void;
  record: (loop: Loop) => void;
  savePoint: (name: string) => Promise<void>;
  download: (b: Blob, n: string, ext: string) => void;
};
export function SessionTools({ launch,
  p,
  t,
  target,
  c,
  audio,
  close,
  select,
  change,
  jump,
  record,
  savePoint,
  download,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [m, mark] = useState<Section>(p.sections?.[0] ?? { id: '', name: 'Hook', bar: 1, bars: 4 });
  const [bar, to] = useState(m.bar + m.bars),
    [passes, count] = useState(4);
  const [title, name] = useState(p.name.slice(0, 40) + ' · v2'),
    [tail, setTail] = useState(3);
  const [msg, say] = useState(''),
    [busy, wait] = useState(false),
    [search, query] = useState('');
  const [wordStart,markStart]=useState(0),[wordEnd,markEnd]=useState(1)
  const [cmd, command] = useState('Stem alleen het refrein van Lead natuurlijk af');
  const [clipId, choose] = useState(c?.id ?? p.clips[0]?.id);
  const [plan, propose] = useState<Session>(),
    [summary, explain] = useState('');
  const player = useRef<AudioBufferSourceNode | null>(null),
    ctl = useRef(new AbortController());
  const span = sectionSpan(p, m);
  const clip = p.clips.find((x) => x.id === clipId);
  function reset() {
    player.current?.stop();
    player.current?.disconnect();
    player.current = null;
    propose(undefined);
    explain('');
  }
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => {
      ctl.current.abort();
      reset();
      el.close();
    };
  }, []);
  function commit(s: Session) {
    try {
      checkSession(s);
      change(s);
    } catch (e) {
      say(String(e));
    }
  }
  async function run(task: (s: AbortSignal) => Promise<void>) {
    ctl.current.abort();
    const ctrl = new AbortController();
    ctl.current = ctrl;
    wait(true);
    say('Working…');
    try {
      await task(ctrl.signal);
    } catch (e) {
      say(String(e));
    } finally {
      wait(false);
    }
  }
  async function listen(b: AudioBuffer, start: number, length: number) {
    await audio.init();
    if (ctl.current.signal.aborted) return;
    player.current?.stop();
    const src = audio.ctx!.createBufferSource();
    player.current = src;
    src.buffer = b;
    src.connect(audio.ctx!.destination);
    src.start(0, Math.max(0, start), Math.max(0.001, length));
  }
  async function prepare(signal: AbortSignal) {
    reset();
    const src = clip && audio.assets.get(clip.asset);
    if (!clip || !src) throw Error('Choose a clip with local audio.');
    const intent=/analyseer|analy[sz]e|vergelijk.*bpm/i.test(cmd)?'jd-key':/ruis|noise/i.test(cmd)?'jd-clean':/pingpong|echo/i.test(cmd)?'jd-echo':/tape.?stop/i.test(cmd)?'jd-grid':/begren[sz]|peakguard|limite(r|er)/i.test(cmd)?'jd-guard':undefined
    if(intent){
      const drop=cmd.match(/(?:maat|bar)\s*(\d+)/i)
      if(intent==='jd-grid'&&(!drop||+drop[1]<2||+drop[1]>1000))throw Error('Choose a drop between bars 2 and 1000.')
      const region=intent==='jd-echo'||intent==='jd-clean'?{start:wordStart,end:Math.min(clip.length,wordEnd)}:undefined
      if(region&&region.end<=region.start)throw Error('Mark the word or room tone within the chosen clip.')
      select(clip)
      launch(clip,{id:intent,span:region,dropBar:drop?+drop[1]:undefined,auto:true})
      return
    }
    const key = /toonsoort|detect key/i.test(cmd),
      third = /terts|third/i.test(cmd),
      midi = cmd.match(/midi\D*(\d+)/i);
    const partial = /refrein|intro|verse|hook|bridge|outro/i.test(cmd);
    const first = partial ? Math.max(clip.start, span.start) : clip.start;
    const last = partial ? Math.min(clip.start + clip.length, span.end) : clip.start + clip.length;
    if (last <= first) throw Error('The selected section does not overlap this clip.');
    const tempo = clip.vocalFx?.tempo ?? 1;
    const a = Math.round((first - clip.start + clip.offset) * tempo * src.sampleRate),
      b = Math.min(src.length, Math.round((last - clip.start + clip.offset) * tempo * src.sampleRate));
    let draft = p,
      label = '';
    if (key) {
      if (p.pitchKey?.locked) throw Error('Project key is locked.');
      const [k] = await detect(
        src,
        { ...clip, offset: a / src.sampleRate, length: (b - a) / src.sampleRate },
        signal,
      );
      if (!k) throw Error('No clear key. Select a different source.');
      draft = {
        ...p,
        pitchKey: k,
        clips: p.clips.map((x) => (x.pitch && !x.pitch.localKey && !x.pitch.key.locked ? { ...x, pitch: { ...x.pitch, key: k } } : x)),
      };
      label = 'Project key · ' + names[k.root] + ' ' + k.mode;
    } else {
      if (!midi && !third && !/stem|tune|natuurlijk/i.test(cmd)) throw Error('Choose one of the local actions.');
      const raw = clip.pitch ?? (await measureVoice(src, signal, (n) => say('Analyzing ' + n + '%')));
      const d = { ...raw, key: clip.pitch?.key ?? p.pitchKey ?? defaultKey };
      if (third) {
        if (d.key.mode === 'chromatic') throw Error('Set the project scale first.');
        draft = harmony(p, clip, d, a, b, 'Third up');
        label = 'New harmony · Third up';
      } else {
        let edit = d;
        if (midi) {
          const guide = p.midiOverlays?.[Number(midi[1]) - 1];
          if (!guide) throw Error('No such MIDI overlay. Choose the guide number shown below.');
          const match = follow(d, p, clip, a, b, guide);
          if (!match.matched) throw Error('No overlap. Align the guide in JD Melody.');
          edit = match.doc;
          label = guide.name + ' · ' + match.matched + ' matches';
        } else {
          edit = {
            ...d,
            bypass: false,
            params: settings(),
            range: [a, b],
            notes: d.notes.map((n) =>
              within(n, a, b) && !n.locked && n.manual === undefined ? { ...n, auto: true } : n,
            ),
          };
          label = 'Natural Lead';
        }
        draft = { ...p, clips: p.clips.map((x) => (x === clip ? { ...clip, pitch: edit } : x)) };
      }
    }
    checkSession(draft);
    const render = new VocalAudio();
    render.assets = audio.assets;
    signal.addEventListener('abort', () => render.cancel?.(), { once: true });
    const out = await render.renderMix(draft);
    if (signal.aborted) return;
    explain(
      label +
        ' · ' +
        p.tracks.find((t) => t.id === clip.track)?.name +
        ' · ' +
        first.toFixed(2) +
        ' to ' +
        last.toFixed(2) +
        ' s' +
        (partial ? ' · ' + m.name + ' bars ' + m.bar + ' to ' + (m.bar + m.bars - 1) : ''),
    );
    propose(draft);
    say('Review the result before applying.');
    await listen(out, first, last - first);
  }
  async function bounce(dry: boolean, freeze: boolean, signal: AbortSignal) {
    if (!clip || p.tracks.length >= 48) throw Error('Select one clip and leave a free track.');
    const b = audio.assets.get(clip.asset),
      origin = p.tracks.find((x) => x.id === clip.track)!;
    if (!b) throw Error('Relink audio first.');
    const isolated = { ...p, clips: [{ ...clip, muted: false }] };
    let wave: AudioBuffer;
    if (dry) {
      const speed = clip.vocalFx?.tempo ?? 1;
      wave = buffer(
        channelData(b).map((v) =>
          v.slice(
            Math.round(clip.offset * speed * b.sampleRate),
            Math.round((clip.offset + clip.length) * speed * b.sampleRate),
          ),
        ),
        b.sampleRate,
      );
    } else wave = (await audio.prepare(isolated, 0)).get(clip.id)!;
    if (signal.aborted) return;
    if (wave.duration > 590) throw Error('Clip exceeds the source limit.');
    const key = id(),
      t = freeze
        ? {
            ...origin,
            id: id(),
            name: 'Freeze · ' + origin.name,
            mix: { ...origin.mix, legacy: false },
            mute: false,
          }
        : { ...track('Bounce · ' + clip.name, p.tracks.length, 'Flat'), volume: 0 };
    const row: Clip = {
      ...clip,
      id: id(),
      asset: key,
      track: t.id,
      name: t.name,
      offset: 0,
      length: wave.duration,
      fadeIn: 0,
      fadeOut: 0,
      pitch: undefined,
      vocalFx: undefined,
      trim: 0,
      muted: false,
      frozenFrom: freeze ? clip.id : undefined,
    };
    const next = {
      ...p,
      tracks: [...p.tracks, t],
      clips: [...p.clips.map((x) => (freeze && x === clip ? { ...x, muted: true } : x)), row],
    };
    checkSession(next);
    await storeAudio(key, wave);
    audio.assets.set(key, wave);
    if (!signal.aborted) commit(next);
  }
  return (
    <dialog ref={ref} className="jd-pitch" style={tint(t.color)} onCancel={close}>
      <div className="jd-title">
        <strong>
          <Layers size={17} />
          Session tools
        </strong>
        <span>{p.name}</span>
        <i />
        <button aria-label="Close session tools" onClick={close}>
          <X size={15} />
        </button>
      </div>
      <fieldset disabled={busy}>
        <div className="jd-row">
          <b>Restore point</b>
          <input aria-label="Restore point" maxLength={64} value={title} onChange={(e) => name(e.target.value)} />
          <button
            disabled={!title.trim()}
            onClick={() =>
              void run(async () => {
                await savePoint(title);
                say('Saved under Vocal sessions · ' + title);
              })
            }
          >
            Save version
          </button>
          <i />{' '}
          <label>
            Tail in seconds{' '}
            <input
              type="number"
              min={0}
              max={20}
              value={tail}
              onChange={(e) => setTail(clamp(+e.target.value, 0, 20))}
            />
          </label>
          <button
            onClick={() =>
              void run(async (signal) => {
                const blob = await stemArchive(p, audio, tail, say, signal);
                if (!signal.aborted) {
                  download(blob, p.name + ' stems', '.zip');
                  say('Rendered with isolated FX returns and master per stem.');
                }
              })
            }
          >
            Export stems
          </button>
        </div>
        <div className="jd-row">
          <b>Sections</b>
          {p.sections?.map((s) => (
            <button
              key={s.id}
              aria-pressed={s.id === m.id}
              onClick={() => {
                reset();
                mark(s);
                to(s.bar + s.bars);
              }}
            >
              {s.name} · {s.bar}
            </button>
          ))}
          <select
            aria-label="Section name"
            value={m.name}
            onChange={(e) => {
              reset();
              mark({ ...m, id: '', name: e.target.value });
            }}
          >
            {['Intro', 'Verse', 'Hook', 'Bridge', 'Outro'].map((q) => (
              <option key={q}>{q}</option>
            ))}
          </select>
          <label>
            Bar{' '}
            <input
              type="number"
              value={m.bar}
              min={1}
              onChange={(e) => {
                reset();
                mark({ ...m, id: '', bar: clamp(Math.round(+e.target.value), 1, 1000) });
              }}
            />
          </label>
          <label>
            Length in bars{' '}
            <input
              type="number"
              value={m.bars}
              min={1}
              onChange={(e) => {
                reset();
                mark({ ...m, id: '', bars: clamp(Math.round(+e.target.value), 1, 256) });
              }}
            />
          </label>
          <button onClick={() => jump(span.start)}>Go to</button>
          <button
            onClick={() =>
              commit({
                ...p,
                sections: m.id
                  ? p.sections?.filter((s) => s.id !== m.id)
                  : [...(p.sections ?? []), { ...m, id: id() }],
              })
            }
          >
            {m.id ? 'Remove marker' : 'Add marker'}
          </button>
          <label>
            To bar{' '}
            <input
              type="number"
              min={1}
              value={bar}
              onChange={(e) => to(clamp(Math.round(+e.target.value), 1, 1000))}
            />
          </label>
          <button
            onClick={() => {
              try {
                commit(duplicateSection(p, m, bar));
              } catch (e) {
                say(String(e));
              }
            }}
          >
            Duplicate section
          </button>
        </div>
        <div className="jd-row">
          <b>Loop recording · {target.name}</b>
          <label>
            Passes{' '}
            <input
              type="number"
              value={passes}
              min={1}
              max={16}
              onChange={(e) => count(clamp(Math.round(+e.target.value), 1, 16))}
            />
          </label>
          <button
            disabled={span.length * passes > 585 || span.end > 1200}
            onClick={() => record({ ...span, passes })}
          >
            Record {m.name} × {passes}
          </button>
          <small>
            {(span.length * passes).toFixed(2)} s · Last complete take active. Select other takes below and use
            Edit → Use this take.
          </small>
        </div>
        <TakeLanes p={p} audio={audio} selected={clip} choose={id=>{reset();choose(id)}} listen={listen} apply={commit}/>
        <div className="jd-row">
          <b>Clips & takes</b>
          <input
            aria-label="Search audio"
            placeholder="Search name or track"
            value={search}
            onChange={(e) => query(e.target.value)}
          />
          <select
            aria-label="Target clip"
            value={clipId}
            onChange={(e) => {
              reset();
              choose(e.target.value);
            }}
          >
            {p.clips
              .filter(
                (x) =>
                  x.id === clipId ||
                  [x.name, p.tracks.find((t) => t.id === x.track)?.name]
                    .join(' ')
                    .toLowerCase()
                    .includes(search.toLowerCase()),
              )
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {p.tracks.find((t) => t.id === x.track)?.name} · {x.name} · {x.length.toFixed(2)}s{' '}
                  {x.muted ? '(muted)' : ''}
                </option>
              ))}
          </select>
          {clip && (
            <>
              <button onClick={() => select(clip)}>Select clip</button>
              <small>{p.clips.filter((x) => x.asset === clip.asset).length} clips use this source</small>
              {clip.frozenFrom ? (
                <button
                  onClick={() => {
                    if (
                      !p.clips.some((x) => x.id === clip.frozenFrom) ||
                      p.clips.filter((x) => x.track === clip.track).length !== 1
                    ) {
                      say('Restore the original clip before unfreezing.');
                      return;
                    }
                    commit({
                      ...p,
                      tracks: p.tracks.filter((t) => t.id !== clip.track),
                      clips: p.clips
                        .filter((x) => x !== clip)
                        .map((x) => (x.id === clip.frozenFrom ? { ...x, muted: false } : x)),
                    });
                  }}
                >
                  Unfreeze
                </button>
              ) : (
                <button disabled={clip.muted} onClick={() => void run((s) => bounce(false, true, s))}>
                  Freeze clip
                </button>
              )}
              <button onClick={() => void run((s) => bounce(true, false, s))}>Bounce dry</button>
              <button onClick={() => void run((s) => bounce(false, false, s))}>Bounce before mixer</button>
            </>
          )}
          <button
            disabled={!p.clips.some((x) => !audio.assets.has(x.asset))}
            onClick={() => {
              const missing = p.clips.find((x) => !audio.assets.has(x.asset));
              if (missing) select(missing);
            }}
          >
            Find missing audio
          </button>
        </div>
        <div className="jd-row">
          <b>JDot · Local</b>
          <input
            style={{ width: 350, maxWidth: '100%' }}
            list="jd-actions"
            aria-label="Local command"
            value={cmd}
            onChange={(e) => {
              reset();
              command(e.target.value);
            }}
          />
          <datalist id="jd-actions">
            {[
              'Analyseer Beat 1 en laat me 70 en 140 BPM vergelijken',
              'Leer de ruis uit mijn selectie en laat alleen horen wat je wegneemt',
              'Geef het laatste woord van deze selectie een gepunte achtste pingpong echo',
              'Zet een tape stop op de beat in de laatste tel vóór maat 17',
              'Begrens de master op −1 dBFS en laat zien waar de meeste reductie optreedt',
              'Detecteer de toonsoort van Beat 1',
              'Stem alleen het refrein van Lead natuurlijk af',
              'Maak een terts boven de lead in het refrein',
              'Laat de backing vocal MIDI-spoor 3 volgen',
            ].map((q) => (
              <option value={q} key={q} />
            ))}
          </datalist>
          {/echo|pingpong|ruis|noise/i.test(cmd)&&<><label>Mark start (s) <input type="number" step=".01" min={0} value={wordStart} onChange={e=>markStart(Math.max(0,+e.target.value))}/></label>
          <label>Mark end (s) <input type="number" step=".01" value={wordEnd} onChange={e=>markEnd(+e.target.value)}/></label></>}
          <button disabled={!clip} onClick={() => void run(prepare)}>
            Preview action
          </button>
          <button disabled={!plan} onClick={() => plan && commit(plan)}>
            Apply action
          </button>
          <small>
            Uses the chosen clip and section above.{' '}
            {p.midiOverlays?.map((o, i) => i + 1 + ' · ' + o.name).join(' / ')}
          </small>
        </div>
      </fieldset>
      <div className="jd-status">
        <span>{summary}</span>
        <b role="status">{msg}</b>
        <i />
        <button
          onClick={() => {
            ctl.current.abort();
            reset();
            say('Stopped');
          }}
        >
          Stop
        </button>
      </div>
    </dialog>
  );
}
