import { STARTER_BPM, STARTER_TITLE } from '../data/starterBeat';
import type { StudioAccount } from '../firebase/studioCloud';
import { checkSession, recall, restore } from './storage';

const names = ['Drums', 'Keys', 'Sub Bass', 'Percussion'] as const;
const fileNames = ['01 Low Light drums.wav', '02 Low Light keys.wav', '03 Low Light sub.wav', '04 Low Light percussion.wav'];

export const canLoadPrivateStarter = (a: StudioAccount | null) =>
  a?.email === 'info@jamaldrenthe.com' && a.emailVerified;

async function fetchPrivateStarter(uid: string) {
  const { findPrivateStarter, studioAudioToken } = await import('../firebase/studioCloud');
  for (const doc of await findPrivateStarter(uid, STARTER_TITLE)) {
    const data = JSON.parse(doc.payload) as Parameters<typeof recall>[0];
    checkSession(data.p);
    if (data.p.name !== STARTER_TITLE || data.p.bpm !== STARTER_BPM || data.p.clips.length !== 4 ||
      !Array.isArray(data.files) || data.files.length !== 4) continue;
    const clips = fileNames.map(name => data.p.clips.find(c => c.name === name));
    if (clips.some(c => !c || c.start !== 0 || c.offset !== 0 || c.length < 41 || c.length > 42) ||
      new Set(clips.map(c => c?.track)).size !== 4 || new Set(clips.map(c => c?.asset)).size !== 4 ||
      data.files.some(f => !Array.isArray(f.parts) || f.parts.length < 1 || f.parts.length > 2)) continue;
    const id = 'private-low-light-' + uid + '-' + doc.id;
    const next = await recall(data, uid, new OfflineAudioContext(1, 1, 48000), { asset: key => id + '-' + key });
    await studioAudioToken(uid);
    const ordered = fileNames.map(name => next.clips.find(c => c.name === name)!);
    const tracks = ordered.map((c, i) => ({ ...next.tracks.find(t => t.id === c.track)!, name: names[i] }));
    const project = { ...next, clips: ordered, tracks: [...tracks, ...next.tracks.filter(t => !tracks.some(a => a.id === t.id))] };
    const library = await restore(project);
    if (library.size !== 4) throw Error('Private starter audio is incomplete.');
    return { project, library };
  }
  return null;
}

let pending: { uid: string; result: ReturnType<typeof fetchPrivateStarter> } | undefined;
export function getPrivateStarter(uid: string) {
  if (pending?.uid === uid) return pending.result;
  const result = fetchPrivateStarter(uid);
  pending = { uid, result };
  const clear = () => { if (pending?.result === result) pending = undefined; };
  void result.then(clear, clear);
  return result;
}
