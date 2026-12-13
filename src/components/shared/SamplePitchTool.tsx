import { useRef, useState } from 'react';
import { estimateSamplePitch } from '../../audio/samplePitch.js';

const LIMIT = 12 * 1024 * 1024;
type Result = ReturnType<typeof estimateSamplePitch>;

export function SamplePitchTool() {
  const dialog = useRef<HTMLDialogElement>(null);
  const revision = useRef(0);
  const [result, setResult] = useState<Result>(null);
  const [status, setStatus] = useState('');

  async function analyse(file: File) {
    const job = ++revision.current;
    setResult(null);
    if (file.size > LIMIT) {
      setStatus('This file exceeds 12 MB.');
      return;
    }
    setStatus('Analysing locally…');
    try {
      const context = new OfflineAudioContext(1, 1, 44100);
      const decoded = await context.decodeAudioData(await file.arrayBuffer());
      // Read only the first eight seconds. Select the louder channel rather than
      // summing phase-opposed stereo channels and inadvertently cancelling the tone.
      const end = Math.min(decoded.length, decoded.sampleRate * 8);
      let samples = decoded.getChannelData(0).subarray(0, end);
      if (decoded.numberOfChannels > 1) {
        const second = decoded.getChannelData(1).subarray(0, end);
        let l = 0, r = 0;
        for (let i = 0; i < end; i += 32) { l += samples[i] ** 2; r += second[i] ** 2; }
        if (r > l) samples = second;
      }
      const estimate = estimateSamplePitch(samples, decoded.sampleRate);
      if (revision.current !== job) return;
      setResult(estimate);
      setStatus(estimate ? 'Estimated sample pitch' : 'No stable note detected. Try a sustained, single-note sample.');
    } catch {
      if (revision.current === job) setStatus('This audio file could not be decoded by your browser.');
    }
  }

  return <>
    <button type="button" onClick={() => dialog.current?.showModal()} className="shrink-0 rounded px-2 py-0.5 text-cyan-300 hover:bg-cyan-300/10 focus-visible:outline focus-visible:outline-cyan-300">Sample pitch</button>
    <dialog
      ref={dialog}
      aria-labelledby="sample-pitch-title"
      onKeyDown={e => e.stopPropagation()}
      onClose={() => { revision.current++; setStatus(''); setResult(null); }}
      className="m-auto w-[min(90vw,28rem)] rounded-2xl border border-white/15 bg-[#111827] p-5 text-sm text-slate-100 backdrop:bg-black/70"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="sample-pitch-title" className="text-lg font-semibold">Sample pitch</h2>
        <form method="dialog"><button className="rounded px-2 py-1 text-slate-300 hover:bg-white/10">Close</button></form>
      </div>
      <p className="mt-2 text-slate-300">Find the closest note in a single-note sample. The first eight seconds are analysed on this device. No upload.</p>
      <label className="mt-4 block font-medium" htmlFor="sample-pitch-file">Choose an audio file (up to 12 MB)</label>
      <input id="sample-pitch-file" type="file" accept="audio/*,.wav,.mp3,.ogg,.flac,.aiff,.m4a"
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void analyse(file);
        }}
        className="mt-2 block w-full rounded border border-white/20 p-2 text-sm file:mr-2 file:rounded file:border-0 file:bg-cyan-300/10 file:text-cyan-200"
      />
      <div role="status" className="mt-4 min-h-6">
        {status}
        {result && <p className="mt-1 text-lg font-semibold text-cyan-200" data-testid="sample-pitch-result">
          {result.note} · {result.hz.toFixed(1)} Hz · {result.cents > 0 ? '+' : ''}{result.cents} cents
        </p>}
      </div>
    </dialog>
  </>;
}
