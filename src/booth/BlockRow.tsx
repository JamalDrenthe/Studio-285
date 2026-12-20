import { useRef, useState } from 'react';
import { barTick } from '../tempo/projectTempo';
import { useDawStore as store } from '../store/useDawStore';
import { type Device, validRack, names } from '../suite/spec';
import { type Block, anchorBlock, moveBlock, placeBlock, splitBlock } from '../suite/effectBlock';
import { type MixerChannel } from '../types/daw';
import { insertKeys } from '../suite/detector';
import { openLane, openInsert } from './Routes';

export function BlockRow({ ch, d, b, end }: { ch: MixerChannel; d: Device; b: Block; end: number }) {
  const channels = store((s) => s.mixerChannels);
  const tracks = store((s) => s.playlistTracks);
  const clips = store((s) => s.playlistClips).filter((c) =>
    tracks.some((t) => t.id === c.trackId && t.mixerInsert === ch.id),
  );
  const locked = store((s) => s.isPlaying || s.isRecording);
  const [preview, set] = useState<Block>();
  const [error, warn] = useState('');
  const [target, choose] = useState(ch.id);
  const drag = useRef<{ edge: 'move' | 'start' | 'end'; x: number; width: number; device: Device } | null>(
    null,
  );
  const dialog = useRef<HTMLDialogElement>(null);
  const row = preview ?? b;
  function commit(
    action: 'anchor' | 'move' | 'copy' | 'split' | 'remove' | 'whole' | 'up' | 'down',
    block?: Block,
    clipId?: string,
  ) {
    const s = store.getState(),
      list = ch.jdRack ?? [],
      index = list.indexOf(d);
    if (s.isRecording || s.isPlaying || index < 0 || !s.mixerChannels.includes(ch)) return;
    try {
      const dest = action === 'copy' ? channels.find((c) => c.id === target) : ch;
      if (!dest) throw Error('Choose a destination.');
      const next = [...(dest.jdRack ?? [])];
      if (action === 'anchor') {
        const clip = clips.find((c) => c.id === clipId);
        next[index] = anchorBlock(d, clip?.id, clip ? barTick(clip.startBar) : 0);
      } else if (action === 'copy') {
        if (d.sidechain && !insertKeys(channels, dest).has(d.sidechain))
          throw Error('This copy would create a detector loop.');
        next.push({ ...anchorBlock(d), uid: crypto.randomUUID() });
      } else if (action === 'split')
        next.splice(index, 1, ...splitBlock(d, Math.round(barTick(s.currentBar))));
      else if (action === 'remove') next.splice(index, 1);
      else if (action === 'up' || action === 'down') {
        const other = index + (action === 'up' ? 1 : -1);
        if (!next[other]) return;
        [next[index], next[other]] = [next[other], next[index]];
      } else next[index] = placeBlock(d, block);
      if (!validRack(next) || next.length + (dest.jdClassicSlots ?? 0) > 16)
        throw Error('Check the 16 slot rack limit.');
      dialog.current?.close();
      warn('');
      store.setState({
        mixerChannels: s.mixerChannels.map((c) => (c === dest ? { ...c, jdRack: next } : c)),
      });
    } catch (e) {
      warn(String(e));
    }
  }
  function open() {
    warn('');
    dialog.current?.showModal();
  }
  return (
    <div>
      <button onClick={open} aria-label={'Block actions ' + names[d.id] + ' ' + ch.name}>
        {ch.name} · {names[d.id]}
        {d.enabled ? '' : ' · Bypassed'} ▾
      </button>
      <div className="jd-block-track">
        <button
          style={{
            left: (100 * row.start) / end + '%',
            width: (100 * (row.end - row.start)) / end + '%',
            touchAction: 'none',
            cursor: locked ? 'default' : 'grab',
          }}
          title="Drag center to move, edges to resize. Double click for the mixer."
          onContextMenu={(e) => {
            e.preventDefault();
            open();
          }}
          onDoubleClick={() => openInsert(ch.id, false, d.uid)}
          onPointerDown={(e) => {
            if (locked || e.button !== 0) return;
            const box = e.currentTarget.getBoundingClientRect(),
              side = Math.min(14, box.width * 0.25);
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = {
              x: e.clientX,
              edge: e.clientX - box.left < side ? 'start' : box.right - e.clientX < side ? 'end' : 'move',
              width: e.currentTarget.parentElement!.clientWidth,
              device: d,
            };
          }}
          onPointerMove={(e) => {
            const a = drag.current;
            if (!a || a.device !== d || !a.width) return;
            const delta = Math.round(((e.clientX - a.x) * end) / a.width / 60) * 60;
            set(moveBlock(b, a.edge, delta));
          }}
          onPointerUp={() => {
            if (drag.current?.device === d && preview && (preview.start !== b.start || preview.end !== b.end))
              commit('move', preview);
            drag.current = null;
            set(undefined);
          }}
          onLostPointerCapture={() => {
            drag.current = null;
            set(undefined);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
              e.preventDefault();
              e.stopPropagation();
              commit(
                'move',
                moveBlock(
                  b,
                  e.shiftKey ? 'end' : e.altKey ? 'start' : 'move',
                  e.key === 'ArrowRight' ? 60 : -60,
                ),
              );
            }
          }}
          onClick={(e) => {
            if (e.detail === 0) open();
          }}
          aria-label={'Edit ' + names[d.id] + ' block'}
        >
          {row.mix}% · {+(row.start / 960).toFixed(3)} → {+(row.end / 960).toFixed(3)}
        </button>
      </div>
      <dialog ref={dialog} className="jd-stack" aria-label="Effect block actions">
        <h2>
          {names[d.id]} · {ch.name}
        </h2>
        <button onClick={() => dialog.current?.close()}>Close</button>
        <button
          onClick={() => {
            dialog.current?.close();
            openInsert(ch.id, false, d.uid);
          }}
        >
          Open mixer
        </button>
        <button
          onClick={() => {
            dialog.current?.close();
            openLane(ch.id, d.uid, 'mix');
          }}
        >
          Edit Mix automation
        </button>
        <fieldset disabled={locked}>
          <label>
            Follow clip
            <select
              value={d.automation?.mix?.anchor?.clip ?? ''}
              onChange={(e) => commit('anchor', undefined, e.target.value)}
            >
              <option value="">Fixed on timeline</option>
              {clips.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · bar {c.startBar}
                </option>
              ))}
            </select>
          </label>
          <p>
            Follows moves on the same mixer insert. Moving to a different insert or deleting the clip leaves
            the block at its last position.
          </p>
          <button onClick={() => commit('split')}>Split at playhead</button>
          <button onClick={() => commit('whole')}>Whole track</button>
          <button onClick={() => commit('up')}>Process later</button>
          <button onClick={() => commit('down')}>Process earlier</button>
          <label>
            Destination
            <select value={target} onChange={(e) => choose(+e.target.value)}>
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <button onClick={() => commit('copy')}>Copy block</button>
          <button onClick={() => commit('remove')}>Remove insert</button>
        </fieldset>
        {error && <p role="alert">{error}</p>}
      </dialog>
    </div>
  );
}
