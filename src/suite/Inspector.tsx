import { useEffect, useRef, useState } from 'react';
import { similarity, type Reading } from './inspect';
import './rack.css';
const modes = [
  'Spectrum',
  'Loudness',
  'Oscilloscope',
  'Vectorscope',
  'Phase Meter',
  'Reference',
  'Tuner',
  'Spectrogram',
  'Sample Match',
  'Mix Assistant',
];
export async function decodeCapture(blob: Blob) {
  const decoder = new OfflineAudioContext(2, 1, 48000);
  return decoder.decodeAudioData(await blob.arrayBuffer());
}
export function Inspector({
  initialMode,
  capture,
  label,
  processed,
}: {
  initialMode?:string;
  capture: () => Promise<AudioBuffer>;
  label: string;
  processed?: () => Promise<AudioBuffer>;
}) {
  const [mode, choose] = useState(initialMode&&modes.includes(initialMode)?initialMode:modes[0]),
    [data, set] = useState<Reading>(),
    [ref, compare] = useState<Reading>();
  const [matches, rank] = useState<{ name: string; score: number }[]>([]);
  const [status, notify] = useState('');
  const job = useRef<Worker | null>(null),
    token = useRef(0);
  function cancel() {
    token.current++;
    job.current?.terminate();
    job.current = null;
  }
  useEffect(() => () => cancel(), []);
  const [reading, describe] = useState('');
  async function find(files: File[]) {
    if (!data || !files.length) return;
    cancel();
    rank([]);
    const version = token.current;
    const scores: { name: string; score: number }[] = [];
    const worker = (job.current = new Worker(new URL('./inspect.worker.ts', import.meta.url), {
      type: 'module',
    }));
    for (const file of files.slice(0, 24)) {
      notify('Comparing ' + file.name);
      try {
        if (file.size > 32 * 1024 * 1024) continue;
        const buffer = await decodeCapture(file);
        if (version !== token.current) return;
        const rate = buffer.sampleRate,
          left = buffer.getChannelData(0).slice(0, rate * 8),
          right = buffer.getChannelData(buffer.numberOfChannels > 1 ? 1 : 0).slice(0, rate * 8);
        const score = await new Promise<number>((resolve, reject) => {
          worker.onmessage = (e) => resolve(similarity(data, e.data));
          worker.onerror = () => reject(Error('Comparison unavailable'));
          worker.postMessage({ left, right, rate }, [left.buffer, right.buffer]);
        });
        if (version !== token.current) return;
        scores.push({ name: file.name, score });
        rank([...scores].sort((a, b) => b.score - a.score));
      } catch {
        if (version !== token.current) return;
      }
    }
    if (version === token.current) {
      notify(scores.length + ' of ' + files.length + ' compared');
      cancel();
    }
  }
  async function run(file?: File, after = false) {
    cancel();
    const version = token.current;
    if (!file) rank([]);
    notify('Reading…');
    try {
      if (file && file.size > 32 * 1024 * 1024) throw Error('Reference limit 32 MB');
      const buffer = await (file ? decodeCapture(file) : after && processed ? processed() : capture());
      if (version !== token.current) return;
      const rate = buffer.sampleRate,
        left = buffer.getChannelData(0).slice(0, rate * 8),
        right = buffer.getChannelData(buffer.numberOfChannels > 1 ? 1 : 0).slice(0, rate * 8);
      const w = (job.current = new Worker(new URL('./inspect.worker.ts', import.meta.url), {
        type: 'module',
      }));
      w.onmessage = (e) => {
        if (version !== token.current) return;
        (file ? compare : set)(e.data);
        if (!file) describe(after ? 'Processed mix' : label.replace('Analyze ', ''));
        notify('');
        cancel();
      };
      w.onerror = () => {
        if (version === token.current) {
          notify('Analysis unavailable');
          cancel();
        }
      };
      w.postMessage({ left, right, rate }, [left.buffer, right.buffer]);
    } catch (e) {
      if (version === token.current) notify(String(e));
    }
  }
  return (
    <details className="jd-analysis">
      <summary>Analysis · {mode}</summary>
      <select
        aria-label="Analysis view"
        value={mode}
        onChange={(e) => {
          cancel();
          notify('');
          choose(e.target.value);
        }}
      >
        {modes.map((m) => (
          <option key={m}>{m}</option>
        ))}
      </select>
      <button type="button" onClick={() => run()}>
        {label} · up to 8 s
      </button>
      {processed && (
        <button type="button" onClick={() => run(undefined, true)}>
          Analyze processed mix
        </button>
      )}
      {reading && <p>Last capture · {reading}</p>}
      {status && (
        <button
          type="button"
          onClick={() => {
            cancel();
            notify('');
          }}
        >
          Cancel
        </button>
      )}
      <span role="status">{status}</span>
      {['Reference', 'Sample Match'].includes(mode) && (
        <label>
          Reference
          <input
            type="file"
            accept="audio/*"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                compare(undefined);
                void run(file);
              }
            }}
          />
        </label>
      )}
      {mode === 'Sample Match' && data && (
        <>
          <label>
            Rank samples · up to 24 files
            <input
              type="file"
              accept="audio/*"
              multiple
              onChange={(e) => {
                void find(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
          </label>
          <ol>
            {matches.map(({ name, score }, i) => (
              <li key={i}>
                {name} · {(100 * score).toFixed(1)}%
              </li>
            ))}
          </ol>
        </>
      )}
      {data && <Display d={data} reference={ref} mode={mode} />}
    </details>
  );
}
function Display({ d, reference: r, mode }: { d: Reading; reference?: Reading; mode: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current?.getContext('2d');
    if (!c) return;
    c.clearRect(0, 0, 480, 180);
    c.strokeStyle = '#71efd1';
    c.lineWidth = 1.5;
    if (mode === 'Spectrogram') {
      d.image.forEach((col, i) =>
        col.forEach((v, k) => {
          c.fillStyle = 'hsl(' + (185 - v) + ' 85% ' + Math.max(4, 90 + v) + '%)';
          c.fillRect(5 * i, 180 - ((k + 1) * 180) / 64, 5, 3);
        }),
      );
      return;
    }
    function draw(v: number[], color: string) {
      if (!c) return;
      c.strokeStyle = color;
      c.beginPath();
      v.forEach((y, i) => c.lineTo((i * 480) / (v.length - 1), Math.max(0, Math.min(180, y))));
      c.stroke();
    }
    if (mode === 'Vectorscope') {
      c.beginPath();
      for (const [x, y] of d.xy) c.lineTo(240 + 80 * (x - y), 90 - 80 * (x + y));
      c.stroke();
    } else if (mode === 'Oscilloscope')
      draw(
        d.line.map((v) => 90 - v * 84),
        '#71efd1',
      );
    else if (mode === 'Phase Meter' || mode === 'Loudness') {
      c.fillStyle = '#71efd1';
      c.fillRect(
        0,
        65,
        480 * (mode === 'Phase Meter' ? (1 + d.phase) / 2 : Math.max(0, 1 + (d.lufs ?? -80) / 80)),
        50,
      );
    } else {
      draw(
        d.spectrum.map((v) => -2 * v),
        '#71efd1',
      );
      if (r && (mode === 'Reference' || mode === 'Sample Match'))
        draw(
          d.spectrum.map(
            (_, i) => -2 * ((r.spectrum[Math.round((i * d.rate) / r.rate)] ?? -160) + d.rms - r.rms),
          ),
          '#ffb657',
        );
    }
  }, [d, r, mode]);
  const midi = d.pitch ? 69 + 12 * Math.log2(d.pitch / 440) : 0;
  const note = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][Math.round(midi) % 12];
  const details =
    mode === 'Tuner'
      ? d.pitch
        ? note +
          (Math.floor(Math.round(midi) / 12) - 1) +
          ' · ' +
          d.pitch.toFixed(1) +
          ' Hz · ' +
          Math.round((midi - Math.round(midi)) * 100) +
          ' ct'
        : 'No stable pitch'
      : mode === 'Reference' || mode === 'Sample Match'
        ? r
          ? 'Reference offset ' +
            (d.rms - r.rms).toFixed(1) +
            ' dB · spectral similarity ' +
            (100 * similarity(d, r)).toFixed(1) +
            '%'
          : 'Load reference'
        : mode === 'Mix Assistant'
          ? d.peak <= -150
            ? 'Silence'
            : d.peak > -0.5
              ? 'Reduce output gain'
              : d.phase < 0
                ? 'Check mono cancellation'
                : d.bass > 0.7
                  ? 'Review low end'
                  : 'Check balance against reference'
          : mode === 'Oscilloscope'
            ? '512 samples near peak energy'
            : mode === 'Vectorscope'
              ? 'Side × mid'
              : mode === 'Phase Meter'
                ? 'Correlation from −1 to +1'
                : mode === 'Loudness'
                  ? d.lufs === null
                    ? 'Below gate or shorter than 400 ms'
                    : d.lufs.toFixed(1) + ' LUFS · captured interval'
                  : '0 to ' + (d.rate / 2000).toFixed(1) + ' kHz';
  return (
    <figure>
      <canvas width={480} height={180} ref={canvas} aria-label={mode} />
      <figcaption>
        {details}
        <br />
        Peak {d.peak.toFixed(1)} · RMS {d.rms.toFixed(1)} dBFS · Phase {d.phase.toFixed(2)}
      </figcaption>
    </figure>
  );
}
