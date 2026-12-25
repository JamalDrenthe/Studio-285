import {BlockEditor} from '../booth/Blocks';
import {useWorkspace} from '../booth/workspace';
import {insertKeys,sourceKey} from './detector';
import { RoomRoute,openLane,useRackLocation } from '../booth/Routes';
import { ResponsePanel } from './ResponsePanel';
import { startAiMix } from '../components/ai/copilotEvents';
import { Curve } from './Curves';
import { barTick } from '../tempo/projectTempo';
import { useState,useRef,useEffect } from 'react';
import {useMixerStore as useDawStore,useMixerBindings} from '../components/mixer/MixerBindings';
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
  const {store: mixerStore,engine:dawAudioEngine,vocal}=useMixerBindings();
  const channels = useDawStore((s) => s.mixerChannels);
  const [editing, selectLane] = useState<{ uid: string; key: string }>();
  const span = useDawStore((s) =>
    s.playlistClips.reduce(
      (end, clip) => Math.max(end, barTick(clip.startBar + clip.lengthBars)),
      barTick(2),
    ),
  );
  const [master, target] = useState(channelId===0);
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
  const masterIndex = Math.max(0,channels.findIndex(c=>c.jdSuite));
  const index = master ? masterIndex : channels.findIndex((c) => c.id === channelId);
  const ch = channels[index];
  if (!ch) return null;
  const suite = ch.jdSuite ?? blank();
  const allowedKeys=insertKeys(channels,ch);
  const rack = master ? suite.master : (ch.jdRack ?? []);
  const reserved = master ? 0 : (ch.jdClassicSlots ?? 0);
  function save(next: Device[]) {
    const updated = { ...suite, master: next };
    if(vocal&&transportBusy){
      const live=next.length===rack.length&&next.every((d,i)=>{
        const old=rack[i];
        return JSON.stringify({...old,params:undefined})===JSON.stringify({...d,params:undefined})&&
          Object.keys(d.params).every(key=>d.params[key]===old.params[key]||d.enabled&&key!=='pattern'&&automatable(d.id,key)&&!(d.automation?.[key]&&!d.automation[key].off)&&!!dawAudioEngine.insertOutput(d.uid));
      });
      if(!live){warn('Stop playback or monitoring before changing the rack.');return false;}
    }
    if (reserved + next.length > 16 || !validRack(next) || (master && !validSuite(updated))) {
      warn('Check rack limits or parameter values');
      return false;
    }
    warn('');
    mixerStore.setState({
      mixerChannels: channels.map((c, i) =>
        i !== index ? c : master ? { ...c, jdSuite: updated } : { ...c, jdRack: next },
      ),
    });
    return true;
  }
  return (
    <details className="jd-rack" ref={root}>
      <summary>JD Suite · {reserved + rack.length}/16 · {master?'Master':'Insert '+channelId}</summary>
      <button type="button" onClick={()=>window.dispatchEvent(new CustomEvent('jd-booth',{detail:{insertId:master?0:channelId}}))}>Open rack in Studio Booth</button>
      <button type="button" disabled={vocal} title={vocal?'AI Mix review is available in Production':undefined} onClick={() => startAiMix(undefined, true)}>
        AI Mix · local review
      </button>
      {!master && <RoomRoute channelId={channelId}/>}
      <OfflineRepair />
      <Inspector
        label="Analyze mix"
        capture={async () => {
          const s = mixerStore.getState();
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
          {channelId!==0&&<option value="insert">Insert {channelId}</option>}
          <option value="master">Master</option>
        </select>
      </label>
      {reserved > 0 && <p>{reserved} classic Vocal slots reserved</p>}
      {!master&&<button type="button" disabled={transportBusy} aria-pressed={!!ch.jdBypass} onClick={()=>{
        const state=mixerStore.getState();
        if(state.isPlaying||state.isRecording)return;
        mixerStore.setState({mixerChannels:state.mixerChannels.map(c=>c.id===channelId?{...c,jdBypass:!c.jdBypass}:c)});
      }}>Bypass complete JD insert rack</button>}
      {!master && ch.jdBypass && <p>Insert rack bypass active · all JD devices and sends bypassed.</p>}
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
                      {channels.filter(c=>master||allowedKeys.has(sourceKey(c))).map((c) => (
                        <option key={c.id} value={c.jdSourceId ?? 'insert:' + c.id}>
                          {c.name}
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
                {lane && !master && !vocal && <button type="button" onClick={()=>openLane(channelId,d.uid,lane)}>Edit in Playlist</button>}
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
