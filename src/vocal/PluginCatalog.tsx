import { AudioLines, Droplets, SlidersVertical, X } from 'lucide-react';
import type { RefObject } from 'react';
import { Range } from './Controls';
import { liveParams, type Live, type Param, type Preset } from './model';

const catalog = [
  { id: 'master-glue-limiter', scope: 'master', title: 'Glue & Limiter', description: 'Compressie, piekbegrenzing en stereometer op de masteruitgang.', icon: SlidersVertical },
  { id: 'vocal-de-esser', scope: 'track', title: 'De-esser', description: 'Verzacht scherpe s-klanken op het geselecteerde spoor.', icon: AudioLines, controls: ['deEss'] },
  { id: 'room-and-delay', scope: 'track', title: 'Room & Delay', description: 'Stel de ruimte en echo van het geselecteerde spoor in.', icon: Droplets, controls: ['room', 'echo'] },
] as const satisfies readonly ({ id: string; scope: 'master' | 'track'; title: string; description: string; icon: typeof X; controls?: readonly (keyof Live)[] })[];
export type StudioPlugin = typeof catalog[number];
export type TrackPlugin = Extract<StudioPlugin, {scope: 'track'}>;

export function PluginCatalog({ panel, trackName, onPick, onDismiss }: {
  panel: RefObject<HTMLDialogElement | null>;
  trackName: string;
  onPick: (plugin: StudioPlugin) => void;
  onDismiss: () => void;
}) {
  return <dialog id="v-plugin-catalog" className="v-plugin-catalog" ref={panel} aria-labelledby="v-plugin-catalog-title" onClose={onDismiss}>
    <header className="v-rack-header">
      <div><small>STUDIO 285</small><h3 id="v-plugin-catalog-title">Plug-ins</h3></div>
      <button type="button" aria-label="Plug-ins sluiten" onClick={() => panel.current?.close()}><X size={16} /></button>
    </header>
    <div className="v-plugin-items">
      {catalog.map(plugin => <button key={plugin.id} type="button" className="v-plugin-choice"
        aria-label={plugin.title} aria-describedby={'v-description-' + plugin.id}
        onClick={() => onPick(plugin)}>
        <span className="v-plugin-icon"><plugin.icon size={20} aria-hidden="true" /></span>
        <span className="v-plugin-copy">
          <span className="v-plugin-name">{plugin.title}</span>
          <small id={'v-description-' + plugin.id}>{plugin.description}</small>
        </span>
        <span className="v-plugin-scope">{plugin.scope === 'master' ? 'MASTER' : trackName}</span>
      </button>)}
    </div>
    <p className="v-plugin-note">Eigen Studio 285 effecten. Openen verandert je geluid niet.</p>
  </dialog>;
}

export function TrackPluginPanel({ plugin, trackName, mix, apply, onClose, heading }: {
  plugin: TrackPlugin;
  trackName: string;
  mix: Preset;
  apply: (patch: Partial<Preset>) => void;
  onClose: () => void;
  heading: RefObject<HTMLHeadingElement | null>;
}) {
  const hasSends = plugin.id === 'room-and-delay';
  return <section id="v-track-plugin" className="v-track-plugin" aria-labelledby="v-track-plugin-title">
    <header className="v-rack-header">
      <div><small>STUDIO 285 · {trackName}</small><h3 id="v-track-plugin-title" tabIndex={-1} ref={heading}>{plugin.title}</h3></div>
      <button type="button" aria-label="Spoorplugin sluiten" onClick={onClose}><X size={15} /></button>
    </header>
    <div className="v-master-modules">
      <section>
        <h4>Effect op {trackName}</h4>
        {mix.bypass && <p>Dit spoor staat op Dry. Kies B · Mix in Mixer om de effecten te horen.</p>}
        {hasSends && <div className="v-plugin-controls">
          <button type="button" aria-pressed={mix.sends} onClick={() => apply({ sends: !mix.sends })}>FX sends</button>
          <button type="button" onClick={() => apply({ pre: !mix.pre })}>{mix.pre ? 'Pre' : 'Post'} fader</button>
        </div>}
        {plugin.controls.map(key => <Range key={key} param={liveParams[key] as Param} value={mix.live[key]}
          set={value => apply({ live: { ...mix.live, [key]: value } })} />)}
      </section>
    </div>
  </section>;
}
