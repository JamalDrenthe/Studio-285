import { initializeApp, deleteApp } from 'firebase/app';
import { browserLocalPersistence, browserSessionPersistence, setPersistence, initializeAuth, updateCurrentUser, getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, getFirestore, limit, orderBy, query, serverTimestamp, where } from 'firebase/firestore/lite';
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

export async function acceptHandoff(code: string) {
  if (location.origin !== 'https://studio.jamaldrenthe.com' || !/^[a-f0-9]{64}$/.test(code)) throw Error('Invalid handoff');
  // The fragment is a challenge, never a credential. Both tab state and
  // the server-issued host cookie are required before installing a user.
  const key = 'studio285.pending';
  const pending = JSON.parse(sessionStorage.getItem(key) || 'null');
  sessionStorage.removeItem(key);
  const transfer = initializeApp(app.options, 'studio-transfer');
  const staged = initializeAuth(transfer, {persistence:browserSessionPersistence});
  try {
    if (pending?.code !== code || !Number.isFinite(pending.expires) || pending.expires < Date.now()) throw Error('Expired transfer');
    const response = await fetch('/api/studio/handoff', {
      method:'POST', credentials:'same-origin', headers:{'X-Studio-Handoff':code},
      redirect:'error', cache:'no-store', signal:AbortSignal.timeout(10000),
    });
    if (!response.ok) throw Error('Handoff unavailable');
    const {uid,remember} = await response.json() as {uid?:string; remember?:boolean};
    await Promise.all([auth.authStateReady(),staged.authStateReady()]);
    const user = staged.currentUser;
    if (!user || !uid || user.uid !== uid || !user.email?.endsWith('@users.studio285.app') ||
        typeof remember !== 'boolean' || (await user.getIdTokenResult()).signInProvider !== 'password') {
      throw Error('Unexpected account');
    }
    await setPersistence(auth,remember ? browserLocalPersistence : browserSessionPersistence);
    await updateCurrentUser(auth,user);
    if (auth.currentUser?.uid !== uid) throw Error('Account changed');
  } finally {
    await signOut(staged).catch(()=>{});
    await deleteApp(transfer);
  }
}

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
export function assertStudioAccount(expectedUid:string) {
  if(auth.currentUser?.uid!==expectedUid)throw Error('The Studio account changed. Select the project again in the correct Member Hub account.');
}
export async function waitForStudioAccount(expectedUid:string) {
  let timer:ReturnType<typeof setTimeout>|undefined;
  try {
    await Promise.race([auth.authStateReady(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Sign-in is not ready. Retry or return to Member Hub.')),15000);})]);
    assertStudioAccount(expectedUid);
  } finally { if(timer!==undefined)clearTimeout(timer); }
}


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

// A Hub launch carries only an opaque document ID, never a credential or UID.
export async function getVocalDocument(expected:string,id:string):Promise<VocalDocument>{
 if(!/^[a-zA-Z0-9]{20}$/.test(id))throw Error('Invalid Studio project ID.')
 const snap=await getDoc(doc(documents(expected),id))
 documents(expected)
 const value=snap.data()
 if(!value||value.schema!==2||!['session','preset'].includes(value.kind)||typeof value.name!=='string'||value.name.length>64||typeof value.payload!=='string'||value.payload.length>180000)throw Error('Project or preset is unavailable for this account.')
 return {id:snap.id,name:value.name,kind:value.kind,payload:value.payload}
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

export async function fetchPrivateMidiSample(id: string) {
  if (!/^[0-9a-f]{64}$/.test(id)) throw Error('Invalid sample ID.');
  const user = auth.currentUser;
  if (!user || user.email !== 'info@jamaldrenthe.com' || !user.emailVerified) throw Error('Sign in to load this Spliced instrument.');
  const token = await studioAudioToken(user.uid);
  const response = await fetch('/api/studio/samples?id=' + id, { headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000) });
  if (!response.ok) throw Error('The Spliced instrument could not be loaded.');
  const data = await response.arrayBuffer();
  if (auth.currentUser?.uid !== user.uid || data.byteLength > 16*1024*1024) throw Error('Invalid Spliced sample or changed session.');
  return data;
}
export const canUsePrivateMidiSample = () => auth.currentUser?.email === 'info@jamaldrenthe.com' && auth.currentUser.emailVerified;
export async function privateMidiCatalog() {
  const account = auth.currentUser;
  if (!account || !canUsePrivateMidiSample()) return [];
  const token = await studioAudioToken(account.uid);
  const response = await fetch('/api/studio/samples', {
    headers:{Authorization:'Bearer '+token}, cache:'no-store', redirect:'error',
  });
  if (!response.ok || auth.currentUser?.uid !== account.uid) return [];
  const result = await response.json() as {version?:number;entries?:unknown[]};
  if (result.version!==1 || !Array.isArray(result.entries) || result.entries.length>3000) return [];
  return result.entries.flatMap(row=>{
    if (!row || typeof row!=='object') return [];
    const {id,path,bytes} = row as Record<string,unknown>;
    return typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)&&typeof path==='string'&&path.length<=512&&
      typeof bytes==='number'&&Number.isSafeInteger(bytes) ? [{id,path,bytes}] : [];
  });
}

export async function studioMixToken() {
  await auth.authStateReady();
  if (!auth.currentUser) throw Error('Log in om AI Mix te gebruiken.');
  return studioAudioToken(auth.currentUser.uid);
}
