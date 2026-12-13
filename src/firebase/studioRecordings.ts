import { getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { deleteObject, getBlob, getStorage, list, ref, uploadBytes } from 'firebase/storage';
import './studioCloud';

export const MAX_RECORDING_BYTES = 16 * 1024 * 1024;
const format = /^(audio\/(webm|mp4|ogg))(?:;.*)?$/i;
const objectName = /^\d{13}-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(webm|m4a|ogg)$/;
const bucket = import.meta.env.VITE_STUDIO_RECORDINGS_BUCKET;
export const cloudRecordingsEnabled = bucket === 'jd-studio-285.firebasestorage.app';

function directory() {
  const app = getApp();
  const uid = getAuth(app).currentUser?.uid;
  if (!uid || !cloudRecordingsEnabled) throw new Error('Private recording storage is not available.');
  return ref(getStorage(app, `gs://${bucket}`), `studioUsers/${uid}/recordings`);
}

function object(id: string) {
  if (!objectName.test(id)) throw new Error('Invalid recording.');
  return ref(directory(), id);
}

export async function uploadRecording(blob: Blob) {
  const match = blob.type.match(format);
  if (!match || !blob.size || blob.size > MAX_RECORDING_BYTES) throw new Error('Unsupported or oversized recording.');
  const mime = match[1].toLowerCase();
  const ext = mime === 'audio/mp4' ? 'm4a' : match[2].toLowerCase();
  const id = `${9999999999999 - Date.now()}-${crypto.randomUUID()}.${ext}`;
  await uploadBytes(object(id), blob, {contentType:mime, cacheControl:'private, no-store', contentDisposition:'attachment'});
  return id;
}

export async function listRecordings(pageToken?: string) {
  const page = await list(directory(), {maxResults:25,pageToken});
  return {ids:page.items.map(item=>item.name).filter(id=>objectName.test(id)), next:page.nextPageToken};
}

export const retrieveRecording = (id: string) => getBlob(object(id), MAX_RECORDING_BYTES);
export const removeRecording = (id: string) => deleteObject(object(id));
