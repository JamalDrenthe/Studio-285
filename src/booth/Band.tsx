import { useEffect, useRef, useState } from 'react';
import { crossing } from './band';
import type { Region } from '../vocal/regions';
export function Band({
  source,
  span,
  offset,
  tempo,
  length,
  select,
  locked,
  preview,
  save,
}: {
  source: AudioBuffer;
  span: Region;
  offset: number;
  tempo: number;
  length: number;
  select: (r: Region) => void;
  locked: boolean;
  preview: (b: AudioBuffer) => void;
  save: (b: AudioBuffer, label: string, valid: () => boolean) => Promise<void>;
}) {
  const rate = source.sampleRate,
    scale = rate * tempo;
  const [low, setLow] = useState(500),
    [high, setHigh] = useState(Math.min(1500, rate / 2)),
    [db, setDb] = useState(-12);
  const [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  const job = useRef<Worker | null>(null);
  const start = Math.max(0, Math.round((offset + span.start) * scale)),
    end = Math.min(source.length, Math.round((offset + span.end) * scale));
  function cancel() {
    job.current?.terminate();
    job.current = null;
    setBusy(false);
    setMessage('');
  }
  useEffect(() => {
    cancel();
    return () => {
      job.current?.terminate();
      job.current = null;
    };
  }, [start, end, source, locked]);
  function snap() {
    const point = (i: number) =>
      crossing(
        source.getChannelData(0),
        i,
        Math.floor(rate * 0.005),
        Math.ceil(offset * scale),
        Math.floor((offset + length) * scale),
      ) /
        scale -
      offset;
    const a = Math.max(0, point(start)),
      b = Math.min(length, point(end));
    if (b - a >= 0.001) select({ start: a, end: b });
  }
  function run(apply: boolean) {
    if (locked || job.current) return;
    setMessage('Processing…');
    setBusy(true);
    function fail(e: unknown) {
      cancel();
      setMessage(String(e));
    }
    try {
      const worker = new Worker(new URL('./band.worker.ts', import.meta.url), { type: 'module' });
      job.current = worker;
      const valid = () => job.current === worker;
      worker.onerror = (e) => {
        if (valid()) fail(e.message || 'Audio worker failed');
      };
      worker.onmessage = async ({ data }) => {
        if (!valid()) return;
        try {
          if (data.error) throw Error(data.error);
          const b = new AudioBuffer({
            sampleRate: rate,
            length: source.length,
            numberOfChannels: source.numberOfChannels,
          });
          for (let i = 0; i < b.numberOfChannels; i++) {
            b.getChannelData(i).set(source.getChannelData(i));
            b.getChannelData(i).set(data.result[i], start);
          }
          if (apply) await save(b, 'Spectral edit · ' + low + ' to ' + high + ' Hz · ' + db + ' dB', valid);
          else preview(b);
          if (valid()) cancel();
        } catch (e) {
          if (valid()) fail(e);
        }
      };
      const channels = Array.from({ length: source.numberOfChannels }, (_, i) =>
        source.getChannelData(i).slice(start, end),
      );
      worker.postMessage(
        { channels, rate, low, high, db },
        channels.map((x) => x.buffer),
      );
    } catch (e) {
      fail(e);
    }
  }
  const disabled =
    busy ||
    locked ||
    end - start < 2 ||
    !(low >= 0 && high > low && high <= rate / 2 && db >= -60 && db <= 12 && db !== 0);
  return (
    <details
      onToggle={(e) => {
        if (!e.currentTarget.open) cancel();
      }}
    >
      <summary>Spectral edit · selected region</summary>
      <div className="v-edit-bar">
        <button disabled={busy || locked} onClick={snap}>
          Snap to zero
        </button>
        <label>
          Low Hz
          <input
            type="number"
            disabled={busy}
            min={0}
            max={rate / 2}
            value={low}
            onChange={(e) => setLow(+e.target.value)}
          />
        </label>
        <label>
          High Hz
          <input
            type="number"
            disabled={busy}
            min={0}
            max={rate / 2}
            value={high}
            onChange={(e) => setHigh(+e.target.value)}
          />
        </label>
        <label>
          Band dB
          <input
            type="number"
            disabled={busy}
            min={-60}
            max={12}
            value={db}
            onChange={(e) => setDb(+e.target.value)}
          />
        </label>
        <button disabled={disabled} onClick={() => run(false)}>
          Preview band
        </button>
        <button disabled={disabled} onClick={() => run(true)}>
          Apply band
        </button>
        {busy && <button onClick={cancel}>Cancel edit</button>}
        <small role="status">
          {message || 'Source frequencies · ' + (rate / 1024).toFixed(1) + ' Hz per bin · creates a new copy'}
        </small>
      </div>
    </details>
  );
}
