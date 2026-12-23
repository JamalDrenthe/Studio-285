import { clampBpm } from '../tempo/tempoMap';
import { MAX_PRODUCTION_BARS } from '../tempo/productionBounds';
import { parseMidi } from '../utils/midiImport';
import { inspectStudioZip, stemName, studioStemOrder } from '../utils/studioZip';
import { matchMidiOverlays, midiOverlayEnd, readMidiOverlays, validateMidiOverlays } from '../utils/midiRows';
import { id, session, track, type Session, type Track } from './model';
import { decodeVocalFile, type Library } from './audio';
import { checkSession, storeAudio } from './storage';

export async function openZipSession(file: File, bpm: number, status: (text: string) => void) {
  const entries = await inspectStudioZip(file);
  const midiFiles: File[] = [];
  for (const entry of entries.filter(e=>e.kind==='midi')) midiFiles.push(await entry.read());
  const raw = await readMidiOverlays(midiFiles);
  const detectedTempo=midiFiles[0]?parseMidi(await midiFiles[0].arrayBuffer()).bpm:bpm;
  const catalog = raw.length ? await import('../firebase/studioCloud').then(m=>m.privateMidiCatalog()).catch(()=>[]) : [];
  const midiOverlays = matchMidiOverlays(raw, catalog);
  if (!validateMidiOverlays(midiOverlays)) throw Error('Invalid MIDI or more than 8,000 notes.');
  const next:Session = {...session(),name:file.name.replace(/\.zip$/i,'').replace(/\s+stems$/i,'').slice(0,48).trim()||'ZIP Session',
    tracks:[],clips:[],bpm:clampBpm(detectedTempo)??120,midiOverlays:raw.length?midiOverlays:undefined};
  const library:Library=new Map();
  const stems=entries.filter(e=>e.kind==='wav').sort(studioStemOrder);
  if(stems.length>18) throw Error('Studio Production supports up to 18 original WAV tracks in a ZIP.');
  const latest = midiOverlays.reduce((t,o)=>Math.max(t,midiOverlayEnd(o)),0);
  // A fixed DAW grid keeps MIDI's original timing in seconds, including source tempo changes.
  if (latest*next.bpm/240 > MAX_PRODUCTION_BARS) throw Error('MIDI exceeds Production playlist capacity at its original tempo.');
  for (let i=0;i<stems.length;i++) {
    const item=stems[i];
    status(`Reading WAV ${i+1} / ${stems.length}`);
    const wave=await decodeVocalFile(await item.read());
    if(wave.duration>230||wave.numberOfChannels>2) throw Error('Choose mono or stereo WAV stems up to 3:50.');
    if (wave.duration*next.bpm/240 > MAX_PRODUCTION_BARS) throw Error('WAV exceeds Production playlist capacity at its original tempo.');
    const name=stemName(item.name).replace(/^.*\(([^()]*)\)$/,'$1').slice(0,96);
    const group:Track['bus']=/vocal|vox|ad.lib|zang|harmony/i.test(name)?'Vocals':'Music';
    const row={...track(name,i,'Flat'),bus:group};
    const asset=id();
    await storeAudio(asset,wave);
    library.set(asset,wave);
    next.tracks.push(row);
    next.clips.push({id:id(),asset,track:row.id,name:item.name,start:0,offset:0,length:wave.duration,trim:0,fadeIn:0,fadeOut:0,muted:false});
  }
  if(!next.tracks.length) next.tracks.push(track('Lead Vocal',0,'Flat'));
  next.master={...next.master,level:0,vocals:0,music:0};
  checkSession(next);
  return {next,library};
}
