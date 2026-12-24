import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { blank, validSuite, type Suite } from '../suite/spec';
import type { Stack } from '../suite/stacks';
import { useDawStore as store } from '../store/useDawStore';
import type { Vocal } from './Host';
const folded = new Set<string>();
let revision = 0;
const subs = new Set<() => void>();
function subscribe(fn: () => void) {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
}
export function useFolded(stacks?: Stack[]) {
  useSyncExternalStore(subscribe, () => revision);
  return new Set(stacks?.filter((s) => folded.has(s.id)).flatMap((s) => s.members));
}
function toggle(id: string) {
  if (folded.has(id)) folded.delete(id);
  else folded.add(id);
  revision++;
  subs.forEach((fn) => fn());
}
export function StackPanel({ vocal }: { vocal?: Vocal }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, rename] = useState('Drums'),
    [kind, kindOf] = useState<Stack['kind']>('folder'),
    [members, select] = useState<string[]>([]);
  const channels = store((s) => s.mixerChannels),
    busy = store((s) => s.isPlaying || s.isRecording);
  const project = vocal?.p,
    locked = vocal ? vocal.locked : busy;
  const suite: Suite = (project ? project.suite : channels[0]?.jdSuite) ?? blank(),
    stacks = suite.stacks ?? [];
  useFolded(stacks);
  const sources = project?.sharedMixer
    ? project.sharedMixer.channels.map(ch=>[ch.jdSourceId??'insert:'+ch.id,ch.name])
    : project
    ? project.tracks.map((t) => [t.id, t.name])
    : channels.map((ch) => [ch.jdSourceId ?? 'insert:' + ch.id, ch.name]);
  useEffect(() => {
    const open = () => {
      select([]);
      ref.current?.showModal();
    };
    window.addEventListener('jd-stacks', open);
    return () => window.removeEventListener('jd-stacks', open);
  }, []);
  function save(list: Stack[]) {
    const next = { ...suite, stacks: list };
    if (locked || !validSuite(next)) return;
    if (vocal) vocal.change({ ...vocal.p, suite: next });
    else
      store.setState({ mixerChannels: channels.map((ch, i) => (i === 0 ? { ...ch, jdSuite: next } : ch)) });
  }
  function patch(s: Stack, d: Partial<Stack>) {
    save(stacks.map((x) => (x === s ? { ...x, ...d } : x)));
  }
  return (
    <dialog className="jd-stack" aria-label="Track stacks" ref={ref}>
      <button onClick={() => ref.current?.close()}>Close</button>
      <h2>Track stacks</h2>
      <p>
        Folders only hide rows. Summing controls the main paths after the faders. Sends remain independent.
        Production groups mixer inserts, including all tracks sharing each insert.
      </p>
      {locked && <p>Stop transport and monitoring to edit routing. Folding is available.</p>}
      {stacks.map((s) => (
        <section key={s.id}>
          <h3>
            {s.name} · {s.kind === 'sum' ? 'Summing' : 'Folder'}
          </h3>
          <button aria-expanded={!folded.has(s.id)} onClick={() => toggle(s.id)}>
            {folded.has(s.id) ? 'Expand' : 'Collapse'} {s.name}
          </button>
          <p>{s.members.map((k) => sources.find((a) => a[0] === k)?.[1] ?? 'Unavailable').join(' · ')}</p>
          {s.kind === 'sum' && (
            <>
              <label>
                Group gain {s.db} dB
                <input
                  disabled={locked}
                  type="range"
                  min="-60"
                  max="10"
                  step=".5"
                  value={s.db}
                  onChange={(e) => patch(s, { db: +e.target.value })}
                />
              </label>
              <button disabled={locked} aria-pressed={s.mute} onClick={() => patch(s, { mute: !s.mute })}>
                Mute group
              </button>
            </>
          )}
          <button
            disabled={locked}
            onClick={() => {
              if (folded.has(s.id)) toggle(s.id);
              save(stacks.filter((x) => x !== s));
            }}
          >
            Ungroup
          </button>
        </section>
      ))}
      <fieldset disabled={locked}>
        <input aria-label="Stack name" maxLength={64} value={name} onChange={(e) => rename(e.target.value)} />
        <select
          aria-label="Stack type"
          value={kind}
          onChange={(e) => kindOf(e.target.value as Stack['kind'])}
        >
          <option value="folder">Folder</option>
          <option value="sum">Summing</option>
        </select>
        {sources
          .filter(([id]) => !stacks.some((s) => s.members.includes(id)))
          .map(([id, title]) => (
            <button type="button" className="jd-member" key={id}
              aria-pressed={members.includes(id)}
              onClick={() => select(list => list.includes(id) ? list.filter(k => k !== id) : [...list,id])}>
              <span aria-hidden="true">{members.includes(id) ? '✓' : '+'}</span> {title}
            </button>
          ))}
        <button
          disabled={!members.length || !name.trim()}
          onClick={() => {
            save([
              ...stacks,
              { id: crypto.randomUUID(), name: name.trim(), members, kind, mute: false, db: 0 },
            ]);
            select([]);
          }}
        >
          Create stack
        </button>
      </fieldset>
    </dialog>
  );
}
