import { useEffect, useRef, useState } from 'react';
import { midiTake } from './capture';
import type { MidiOverlay } from '../../utils/midiRows';

type Props = {
  toGridMs: (ms: number) => number;
  received: (notes: MidiOverlay['notes']) => void;
  fail: (msg: string) => void;
};
export function Keyboard({ toGridMs, received, fail }: Props) {
  const [devices, setDevices] = useState<MIDIInput[]>([]);
  const [port, choose] = useState(0);
  const [armed, arm] = useState(false);
  const take = useRef<ReturnType<typeof midiTake> | null>(null);
  const cleanup = useRef<() => void>(() => {});
  useEffect(() => () => cleanup.current(), []);
  async function find() {
    try {
      const access = await navigator.requestMIDIAccess({ sysex: false });
      const list = Array.from(access.inputs.values());
      setDevices(list);
      choose(0);
      if (!list.length) throw Error('No MIDI device.');
    } catch (e) {
      fail(String(e) + ' Use Import MIDI or the Piano Roll.');
    }
  }
  function record() {
    const input = devices[port];
    if (!input) return;
    const stream = midiTake(toGridMs);
    const onData = (event: MIDIMessageEvent) => {
      try {
        stream.event(event.data, event.timeStamp);
      } catch (e) {
        cleanup.current();
        arm(false);
        fail(String(e));
      }
    };
    take.current = stream;
    input.addEventListener('midimessage', onData);
    cleanup.current = () => {
      input.removeEventListener('midimessage', onData);
      take.current = null;
    };
    arm(true);
  }
  function done() {
    try {
      if (take.current) received(take.current.finish(performance.now()));
    } catch (e) {
      fail(String(e));
    } finally {
      cleanup.current();
      arm(false);
    }
  }
  if (!navigator.requestMIDIAccess) return null;
  return (
    <>
      <button disabled={armed} onClick={() => void find()}>
        MIDI inputs
      </button>
      {!!devices.length && (
        <>
          <select aria-label="MIDI input" disabled={armed} value={port} onChange={(e) => choose(+e.target.value)}>
            {devices.map((input, i) => (
              <option key={input.id} value={i}>
                {input.name || 'Input ' + (i + 1)}
              </option>
            ))}
          </select>
          <button aria-pressed={armed} onClick={armed ? done : record}>
            {armed ? 'Finish MIDI take' : 'Record MIDI guide'}
          </button>
          {armed && (
            <small>Play your guide. First key aligns to the first sung note. Finish before changing tools.</small>
          )}
        </>
      )}
    </>
  );
}
