import { useEffect, useRef, useState } from 'react';
import { useDawStore } from '../store/useDawStore';
import { dawAudioEngine } from '../audio/DawAudioEngine';
import { download } from '../utils/studioFileExport';

export function MixerStems({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const task = useRef<AbortController | null>(null);
  const channels = useDawStore((s) => s.mixerChannels);
  const solo = channels.some((ch) => ch.solo);
  const choices = channels.filter((ch) => !ch.muted && (!solo || ch.solo));
  const [ids, select] = useState<number[]>([]);
  const [busy, wait] = useState(false);
  const [message, say] = useState('');
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => {
      task.current?.abort();
      task.current = null;
      el.close();
    };
  }, []);
  async function run() {
    if (task.current) return;
    const ctl = new AbortController();
    task.current = ctl;
    wait(true);
    say('Preparing…');
    const name = useDawStore.getState().activeProjectName;
    try {
      const archive = await dawAudioEngine.exportMixerStems(ids, ctl.signal, say);
      ctl.signal.throwIfAborted();
      download(archive, name + ' stems', 'zip');
      say('Archive ready · ' + ids.length + ' WAV files');
    } catch (e) {
      if (task.current === ctl) say(ctl.signal.aborted ? 'Cancelled · no file written' : String(e));
    } finally {
      if (task.current === ctl) {
        task.current = null;
        wait(false);
      }
    }
  }
  return (
    <dialog ref={ref} className="jd-stack" aria-label="Export mixer stems" onCancel={close}>
      <button onClick={close}>Close</button>
      <h2>Export mixer stems</h2>
      <p>
        Stereo WAV · 44.1 kHz · 16 bit · bar 1 through the full arrangement plus at least 4 seconds of
        effects.
      </p>
      <p>
        Each selected insert includes its own returns and master processing. Empty inserts render silence. The
        sum can differ from the full mix.
      </p>
      <div role="status">{message}</div>
      {busy ? (
        <button
          onClick={() => {
            task.current?.abort();
            say('Stopping after this render…');
          }}
        >
          Cancel export
        </button>
      ) : (
        <button disabled={!ids.length} onClick={run}>
          Export ZIP · {ids.length}
        </button>
      )}
      <fieldset disabled={busy}>
        <legend>Available inserts</legend>
        {choices.map((ch) => (
          <button
            type="button"
            className="jd-member"
            key={ch.id}
            aria-pressed={ids.includes(ch.id)}
            onClick={() =>
              select((list) => (list.includes(ch.id) ? list.filter((id) => id !== ch.id) : [...list, ch.id]))
            }
          >
            {ids.includes(ch.id) ? '✓' : '+'} {ch.id} · {ch.name}
          </button>
        ))}
      </fieldset>
    </dialog>
  );
}
