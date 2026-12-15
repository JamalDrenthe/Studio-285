// Runs on the Studio origin only. Firebase credentials stay in this tab.
// No long-lived token or password is sent through Pages or the URL.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  browserSessionPersistence, initializeAuth, createUserWithEmailAndPassword,
  signInWithEmailAndPassword, updateProfile, deleteUser, signOut,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore, doc, getDoc, writeBatch, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore-lite.js';

const landing = 'https://studio285.jamaldrenthe.com';
const pending = 'studio285.pending';
const app = initializeApp({
  apiKey: 'AIzaSyAYYWkMcdKWkXwig1dAqnU1UGqp3pNJK1M',
  projectId: 'jd-studio-285', authDomain: 'jd-studio-285.firebaseapp.com',
  appId: '1:52725920094:web:12a0436da7e1be2bc95fcf',
}, 'studio-transfer');
const auth = initializeAuth(app, {persistence:browserSessionPersistence});
const db = getFirestore(app);

async function authenticate({username, password, profile}) {
  if (!/^[a-z0-9._-]{3,24}$/.test(username) || typeof password !== 'string') throw Error();
  sessionStorage.removeItem(pending);
  await auth.authStateReady();
  await signOut(auth);
  const email = username + '@users.studio285.app';
  if (!profile) {
    const {user} = await signInWithEmailAndPassword(auth, email, password);
    const mapping = await getDoc(doc(db,'usernames',username));
    if (mapping.data()?.uid !== user.uid) throw Object.assign(Error(),{code:'auth/invalid-credential'});
    return user;
  }
  const {user} = await createUserWithEmailAndPassword(auth, email, password);
  const mapping = doc(db,'usernames',username);
  let commitStarted = false;
  try {
    await updateProfile(user, {displayName:username});
    const batch = writeBatch(db);
    batch.set(mapping, {uid:user.uid,createdAt:serverTimestamp()});
    batch.set(doc(db,'studioUsers',user.uid,'profile','account'), {
      ...profile,username,createdAt:serverTimestamp(),updatedAt:serverTimestamp(),
    });
    commitStarted = true;
    await batch.commit();
    return user;
  } catch (error) {
    const absent = !commitStarted || error.code === 'permission-denied' ||
      await getDoc(mapping).then(s=>!s.exists()).catch(()=>false);
    if (absent) await deleteUser(user).catch(()=>{});
    throw error;
  }
}

function connect(event) {
  if (location.origin !== 'https://studio.jamaldrenthe.com' || event.origin !== landing ||
      event.source !== parent || parent !== top || parent === window ||
      event.data !== 'studio285.connect' || event.ports.length !== 1) return;
  window.removeEventListener('message',connect);
  const port = event.ports[0];
  let state = 'ready';
  port.onmessage = async ({data}) => {
    if (state === 'ready') {
      state = 'signing-in';
      try {
        const user = await authenticate(data);
        const idToken = await user.getIdToken();
        state = 'authenticated';
        port.postMessage({idToken});
      } catch (err) {
        state = 'closed';
        await signOut(auth).catch(()=>{});
        port.postMessage({error:err.code || 'studio/failed'});
      }
    } else if (state === 'authenticated') {
      state = 'closed';
      if (typeof data?.code !== 'string' || !/^[a-f0-9]{64}$/.test(data.code)) {
        await signOut(auth);
        port.postMessage({error:'studio/handoff'});
        return;
      }
      sessionStorage.setItem(pending,JSON.stringify({code:data.code,expires:Date.now()+60000}));
      port.postMessage({ready:true});
      port.close();
    }
  };
  port.postMessage({connected:true});
}
window.addEventListener('message',connect);
