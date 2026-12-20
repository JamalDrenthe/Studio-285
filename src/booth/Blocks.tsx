import { useState } from 'react';
import { type Device, automatable } from '../suite/spec';
import { type Block, anchorBlock, defaultBlock, fits, placeBlock, readBlock } from '../suite/effectBlock';
import { PPQN } from '../tempo/tempoMap';
import { useDawStore } from '../store/useDawStore';
import { BlockRow } from './BlockRow';
import './blocks.css';

export function BlockEditor({
  device,
  apply,
  locked,
  duplicate,
  clips,
}: {
  clips?: { id: string; name: string; tick: number }[];
  device: Device;
  apply: (d: Device) => void;
  locked: boolean;
  duplicate?: (d: Device) => void;
}) {
  if (
    device.range ||
    !automatable(device.id, 'mix') ||
    ['jd-space', 'jd-grid', 'jd-echo', 'jd-guard', 'jd-clean'].includes(device.id)
  )
    return null;
  const existing = readBlock(device.automation?.mix);
  if (!existing && device.automation?.mix) return <small>Mix automation is in use.</small>;
  return (
    <details className="jd-block">
      <summary>{existing ? '◷ Effect block' : 'Effect block'}</summary>
      {existing && clips && (
        <label>
          Follow clip
          <select
            disabled={locked}
            value={device.automation?.mix?.anchor?.clip ?? ''}
            onChange={(e) => {
              const clip = clips.find((c) => c.id === e.target.value);
              apply(anchorBlock(device, clip?.id, clip?.tick));
            }}
          >
            <option value="">Fixed on timeline</option>
            {clips.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {(c.tick / PPQN).toFixed(2)} beats
              </option>
            ))}
          </select>
        </label>
      )}
      <BlockForm
        key={device.uid + JSON.stringify(existing)}
        {...{ device, apply, existing, locked, duplicate }}
      />
    </details>
  );
}
type Props = {
  device: Device;
  apply: (d: Device) => void;
  existing?: Block;
  locked: boolean;
  duplicate?: (d: Device) => void;
};
function BlockForm({ device, apply, existing, locked, duplicate }: Props) {
  const [b, set] = useState(existing ?? defaultBlock(device));
  const span = Math.max(PPQN * 4, Math.ceil(b.end / PPQN) * PPQN);
  const bar = (n: number) => (100 * n) / span + '%';
  return (
    <fieldset disabled={locked}>
      <small>Quarter notes from project start · 960 ticks per beat</small>
      <div className="jd-block-track">
        <div
          style={{
            left: bar(b.start),
            width: bar(b.end - b.start),
            background: fits(b)
              ? 'linear-gradient(90deg,transparent,#50ebc8 ' +
                (100 * b.rise) / (b.end - b.start) +
                '%,#50ebc8 ' +
                100 * (1 - b.fall / (b.end - b.start)) +
                '%,transparent)'
              : '#ff8480',
          }}
        />
      </div>
      {(
        [
          ['start', 'Start'],
          ['end', 'End'],
          ['rise', 'Fade in'],
          ['fall', 'Fade out'],
        ] as const
      ).map(([key, title]) => (
        <label key={key}>
          {title}
          <input
            aria-label={title + ' beats'}
            type="number"
            step={0.0625}
            min={0}
            max={20000000 / PPQN}
            value={b[key] / PPQN}
            onChange={(e) => set({ ...b, [key]: Math.round(+e.target.value * PPQN) })}
          />
          <input
            aria-label={title + ' handle'}
            type="range"
            min={key === 'start' ? 0 : 1}
            max={span}
            step={1}
            value={b[key]}
            onChange={(e) => set({ ...b, [key]: +e.target.value })}
          />
        </label>
      ))}
      <label>
        Block mix {b.mix}%{' '}
        <input
          type="range"
          min="0"
          max="100"
          value={b.mix}
          onChange={(e) => set({ ...b, mix: +e.target.value })}
        />
      </label>
      {!fits(b) && <p role="alert">Both fades must fit inside the block and last at least one tick.</p>}
      <button type="button" disabled={!fits(b)} onClick={() => apply(placeBlock(device, b))}>
        {existing ? 'Apply block' : 'Create block'}
      </button>
      {existing && (
        <button type="button" onClick={() => apply(placeBlock(device))}>
          Whole track
        </button>
      )}
      {existing && duplicate && (
        <button
          type="button"
          disabled={!fits(b)}
          onClick={() => duplicate({ ...placeBlock(device, b), uid: crypto.randomUUID() })}
        >
          Duplicate block
        </button>
      )}
    </fieldset>
  );
}
export function PlaylistBlocks() {
  const channels = useDawStore((s) => s.mixerChannels);
  const rows = channels.flatMap((ch) =>
    (ch.jdRack ?? [])
      .flatMap((d) => {
        const b = readBlock(d.automation?.mix);
        return b ? [{ ch, d, b }] : [];
      })
      .reverse(),
  );
  if (!rows.length) return null;
  const end = Math.max(4 * PPQN, ...rows.map(({ b }) => (Math.floor(b.end / (4 * PPQN)) + 1) * 4 * PPQN));
  return (
    <details className="jd-block-list">
      <summary>
        Effect blocks · {rows.length} · 0 to {(end / PPQN).toFixed(2)} beats
      </summary>
      {rows.map(({ ch, d, b }) => (
        <BlockRow key={ch.id + ':' + d.uid} {...{ ch, d, b, end }} />
      ))}
    </details>
  );
}
