import type { MidiOverlay } from '../../utils/midiRows';

// Capture from the first Note On, so waiting for the musician adds no leading silence.
// Clock conversion is supplied by the project's TempoMap, including any ramps.
export function midiTake(toGridMs: (elapsedMs: number) => number) {
  const notes: MidiOverlay['notes'] = [];
  const down = new Map<number, { at: number; velocity: number }>();
  let first: number | undefined;
  function release(id: number, at: number) {
    const held = down.get(id);
    if (!held) return;
    down.delete(id);
    if (notes.length >= 8000) throw Error('MIDI limit reached. Record a shorter phrase.');
    const start = Math.round(toGridMs(held.at)),
      end = Math.round(toGridMs(at));
    notes.push([id % 128, Math.floor(id / 128), held.velocity, start, Math.max(1, end - start)]);
  }
  return {
    event(data: Uint8Array | null, time: number) {
      if (!data || data.length !== 3) return;
      const [status, pitch, velocity] = data;
      const command = status & 240;
      if ((command !== 128 && command !== 144) || pitch > 127 || velocity > 127) return;
      const id = (status & 15) * 128 + pitch,
        on = command === 144 && velocity !== 0;
      if (first === undefined && !on) return;
      first ??= time;
      const elapsed = Math.max(0, time - first);
      release(id, elapsed);
      if (on) down.set(id, { at: elapsed, velocity });
    },
    finish(time: number) {
      if (first === undefined) throw Error('No MIDI notes. Choose the correct input or import a MIDI file.');
      for (const id of down.keys()) release(id, time - first);
      return notes.sort((a, b) => a[3] - b[3] || a[0] - b[0]);
    },
  };
}
