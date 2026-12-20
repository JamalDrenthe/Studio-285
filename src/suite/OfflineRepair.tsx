import { useEffect, useRef, useState } from 'react';
export function OfflineRepair() {
  const [strength, setStrength] = useState(25);
  const [mode, choose] = useState('speech'),
    [status, message] = useState('');
  const [result, set] = useState<{ main: string; rest: string; name: string }>();
  const worker = useRef<Worker | null>(null),
    version = useRef(0);
  function cancel() {
    version.current++;
    worker.current?.terminate();
    worker.current = null;
  }
  useEffect(() => () => cancel(), []);
  useEffect(
    () => () => {
      if (result) {
        URL.revokeObjectURL(result.main);
        URL.revokeObjectURL(result.rest);
      }
    },
    [result],
  );
  async function run(file: File) {
    cancel();
    set(undefined);
    message('Processing locally…');
    const v = version.current;
    try {
      if (file.size > 64 * 1024 * 1024) throw Error('Maximum 64 MB');
      const decoded = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await file.arrayBuffer());
      if (v !== version.current) return;
      if (decoded.duration > 90 || decoded.numberOfChannels > 2)
        throw Error('Choose a mono or stereo file up to 90 seconds');
      const left = decoded.getChannelData(0).slice(),
        right = decoded.getChannelData(decoded.numberOfChannels - 1).slice();
      const w = (worker.current = new Worker(new URL('./repair.worker.ts', import.meta.url), {
        type: 'module',
      }));
      w.onmessage = ({ data }) => {
        if (v !== version.current) return;
        cancel();
        if (data.error) {
          message(data.error);
          return;
        }
        set({ main: URL.createObjectURL(data.main), rest: URL.createObjectURL(data.rest), name: mode });
        message('48 kHz stereo · common gain ' + (-20 * Math.log10(data.peak)).toFixed(1) + ' dB');
      };
      w.onerror = () => {
        if (v === version.current) {
          message('Worker unavailable');
          cancel();
        }
      };
      w.postMessage({ left, right, mode, strength }, [left.buffer, right.buffer]);
    } catch (e) {
      if (v === version.current) message(String(e));
    }
  }
  return (
    <details className="jd-analysis">
      <summary>Offline repair & stems</summary>
      <select
        aria-label="Offline processing"
        value={mode}
        onChange={(e) => {
          cancel();
          set(undefined);
          message('');
          choose(e.target.value);
        }}
      >
        <option value="speech">Audio Restore · RNNoise stereo</option>
        <option value="voice">Voice focus · RNNoise center</option>
        <option value="harmonic">Harmonic / percussive split</option>
      </select>
      <p>
        Local file · 90 s max. Speech enhancement can remove music. The split separates sustained and
        transient sound.
      </p>
      {mode === 'speech' && (
        <label>
          Noise reduction mix · {strength}%
          <input
            type="range"
            min={0}
            max={100}
            value={strength}
            onChange={(e) => {
              cancel();
              set(undefined);
              message('');
              setStrength(Number(e.target.value));
            }}
          />
        </label>
      )}
      <label>
        Process local audio
        <input
          type="file"
          accept="audio/*"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void run(f);
            e.target.value = '';
            e.target.value = '';
          }}
        />
      </label>
      <span role="status">{status}</span>
      {status === 'Processing locally…' && (
        <button
          type="button"
          onClick={() => {
            cancel();
            message('');
          }}
        >
          Cancel
        </button>
      )}
      {result && (
        <div>
          <a href={result.main} download={result.name + '.wav'}>
            Main WAV
          </a>{' '}
          ·{' '}
          <a href={result.rest} download={result.name + ' residual.wav'}>
            Residual WAV
          </a>
        </div>
      )}
    </details>
  );
}
