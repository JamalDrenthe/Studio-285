import {detectorKey,sourceKey} from '../suite/detector';
import type {Device} from '../suite/spec';
import {isDevice} from '../suite/spec'
import { audioMode, barTick, clipRefBpm, getTempoMap, gridBar, lengthFromTick, offsetSeconds, sourceSeconds } from '../tempo/projectTempo';
import { clampBpm } from '../tempo/tempoMap';
import { clamp, syncFolders, track, type Session, type Track, type Clip } from './model';
import type { DawProjectSnapshot, PlaylistClip, PlaylistTrack, TrackCategory } from '../types/daw';
import { createBlankArrangementSnapshot } from '../utils/projectStorage';

export const VOCAL_PLAYLIST_ASSET = 'playlist:vocal:';
export const toProductionAsset = (asset: string) =>
  asset.startsWith('rack:playlist:') ? asset.slice(5) : VOCAL_PLAYLIST_ASSET + asset;
export function toVocalAsset(asset: string) {
  if (asset.startsWith(VOCAL_PLAYLIST_ASSET)) return asset.slice(VOCAL_PLAYLIST_ASSET.length);
  if (asset.startsWith('playlist:')) return 'rack:' + asset;
  throw Error('This audio source is not stored locally. Import it before syncing.');
}
const barSeconds = (bpm: number) => 240 / bpm;
const category = (t: Track): TrackCategory => t.bus === 'Vocals' ? 'vocal' :
  /drums/i.test(t.name) ? 'drums' : /bass/i.test(t.name) ? 'bass' :
    /perc/i.test(t.name) ? 'perc' : /guitar/i.test(t.name) ? 'guitar' : 'fx';

export function vocalToProduction(session: Session, previous?: DawProjectSnapshot): DawProjectSnapshot {
  if (typeof session.bpm!=='number'||clampBpm(session.bpm)!==session.bpm) throw Error('Tempo is outside the sync range.');
  const base = previous ?? createBlankArrangementSnapshot();
  const currentVocalIds = new Set(session.tracks.map(t=>t.id));
  const nativeTracks = previous ? previous.playlistTracks.flatMap(t => {
    if (!t.vocalTrackId) return [t];
    if (!currentVocalIds.has(t.vocalTrackId) && base.playlistClips.some(c=>c.trackId===t.id && c.type!=='audio'))
      return [{...t,vocalTrackId:undefined}];
    return [];
  }) : [];
  const nativeIds = new Set(nativeTracks.filter(t=>!previous?.playlistTracks.find(x=>x.id===t.id)?.vocalTrackId).map(t => t.id));
  const nativeClips = base.playlistClips.filter(c => c.type !== 'audio' || nativeIds.has(c.trackId));
  const linked = new Map((previous?.playlistTracks ?? []).flatMap(t => t.vocalTrackId ? [[t.vocalTrackId, t] as const] : []));
  const occupiedInserts = new Set([
    ...nativeTracks.filter(t => nativeClips.some(c => c.trackId === t.id && !c.midi)).map(t => t.mixerInsert),
    ...(base.stepPatterns?.flatMap(p => p.rows.filter(r => r.steps.some(Boolean)).map(r => r.mixerInsert)) ?? []),
    ...(base.legacyRackInSong ? base.stepRows.filter(r => r.steps.some(Boolean)).map(r => r.mixerInsert) : []),
  ]);
  if (base.pianoRollNotes.some(n=>!n.midiClipId)) [5,7,9].forEach(insert => occupiedInserts.add(insert));
  const reserved = new Set([...occupiedInserts, ...session.tracks.flatMap(t => {
    const channel = linked.get(t.id)?.mixerInsert;
    return channel && !occupiedInserts.has(channel) ? [channel] : [];
  })]);
  let nextTrackId = Math.max(0, ...nativeTracks.map(t=>t.id), ...Array.from(linked.values(),t=>t.id)) + 1;
  const sharedInserts = new Map<string, number>();
  // Prefer the saved insert even when a different member now appears first.
  for (const t of session.tracks) {
    const insert = linked.get(t.id)?.mixerInsert;
    if (!t.sharedSource) continue;
    const saved = insert ?? base.mixerChannels.find(ch=>ch.id>0 && sourceKey(ch)===t.sharedSource && !reserved.has(ch.id))?.id;
    if (saved && !occupiedInserts.has(saved)) {
      sharedInserts.set(t.sharedSource,saved);
      reserved.add(saved);
    }
  }
  const rows = session.tracks.map(t => {
    const before = linked.get(t.id);
    const keep = before && !occupiedInserts.has(before.mixerInsert);
    const shared = t.sharedSource ? sharedInserts.get(t.sharedSource) : undefined;
    const insert = shared ?? (keep ? before.mixerInsert : base.mixerChannels.find(ch => ch.id > 0 && !reserved.has(ch.id))?.id);
    if (!insert) throw Error('Production has too few free mixer inserts for this session.');
    if (t.sharedSource) sharedInserts.set(t.sharedSource, insert);
    reserved.add(insert);
    const trackId = before?.id ?? nextTrackId++;
    const row: PlaylistTrack = {
      id: trackId, numberLabel: trackId, vocalTrackId: t.id, name: t.name, color: t.color,
      category: before?.category ?? category(t), mixerInsert: insert, muted: t.mute, solo: t.solo, icon: 'music',
    };
    return { row, t, before };
  });
  const byId = new Map(rows.map(a => [a.t.id, a.row.id]));
  const tempoData=session.productionTempo??previous;
  const score=getTempoMap({...tempoData,bpm:session.bpm});
  const seconds = barSeconds(session.bpm);
  const audio = session.clips.map(c => {
    const start=score.secondsToTicks(c.start);
    const physicalBars=lengthFromTick(score.secondsToTicks(c.start+c.length)-start);
    const end=gridBar(start)+(c.productionTiming?.mode&&c.productionTiming.mode!=='none'?c.productionTiming.lengthBars:physicalBars);
    const trackId = byId.get(c.track);
    if (!trackId || end > 91) throw Error('A clip runs beyond the 90-bar Production playlist.');
    const prev = previous?.playlistClips.find(old => old.id === c.id && old.audioAssetId === toProductionAsset(c.asset));
    return {
      ...(c.vocalFx?{vocalFx:c.vocalFx}:{}),...(c.pitch?{pitch:c.pitch}:{}), id: c.id, type:'audio' as const, trackId, name:c.name, startBar:gridBar(start),
      lengthBars:c.productionTiming?.mode&&c.productionTiming.mode!=='none'?c.productionTiming.lengthBars:physicalBars,
      audioOffsetBars:c.offset / seconds, muted:c.muted,stretchMode:c.productionTiming?.mode??'none' as const,stretchReset:c.productionTiming?.reset,
      sourceBpm:c.sampleBpm??c.productionTiming?.sourceBpm??prev?.sourceBpm??session.bpm,
      sourceDurationSeconds:c.length,sourceOffsetSeconds:c.offset,
      audioAssetId:toProductionAsset(c.asset), color:session.tracks.find(t=>t.id===c.track)!.color,
      audioTrimDb:c.trim, audioFadeInSeconds:c.fadeIn, audioFadeOutSeconds:c.fadeOut,
      waveformPeaks:prev?.waveformPeaks, waveformSourceSeconds:prev?.waveformSourceSeconds,
    };
  });
  const end = Math.max(1, ...audio.map(c => c.startBar + c.lengthBars));
  return {
    ...base, pitchKey:session.pitchKey, vocalSessionId:session.id, bpm:session.bpm, masterVolumeDb:session.master.level,
    tempoAutomation:tempoData?.tempoAutomation,tempoMap:tempoData?.tempoMap,
    timeSignature:tempoData?.timeSignature,metronomeEnabled:tempoData?.metronomeEnabled,
    playlistTracks:[...rows.map(a=>a.row), ...nativeTracks],
    playlistClips:[...nativeClips,...audio],
    loopEnabled:previous?.loopEnabled ?? false, loopEndBar:Math.max(base.loopEndBar, Math.ceil(end)),
    mixerChannels:base.mixerChannels.map((channel,index) => {
      const ch=index===0?{...channel,jdSuite:session.suite}:channel;
      const row = rows.find(a=>a.row.mixerInsert===ch.id);
      if (!row) return ch;
      const t = row.t;
      const dry = row.before?.mixerInsert === ch.id ? ch : {
        ...ch, muted:false, solo:false, routedToMaster:true, reverbWet:0, delayWet:0,
        activeBadges:[], fxSlots:ch.fxSlots.map(slot=>({...slot, enabled:false})),
      };
      return { ...dry, jdSourceId:detectorKey(t), jdClassicSlots:t.plugins?.filter(s=>!isDevice(s)).length??0, jdRack:t.plugins?.filter(isDevice),jdBypass:t.mix.bypass,jdAux:t.aux,jdPreAux:t.preAux,name:t.name, color:t.color, volumeDb:t.volume, pan:t.pan / 100, muted:false, solo:false };
    }),
  };
}

export function attachVocalTrackIds(p: DawProjectSnapshot, sessionId: string): DawProjectSnapshot {
  const withAudio = new Set(p.playlistClips.filter(c=>c.type==='audio' && c.audioAssetId).map(c=>c.trackId));
  return {...p,vocalSessionId:sessionId,playlistTracks:p.playlistTracks.map(t=>
    !t.vocalTrackId && withAudio.has(t.id) ? {...t,vocalTrackId:'prod-'+sessionId+'-'+t.id} : t)};
}

export function productionToVocal(p: DawProjectSnapshot, original: Session, name = original.name): Session {
  if (p.vocalSessionId !== original.id) throw Error('The active Production arrangement is not linked to this session.');
  const clips = p.playlistClips.filter(c => c.type === 'audio' && c.audioAssetId);
  const used = new Set(clips.map(c=>c.trackId));
  const oldTracks = new Map(original.tracks.map(t=>[t.id,t]));
  const oldClips = new Map(original.clips.map(c=>[c.id,c]));
  const rows = p.playlistTracks.filter(t => t.vocalTrackId || used.has(t.id)).map((t,i) => {
    const current = t.vocalTrackId ? oldTracks.get(t.vocalTrackId) : undefined;
    const prev = current || {...track(t.name,i,'Flat'), id:t.vocalTrackId ?? 'prod-'+original.id+'-'+t.id};
    const strip = p.mixerChannels.find(ch=>ch.id===t.mixerInsert);
    const plugins: NonNullable<Track['plugins']> = [];
    if (strip?.jdRack) {
      let index=0;
      for(const slot of current?.plugins??[]){
        if(!isDevice(slot))plugins.push(slot);
        else if(index<strip.jdRack.length)plugins.push(strip.jdRack[index++]);
      }
      plugins.push(...strip.jdRack.slice(index));
      if(plugins.length>16)throw Error('Remove an insert before linking. Maximum 16 slots including classic vocal effects.');
    }
    const vocal: Track = {...prev,...(strip?.jdRack?{plugins}:{}),
        aux:strip ? strip.jdAux : prev.aux, preAux:strip ? strip.jdPreAux : prev.preAux, name:t.name, color:t.color, mute:t.muted || !!strip?.muted, solo:t.solo || !!strip?.solo,
        volume:clamp(strip?.volumeDb ?? 0,-60,10), pan:clamp((strip?.pan ?? 0)*100,-100,100),
        bus:current ? current.bus : t.category === 'vocal' ? 'Vocals' : 'Music'};
    delete vocal.sharedSource;
    return {productionId:t.id,source:strip&&sourceKey(strip),vocal};
  });
  // Native Production inserts initially use insert:N. Vocal tracks use stable project ids.
  const aliases=new Map<string,string[]>();
  for(const {source,vocal} of rows){
    if(source)aliases.set(source,[...aliases.get(source)??[],vocal.id]);
  }
  const midiTracks = new Set(p.playlistClips.filter(c=>c.midi).map(c=>c.trackId));
  const midiInserts = new Set(p.playlistTracks.filter(t=>midiTracks.has(t.id)).map(t=>t.mixerInsert));
  const shared = new Set(p.mixerChannels.filter(ch =>
    (aliases.get(sourceKey(ch))?.length ?? 0) > 1 || midiInserts.has(ch.id)
  ).map(sourceKey));
  for (const {source,vocal} of rows) {
    if(source && shared.has(source)) vocal.sharedSource = source;
  }
  function remap(d:Device){
    if(d.sidechain && shared.has(d.sidechain)) return d;
    const matches=d.sidechain&&aliases.get(d.sidechain);
    return matches&&matches.length===1&&matches[0]!==d.sidechain?{...d,sidechain:matches[0]}:d;
  }
  const baseSuite=p.mixerChannels[0]?.jdSuite??original.suite;
  const suite=baseSuite&&{...baseSuite,master:baseSuite.master.map(remap),returns:baseSuite.returns.map(remap),
    ...(baseSuite.stacks?{stacks:baseSuite.stacks.map(stack=>({...stack,
      members:Array.from(new Set(stack.members.map(key=>shared.has(key) ? key : aliases.get(key)?.[0] ?? key)))
    }))}:{})};
  for(const {vocal} of rows)if(vocal.plugins)vocal.plugins=vocal.plugins.map(slot=>isDevice(slot)?remap(slot):slot);
  const map = new Map(rows.map(t=>[t.productionId,t.vocal.id]));
  const score=getTempoMap(p);
  function transferClip(c: PlaylistClip): Clip {
    const trackId = map.get(c.trackId);
    if (!trackId) throw Error('A Production clip is missing its track.');
    const originalClip = oldClips.get(c.id);
    return { sampleBpm:c.sourceBpm, ...(originalClip?.frozenFrom?{frozenFrom:originalClip.frozenFrom}:{}),...(c.vocalFx?{vocalFx:c.vocalFx}:{}),...(c.pitch?{pitch:c.pitch}:{}),id:c.id, asset:toVocalAsset(c.audioAssetId!),track:trackId,name:c.name,
      start:score.ticksToSeconds(barTick(c.startBar)),offset:offsetSeconds(c,p.bpm),length:sourceSeconds(c,p.bpm),
      productionTiming:{mode:audioMode(c),sourceBpm:clipRefBpm(c,p.bpm),lengthBars:c.lengthBars,reset:c.stretchReset},
      trim:c.audioTrimDb ?? originalClip?.trim ?? 0,fadeIn:c.audioFadeInSeconds ?? originalClip?.fadeIn ?? 0,
      fadeOut:c.audioFadeOutSeconds ?? originalClip?.fadeOut ?? 0,muted:!!c.muted };
  }
  return syncFolders({...original,name,suite,pitchKey:p.pitchKey??original.pitchKey,bpm:p.bpm,productionTempo:{tempoAutomation:p.tempoAutomation,tempoMap:score.toJSON(),
    timeSignature:p.timeSignature,metronomeEnabled:p.metronomeEnabled},tracks:rows.length ? rows.map(t=>t.vocal) : [track('Lead Vocal',0)],
    clips:clips.map(transferClip), master:{...original.master,level:clamp(p.masterVolumeDb,-60,10)}});
}
