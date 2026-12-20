import { useEffect, useRef, useState } from 'react';
import { Inspector, decodeCapture } from '../suite/Inspector';
import type { measureProgram } from './program';
export function Program({
  mode,
  render,
  locked,
}: {
  mode: string;
  render: () => Promise<Blob>;
  locked: boolean;
}) {
  const [reading, set] = useState<ReturnType<typeof measureProgram>>(),
    [status, tell] = useState(''),
    [busy, wait] = useState(false);
  const ref = useRef<Worker | null>(null),
    version = useRef(0);
  function cancel() {
    version.current++;
    ref.current?.terminate();
    ref.current = null;
  }
  useEffect(() => cancel, []);
  async function run() {
    cancel();
    const token = version.current;
    wait(true);
    set(undefined);
    tell('Rendering full mix locally…');
    try {
      const bytes = await (await render()).arrayBuffer();
      if (token !== version.current) return;
      const worker = (ref.current = new Worker(new URL('./program.worker.ts', import.meta.url), {
        type: 'module',
      }));
      tell('Measuring the exported stereo WAV…');
      worker.onmessage = ({ data }) => {
        if (token !== version.current) return;
        if (!data.error) set(data);
        tell(data.error ?? '');
        wait(false);
        cancel();
      };
      worker.onerror = () => {
        if (token === version.current) {
          tell('Measurement unavailable');
          wait(false);
          cancel();
        }
      };
      worker.postMessage(bytes, [bytes]);
    } catch (e) {
      if (token === version.current) {
        tell(String(e));
        wait(false);
        cancel();
      }
    }
  }
  return (
    <div className="jd-rack">
      <h3>Project analysis</h3>
      <button disabled={busy || locked} onClick={run}>
        Measure full mix
      </button>
      <button
        onClick={() => {
          cancel();
          set(undefined);
          wait(false);
          tell('');
        }}
      >
        Reset meter
      </button>
      <p role="status">{status}</p>
      {reading && (
        <output>
          <p>
            Last WAV · {reading.rate} Hz · {(reading.frames / reading.rate).toFixed(2)} s
          </p>
          {reading.peak === null ? (
            'No signal'
          ) : (
            <>
              <p>{reading.peak.toFixed(2)} dBFS sample peak</p>
              <p>{reading.truePeak?.toFixed(2)} dBTP reconstructed</p>
              <p>
                {reading.lufs === null
                  ? 'Below gate or shorter than 400 ms'
                  : reading.lufs.toFixed(2) + ' LUFS integrated'}
              </p>
            </>
          )}
        </output>
      )}
      <fieldset disabled={busy || locked}>
        <Inspector
          initialMode={mode}
          label="Analyze master"
          capture={async () => decodeCapture(await render())}
        />
      </fieldset>
    </div>
  );
}
