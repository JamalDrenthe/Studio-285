import type { VocalDocument } from '../firebase/studioCloud';
import type { Session } from './model';
import { checkSession } from './storage';

export const midiBackupName = (name:string) => name.slice(0,55) + ' · MIDI';

// Cloud restores change the session ID and per-source storage keys, but leave clip
// and track IDs unchanged. Verify the original clip identities and source mapping.
function sameLineage(local: Session, backup: Session): boolean {
  if (!backup.clips.length || backup.clips.length > local.clips.length) return false;
  const clips = new Map(local.clips.map(c => [c.id,c]));
  const forward = new Map<string,string>(), reverse = new Map<string,string>();
  for (const original of backup.clips) {
    const current = clips.get(original.id);
    if (!current || current.track!==original.track || current.name!==original.name) return false;
    if ((forward.has(original.asset) && forward.get(original.asset)!==current.asset) ||
        (reverse.has(current.asset) && reverse.get(current.asset)!==original.asset)) return false;
    forward.set(original.asset,current.asset);
    reverse.set(current.asset,original.asset);
  }
  return true;
}

export function recoverMidiMetadata(local:Session, docs:readonly VocalDocument[]): Session | null {
  if (local.midiOverlays!==undefined || !local.clips.length) return null;
  let found:Session['midiOverlays'];
  let originalGridBpm:number|undefined;
  for (const doc of docs) {
    if (doc.kind!=='session' || doc.name!==midiBackupName(local.name) || doc.payload.length>180000) continue;
    try {
      const {p,files} = JSON.parse(doc.payload) as {p:Session;files:{asset:string;parts:string[]}[]};
      checkSession(p);
      if (p.name!==local.name || !p.midiOverlays?.length || !sameLineage(local,p) ||
          !Array.isArray(files) || p.clips.some(c=>!files.some(f=>f.asset===c.asset&&Array.isArray(f.parts)&&f.parts.length))) continue;
      if (found && (JSON.stringify(found)!==JSON.stringify(p.midiOverlays)||originalGridBpm!==(p.midiGridBpm??p.bpm))) return null;
      found=p.midiOverlays;
      originalGridBpm=p.midiGridBpm??p.bpm;
    } catch { /* An invalid legacy record cannot change a local arrangement. */ }
  }
  return found?{...local,midiOverlays:found,midiGridBpm:originalGridBpm}:null;
}

export function readMidiRecovery(uid:string, name:string):Promise<VocalDocument[]> {
  return import('../firebase/studioCloud').then(({findPrivateStarter})=>findPrivateStarter(uid,midiBackupName(name)));
}
