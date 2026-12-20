import { useEffect, useRef, useState } from 'react';
import { automatable, fields, type Device } from './spec';

export function ControlLearn({ d, change }: { d: Device; change: (k: string, v: number) => void }) {
  const params = Object.keys(fields[d.id]).filter(
    (k) => automatable(d.id, k) && k !== 'pattern' && !d.automation?.[k],
  );
  const [key, select] = useState('');
  const [status, set] = useState('');
  const stop = useRef(() => {});
  const handle = useRef(change);
  useEffect(() => {
    handle.current = change;
  }, [change]);
  useEffect(() => () => stop.current(), []);
  if (!params.length || !navigator.requestMIDIAccess) return null;
  async function learn() {
    stop.current();
    let active = true;
    stop.current = () => {
      active = false;
    };
    try {
      const midi = await navigator.requestMIDIAccess();
      if (!active) return;
      const inputs = Array.from(midi.inputs.values());
      if (!inputs.length) {
        set('No MIDI input');
        return;
      }
      let binding = '';
      const listen = (e: MIDIMessageEvent) => {
        if (!e.data || e.data.length < 3 || (e.data[0] & 240) !== 176) return;
        const name = (e.target as MIDIInput).id + ':' + e.data[0] + ':' + e.data[1];
        if (!binding) {
          binding = name;
          set('CC ' + e.data[1]);
        }
        if (name !== binding) return;
        const [, , min, max, step = 1] = fields[d.id][key];
        handle.current(key, Math.min(max, min + Math.round(((max - min) * e.data[2]) / 127 / step) * step));
      };
      inputs.forEach((input) => input.addEventListener('midimessage', listen));
      stop.current = () => inputs.forEach((input) => input.removeEventListener('midimessage', listen));
      set('Move a controller');
    } catch {
      if (active) set('MIDI unavailable');
    }
  }
  return (
    <div className="js-row">
      <select
        aria-label="MIDI parameter"
        value={key}
        onChange={(e) => {
          stop.current();
          set('');
          select(e.target.value);
        }}
      >
        <option value="">MIDI CC</option>
        {params.map((k) => (
          <option key={k} value={k}>
            {fields[d.id][k][0]}
          </option>
        ))}
      </select>
      <button type="button" disabled={!key} onClick={learn}>
        Learn
      </button>
      {status && (
        <button
          type="button"
          onClick={() => {
            stop.current();
            set('');
          }}
        >
          Stop · {status}
        </button>
      )}
    </div>
  );
}
