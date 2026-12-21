import {BlockEditor} from '../booth/Blocks';
import {useWorkspace} from '../booth/workspace';
import {insertKeys,sourceKey} from './detector';
import { RoomRoute,openLane,useRackLocation } from '../booth/Routes';
import { ResponsePanel } from './ResponsePanel';
import { startAiMix } from '../components/ai/copilotEvents';
import { Curve } from './Curves';
import { barTick } from '../tempo/projectTempo';
import { useState,useRef,useEffect } from 'react';
import { useDawStore } from '../store/useDawStore';
import { dawAudioEngine } from '../audio/DawAudioEngine';
import { StudioKnob } from '../components/shared/StudioKnob';
import { Inspector, decodeCapture } from './Inspector';
import { OfflineRepair } from './OfflineRepair';
import { AlignControl } from './AlignControl';
import { ControlLearn } from './ControlLearn';
import {
  automatable,
  blank,
  device,
  deviceIds,
  fields,
  names,
  presets,
  groupById,
  validRack,
  validSuite,
  type Device,
  type DeviceId,
} from './spec';
import './rack.css';

export function ProductionRack({ channelId }: { channelId: number }) {
  const channels = useDawStore((s) => s.mixerChannels);
  const [editing, selectLane] = useState<{ uid: string; key: string }>();
  const span = useDawStore((s) =>
    s.playlistClips.reduce(
      (end, clip) => Math.max(end, barTick(clip.startBar + clip.lengthBars)),
      barTick(2),
    ),
  );
  const [master, target] = useState(false);
  const [error, warn] = useState('');
  const root=useRef<HTMLDetailsElement>(null);
  const transportBusy=useDawStore(s=>s.isPlaying||s.isRecording);
  const workspace=useWorkspace(s=>s.production);
  useEffect(()=>{
    if(workspace===3&&root.current){
      root.current.open=true;
      const room=root.current.querySelector<HTMLDetailsElement>('[data-room-route]');
      if(room)room.open=true;
    }
  },[workspace,channelId]);
  const location=useRackLocation(s=>s.current);
  const project=useDawStore(s=>s.activeProjectId);
  useEffect(()=>{
    if(!location||location.channel!==channelId)return;
    const clear=()=>useRackLocation.setState({current:undefined});
    if(location.project!==project){clear();return}
    if(location.master!==master){target(location.master);return}
    const rack=root.current;
    const panel=rack?.querySelectorAll<HTMLDetailsElement>('details[data-slot-uid]');
    const item=panel&&Array.from(panel).find(el=>el.dataset.slotUid===location.uid);
    if(rack&&item){
      rack.closest('aside')?.querySelector<HTMLButtonElement>('button[aria-label="Expand Inspector"]')?.click();
      rack.open=true;
      item.open=true;
      requestAnimationFrame(()=>{
        const summary=item.querySelector('summary');
        summary?.focus();
        summary?.scrollIntoView({block:'nearest'});
      });
    }
    clear();
  },[location,channelId,master,project]);
  const index = master ? 0 : channels.findIndex((c) => c.id === channelId);
  const ch = channels[index];
  if (!ch) return null;
  const suite = ch.jdSuite ?? blank();
  const allowedKeys=insertKeys(channels,ch);
  const rack = master ? suite.master : (ch.jdRack ?? []);
  const reserved = master ? 0 : (ch.jdClassicSlots ?? 0);
  function save(next: Device[]) {
    if (!master && next.some(d => d.sidechain && !allowedKeys.has(d.sidechain) &&
        !rack.some(old => old.uid === d.uid && old.sidechain === d.sidechain))) {
      warn('Choose an available detector outside this routing loop.');
      return false;
    }
    const updated = { ...suite, master: next };
    if (reserved + next.length > 16 || !validRack(next) || (master && !validSuite(updated))) {
      warn('Check rack limits or parameter values');
      return false;
    }
    warn('');
    useDawStore.setState({
      mixerChannels: channels.map((c, i) =>
        i !== index ? c : master ? { ...c, jdSuite: updated } : { ...c, jdRack: next },
      ),
    });
    return true;
  }
  return (
    <details className="jd-rack" ref={root}>
      <summary>JD Suite · {reserved + rack.length}/16</summary>
      <button type="button" onClick={() => startAiMix(undefined, true)}>
        AI Mix · local review
      </button>
      {!master && <RoomRoute channelId={channelId}/>}
      <OfflineRepair />
      <Inspector
        label="Analyze mix"
        capture={async () => {
          const s = useDawStore.getState();
          return decodeCapture(
            await dawAudioEngine.renderMixExcerpt(s, Math.max(1, Math.floor(s.currentBar))),
          );
        }}
      />
      <label>
        Route
        <select
          aria-label="Route"
          value={master ? 'master' : 'insert'}
          onChange={(e) => target(e.target.value === 'master')}
        >
          <option value="insert">Insert {channelId}</option>
          <option value="master">Master</option>
        </select>
      </label>
      {reserved > 0 && <p>{reserved} classic Vocal slots reserved</p>}
      {!master && ch.jdBypass && <p>Track bypass active</p>}
      <select
        aria-label="Add JD effect"
        value=""
        disabled={reserved + rack.length >= 16}
        onChange={(e) => {
          if (e.target.value) save([...rack, device(e.target.value as DeviceId)]);
        }}
      >
        <option value="">Add effect…</option>
        {deviceIds
          .filter(
            (id) =>
              id !== 'jd-key' &&
              id !== 'jd-grid' &&
              id !== 'jd-space' &&
              id !== 'jd-clean' &&
              id !== 'jd-guard',
          )
          .map((id) => (
            <option key={id} value={id}>
              {groupById[id]} · {names[id]}
            </option>
          ))}
      </select>
      <p>Restart playback for routing, presets, bypass and controls without automation support.</p>
      {error && <p role="alert">{error}</p>}
      {rack.map((d, i) => {
        const update = (patch: Partial<Device>) =>
          save(rack.map((item, k) => (k === i ? { ...d, ...patch } : item)));
        const change = (key: string, value: number) => {
          if (update({ params: { ...d.params, [key]: value } }))
            dawAudioEngine.updateSuiteControl(d.uid, key, value);
        };
        const move = (j: number) => {
          const next = rack.slice();
          next.splice(i, 1);
          next.splice(j, 0, d);
          save(next);
        };
        const lane = editing?.uid === d.uid ? editing.key : '';
        const specialized = ['jd-key', 'jd-grid', 'jd-space', 'jd-clean', 'jd-guard'].includes(d.id);
        return (
          <details key={d.uid} data-slot-uid={d.uid}>
            <summary>
              {i + 1} · {names[d.id]} {d.automation?.mix?.block?'◷':''}
              {!d.enabled ? ' · Off' : ''}
            </summary>
            {!master&&<BlockEditor device={d} locked={transportBusy} apply={update} duplicate={next=>save([...rack,next])}/>}
            <button type="button" aria-pressed={!d.enabled} onClick={() => update({ enabled: !d.enabled })}>
              Bypass
            </button>
            <button type="button" disabled={!i} onClick={() => move(i - 1)}>
              Up
            </button>
            <button type="button" disabled={i === rack.length - 1} onClick={() => move(i + 1)}>
              Down
            </button>
            <button type="button" onClick={() => save(rack.filter((_, k) => k !== i))}>
              Remove
            </button>
            {specialized ? (
              <p>Edit advanced settings in Vocal Studio</p>
            ) : (
              <>
                <select
                  aria-label={names[d.id] + ' preset'}
                  value={d.preset}
                  onChange={(e) => {
                    const a = device(d.id, e.target.value);
                    update({ preset: a.preset, params: a.params });
                  }}
                >
                  {Object.keys(presets[d.id]).map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
                {['jd-compressor', 'jd-master-comp'].includes(d.id) && (
                  <label>
                    Sidechain
                    <select
                      value={d.sidechain ?? ''}
                      onChange={(e) => update({ sidechain: e.target.value || undefined })}
                    >
                      <option value="">Internal</option>
                      {d.sidechain && !channels.some(c=>sourceKey(c)===d.sidechain) &&
                        <option disabled value={d.sidechain}>Missing source · No signal</option>}
                      {channels.filter(c=>master||allowedKeys.has(sourceKey(c))).map((c) => (
                        <option key={c.id} value={c.jdSourceId ?? 'insert:' + c.id}>
                          {c.name}{c.muted ? ' · Muted · No signal' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {d.id === 'jd-vocal-align' && <AlignControl apply={(value) => change('offsetMs', value)} />}
                {d.id !== "jd-key" && <ResponsePanel d={d} />}
                <ControlLearn d={d} change={change} />
                <div className="jd-dials">
                  {Object.entries(fields[d.id]).map(([k, [label, init, min, max, step, options]]) =>
                    options ? (
                      <label key={k}>
                        {label}
                        <select value={d.params[k]} onChange={(e) => change(k, Number(e.target.value))}>
                          {options.map((n, j) => (
                            <option key={j} value={j}>
                              {n}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <StudioKnob
                        key={k}
                        label={label}
                        size="sm"
                        value={d.params[k]}
                        defaultValue={init}
                        min={min}
                        max={max}
                        step={step}
                        onChange={(v) => change(k, v)}
                        automated={!!d.automation?.[k]}
                        onAutomate={
                          automatable(d.id, k)
                            ? () => selectLane(lane === k ? undefined : { uid: d.uid, key: k })
                            : undefined
                        }
                      />
                    ),
                  )}
                </div>
                {lane && !master && <button type="button" onClick={()=>openLane(channelId,d.uid,lane)}>Edit in Playlist</button>}
                {lane && fields[d.id][lane] && (
                  <Curve
                    key={lane}
                    label={fields[d.id][lane][0] + ' · project ticks'}
                    lane={d.automation?.[lane] ?? { shape: 'linear', points: [] }}
                    min={fields[d.id][lane][2]}
                    max={fields[d.id][lane][3]}
                    base={d.params[lane]}
                    span={Math.max(span, d.automation?.[lane]?.points.at(-1)?.[0] ?? 0)}
                    commit={(v) => update({ automation: { ...d.automation, [lane]: v } })}
                  />
                )}
              </>
            )}
          </details>
        );
      })}
    </details>
  );
}
