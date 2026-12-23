import { useEffect, useRef, useState } from 'react';
import { useDawStore } from '../../store/useDawStore';
import { dawAudioEngine } from '../../audio/DawAudioEngine';
import { createInstrumentInstance, INSTRUMENT_CATALOG } from '../../instruments/catalog';
import { JD_INSTRUMENT_IDS, type JDInstrumentId } from '../../instruments/types';
import { followClip } from '../../suite/effectBlock';
import type { PlaylistTrack } from '../../types/daw';

const button =
  'min-h-11 rounded-lg border border-white/20 px-3 text-xs hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-teal-300 disabled:opacity-50';

export function TrackActions({ track, close }: { track: PlaylistTrack; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [search, query] = useState('');
  const [confirm, ask] = useState(false);
  const blocked = useDawStore((s) => s.isPlaying || s.isRecording);
  const list = useDawStore((s) => s.playlistClips);
  const clips = list.filter((c) => c.trackId === track.id);
  const midi = clips.filter((c) => c.midi);
  const ids = new Set(clips.map((c) => c.id));
  const channels = useDawStore(s=>s.mixerChannels);
  const mixer = channels.find(ch=>ch.id===track.mixerInsert);
  const hasBoundBlock = channels.some(ch=>ch.id===track.mixerInsert && ch.jdRack?.some(d=>ids.has(d.automation?.mix?.anchor?.clip??'')));
  const hasLegacyPattern = clips.some(c=>c.pianoRoll&&!c.midi||c.type==='pattern'&&!c.midi&&!!c.patternId);
  const notes = useDawStore(
    (s) => s.pianoRollNotes.filter((n) => n.midiClipId && ids.has(n.midiClipId)).length,
  );
  const removable = useDawStore((s) => s.playlistTracks.some((t) => t.id !== track.id && !t.isAutomation));
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    if(!track.isAutomation&&track.mixerInsert>0)useDawStore.getState().selectMixerChannel(track.mixerInsert);
    return () => el.close();
  }, []);
  function assign(insert:number){
    const state=useDawStore.getState();
    if(blocked||state.isPlaying||state.isRecording||track.vocalTrackId||hasBoundBlock||hasLegacyPattern||
       !state.mixerChannels.some(ch=>ch.id===insert&&insert>0))return;
    useDawStore.setState({playlistTracks:state.playlistTracks.map(t=>t.id===track.id?{...t,mixerInsert:insert}:t),selectedMixerChannelId:insert});
    close();
  }
  function apply(instrument?: JDInstrumentId) {
    const state = useDawStore.getState();
    if (
      state.isPlaying ||
      state.isRecording ||
      !state.playlistTracks.includes(track) ||
      state.playlistClips !== list
    )
      return;
    if (instrument) {
      if (!midi.length) return;
      useDawStore.setState({
        playlistClips: list.map((c) =>
          c.trackId === track.id && c.midi
            ? { ...c, midi: { ...c.midi, jdInstrument: createInstrumentInstance(instrument) } }
            : c,
        ),
      });
    } else {
      if (!confirm || track.vocalTrackId || !removable) return;
      // Keep the mixer insert and its sends. Other tracks can share them.
      useDawStore.setState({
        playlistTracks: state.playlistTracks.filter((t) => t.id !== track.id),
        playlistClips: list.filter((c) => !ids.has(c.id)),
        pianoRollNotes: state.pianoRollNotes.filter((n) => !n.midiClipId || !ids.has(n.midiClipId)),
        selectedMidiClipId:
          state.selectedMidiClipId && ids.has(state.selectedMidiClipId)
            ? undefined
            : state.selectedMidiClipId,
        mixerChannels: state.mixerChannels.map((ch) =>
          ch.jdRack?.some((d) => ids.has(d.automation?.mix?.anchor?.clip ?? ''))
            ? {
                ...ch,
                jdRack: ch.jdRack.map((d) => {
                  const clip = d.automation?.mix?.anchor?.clip;
                  return clip && ids.has(clip) ? followClip(d, clip) : d;
                }),
              }
            : ch,
        ),
      });
    }
    close();
  }
  return (
    <dialog
      ref={ref}
      aria-labelledby="track-heading"
      onCancel={close}
      onKeyDown={(e) => e.stopPropagation()}
      className="m-auto max-h-[85dvh] w-[min(94vw,30rem)] overflow-auto rounded-2xl border border-white/15 bg-slate-950 p-4 text-sm text-slate-100 backdrop:bg-black/70"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="min-w-0 break-words font-bold" id="track-heading">
          {track.name}
        </h2>
        <button className={button} onClick={close}>
          Cancel
        </button>
      </div>
      <p className="my-3 text-slate-300">
        {clips.length} {clips.length === 1 ? 'clip' : 'clips'} · {notes} {notes === 1 ? 'note' : 'notes'} · {track.automationPoints?.length ?? 0} track automation points
      </p>
      <p className="text-teal-200">
        Insert {track.mixerInsert} · {mixer?.jdRack?.length ?? 0} rack effects ·{' '}
        {Object.values(mixer?.jdAux ?? {}).filter((n) => n > 0).length} active sends
      </p>
      <label className="mb-2 mt-3 block">Mixer insert
        <select aria-label={'Mixer insert for '+track.name} value={track.mixerInsert}
          disabled={blocked||!!track.vocalTrackId||hasBoundBlock||hasLegacyPattern}
          onChange={e=>assign(Number(e.target.value))} className="mt-1 min-h-11 w-full rounded-lg bg-slate-800 px-3">
          {channels.filter(ch=>ch.id>0).map(ch=><option key={ch.id} value={ch.id}>Insert {ch.id} · {ch.name}</option>)}
        </select>
      </label>
      <p className="text-xs text-slate-300">{hasLegacyPattern?'Pattern rows/legacy voices use their own instrument inserts.':track.vocalTrackId?'Linked Vocal track routing is managed in Vocal Studio.':hasBoundBlock?'Remove or detach the anchored insert automation before routing this track.':'Sharing an insert shares its FX rack; the Master processes their summed output. Existing rack settings stay on the original insert.'}</p>
      <button className={button+' mt-2'} disabled={!mixer} onClick={()=>{const s=useDawStore.getState();s.selectMixerChannel(track.mixerInsert);s.setActiveView('mixer');useDawStore.setState({mixerShowInspector:true});close();}}>Open mixer insert {track.mixerInsert}</button>
      {blocked && <p role="status">Stop playback and recording to edit this track.</p>}
      {confirm ? (
        <>
          <p className="my-4">
            Delete this track and its clips, notes and track automation? Audio files, mixer effects and sends
            will stay. Linked blocks will stay at their current positions.
          </p>
          <button
            className={button + ' text-red-300'}
            disabled={blocked || !removable}
            onClick={() => apply()}
          >
            Confirm delete
          </button>
        </>
      ) : (
        <>
          {!!midi.length && (
            <>
              <h3 className="mt-4 font-bold">Replace instrument</h3>
              <p className="my-2 text-xs">
                Applies to all {midi.length} MIDI clips on this track. Notes and routing stay in place.
              </p>
              <input
                aria-label="Search instruments"
                type="search"
                placeholder="Search instruments"
                className="mb-2 min-h-11 w-full rounded-lg bg-slate-800 px-3"
                value={search}
                onChange={(e) => query(e.target.value)}
              />
              {JD_INSTRUMENT_IDS.filter((id) =>
                INSTRUMENT_CATALOG[id].name.toLowerCase().includes(search.trim().toLowerCase()),
              ).map((id) => {
                const name = INSTRUMENT_CATALOG[id].name;
                return (
                  <div key={id} className="mb-1 flex gap-2">
                    <button
                      className={button + ' min-w-0 flex-1 text-left'}
                      aria-label={'Replace with ' + name}
                      disabled={blocked}
                      onClick={() => apply(id)}
                    >
                      {name}
                    </button>
                    <button
                      className={button}
                      aria-label={'Preview ' + name}
                      disabled={blocked}
                      onClick={() => {
                        const clip = midi[0];
                        dawAudioEngine.auditionMidi(
                          { ...clip, midi: { ...clip.midi, jdInstrument: createInstrumentInstance(id) } },
                          60,
                        );
                      }}
                    >
                      Preview
                    </button>
                  </div>
                );
              })}
            </>
          )}
          {track.vocalTrackId ? (
            <p className="mt-4">Manage this linked track in Vocal Studio.</p>
          ) : (
            <button
              className={button + ' mt-4 text-red-300'}
              disabled={blocked || !removable}
              onClick={() => ask(true)}
            >
              Delete track
            </button>
          )}
        </>
      )}
    </dialog>
  );
}
