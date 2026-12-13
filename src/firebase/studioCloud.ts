import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { addDoc, collection, deleteDoc, doc, getDocs, getFirestore, limit, orderBy, query, serverTimestamp } from 'firebase/firestore/lite';
import { isPresetValues, type PresetKind, type PresetValues } from './mixPreset';

const app = initializeApp({
  // Firebase browser configuration is public. Authorization lives in Firestore rules.
  apiKey: 'AIzaSyAYYWkMcdKWkXwig1dAqnU1UGqp3pNJK1M',
  authDomain: 'jd-studio-285.firebaseapp.com',
  projectId: 'jd-studio-285',
  appId: '1:52725920094:web:12a0436da7e1be2bc95fcf',
});
const auth = getAuth(app);
const db = getFirestore(app);
const presets = (uid: string) => collection(db,'studioUsers',uid,'mixPresets');

export const watchStudioUser = (cb: (user: {uid:string; email:string|null}|null)=>void) => onAuthStateChanged(auth,cb);
export const signInStudio = () => signInWithPopup(auth, new GoogleAuthProvider());
export const signOutStudio = () => signOut(auth);
export type StudioPreset = {id:string; name:string; kind:PresetKind; values:PresetValues};

function uid() {
  const value = auth.currentUser?.uid;
  if (!value) throw new Error('Sign in before using cloud presets.');
  return value;
}
export async function listMixPresets(): Promise<StudioPreset[]> {
  const snaps = await getDocs(query(presets(uid()),orderBy('createdAt','desc'),limit(25)));
  return snaps.docs.flatMap(snapshot => {
    const p = snapshot.data();
    return p.schema === 1 && typeof p.name === 'string' && (p.kind==='vocal'||p.kind==='master') && isPresetValues(p.kind,p.values)
      ? [{id:snapshot.id,name:p.name,kind:p.kind,values:p.values}] : [];
  });
}
export async function saveMixPreset(name: string, kind: PresetKind, values: PresetValues) {
  const cleaned = name.trim();
  if (!cleaned || cleaned.length > 64 || !isPresetValues(kind,values)) throw new Error('Invalid preset.');
  await addDoc(presets(uid()),{schema:1,name:cleaned,kind,values,createdAt:serverTimestamp()});
}
export async function removeMixPreset(id: string) {
  if (!/^[a-zA-Z0-9]{20}$/.test(id)) throw new Error('Invalid preset.');
  await deleteDoc(doc(presets(uid()),id));
}
