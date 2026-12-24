import {NodeMap} from './NodeMap';
import {cycleGrid} from '../vocal/cycle';
import {BlockEditor} from './Blocks';
import {Transfer} from './Transfer';
import {Program} from "./Program";
import {startAiMix} from "../components/ai/copilotEvents";
import { useEffect, useRef, useState } from 'react';
import { useDawStore as store } from '../store/useDawStore';
import { dawAudioEngine } from '../audio/DawAudioEngine';
import { dawRouting, vocalRouting } from '../suite/graph';
import {
  device,
  names,
  presets,
  fields,
  isDevice,
  validRack,
  blank,
  validSuite,
  type Device,
} from '../suite/spec';
import { validTrackPlugins } from '../vocal/model';
import type { Launch, Vocal } from './Host';
import { catalog, groups } from './catalog.js';
import { STUDIO_285_CYMATIC_PRESETS as designs } from './cymatics.js';
import { openLane,openInsert } from './Routes';
import { automatable } from '../suite/spec';
import { designValue, targets, links } from './mapping';
import { ControlLearn } from '../suite/ControlLearn';
import { Stage } from './Stage';
import './booth.css';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function Reduction({ vocal, uid }: { vocal?: Vocal; uid: string }) {
  const ref = useRef<HTMLOutputElement>(null);
  useEffect(() => {
    let last: number | undefined,
      seen = 0;
    const interval = setInterval(() => {
      const frame = vocal
        ? vocal.audio.visualGraph?.suite.reductions.get(uid)
        : dawAudioEngine.compressorMeter(uid);
      if (last !== frame?.t) {
        last = frame?.t;
        seen = performance.now();
      }
      ref.current!.textContent =
        frame && performance.now() - seen < 400
          ? 'LIVE DSP · ' + frame.reductionDb.toFixed(1) + ' dB gain reduction · 33 ms peak'
          : 'Gain reduction · No signal';
    }, 100);
    return () => clearInterval(interval);
  }, [vocal?.audio, uid]);
  return (
    <output aria-live="off" ref={ref}>
      Gain reduction · No signal
    </output>
  );
}
export default function Booth({
  vocal,
  request,
  close,
}: {
  vocal?: Vocal;
  request: Launch;
  close: () => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = modal.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const channels = store((s) => s.mixerChannels),
    playlistTracks = store((s) => s.playlistTracks),
    stepRows = store((s) => s.stepRows),
    stepPatterns = store((s) => s.stepPatterns),
    selected = store((s) => s.selectedMixerChannelId),
    playing = store((s) => s.isPlaying),
    recording = store((s) => s.isRecording),
    busy = playing || recording;
  const p = vocal?.p,
    shared=p?.sharedMixer,
    mixChannels=shared?.channels??channels,
    draft = !!(vocal && request.device),
    locked = draft || (vocal ? vocal.locked : busy),
    rows = shared?mixChannels:p?.tracks??channels;
  const route = p ? vocalRouting(p) : dawRouting(channels, { bpm: store.getState().bpm });
  const racks = p&&!shared
    ? p.tracks.map((t) => (t.plugins ?? []).filter(isDevice))
    : mixChannels.map((c) => c.jdRack ?? []);
  const suite = route.suite ?? blank(),
    all = [...racks, suite.master],
    // A concrete instance may open its own rack, but browsing an FX type
    // must never silently select another insert. Master is not Insert 1.
    start = request.device ? all.findIndex(list => list.some(d => d.uid === request.device!.uid)) : -1;
  const [destination, setDestination] = useState<string|number>(() => start === rows.length
    ? 0 : start >= 0 ? rows[start].id : shared ? request.insertId??p?.tracks.find(t=>t.id===vocal?.selected)?.mixerInsert??1 : vocal?.selected ?? request.insertId ?? selected);
  const position = rows.findIndex(t => t.id === destination);
  const slot = destination === 0 || position < 0 ? rows.length : position;
  const target = (n:number) => {
    const next = n === rows.length ? 0 : rows[n]?.id;
    if (next === undefined) return;
    setDestination(next);
    if (!vocal) store.getState().selectMixerChannel(Number(next));
    connect(value=>value==='Design preview'?value:next===0?'Master':'Track');
  };
  const master = slot === rows.length,
    rack = all[slot] ?? [];
  const insertId = (!vocal||shared) && !master ? mixChannels[slot]?.id : undefined;
  const sources = insertId === undefined ? [] : shared ? [...new Set([...p!.tracks.filter(t=>t.mixerInsert===insertId).map(t=>t.name),...p!.midiOverlays?.filter(o=>o.mixerInsert===insertId).map(o=>o.name)??[]])] : [...new Set([
    ...playlistTracks.filter(t=>!t.isAutomation && t.mixerInsert===insertId).map(t=>t.name),
    ...stepRows.filter(r=>r.mixerInsert===insertId).map(r=>r.name),
    ...stepPatterns.flatMap(p=>p.rows.filter(r=>r.mixerInsert===insertId).map(r=>r.name)),
  ])];
  const destinationLabel = master ? 'Master · all inserts' : vocal&&!shared ? rows[slot]?.name : 'Insert ' + insertId + ' · ' + rows[slot]?.name;
  const [idx, choose] = useState(request.device ? Math.max(0, targets.indexOf(request.device.id)) : request.scene!==undefined&&catalog[request.scene]?request.scene:48),
    [uid, pick] = useState(request.device?.uid);
  const [nodes, show] = useState(!!request.nodes),
    [layout, arrange] = useState('Radial'),
    [query, search] = useState(''),
    [group, filter] = useState(-1),
    [active, limit] = useState(false);
  const [mode, dimension] = useState(reduced() ? '2d' : '3d'),
    [shape, plate] = useState('circle'),
    [medium, material] = useState('water'),
    [four, project] = useState('hypersphere-slice'),
    [feed, connect] = useState(master?'Master':'Track');
  const [settings, adjust] = useState(() => catalog.map((s) => s.controls.map((c) => c.value)));
  const [history, log] = useState<string[]>([]),
    [error, warn] = useState('');
  const [undo, remember] = useState<{ slot: number; before: Device[]; after: Device[] }>();
  const event = (msg: string) => log((old) => [msg, ...old].slice(0, 12));
  const scene = catalog[idx],
    id = targets[idx],
    fx =
      draft && request.device?.id === id
        ? request.device
        : (rack.find((d) => d.id === id && d.uid === uid) ?? rack.find((d) => d.id === id));
  const grid=p?cycleGrid(p):undefined;
  const [scope,measureOutput]=useState(false);
  const [comparison, storeA] = useState<Device>();
  const connected = new Set<string | null>(all.flat().map((d) => d.id));
  const cym = idx === 48,
    preview = feed === 'Design preview';
  const keys = links[idx] ?? [],
    values = scene.controls.map((c, i) =>
      Math.min(c.max, Math.max(c.min, fx && keys[i] ? designValue(fx.id, keys[i], fx.params[keys[i]]) : settings[idx][i])),
    );
  function focus(i: number, d?: Device) {
    choose(i);
    pick(d?.uid);
    warn('');
    event('Focus · ' + catalog[i].name);
  }
  function save(next: Device[], message: string, back = false, live = false) {
    if ((locked && !live) || !validRack(next) || !all[slot]) {
      warn('Stop transport and check rack capacity');
      return false;
    }
    if (master && !validSuite({ ...suite, master: next })) {
      warn('Invalid master rack');
      return false;
    }
    if (shared&&p&&vocal) {
      if(!master&&next.length+(mixChannels[slot].jdClassicSlots??0)>16){warn('Rack full · 16 slots');return false;}
      const suiteIndex=Math.max(0,mixChannels.findIndex(c=>c.jdSuite));
      vocal.change({...p,sharedMixer:{...shared,channels:mixChannels.map((c,i)=>master?
        (i===suiteIndex?{...c,jdSuite:{...suite,master:next}}:c):(i===slot?{...c,jdRack:next}:c))}});
    } else if (p) {
      const tracks = p.tracks.map((t, i) => {
        if (i !== slot) return t;
        const plugins = (t.plugins ?? []).flatMap((x) =>
          isDevice(x) ? next.filter((d) => d.uid === x.uid) : ([x] as NonNullable<typeof t.plugins>),
        );
        return { ...t, plugins: [...plugins, ...next.filter((d) => !rack.some((r) => r.uid === d.uid))] };
      });
      if (!master && !validTrackPlugins(tracks[slot].plugins)) {
        warn('Check the 16 slot limit');
        return false;
      }
      vocal.change(master ? { ...p, suite: { ...suite, master: next } } : { ...p, tracks });
    } else {
      if (!master && next.length + (channels[slot].jdClassicSlots ?? 0) > 16) {
        warn('Rack full · 16 slots');
        return false;
      }
      const suiteIndex = Math.max(0, channels.findIndex(c=>c.jdSuite));
      store.setState({
        mixerChannels: channels.map((c, i) =>
          master
            ? i === suiteIndex
              ? { ...c, jdSuite: { ...suite, master: next } }
              : c
            : i === slot
              ? { ...c, jdRack: next }
              : c,
        ),
      });
    }
    remember(back ? undefined : { slot, before: rack, after: next });
    warn('');
    event(message + ' · ' + destinationLabel);
    return true;
  }
  function canLiveParameter(d:Device|undefined,key:string|undefined){
    const engine=shared?vocal?.audio.visualGraph?.sharedMixer?.engine:!vocal&&playing&&!recording?dawAudioEngine:undefined;
    return !!d&&!!key&&d.enabled&&key!=='pattern'&&automatable(d.id,key)&&
      !(d.automation?.[key]&&!d.automation[key].off)&&!!engine?.insertOutput(d.uid);
  }
  function update(next:Device) {
    const prior=rack.find(d=>d.uid===next.uid);
    if(!prior)return;
    const keys=Object.keys(next.params).filter(key=>next.params[key]!==prior.params[key]);
    const paramsOnly=JSON.stringify({...prior,params:undefined})===JSON.stringify({...next,params:undefined});
    const live=locked&&paramsOnly&&keys.length>0&&keys.every(key=>canLiveParameter(prior,key));
    if(save(rack.map(d=>d.uid===next.uid?next:d),'Edit · '+names[next.id],false,live)&&live)
      for(const key of keys)(shared?vocal?.audio.visualGraph?.sharedMixer?.engine:dawAudioEngine)?.updateSuiteControl(next.uid,key,next.params[key]);
  }
  function setKnob(i: number, n: number) {
    if (fx && keys[i]) update({ ...fx, params: { ...fx.params, [keys[i]]: n } });
    else adjust((old) => old.map((v, j) => (j === idx ? v.map((x, k) => (k === i ? n : x)) : v)));
  }
  const output=scope&&!!fx&&!draft&&!cym;
  function source() {
    if(output&&fx){
      if(!fx.enabled||(!master&&!route.tracks[slot]?.length))return null;
      return vocal?vocal.audio.visualGraph?.suite.controls.get(fx.uid):dawAudioEngine.insertOutput(fx.uid);
    }
    if (!vocal)
      return dawAudioEngine.visualSource(feed === 'Track' && !master ? channels[slot]?.id : undefined);
    const a = vocal.audio,
      g = a.visualGraph;
    if (feed === 'Mic') return a.input;
    if(shared)return g?.sharedMixer?.engine.visualSource(feed==='Track'&&!master?mixChannels[slot]?.id:undefined);
    if (feed === 'Track' && !master) return g?.strips[slot]?.meter;
    if (feed === 'Music' || feed === 'Vocals') return g?.buses[feed];
    return g?.meter;
  }
  const list = catalog.filter(
    (s, i) =>
      (group < 0 || s.group === group) &&
      (!active || connected.has(targets[i])) &&
      [s.name, s.model, groups[s.group][0], i === 54 ? 'denoise' : i === 48 ? 'cymatics' : '', targets[i] && names[targets[i]]]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  function options(label: string, items: string[], value: string, change: (v: string) => void) {
    return (
      <label>
        {label}
        <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
          {items.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
    );
  }
  function openRack(n: number, d: Device) {
    const i = targets.indexOf(d.id);
    if (i < 0) return;
    target(n);
    focus(i, d);
    show(false);
  }
  return (
    <dialog
      ref={modal}
      className="jb"
      aria-label="Visual Studio Suite"
      onCancel={close}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header>
        <strong>
          JD <small>STUDIO 285 / SOUND LAB</small> Visual Studio Suite
        </strong>
        <div className="jb-row">
          <button aria-pressed={!nodes} onClick={() => show(false)}>
            Studio Booth
          </button>
          <button aria-pressed={nodes} onClick={() => show(true)}>
            Node Matrix · 63
          </button>
        </div>
        <button onClick={close} aria-label="Close Studio Booth">
          Close ×
        </button>
      </header>
      <article>
        <small>{nodes ? 'SIGNAL ARCHITECTURE' : 'THE STUDIO VAULT'}</small>
        <h1 className={nodes ? undefined : 'jb-fx-heading'}>{nodes ? 'Audio Node Matrix' : 'FX & Plugins'}</h1>
      </article>
      <nav>
        {['Full Vault', ...groups.map((g) => g[0])].map((x, i) => (
          <button key={x} aria-pressed={group === i - 1} onClick={() => filter(i - 1)}>
            {x}
          </button>
        ))}
      </nav>
      <main>
        <aside>
          <h3>
            {nodes ? 'Agent Directory' : 'FX Vault'} · {list.length}
          </h3>
          <input
            type="search"
            aria-label="Search FX"
            placeholder="Search FX or sound"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <button aria-pressed={active} onClick={() => limit(!active)}>
            Active in project
          </button>
          <div className="jb-list">
            {list.map((s) => (
              <button key={s.id} aria-pressed={scene === s} onClick={() => {
                const index=s.index-1;
                focus(index);
              }}>
                <small>{String(s.index).padStart(2, '0')}</small> {s.name}{' '}
                {targets[s.index - 1] ? rack.some(d=>d.id===targets[s.index-1]) ? '● On selected insert' : ' · DSP' : ' · Analysis/design'}
              </button>
            ))}
          </div>
        </aside>
        <section>
          <div className="jb-row">
            <div style={{ flex: 1 }}>
              <small>
                {groups[scene.group][2]} / {idx + 1}
              </small>
              <h2>{scene.name}</h2>
            </div>
            {nodes
              ? ['Flow', 'Radial', 'Mesh'].map((x) => (
                  <button
                    key={x}
                    aria-pressed={layout === x}
                    onClick={() => {
                      arrange(x);
                      event('Layout · ' + x);
                    }}
                  >
                    {x}
                  </button>
                ))
              : ['2d', '3d', '4d'].map((x) => (
                  <button key={x} aria-pressed={mode === x} onClick={() => dimension(x)}>
                    {x.toUpperCase()}
                  </button>
                ))}
          </div>
          {nodes ? (
            layout === 'Flow' ? (
              <div className="jb-flow">
                {all.map((chain, n) => (
                  <section key={n}>
                    <strong>{n===rows.length?'Master · summed audio':vocal&&!shared?rows[n]?.name:'Insert '+rows[n]?.id+' · '+rows[n]?.name}</strong>
                    {n < rows.length && chain.length && !route.tracks[n].length ? ' · Bypassed' : ''}
                    {chain.map((d) => (
                      <button disabled={draft||!targets.includes(d.id)} aria-pressed={slot===n&&fx?.uid===d.uid} key={d.uid} onClick={() => openRack(n, d)}>
                        → {names[d.id]} {d.enabled ? '' : '· Off'}{' '}
                        {Object.entries(d.automation??{}).map(([key,lane])=>lane.points.length>0&&<small style={{color:'#d5b6ff'}} key={key}> · {key} × {lane.points.length}</small>)}
                        <span style={{color:'#d5b6ff'}}>{d.sidechain
                          ? ' · Key ' + (rows[route.sources!.indexOf(d.sidechain)]?.name ?? 'Missing')
                          : ''}</span>
                      </button>
                    ))}
                    {suite.returns.map((d) =>
                      route.aux[n]?.[d.uid] > 0 ? (
                        <small key={d.uid}>
                          {route.preAux![n].includes(d.uid) ? 'Pre' : 'Post'} → {names[d.id]} ·{' '}
                          {route.aux[n][d.uid]}
                        </small>
                      ) : null,
                    )}
                    {suite.stacks?.filter(s=>s.kind==="sum"&&s.members.includes(route.sources![n])).map(s=><small key={s.id}> → {s.name} · {s.mute?"Muted":s.db+" dB"}</small>)}
                    {n < rows.length && <span> → {shared?'Master':p?.tracks[n]?.bus ?? 'Master'}</span>}
                  </section>
                ))}
              </div>
            ) : (
              <NodeMap idx={idx} layout={layout} focus={focus} open={()=>show(false)} />
            )
          ) : (
            <>
              {fx&&!draft&&!cym&&<div className="jb-row">
                <button aria-pressed={!scope} onClick={()=>measureOutput(false)}>Design</button>
                <button aria-pressed={scope} onClick={()=>measureOutput(true)}>Output scope</button>
                {scope&&<small>{master?'Master insert':'Track insert · before fader'} · 4096 sample meter</small>}
              </div>}
              <Stage {...{ values, mode, shape, medium, four, source, preview, output }} index={idx}
                muted={output&&(!fx?.enabled||(!master&&!route.tracks[slot]?.length))}/>
              <p>{fx && !output && [15,17,18,41,42,59,62].includes(idx) ? "Design illustration. RACK controls change audio. VISUAL controls affect only the illustration. Use Output scope to measure the signal." : output?"2D shows both channels. Rotate the 3D trace to compare left, right and time. In 4D the last 16 traces fade from mint to violet.":scene.description}</p>
              {!id&&!cym&&idx!==52&&<Program key={idx} mode={scene.name} locked={locked} render={()=>vocal?vocal.audio.export(vocal.p):dawAudioEngine.exportArrangementWav()}/>}
              {idx===52&&!vocal&&<button disabled={locked} onClick={()=>{close();startAiMix(undefined,true)}}>Open local AI Mix review</button>}
              {fx && scene.controls.some((c, i) => keys[i] && values[i] !== designValue(fx.id,keys[i],fx.params[keys[i]])) && (
                <p>Some values exceed the scene scale. Rack values are preserved.</p>
              )}
            </>
          )}
        </section>
        <aside>
          <small>{nodes ? 'NODE INSPECTOR' : 'JD CONSOLE / KNOBS SYNC'}</small>
          <h3>{nodes ? scene.name : 'Studio Desk'}</h3>
          <label>
            {vocal&&!shared?'Rack':'Mixer insert'}
            <select aria-label={vocal&&!shared?'Rack':'Mixer insert'} disabled={draft} value={slot} onChange={(e) => target(+e.target.value)}>
              {rows.map((r, i) => (
                <option key={r.id} value={i}>
                  {vocal&&!shared?r.name:'Insert '+r.id+' · '+r.name}
                </option>
              ))}
              <option value={rows.length}>Master · all inserts</option>
            </select>
          </label>
          <p role="status">{destinationLabel}</p>
          {(!vocal||shared) && !master && <p>{sources.length ? 'Routed sources: '+sources.join(', ') : 'No assigned instrument or track. Assign a source before listening.'} · Output → Master</p>}
          {id ? <p>{fx ? (fx.enabled&&!(!master&&!route.tracks[slot]?.length) ? 'Audio DSP installed on this rack' : 'Audio DSP bypassed on this rack') : 'Not installed. Add the effect to this mixer rack to change audio.'} · VISUAL controls only change the illustration.</p>
              : <p>{idx===52?'Analysis/review only. No audio insert is created.':'Analysis or design only. Does not process track audio.'}</p>}
          {nodes && <button onClick={() => show(false)}>Open in Rack</button>}
          {fx&&!draft&&(
            <button disabled={locked} onClick={()=>{
              if(shared)window.dispatchEvent(new CustomEvent('jd-open-shared-mixer',{detail:{insertId:master?0:mixChannels[slot].id,uid:fx.uid}}));
              else if(vocal)vocal.edit?.(p?.tracks[slot]?.id??vocal.selected,fx,master);
              else openInsert(master?0:channels[slot].id,master,fx.uid);
              close();
            }}>Open in Studio</button>
          )}
          {error && <p role="alert">{error}</p>}
          {draft && <p>Editor preview · Close Booth and apply in the editor to keep your changes.</p>}
          {locked && !draft && <p>{(!vocal&&playing&&!recording||shared&&vocal?.audio.visualGraph?.sharedMixer)?'Live rack parameters can edit supported effects. Stop playback to add, bypass, remove or change other settings.':'Stop playback, monitoring or recording to edit audio.'}</p>}
          {id && (
            <>
              <button
                disabled={locked}
                title={'Add to '+destinationLabel}
                onClick={() => {
                  const d = device(id);
                  save([...rack, d], 'Insert · ' + names[id]);
                  pick(d.uid);
                }}
              >
                Add {names[id]}
              </button>
              {fx && (
                <>
                  {!draft && (id === 'jd-compressor' || id === 'jd-master-comp') && (
                    <><Reduction key={fx.uid} vocal={vocal} uid={fx.uid} /><Transfer device={fx}/></>
                  )}
                  {!draft && (
                    <label>
                      Instance
                      <select aria-label="Instance" value={fx.uid} onChange={(e) => pick(e.target.value)}>
                        {rack.map((d, i) =>
                          d.id === id ? (
                            <option key={d.uid} value={d.uid}>
                              {i + 1} · {d.preset}
                            </option>
                          ) : null,
                        )}
                      </select>
                    </label>
                  )}
                  {!locked && (
                    <>
                      <ControlLearn
                        key={fx.uid}
                        d={fx}
                        change={(key, value) => update({ ...fx, params: { ...fx.params, [key]: value } })}
                      />
                      <button onClick={() => storeA(fx)}>Capture A</button>
                      {comparison?.uid === fx.uid && (
                        <button
                          onClick={() => {
                            storeA(fx);
                            update({ ...fx, params: comparison.params, preset: comparison.preset });
                          }}
                        >
                          Swap A/B
                        </button>
                      )}
                    </>
                  )}
                  {!master&&!draft&&<BlockEditor key={fx.uid} device={fx} locked={locked} apply={update}
                    clips={p?.clips.filter(c=>shared?p.tracks.find(t=>t.id===c.track)?.mixerInsert===mixChannels[slot]?.id:c.track===p.tracks[slot]?.id).map(c=>({id:c.id,name:c.name,tick:Math.round(grid!.ticks(c.start))}))}
                    duplicate={next=>save([...rack,next],'Duplicate · '+names[next.id])}/>}
                  <button
                    disabled={locked}
                    aria-pressed={!fx.enabled}
                    onClick={() => update({ ...fx, enabled: !fx.enabled })}
                  >
                    Bypass FX
                  </button>
                  <button
                    disabled={locked}
                    onClick={() =>
                      save(
                        rack.filter((d) => d !== fx),
                        'Remove · ' + names[id],
                      )
                    }
                  >
                    Remove
                  </button>
                  <fieldset disabled={locked}>
                    {options('Preset', Object.keys(presets[id]), fx.preset, (x) =>
                      update({ ...fx, preset: x, params: device(id, x).params }),
                    )}
                  </fieldset>
                </>
              )}
              {undo?.slot === slot && JSON.stringify(undo.after) === JSON.stringify(rack) && (
                <button disabled={locked} onClick={() => save(undo.before, 'Undo', true)}>
                  Undo last edit
                </button>
              )}
            </>
          )}
          {cym && (
            <>
              {options(
                'Input',
                ['Master', 'Track', ...(p ? shared?['Mic']:['Vocals', 'Music', 'Mic'] : []), 'Design preview'],
                feed,
                connect,
              )}
              <label>
                Preset
                <select
                  value=""
                  onChange={(e) => {
                    const d = designs[+e.target.value];
                    dimension(d.mode);
                    plate(d.shape);
                    material(d.medium);
                    project(d.fourDMode);
                    adjust((old) =>
                      old.map((v, i) => (i === idx ? [d.sharp, d.harm, d.wOff, ...v.slice(3)] : v)),
                    );
                  }}
                >
                  <option value="" disabled>
                    Choose plate preset
                  </option>
                  {designs.map((d, i) => (
                    <option key={d.id} value={i}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              {options('Plate', ['circle', 'square'], shape, plate)}
              {options('Medium', ['water', 'sand', 'plasma'], medium, material)}
              {options('4D', ['hypersphere-slice', 'spacetime-tunnel'], four, project)}
            </>
          )}
          {nodes ? (
            <>
              <h3>Event stream</h3>
              {history.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </>
          ) : (
            <>
              <div className="jb-dials">
                {scene.controls.map((c, i) => {
                  const key = keys[i],
                    field = fx && key ? fields[id!][key] : null,
                    n = field ? fx!.params[key] : values[i],
                    min = field?.[2] ?? c.min,
                    max = field?.[3] ?? c.max;
                  return (
                    <label key={i}>
                      <i
                        style={{ transform: 'rotate(' + (-140 + (280 * (n - min)) / (max - min)) + 'deg)' }}
                      />
                      {field ? field[0] : c.label} · {field?.[5]?.[n] ?? n}
                      {field ? '' : c.unit}
                      <input
                        aria-label={field ? field[0] : c.label}
                        aria-valuetext={field?.[5]?.[n]}
                        type="range"
                        min={min}
                        max={max}
                        step={field ? (field[4] ?? 1) : c.step}
                        value={n}
                        disabled={!!field && locked && !canLiveParameter(fx,key)}
                        onChange={(e) => setKnob(i, +e.target.value)}
                      />
                      <small>{field ? canLiveParameter(fx,key)?'RACK · LIVE':'RACK' : 'VISUAL'}</small>
                    </label>
                  );
                })}
              </div>
              {fx && (
                <details>
                  <summary>Rack parameters</summary>
                  {Object.entries(fields[id!]).map(([k, [label, , min, max, step, choices]]) => (
                    <div key={k}>
                      <label>
                        {label} · {choices?.[fx.params[k]] ?? fx.params[k]}
                        <input
                          type="range"
                          min={min}
                          max={max}
                          step={step ?? 1}
                          disabled={locked&&!canLiveParameter(fx,k)}
                          value={fx.params[k]}
                          onChange={(e) => update({ ...fx, params: { ...fx.params, [k]: +e.target.value } })}
                        />
                      </label>
                      {!vocal && !master && automatable(fx.id, k) && (
                        <button
                          disabled={locked}
                          onClick={() => {
                            openLane(channels[slot].id, fx.uid, k);
                            close();
                          }}
                        >
                          Automate {label}
                        </button>
                      )}
                    </div>
                  ))}
                </details>
              )}
            </>
          )}
        </aside>
      </main>
    </dialog>
  );
}
