import { compareSpliceSamples, type SpliceSample, type SpliceSampleEntry } from './spliceSamples';

const DB = 'studio285-private-splice';
const CATALOG = 'catalog';
const AUDIO = 'audio';
const CHUNK_FILES = 32;
const CHUNK_BYTES = 16 * 1024 * 1024;

function openLibrary(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(CATALOG, { keyPath: 'path' });
      request.result.createObjectStore(AUDIO);
    };
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Close other Studio tabs and try again.'));
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function commitResult(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('The library operation was interrupted.'));
  });
}

export async function listLocalSpliceSamples(): Promise<SpliceSampleEntry[]> {
  const db = await openLibrary();
  try {
    const entries = await requestResult(db.transaction(CATALOG).objectStore(CATALOG).getAll()) as SpliceSampleEntry[];
    return entries.sort(compareSpliceSamples);
  } finally { db.close(); }
}

export async function getLocalSpliceAudio(path: string): Promise<Blob | undefined> {
  const db = await openLibrary();
  try {
    return await requestResult(db.transaction(AUDIO).objectStore(AUDIO).get(path)) as Blob | undefined;
  } finally { db.close(); }
}

export type SpliceImportResult = { added: number; skipped: number; remaining: number; error: unknown };

export async function importLocalSpliceSamples(
  entries: readonly SpliceSample[],
  onProgress?: (processed: number) => void,
): Promise<SpliceImportResult> {
  const result: SpliceImportResult = { added: 0, skipped: 0, remaining: entries.length, error: null };
  let db: IDBDatabase | undefined;
  try {
    db = await openLibrary();
    for (let start = 0; start < entries.length;) {
      let end = start, bytes = 0;
      do { bytes += entries[end++].bytes; }
      while (end < entries.length && end - start < CHUNK_FILES && bytes + entries[end].bytes <= CHUNK_BYTES);
      const tx = db.transaction([CATALOG, AUDIO], 'readwrite');
      const committed = commitResult(tx);
      const catalog = tx.objectStore(CATALOG);
      const audio = tx.objectStore(AUDIO);
      let added = 0, skipped = 0;
      // Schedule writes from IDB callbacks while the transaction is active (including Safari).
      for (let i = start; i < end; i++) {
        const { file, ...metadata } = entries[i];
        const existing = catalog.getKey(metadata.path);
        existing.onsuccess = () => {
          if (existing.result !== undefined) { skipped++; return; }
          // Store Blob data separately, never decoding audio during imports or while listing.
          audio.add(file.slice(0, file.size, file.type), metadata.path);
          catalog.add(metadata);
          added++;
        };
      }
      await committed;
      result.added += added;
      result.skipped += skipped;
      result.remaining = entries.length - end;
      start = end;
      onProgress?.(start);
    }
  } catch (error) {
    // Committed chunks stay available; the failed transaction is rolled back as one unit.
    result.error = error;
  } finally { db?.close(); }
  return result;
}

export async function clearLocalSpliceSamples(): Promise<void> {
  const db = await openLibrary();
  try {
    const tx = db.transaction([CATALOG, AUDIO], 'readwrite');
    const committed = commitResult(tx);
    tx.objectStore(CATALOG).clear();
    tx.objectStore(AUDIO).clear();
    await committed;
  } finally { db.close(); }
}
