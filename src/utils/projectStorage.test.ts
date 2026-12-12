import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createBlankArrangementSnapshot,
  createDemoArrangementSnapshot,
  deleteProjectFromLibrary,
  duplicateProjectInLibrary,
  formatProjectFilename,
  loadProjectLibrary,
  PROJECT_STORAGE_KEY,
  renameProjectInLibrary,
  sanitizeProjectName,
  saveProjectToLibrary,
  setActiveProjectInLibrary,
  type StorageLike,
} from './projectStorage';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('sanitizeProjectName rejects empty names and trims valid names', () => {
  assert.equal(sanitizeProjectName('   ').valid, false);
  assert.equal(sanitizeProjectName('').valid, false);
  const res = sanitizeProjectName('  Cyber   Drop  142 ');
  assert.equal(res.valid, true);
  assert.equal(res.name, 'Cyber Drop 142');
  assert.equal(sanitizeProjectName('a'.repeat(60)).valid, false);
});

test('formatProjectFilename appends .flp only when missing', () => {
  assert.equal(formatProjectFilename('Midnight Acid'), 'Midnight Acid.flp');
  assert.equal(formatProjectFilename('Neural_Synthesis_X50.flp'), 'Neural_Synthesis_X50.flp');
});

test('save, reload, update, and saveAsNew persist multiple custom arrangements', () => {
  const storage = createMemoryStorage();
  const initialLib = loadProjectLibrary(storage);
  assert.equal(initialLib.projects.length, 0);
  assert.equal(initialLib.activeProjectId, null);

  const snap1 = createDemoArrangementSnapshot();
  snap1.bpm = 144;
  const saved1 = saveProjectToLibrary(
    initialLib,
    { name: 'Acid Drop 144', snapshot: snap1, nowIso: '2026-12-11T10:00:00.000Z' },
    storage
  );
  assert.equal(saved1.ok, true);
  assert.equal(saved1.library.projects.length, 1);
  assert.equal(saved1.project?.bpm, 144);

  const snap2 = createBlankArrangementSnapshot();
  snap2.bpm = 122;
  const saved2 = saveProjectToLibrary(
    saved1.library,
    { name: 'Minimal Dub 122', snapshot: snap2, saveAsNew: true, nowIso: '2026-12-11T10:05:00.000Z' },
    storage
  );
  assert.equal(saved2.ok, true);
  assert.equal(saved2.library.projects.length, 2);
  assert.equal(saved2.library.activeProjectId, saved2.project?.id);

  // Simulate full browser reload
  const reloaded = loadProjectLibrary(storage);
  assert.equal(reloaded.projects.length, 2);
  assert.equal(reloaded.activeProjectId, saved2.project?.id);
  assert.equal(reloaded.projects[0].name, 'Minimal Dub 122');
  assert.equal(reloaded.projects[0].snapshot.playlistClips.length, 0);
  assert.equal(reloaded.projects[1].name, 'Acid Drop 144');
  assert.equal(reloaded.projects[1].snapshot.bpm, 144);
});

test('renameProjectInLibrary validates uniqueness and persists renamed title', () => {
  const storage = createMemoryStorage();
  const snap = createDemoArrangementSnapshot();
  const r1 = saveProjectToLibrary(loadProjectLibrary(storage), { name: 'Alpha', snapshot: snap }, storage);
  const r2 = saveProjectToLibrary(r1.library, { name: 'Beta', snapshot: snap, saveAsNew: true }, storage);

  const conflict = renameProjectInLibrary(r2.library, r2.project!.id, 'alpha', storage);
  assert.equal(conflict.ok, false);

  const renamed = renameProjectInLibrary(r2.library, r2.project!.id, 'Gamma Session', storage);
  assert.equal(renamed.ok, true);
  assert.equal(loadProjectLibrary(storage).projects.find((p) => p.id === r2.project!.id)?.name, 'Gamma Session');
});

test('duplicateProjectInLibrary and deleteProjectFromLibrary update activeProjectId cleanly', () => {
  const storage = createMemoryStorage();
  const snap = createDemoArrangementSnapshot();
  const r1 = saveProjectToLibrary(loadProjectLibrary(storage), { name: 'Main Set', snapshot: snap }, storage);
  const dup = duplicateProjectInLibrary(r1.library, r1.project!.id, storage);
  assert.equal(dup.ok, true);
  assert.equal(dup.library.projects.length, 2);
  assert.equal(dup.project?.name, 'Main Set Copy');

  const del = deleteProjectFromLibrary(dup.library, dup.project!.id, storage);
  assert.equal(del.ok, true);
  assert.equal(del.library.projects.length, 1);
  assert.equal(del.library.activeProjectId, null);

  const reactivated = setActiveProjectInLibrary(del.library, r1.project!.id, storage);
  assert.equal(reactivated.activeProjectId, r1.project!.id);
});

test('loadProjectLibrary recovers gracefully from corrupt localStorage JSON', () => {
  const storage = createMemoryStorage({ [PROJECT_STORAGE_KEY]: '{broken-json' });
  const lib = loadProjectLibrary(storage);
  assert.deepEqual(lib, { activeProjectId: null, projects: [] });
});

test('saveProjectToLibrary reports QuotaExceededError cleanly without throwing', () => {
  const fullStorage: StorageLike = {
    getItem: () => null,
    setItem: () => {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    },
  };
  const res = saveProjectToLibrary(
    { activeProjectId: null, projects: [] },
    { name: 'Overflow Test', snapshot: createDemoArrangementSnapshot() },
    fullStorage
  );
  assert.equal(res.ok, false);
  assert.match(res.error ?? '', /quota/i);
});
