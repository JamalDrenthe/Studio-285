import { useEffect, useRef } from 'react';
import type { Session } from '../vocal/model';
function describe(a: Session, b: Session) {
  if (a.bpm !== b.bpm) return 'Tempo · ' + b.bpm + ' BPM';
  if (a.tracks.length !== b.tracks.length) return 'Tracks · ' + b.tracks.length;
  if (a.suite !== b.suite) return 'Master or return rack';
  if (a.clips !== b.clips) return 'Clip edit · ' + b.clips.length + ' clips';
  for (const t of b.tracks) {
    const old = a.tracks.find((x) => x.id === t.id);
    if (!old || old === t) continue;
    if (old.plugins !== t.plugins) return t.name + ' · Inserts';
    if (old.mix !== t.mix) return t.name + ' · ' + t.mix.style;
    if (old.automation !== t.automation) return t.name + ' · Automation';
    return t.name + ' · Mixer';
  }
  if (a.takeFolders !== b.takeFolders) return 'Take folder';
  return 'Session edit';
}
export function History({
  past,
  future,
  p,
  labels,
  step,
  close,
}: {
  past: Session[];
  future: Session[];
  p: Session;
  labels: WeakMap<Session, string>;
  step: (redo: boolean) => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const rows = [...past, p];
  return (
    <dialog
      ref={ref}
      className="js-editor"
      aria-label="Session history"
      onCancel={close}
      style={{ padding: 18, width: 'min(94vw,420px)' }}
    >
      <h2>Session history</h2>
      <button onClick={() => step(false)} disabled={!past.length}>
        Undo last edit
      </button>
      <button onClick={() => step(true)} disabled={!future.length}>
        Redo next edit
      </button>
      <button onClick={close}>Close</button>
      <ol reversed>
        {past
          .map((before, i) => (
            <li key={i} style={{ padding: 8, borderBottom: '1px solid #29394e' }}>
              {labels.get(rows[i + 1]) ?? describe(before, rows[i + 1])}
            </li>
          ))
          .reverse()}
      </ol>
      {!past.length && <p>No earlier edits in this session.</p>}
    </dialog>
  );
}
