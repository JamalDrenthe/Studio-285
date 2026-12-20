import { useEffect, useRef, useState } from 'react';
import { localMixPlan, type MixInput } from '../utils/aiMixPlan';
import type { Session } from '../vocal/model';
import type { Library } from '../vocal/audio';

export function AutoBalance({
  project,
  assets,
  apply,
}: {
  project: Session;
  assets: Library;
  apply: (p: Session) => void;
}) {
  const [changes, review] = useState<{ index: number; volume: number }[]>([]);
  const [status, notify] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function measure() {
    pending.current?.abort();
    const controller = (pending.current = new AbortController());
    review([]);
    notify('Measuring…');
    const channels: MixInput[] = [];
    const solo = project.tracks.some((t) => t.solo);
    for (const [id, t] of project.tracks.entries()) {
      if (t.mute || (solo && !t.solo)) continue;
      let peak = 0,
        power = 0,
        n = 0,
        seconds = 8;
      for (const c of project.clips) {
        if (c.track !== t.id || c.muted || seconds <= 0) continue;
        const b = assets.get(c.asset);
        if (!b) continue;
        const scale = 10 ** (c.trim / 20),
          first = Math.max(0, Math.round(c.offset * b.sampleRate));
        const end = Math.min(b.length, first + Math.round(Math.min(seconds, c.length) * b.sampleRate));
        if (end <= first) continue;
        for (let ch = 0; ch < b.numberOfChannels; ch++) {
          const x = b.getChannelData(ch);
          for (let i = first; i < end; i++) {
            const v = x[i] * scale;
            peak = Math.max(peak, Math.abs(v));
            power += v * v;
            n++;
          }
        }
        seconds -= (end - first) / b.sampleRate;
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (controller.signal.aborted) return;
      }
      if (n && peak > 1e-5)
        channels.push({
          id,
          role: t.bus === 'Vocals' ? 'vocal' : 'music',
          fader: t.volume,
          rms: 10 * Math.log10(power / n),
          peak: 20 * Math.log10(peak),
        });
    }
    const next = localMixPlan(channels)
      .edits.map((e) => ({
        index: e.id,
        volume: Math.max(-60, Math.min(10, project.tracks[e.id].volume + e.level)),
      }))
      .filter((c) => c.volume !== project.tracks[c.index].volume);
    review(next);
    notify(
      !channels.length ? 'No measurable sources' : next.length ? 'Review faders' : 'No adjustment needed',
    );
    pending.current = null;
  }
  return (
    <details className="jd-analysis">
      <summary>AI Mix · local balance</summary>
      <p>
        Measures up to 8 seconds per track before inserts. Applying faders closes this editor and discards
        unapplied insert edits.
      </p>
      <button type="button" onClick={measure}>
        Review balance
      </button>
      <span role="status">{status}</span>
      {changes.map(({ index, volume }) => (
        <p key={index}>
          {project.tracks[index].name} · {project.tracks[index].volume.toFixed(1)} → {volume.toFixed(1)} dB
        </p>
      ))}
      {changes.length > 0 && (
        <button
          type="button"
          onClick={() =>
            apply({
              ...project,
              tracks: project.tracks.map((t, i) => {
                const edit = changes.find((e) => e.index === i);
                return edit ? { ...t, volume: edit.volume } : t;
              }),
            })
          }
        >
          Apply faders only
        </button>
      )}
      {(changes.length > 0 || status === 'Measuring…') && (
        <button
          type="button"
          onClick={() => {
            pending.current?.abort();
            notify('');
            review([]);
          }}
        >
          Cancel
        </button>
      )}
    </details>
  );
}
