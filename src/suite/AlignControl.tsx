import { useEffect, useRef, useState } from 'react';
export function AlignControl({ source, apply }: { source?: AudioBuffer; apply: (v: number) => void }) {
  const [status, set] = useState(''),
    [offset, suggest] = useState<number | null>(null);
  const [take, choose] = useState<File>();
  const job = useRef<Worker | null>(null),
    token = useRef(0);
  function stop() {
    job.current?.terminate();
    job.current = null;
    token.current++;
  }
  useEffect(() => () => stop(), [source]);
  async function analyze(file: File) {
    stop();
    suggest(null);
    set('Comparing onsets…');
    const version = token.current;
    try {
      if (!take && !source) throw Error('Choose the source first.');
      const rate = source?.sampleRate ?? 48000;
      const decoder = new OfflineAudioContext(2, 1, rate);
      async function decode(input: File) {
        if (input.size > 32 * 1024 * 1024) throw Error('Limit 32 MB');
        return decoder.decodeAudioData(await input.arrayBuffer());
      }
      const a = source ?? (await decode(take!)),
        b = await decode(file);
      if (version !== token.current) return;
      const left = a.getChannelData(0).slice(0, rate * 8),
        right = b.getChannelData(0).slice(0, rate * 8);
      const worker = (job.current = new Worker(new URL('./alignment.worker.ts', import.meta.url), {
        type: 'module',
      }));
      worker.onmessage = ({ data }) => {
        if (version !== token.current) return;
        suggest(data);
        set(data === null ? 'No reliable match' : 'Estimated shift');
        stop();
      };
      worker.onerror = () => {
        if (version === token.current) {
          set('Comparison unavailable');
          stop();
        }
      };
      worker.postMessage({ source: left, reference: right, rate }, [left.buffer, right.buffer]);
    } catch (e) {
      if (version === token.current) set(String(e));
    }
  }
  return (
    <div className="jd-analysis">
      <p>
        Compare the first 8 seconds of two sources. One offset, up to 150 ms. Negative offsets add monitoring
        latency.
      </p>
      {!source && (
        <label>
          Source
          <input
            type="file"
            accept="audio/*"
            onChange={(e) => {
              stop();
              suggest(null);
              set('');
              choose(e.target.files?.[0]);
            }}
          />
        </label>
      )}
      <label>
        Alignment reference
        <input
          type="file"
          accept="audio/*"
          disabled={!source && !take}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void analyze(f);
            e.target.value = '';
          }}
        />
      </label>
      <span role="status">{status}</span>
      {offset !== null && (
        <button type="button" onClick={() => apply(offset)}>
          Apply {offset} ms
        </button>
      )}
      {status === 'Comparing onsets…' && (
        <button
          type="button"
          onClick={() => {
            stop();
            set('');
          }}
        >
          Cancel
        </button>
      )}
    </div>
  );
}
