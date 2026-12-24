import { create } from 'zustand';
import { useEffect, useState } from 'react';
import { useDawStore as useStore } from '../store/useDawStore';
import {useMixerBindings,useMixerStore} from '../components/mixer/MixerBindings';
import { device, blank, names, fields, validRack, automatable, type Lane } from '../suite/spec';
import { Curve } from '../suite/Curves';
import { barTick } from '../tempo/projectTempo';

type Address = { project: string | null; channel: number; uid: string; key: string };
const useAddress = create<{ address?: Address; rev: number }>(() => ({ rev: 0 }));
export function openLane(channel: number, uid: string, key: string) {
  useAddress.setState((s) => ({
    rev: s.rev + 1,
    address: { project: useStore.getState().activeProjectId, channel, uid, key },
  }));
  useStore.getState().setActiveView('playlist');
}
export function PlaylistLane() {
  const { address, rev } = useAddress();
  return address ? <LaneEditor key={rev} address={address} /> : null;
}
function LaneEditor({ address }: { address: Address }) {
  const rows = useStore((s) => s.mixerChannels);
  const project = useStore((s) => s.activeProjectId);
  const end = useStore((s) =>
    s.playlistClips.reduce((v, c) => Math.max(v, barTick(c.startBar + c.lengthBars)), barTick(2)),
  );
  const [closed, close] = useState(false);
  useEffect(() => {
    const toggle = () => close((v) => !v);
    window.addEventListener('jd-lane-toggle', toggle);
    return () => window.removeEventListener('jd-lane-toggle', toggle);
  }, []);
  const [undo, setUndo] = useState<(Lane | undefined)[]>([]);
  if (!address || address.project !== project || closed) return null;
  const { channel, uid, key } = address;
  const row = rows.find((c) => c.id === channel);
  const d = row?.jdRack?.find((x) => x.uid === uid);
  if (!row || !d || !automatable(d.id, key)) return null;
  const [label, , min, max] = fields[d.id][key],
    lane: Lane = d.automation?.[key] ?? { shape: 'linear', points: [] };
  function commit(next: Lane | undefined, restore = false) {
    const channels = useStore.getState().mixerChannels;
    const rack = channels
      .find((c) => c.id === channel)
      ?.jdRack?.map((x) => {
        if (x.uid !== uid) return x;
        const automation = { ...x.automation };
        if (next) automation[key] = restore?next:{...next,block:undefined,anchor:undefined};
        else delete automation[key];
        return { ...x, automation: Object.keys(automation).length ? automation : undefined };
      });
    if (!rack || !validRack(rack)) return;
    setUndo((prev) => (restore ? prev.slice(0, -1) : [...prev.slice(-19), d?.automation?.[key]]));
    useStore.setState({
      mixerChannels: channels.map((c) => (c.id === channel ? { ...c, jdRack: rack } : c)),
    });
  }
  return (
    <div
      className="jd-rack"
      data-jd-lane={uid}
      style={{ maxHeight: '34dvh', overflow: 'auto', background: '#111a2b', padding: 8 }}
    >
      <button disabled={!undo.length} onClick={() => commit(undo[undo.length - 1], true)}>
        Undo lane
      </button>
      <button
        onClick={() => {
          useAddress.setState({ address: undefined });
        }}
      >
        Close lane
      </button>
      <Curve
        label={row.name + ' · ' + names[d.id] + ' · ' + label}
        lane={lane}
        base={d.params[key]}
        min={min}
        max={max}
        span={Math.max(end, lane.points.at(-1)?.[0] ?? 0)}
        commit={(v) => commit(v)}
      />
    </div>
  );
}
export function RoomRoute({ channelId }: { channelId: number }) {
  const {store,vocal}=useMixerBindings();
  const busy=useMixerStore(s=>s.isPlaying||s.isRecording);
  const rows = useMixerStore((s) => s.mixerChannels);
  const row = rows.find((x) => x.id === channelId);
  const suite = rows[0]?.jdSuite ?? blank();
  const room = suite.returns.find((x) => x.id === 'jd-space');
  if (!row) return null;
  function send(level: number, pre: boolean) {
    if(vocal&&busy)return;
    const fx = room ?? device('jd-space');
    if (!room && suite.returns.length >= 2) return;
    const next = room ? suite : { ...suite, returns: [...suite.returns, fx] };
    store.setState({
      mixerChannels: rows.map((c, i) => {
        const updated = i === 0 ? { ...c, jdSuite: next } : c;
        if (c.id !== channelId) return updated;
        const list = (c.jdPreAux ?? []).filter((k) => k !== fx.uid);
        return {
          ...updated,
          jdRack: c.jdRack ?? [],
          jdPreAux: pre ? [...list, fx.uid] : list,
          jdAux: { ...c.jdAux, [fx.uid]: level },
        };
      }),
    });
  }
  if (!room)
    return (
      <button disabled={suite.returns.length >= 2||vocal&&busy} onClick={() => send(20, false)}>
        Add Room send
      </button>
    );
  const level = row.jdAux?.[room.uid] ?? 0,
    pre = !!row.jdPreAux?.includes(room.uid);
  return (
    <details data-room-route>
      <summary>
        Room · {level}% · {pre ? 'Pre' : 'Post'}
        {room.enabled ? '' : ' · Bypassed'}
      </summary>
      <label>
        Room send {level}%
        <input type="range" disabled={vocal&&busy} min="0" max="100" value={level} onChange={(e) => send(+e.target.value, pre)} />
      </label>
      <button disabled={vocal&&busy} aria-pressed={pre} onClick={() => send(level, !pre)}>
        {pre ? 'Pre fader' : 'Post fader'}
      </button>
      <button onClick={() => send(0, pre)}>Clear send</button>
    </details>
  );
}

type RackLocation={project:string|null;channel:number;master:boolean;uid:string};
export const useRackLocation=create<{current?:RackLocation}>(()=>({}));
export function openInsert(channel:number,master:boolean,uid:string){
  const destination = master ? 0 : channel;
  useRackLocation.setState({current:{project:useStore.getState().activeProjectId,channel:destination,master,uid}});
  useStore.setState({activeView:'mixer',mixerShowInspector:true,selectedMixerChannelId:destination});
}
