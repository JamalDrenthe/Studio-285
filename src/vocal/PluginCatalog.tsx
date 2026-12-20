import { uiEn } from '../i18n/en';
import { Activity, AudioLines, Droplets, Plug, SlidersVertical, X } from 'lucide-react';
import type { RefObject } from 'react';
import { Catalog } from '../suite/Editor'
import type {Request} from '../suite/edit'
import { isDevice,names,type Device } from '../suite/spec'
import { Range } from './Controls';
import { liveParams, trackGlueDefaults, type GlueLimiterParams, type Live, type Param, type Preset, type Track, type TrackPluginId, type ClassicSlot } from './model';
import { SCALES, SHARP_NAMES } from './pitch/tuneX';

const catalog = {
  'jd-tune-x': {title:'JD Tune X', description:uiEn.tuneInfo, icon:Activity},
  'glue-limiter': {title:'Glue & Limiter', description:uiEn.glueInfo, icon:SlidersVertical},
  'vocal-de-esser': {title:'De-esser', description:uiEn.deEssInfo, icon:AudioLines},
  'room-and-delay': {title:'Room & Delay', description:uiEn.roomInfo, icon:Droplets},
} satisfies Record<TrackPluginId, {title:string;description:string;icon:typeof X}>;
const order: TrackPluginId[] = ['jd-tune-x','glue-limiter','vocal-de-esser','room-and-delay'];
export const pluginHeading = (id: TrackPluginId) => 'v-track-plugin-' + id;

export type ClipPluginId = 'jd-tune-x' | 'tune-to-beat' | 'edit-pitch' | 'realtime-fx';
const clipPlugins: {id:ClipPluginId;title:string;description:string}[] = [
  {id:'jd-tune-x',title:'JD Tune X (Auto / Graph / Harmony)',description:uiEn.clipTune},
  {id:'tune-to-beat',title:'Tune to Beat',description:uiEn.clipBeat},
  {id:'edit-pitch',title:'Edit Pitch',description:uiEn.clipPitch},
  {id:'realtime-fx',title:'JD Real-TimeFX',description:uiEn.clipFx},
];

export function PluginCatalog({ panel, track, onPick,onSuite, onClip, clipUnavailable, onDismiss }: {
  panel: RefObject<HTMLDialogElement | null>;
  track: Track;
  onClip: (id: ClipPluginId) => void;
  clipUnavailable: string;
  onSuite:(req:Request)=>void;
  onPick: (id: TrackPluginId) => void;
  onDismiss: () => void;
}) {
  return <dialog id="v-plugin-catalog" className="v-plugin-catalog" ref={panel} aria-labelledby="v-plugin-catalog-title" onClose={onDismiss}>
    <header className="v-rack-header">
      <div><small>STUDIO 285 · {track.name}</small><h3 id="v-plugin-catalog-title">Plug-ins</h3></div>
      <button type="button" aria-label={uiEn.closePlugins} onClick={() => panel.current?.close()}><X size={16} /></button>
    </header>
    <div className="v-plugin-items">
      {order.map(id => {
        const {title,description,icon:Icon}=catalog[id];
        const installed=track.plugins?.some(slot=>slot.id===id);
        return <button key={id} type="button" className="v-plugin-choice"
          aria-label={title} aria-describedby={'v-description-' + id} onClick={() => onPick(id)}>
          <span className="v-plugin-icon"><Icon size={20} aria-hidden="true" /></span>
          <span className="v-plugin-copy">
            <span className="v-plugin-name">{title}</span>
            <small id={'v-description-' + id}>{description}</small>
          </span>
          <span className="v-plugin-scope">{installed ? uiEn.open : uiEn.add}</span>
        </button>;
      })}
    </div>
    <h4>{uiEn.clipEffects}</h4>
    <p id="v-clip-plugin-help" className="v-plugin-note">{clipUnavailable || uiEn.clipHelp}</p>
    <div className="v-plugin-items">
      {clipPlugins.map(({id,title,description}) => <button key={id} type="button" className="v-plugin-choice"
        aria-label={title} aria-describedby={'v-clip-description-' + id + ' v-clip-plugin-help'}
        disabled={!!clipUnavailable} onClick={() => onClip(id)}>
        <span className="v-plugin-icon"><AudioLines size={20} aria-hidden="true" /></span>
        <span className="v-plugin-copy"><span className="v-plugin-name">{title}</span>
          <small id={'v-clip-description-' + id}>{description}</small></span>
        <span className="v-plugin-scope">{uiEn.open}</span>
      </button>)}
    </div>
    <Catalog pick={onSuite}/>
    <p className="v-plugin-note">{uiEn.trackHelp}</p>
  </dialog>;
}

const glueControls: [keyof GlueLimiterParams, Param][] = [
  ['level', [uiEn.preLevel, trackGlueDefaults.level, -60, 10, .5]],
  ['threshold', ['Drempel dB', trackGlueDefaults.threshold, -60, 0, .1]],
  ['ratio', ['Compressieverhouding', trackGlueDefaults.ratio, 1, 20, .1]],
  ['ceiling', ['Spoorlimiet dBFS', trackGlueDefaults.ceiling, -20, 0, .1]],
];
export function TrackPluginRack({ track, apply, updateSlot, onAction, onSuite, onOpenTuneX, onAdd, onClose }: {
  track: Track;
  apply: (patch: Partial<Preset>) => void;
  updateSlot: (slot: ClassicSlot) => void;
  onAction:(d:Device,which:string)=>void;
  onSuite:(req:Request)=>void;
  onOpenTuneX?: (view?: 'auto' | 'graph' | 'harmony') => void;
  onAdd: () => void;
  onClose: () => void;
}) {
  const mix=track.mix;
  return <section id="v-track-rack" className="v-track-plugin" aria-labelledby="v-track-rack-title">
    <header className="v-rack-header">
      <div><small>STUDIO 285 · {track.name}</small><h3 id="v-track-rack-title">{uiEn.rack}</h3></div>
      <button type="button" aria-label={uiEn.addPlugins} onClick={onAdd}><Plug size={15} /> {uiEn.add}</button>
      <button type="button" aria-label={uiEn.hideRack} onClick={onClose}><X size={15} /></button>
    </header>
    <div className="v-master-modules">
      {mix.bypass && <p>{uiEn.dry}</p>}
      {track.plugins?.map(slot=>{
        if(isDevice(slot))return <section className="v-track-plugin-slot" key={slot.uid}>
          <div className="v-row"><button onClick={()=>onSuite({id:slot.id,existing:slot,target:'insert'})}>{names[slot.id]}</button>
          <button onClick={()=>onAction(slot,'bypass')} aria-pressed={slot.enabled}>{slot.enabled?'On':'Off'}</button></div>
          <small>{slot.preset} · {slot.uid.slice(0,4)}</small>
          <div className="v-row">{['up','down','copy','remove'].map((a,i)=><button key={a} aria-label={a+' '+names[slot.id]} onClick={()=>onAction(slot,a)}>{['↑','↓','Copy','Remove'][i]}</button>)}</div>
        </section>;
        const title=catalog[slot.id].title, heading=pluginHeading(slot.id);
        if (slot.id === 'jd-tune-x') {
          const tx = track.tuneX;
          const keyTxt = tx ? `${SHARP_NAMES[tx.key.root]} ${SCALES[tx.scaleId]?.label ?? tx.key.mode}` : 'Chromatic';
          return <section key={slot.id} aria-labelledby={heading} className="v-track-plugin-slot">
            <div className="v-row">
              <h4 id={heading} tabIndex={-1} className="v-grow">{title}</h4>
              <button type="button" aria-label="JD Tune X ingeschakeld" aria-pressed={slot.enabled && !tx?.bypass}
                onClick={() => updateSlot({...slot, enabled:!slot.enabled})}>{slot.enabled && !tx?.bypass ? 'Aan' : 'Uit'}</button>
            </div>
            <small>{tx ? `${tx.preset} · ${keyTxt} · ${tx.retuneSpeed} ms · ${tx.mode === 'classic' ? 'Classic' : 'Modern'}` : uiEn.correction}</small>
            <div className="v-row">
              <button type="button" onClick={() => onOpenTuneX?.('auto')}>Auto</button>
              <button type="button" onClick={() => onOpenTuneX?.('graph')}>Graph</button>
              <button type="button" onClick={() => onOpenTuneX?.('harmony')}>Harmony</button>
            </div>
          </section>;
        }
        const liveControls: (keyof Live)[]=slot.id==='vocal-de-esser'?['deEss']:['room','echo'];
        return <section key={slot.id} aria-labelledby={heading} className="v-track-plugin-slot">
          <div className="v-row">
            <h4 id={heading} tabIndex={-1} className="v-grow">{title}</h4>
            <button type="button" aria-label={title + ' ingeschakeld'} aria-pressed={slot.enabled}
              onClick={() => updateSlot({...slot, enabled:!slot.enabled})}>{slot.enabled ? 'Aan' : 'Uit'}</button>
          </div>
          {slot.id==='room-and-delay' && <div className="v-plugin-controls">
            <button type="button" aria-pressed={mix.sends} onClick={() => apply({ sends: !mix.sends })}>FX sends</button>
            <button type="button" onClick={() => apply({ pre: !mix.pre })}>{mix.pre ? 'Pre' : 'Post'} fader</button>
          </div>}
          {slot.id==='glue-limiter'
            ? glueControls.map(([key,param])=><Range key={key} param={param} value={slot.params[key]}
                set={value=>updateSlot({...slot,params:{...slot.params,[key]:value}})} />)
            : liveControls.map(key=><Range key={key} param={liveParams[key]} value={mix.live[key]}
                set={value=>apply({live:{...mix.live,[key]:value}})} />)}
        </section>;
      })}
    </div>
  </section>;
}
