const DATABASE = 'Studio285-rack-samples';
const STORE = 'samples';

export const MAX_RACK_SAMPLE_BYTES = 16 * 1024 * 1024;
export const MAX_RACK_SAMPLE_SECONDS = 30;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(new Error('Local sample storage is unavailable.'));
    request.onsuccess = () => resolve(request.result);
  });
}

export async function writeRackSample(id: string, file: File, replace = false): Promise<void> {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite');
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(new Error('Could not save this sample in this browser.'));
      const store = transaction.objectStore(STORE);
      if (replace) store.put(file, id);
      else store.add(file, id);
    });
  } finally {
    db.close();
  }
}

export async function readRackSample(id: string): Promise<Blob | null> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(id);
      request.onsuccess = () => resolve(request.result instanceof Blob ? request.result : null);
      request.onerror = reject;
    });
  } finally {
    db.close();
  }
}
