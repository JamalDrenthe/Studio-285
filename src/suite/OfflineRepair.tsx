import { useEffect, useRef, useState } from 'react';
export function OfflineRepair() {
  const [reference, selectReference] = useState<File>();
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
      const backing: Float32Array[] = [];
      if (mode === 'backing') {
        if (!reference || reference.size > 64 * 1024 * 1024)
          throw Error('Choose a matching instrumental up to 64 MB first');
        const ref = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await reference.arrayBuffer());
        if (v !== version.current) return;
        if (ref.numberOfChannels > 2 || ref.length !== left.length)
          throw Error('Choose a mono or stereo instrumental of identical length');
        backing.push(ref.getChannelData(0).slice(), ref.getChannelData(ref.numberOfChannels - 1).slice());
      }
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
      w.postMessage({ left, right, mode, strength, backing }, [
        left.buffer,
        right.buffer,
        ...backing.map((x) => x.buffer as ArrayBuffer),
      ]);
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
          selectReference(undefined);
          choose(e.target.value);
        }}
      >
        <option value="speech">Audio Restore · RNNoise stereo</option>
        <option value="voice">Voice focus · RNNoise center</option>
        <option value="harmonic">Harmonic / percussive split</option>
        <option value="center">Stereo center</option>
        <option value="backing">Subtract instrumental</option>
      </select>
      {mode === 'center' && <p>Removes wide sounds. Centered instruments remain. Mono passes unchanged.</p>}
      {mode === 'backing' && (
        <label>
          Matching instrumental · same start, length and mix. Choose before the full mix.
          <input
            type="file"
            accept="audio/*"
            aria-label="Matching instrumental"
            onChange={(e) => {
              cancel();
              set(undefined);
              message('');
              selectReference(e.target.files?.[0]);
            }}
          />
        </label>
      )}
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
