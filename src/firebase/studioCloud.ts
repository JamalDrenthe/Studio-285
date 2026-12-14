import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { addDoc, collection, deleteDoc, doc, getDocs, getFirestore, limit, orderBy, query, serverTimestamp, where } from 'firebase/firestore/lite';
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

export type StudioAccount = Pick<import('firebase/auth').User, 'uid' | 'email' | 'displayName' | 'emailVerified'>;
export type StudioAdmin = { role: 'owner'; project: string; identityProvider: 'Google'; checkedAt: string };
export const watchStudioAccount = (cb: (user: StudioAccount | null) => void) => onAuthStateChanged(auth, cb);

export async function checkStudioAdmin(expectedUid: string, signal?: AbortSignal): Promise<StudioAdmin | null> {
  const account = auth.currentUser;
  if (!account || account.uid !== expectedUid) return null;
  const token = await account.getIdToken();
  if (auth.currentUser?.uid !== expectedUid || signal?.aborted) return null;
  const response = await fetch('/api/studio/admin', {
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
    cache: 'no-store', signal,
  });
  if (response.status === 403) return null;
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Studio admin verification is not available.');
  }
  const admin = await response.json() as Partial<StudioAdmin>;
  if (admin.role !== 'owner' || admin.project !== 'jd-studio-285' ||
      admin.identityProvider !== 'Google' || typeof admin.checkedAt !== 'string') {
    throw new Error('Studio admin verification is not available.');
  }
  return auth.currentUser?.uid === expectedUid && !signal?.aborted ? admin as StudioAdmin : null;
}

export async function studioAudioToken(expectedUid: string) {
  const account=auth.currentUser;
  if (!account || account.uid!==expectedUid) throw new Error('Your Studio session changed.');
  const token=await account.getIdToken();
  if (auth.currentUser?.uid!==expectedUid) throw new Error('Your Studio session changed.');
  return token;
}

export type VocalDocument={id:string,name:string,kind:'session'|'preset',payload:string}
function documents(expected:string){
 if(uid()!==expected)throw Error('Studio account changed')
 return collection(db,'studioUsers',expected,'vocalV2')
}
export async function saveVocalDocument(expected:string,name:string,kind:VocalDocument['kind'],data:unknown){
 const payload=JSON.stringify(data)
 if(!name.trim()||name.length>64||payload.length>180000)throw Error('Check document name or size')
 await addDoc(documents(expected),{name,kind,schema:2,payload,createdAt:serverTimestamp()})
}
export async function vocalDocuments(expected:string):Promise<VocalDocument[]>{
 const snaps=await getDocs(query(documents(expected),orderBy('createdAt','desc'),limit(25)))
 documents(expected)
 return snaps.docs.map(s=>({id:s.id,...s.data()} as VocalDocument))
}

// Exact-name lookup keeps this starter available regardless of recent cloud sessions.
export async function findPrivateStarter(expected: string, name: string): Promise<VocalDocument[]> {
 const account = auth.currentUser;
 if (account?.uid !== expected || !account.emailVerified || account.email !== 'info@jamaldrenthe.com') return [];
 const snaps = await getDocs(query(documents(expected), where('name', '==', name), limit(25)));
 documents(expected);
 return snaps.docs.flatMap(d => {
   const data = d.data();
   return data.schema === 2 && data.kind === 'session' && typeof data.payload === 'string'
     ? [{id:d.id,name,kind:'session' as const,payload:data.payload}] : [];
 });
}
