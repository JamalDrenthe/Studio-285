import type { Device, Lane } from './spec';
import { PPQN } from '../tempo/tempoMap';

export type Block = { start: number; end: number; rise: number; fall: number; mix: number };
export function readBlock(lane?: Lane): Block | undefined {
  if (!lane?.block || lane.off || lane.shape !== 'linear' || lane.points.length !== 4) return;
  const [a, b, c, d] = lane.points;
  if (a[1] !== 0 || d[1] !== 0 || b[1] !== c[1]) return;
  return { start: a[0], end: d[0], rise: b[0] - a[0], fall: d[0] - c[0], mix: b[1] };
}
export function fits(block: Block) {
  const { start, end, rise, fall, mix } = block;
  return (
    [start, end, rise, fall, mix].every(Number.isFinite) &&
    start >= 0 &&
    end <= 2e7 &&
    rise >= 1 &&
    fall >= 1 &&
    end - start - rise - fall >= 1 &&
    mix >= 0 &&
    mix <= 100
  );
}
export function blockLane(block: Block): Lane {
  if (!fits(block)) throw Error('Check effect block boundaries and fades.');
  const { start, end, rise, fall, mix } = block;
  return {
    block: true,
    shape: 'linear',
    points: [
      [start, 0],
      [start + rise, mix],
      [end - fall, mix],
      [end, 0],
    ],
  };
}
export function placeBlock(d: Device, block?: Block): Device {
  if (d.range || (d.automation?.mix && !readBlock(d.automation.mix)))
    throw Error('Existing range or Mix automation');
  const automation = { ...d.automation };
  if (block) {
    const old = readBlock(automation.mix),
      anchor = automation.mix?.anchor;
    automation.mix = blockLane(block);
    if (anchor && old) automation.mix.anchor = { ...anchor, offset: anchor.offset + block.start - old.start };
  } else delete automation.mix;
  return { ...d, automation: Object.keys(automation).length ? automation : undefined };
}
export function defaultBlock(d: Device, start = 0): Block {
  return { start, end: start + 4 * PPQN, rise: PPQN / 8, fall: PPQN / 8, mix: d.params.mix || 100 };
}

export function moveBlock(b: Block, edge: 'start' | 'end' | 'move', delta: number): Block {
  const min = b.rise + b.fall + 1;
  if (edge === 'start') return { ...b, start: Math.min(b.end - min, Math.max(0, b.start + delta)) };
  if (edge === 'end') return { ...b, end: Math.min(2e7, Math.max(b.start + min, b.end + delta)) };
  const shift = Math.max(-b.start, Math.min(delta, 2e7 - b.end));
  return { ...b, start: b.start + shift, end: b.end + shift };
}
export function splitBlock(d: Device, tick: number): Device[] {
  const b = readBlock(d.automation?.mix);
  if (!b) throw Error('Select a block first.');
  const fade = Math.min(24, Math.floor(tick - b.start - b.rise - 1), Math.floor(b.end - tick - b.fall - 1));
  if (fade < 1) throw Error('Place the playhead inside the block, between the fades.');
  return [
    placeBlock(d, { ...b, end: tick, fall: fade }),
    { ...placeBlock(d, { ...b, start: tick, rise: fade }), uid: crypto.randomUUID() },
  ];
}

export function anchorBlock(d: Device, clip?: string, start = 0): Device {
  const b = readBlock(d.automation?.mix);
  if (!b) return d;
  const mix = { ...d.automation!.mix };
  if (clip) mix.anchor = { clip, offset: b.start - start };
  else delete mix.anchor;
  return { ...d, automation: { ...d.automation, mix } };
}
export function followClip(d: Device, clip: string, start?: number): Device {
  const lane = d.automation?.mix;
  if (lane?.anchor?.clip !== clip) return d;
  const b = readBlock(lane);
  if (!b) return d;
  if (start === undefined) return anchorBlock(d);
  const shifted = moveBlock(b, 'move', start + lane.anchor.offset - b.start);
  // Preserve the original offset after clamping so the block returns when the clip moves back.
  return { ...d, automation: { ...d.automation, mix: { ...blockLane(shifted), anchor: lane.anchor } } };
}
