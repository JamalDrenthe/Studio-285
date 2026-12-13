import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp, deleteApp} from 'firebase/app';
import {connectStorageEmulator,deleteObject,getBytes,getStorage,list,ref,uploadBytes} from 'firebase/storage';

const host=process.env.FIREBASE_STORAGE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:[0-9]+$/, 'Use a local Storage emulator only');
const projectId='demo-studio285';
const bucket=`${projectId}.appspot.com`;
function client(uid,provider='google.com') {
  const app=initializeApp({projectId,storageBucket:bucket},uid??'guest');
  const storage=getStorage(app);
  const mockUserToken = uid ? {sub:uid,firebase:{sign_in_provider:provider}} : undefined;
  connectStorageEmulator(storage,'127.0.0.1',Number(host.split(':')[1]),{mockUserToken});
  return {app,storage};
}
const bytes=Uint8Array.of(0x1a,0x45,0xdf,0xa3,0x05,0x20,0xff);
const metadata={contentType:'audio/webm',contentDisposition:'attachment',cacheControl:'private, no-store'};
const folder='studioUsers/alice/recordings';
const path=`${folder}/8202861111111-7ea52c2c-9a7e-44de-8405-e2f759d83364.webm`;
const denied={code:'storage/unauthorized'};

test('Only the Google account owner can upload, list, retrieve and delete valid takes',async()=>{
  const [alice,bob,guest,password]=[client('alice'),client('bob'),client(),client('passwordUser','password')];
  const ra=ref(alice.storage,path);
  try {
    await assert.rejects(uploadBytes(ref(bob.storage,path),bytes,metadata),denied);
    await assert.rejects(uploadBytes(ref(guest.storage,path),bytes,metadata),denied);
    await assert.rejects(uploadBytes(ref(password.storage,path.replace('alice','passwordUser')),bytes,metadata),denied);
    await assert.rejects(uploadBytes(ra,bytes,{...metadata,contentType:'text/html'}),denied);
    await assert.rejects(uploadBytes(ra,bytes,{...metadata,customMetadata:{bad:'value'}}),denied);
    await uploadBytes(ra,bytes,metadata);
    assert.deepEqual(new Uint8Array(await getBytes(ra)),bytes);
    assert.equal((await list(ref(alice.storage,folder),{maxResults:25})).items[0]?.fullPath,path);
    for(const client of [bob,guest]) {
      await assert.rejects(list(ref(client.storage,folder),{maxResults:25}),denied);
      await assert.rejects(getBytes(ref(client.storage,path)),denied);
      await assert.rejects(deleteObject(ref(client.storage,path)),denied);
    }
    await assert.rejects(uploadBytes(ra,bytes,metadata),denied);
    await deleteObject(ra);
    assert.equal((await list(ref(alice.storage,folder),{maxResults:25})).items.length,0);
  } finally { await Promise.all([alice,bob,guest,password].map(x=>deleteApp(x.app))); }
});
