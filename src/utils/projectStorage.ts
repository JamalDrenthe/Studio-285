import {validKey} from '../vocal/pitch/model';
import {validRack,validSuite} from '../suite/spec'
import { validJDInstrument } from '../instruments/types';
import { clampBpm, validateTempoAutomation, validateTempoSegments, validateTimeSignature } from '../tempo/tempoMap';
import { DAW_BRAND } from '../config/brand';
import {
  INITIAL_MIXER_CHANNELS,
  INITIAL_PLAYLIST_TRACKS,
  INITIAL_STEP_ROWS,
} from '../data/demoProject';
import { STARTER_BARS, STARTER_BPM, STARTER_CLIP, starterMixer, starterTracks } from '../data/starterBeat';
import type { DawProjectSnapshot, SavedProjectRecord } from '../types/daw';

export const PROJECT_STORAGE_KEY = 'flstudio50.saved_projects.v1';
export const MAX_PROJECT_NAME_LENGTH = 48;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface ProjectLibraryState {
  activeProjectId: string | null;
  projects: SavedProjectRecord[];
}

export interface SaveProjectResult {
  ok: boolean;
  library: ProjectLibraryState;
  project?: SavedProjectRecord;
  error?: string;
}

function getBrowserStorage(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function cloneSnapshot<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function sanitizeProjectName(raw: string): { valid: boolean; name: string; error?: string } {
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return { valid: false, name: '', error: 'Enter a project name before saving.' };
  }
  if (cleaned.length > MAX_PROJECT_NAME_LENGTH) {
    return {
      valid: false,
      name: cleaned.slice(0, MAX_PROJECT_NAME_LENGTH),
      error: `Project name must be ${MAX_PROJECT_NAME_LENGTH} characters or fewer.`,
    };
  }
  return { valid: true, name: cleaned };
}

export function formatProjectFilename(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return DAW_BRAND.projectFile;
  return trimmed.toLowerCase().endsWith('.flp') ? trimmed : `${trimmed}.flp`;
}

export function createDemoArrangementSnapshot(): DawProjectSnapshot {
  return cloneSnapshot<DawProjectSnapshot>({
    version: 1,
    bpm: STARTER_BPM,
    swing: 52,
    loopEnabled: true,
    loopStartBar: 1,
    loopEndBar: STARTER_BARS + 1,
    transportMode: 'song',
    quantumQuantizeActive: true,
    timeWarpRatio: 1.0,
    masterVolumeDb: 0.0,
    masterMuted: false,
    masterSolo: false,
    masterLoudnessTarget: 6.2,
    mixerChannels: starterMixer(INITIAL_MIXER_CHANNELS),
    playlistTracks: starterTracks(INITIAL_PLAYLIST_TRACKS),
    playlistClips: [STARTER_CLIP],
    legacyRackInSong: false,
    stepRows: INITIAL_STEP_ROWS,
    selectedStepRowId: 'row_kick',
    pianoRollNotes: [],
    pianoRollScaleLock: true,
    pianoRollSnap: '1/4 step',
    harmonizer3rd: 0.42,
    harmonizer5th: 0.35,
    harmonizer7th: 0.18,
    strumAmount: 0.25,
    humanizeAmount: 0.18,
    morphContour: [0.3, 0.45, 0.62, 0.78, 0.72, 0.55, 0.38],
  });
}

export function createBlankArrangementSnapshot(): DawProjectSnapshot {
  const demo = createDemoArrangementSnapshot();
  return {
    ...demo,
    bpm: 128,
    mixerChannels: cloneSnapshot(INITIAL_MIXER_CHANNELS),
    playlistTracks: cloneSnapshot(INITIAL_PLAYLIST_TRACKS),
    swing: 50,
    loopStartBar: 1,
    loopEndBar: 17,
    playlistClips: [],
    stepPatterns: [],
    legacyRackInSong: false,
    stepRows: demo.stepRows.map((row) => ({
      ...row,
      steps: row.steps.map(() => false),
      velocities: row.velocities.map(() => 0.8),
      muted: false,
    })),
    pianoRollNotes: [],
  };
}

function isValidSnapshot(candidate: unknown): candidate is DawProjectSnapshot {
  if (!candidate || typeof candidate !== 'object') return false;
  const s = candidate as Partial<DawProjectSnapshot>;
  return (
    s.version === 1 &&
    (s.pitchKey===undefined||validKey(s.pitchKey)) &&
    Number.isFinite(s.bpm) && clampBpm(s.bpm)===s.bpm &&
    (s.tempoAutomation===undefined||!!validateTempoAutomation(s.tempoAutomation)) &&
    (s.tempoMap===undefined||!!validateTempoSegments(s.tempoMap)) &&
    (s.timeSignature===undefined||!!validateTimeSignature(s.timeSignature)) &&
    Array.isArray(s.mixerChannels) && s.mixerChannels.every(ch=>ch&&(ch.jdRack===undefined||validRack(ch.jdRack))&&
      (ch.jdSourceId===undefined||(typeof ch.jdSourceId==='string'&&ch.jdSourceId.length>0&&ch.jdSourceId.length<=128))&&
      (ch.jdClassicSlots===undefined||(Number.isInteger(ch.jdClassicSlots)&&ch.jdClassicSlots>=0&&ch.jdClassicSlots+(ch.jdRack?.length??0)<=16))&&
      (ch.jdPreAux===undefined||Array.isArray(ch.jdPreAux)&&ch.jdPreAux.every(k=>typeof k==="string"))&&(ch.jdSuite===undefined||validSuite(ch.jdSuite))&&(ch.jdAux===undefined||ch.jdAux&&Object.values(ch.jdAux).every(x=>Number.isFinite(x)&&x>=0&&x<=100))) &&
    Array.isArray(s.playlistTracks) &&
    Array.isArray(s.playlistClips) &&
    s.playlistClips.every((c) => c && (!c.midi?.jdInstrument || validJDInstrument(c.midi.jdInstrument))) &&
    Array.isArray(s.stepRows) &&
    Array.isArray(s.pianoRollNotes)
  );
}

function isValidRecord(candidate: unknown): candidate is SavedProjectRecord {
  if (!candidate || typeof candidate !== 'object') return false;
  const rec = candidate as Partial<SavedProjectRecord>;
  return (
    typeof rec.id === 'string' &&
    rec.id.length > 0 &&
    typeof rec.name === 'string' &&
    rec.name.trim().length > 0 &&
    typeof rec.createdAt === 'string' &&
    typeof rec.updatedAt === 'string' &&
    isValidSnapshot(rec.snapshot)
  );
}

export function loadProjectLibrary(storage?: StorageLike): ProjectLibraryState {
  const store = getBrowserStorage(storage);
  if (!store) {
    return { activeProjectId: null, projects: [] };
  }

  try {
    const raw = store.getItem(PROJECT_STORAGE_KEY);
    if (!raw) return { activeProjectId: null, projects: [] };

    const parsed = JSON.parse(raw) as Partial<ProjectLibraryState>;
    const projects = Array.isArray(parsed.projects) ? parsed.projects.filter(isValidRecord) : [];
    const activeProjectId =
      typeof parsed.activeProjectId === 'string' && projects.some((p) => p.id === parsed.activeProjectId)
        ? parsed.activeProjectId
        : null;

    return { activeProjectId, projects };
  } catch {
    return { activeProjectId: null, projects: [] };
  }
}

export function persistProjectLibrary(
  library: ProjectLibraryState,
  storage?: StorageLike
): { ok: boolean; error?: string } {
  const store = getBrowserStorage(storage);
  if (!store) {
    return { ok: false, error: 'Browser localStorage is unavailable in this environment.' };
  }

  try {
    store.setItem(PROJECT_STORAGE_KEY, JSON.stringify(library));
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'QuotaExceededError'
        ? 'Browser storage quota exceeded. Delete an older saved arrangement to free space.'
        : 'Unable to write arrangement to browser localStorage.';
    return { ok: false, error: message };
  }
}

export function saveProjectToLibrary(
  library: ProjectLibraryState,
  options: {
    id?: string | null;
    name: string;
    snapshot: DawProjectSnapshot;
    saveAsNew?: boolean;
    nowIso?: string;
    archiveIntoProjectIds?: string[];
  },
  storage?: StorageLike
): SaveProjectResult {
  const check = sanitizeProjectName(options.name);
  if (!check.valid) {
    return { ok: false, library, error: check.error };
  }

  const now = options.nowIso ?? new Date().toISOString();
  const cloned = cloneSnapshot(options.snapshot);

  const existingById = !options.saveAsNew && options.id
    ? library.projects.find((p) => p.id === options.id)
    : undefined;

  const existingByName = !existingById && !options.saveAsNew
    ? library.projects.find((p) => p.name.toLowerCase() === check.name.toLowerCase())
    : undefined;

  const target = existingById ?? existingByName;

  let record: SavedProjectRecord;
  let nextProjects: SavedProjectRecord[];

  if (target) {
    record = {
      ...target,
      name: check.name,
      updatedAt: now,
      bpm: cloned.bpm,
      clipCount: cloned.playlistClips.length,
      noteCount: cloned.pianoRollNotes.length,
      snapshot: cloned,
    };
    nextProjects = [record, ...library.projects.filter((p) => p.id !== target.id)];
  } else {
    let uniqueName = check.name;
    if (options.saveAsNew && library.projects.some((p) => p.name.toLowerCase() === uniqueName.toLowerCase())) {
      let suffix = 2;
      while (library.projects.some((p) => p.name.toLowerCase() === `${check.name} (${suffix})`.toLowerCase())) {
        suffix++;
      }
      uniqueName = `${check.name} (${suffix})`.slice(0, MAX_PROJECT_NAME_LENGTH);
    }

    record = {
      id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: uniqueName,
      createdAt: now,
      updatedAt: now,
      bpm: cloned.bpm,
      clipCount: cloned.playlistClips.length,
      noteCount: cloned.pianoRollNotes.length,
      snapshot: cloned,
    };
    nextProjects = [record, ...library.projects];
  }

  const archiveIds = new Set(options.archiveIntoProjectIds ?? []);
  archiveIds.delete(record.id);
  if (archiveIds.size) {
    const sources = library.projects.filter(p => archiveIds.has(p.id));
    record = {...record,sourceArchives:[...(record.sourceArchives ?? []),
      ...sources.map(p => ({id:p.id,name:p.name,snapshot:cloneSnapshot(p.snapshot)}))]};
    nextProjects = nextProjects.filter(p => !archiveIds.has(p.id)).map(p => p.id === record.id ? record : p);
  }

  const nextLibrary: ProjectLibraryState = {
    activeProjectId: record.id,
    projects: nextProjects,
  };

  const persisted = persistProjectLibrary(nextLibrary, storage);
  if (!persisted.ok) {
    return { ok: false, library, error: persisted.error };
  }

  return { ok: true, library: nextLibrary, project: record };
}

export function renameProjectInLibrary(
  library: ProjectLibraryState,
  id: string,
  newName: string,
  storage?: StorageLike,
  nowIso?: string
): SaveProjectResult {
  const check = sanitizeProjectName(newName);
  if (!check.valid) {
    return { ok: false, library, error: check.error };
  }

  const target = library.projects.find((p) => p.id === id);
  if (!target) {
    return { ok: false, library, error: 'Saved arrangement not found.' };
  }

  const duplicate = library.projects.find(
    (p) => p.id !== id && p.name.toLowerCase() === check.name.toLowerCase()
  );
  if (duplicate) {
    return { ok: false, library, error: `An arrangement named "${check.name}" already exists.` };
  }

  const updated: SavedProjectRecord = {
    ...target,
    name: check.name,
    updatedAt: nowIso ?? new Date().toISOString(),
  };

  const nextLibrary: ProjectLibraryState = {
    ...library,
    projects: library.projects.map((p) => (p.id === id ? updated : p)),
  };

  const persisted = persistProjectLibrary(nextLibrary, storage);
  if (!persisted.ok) {
    return { ok: false, library, error: persisted.error };
  }

  return { ok: true, library: nextLibrary, project: updated };
}

export function duplicateProjectInLibrary(
  library: ProjectLibraryState,
  id: string,
  storage?: StorageLike,
  nowIso?: string
): SaveProjectResult {
  const source = library.projects.find((p) => p.id === id);
  if (!source) {
    return { ok: false, library, error: 'Source arrangement not found.' };
  }

  const baseCopyName = `${source.name} Copy`.slice(0, MAX_PROJECT_NAME_LENGTH);
  return saveProjectToLibrary(
    library,
    {
      name: baseCopyName,
      snapshot: {...source.snapshot, vocalSessionId:undefined,
        playlistTracks:source.snapshot.playlistTracks.map(t=>({...t,vocalTrackId:undefined}))},
      saveAsNew: true,
      nowIso,
    },
    storage
  );
}

export function deleteProjectFromLibrary(
  library: ProjectLibraryState,
  id: string,
  storage?: StorageLike
): { ok: boolean; library: ProjectLibraryState; error?: string } {
  const nextProjects = library.projects.filter((p) => p.id !== id);
  const nextLibrary: ProjectLibraryState = {
    activeProjectId: library.activeProjectId === id ? null : library.activeProjectId,
    projects: nextProjects,
  };

  const persisted = persistProjectLibrary(nextLibrary, storage);
  if (!persisted.ok) {
    return { ok: false, library, error: persisted.error };
  }

  return { ok: true, library: nextLibrary };
}

export function setActiveProjectInLibrary(
  library: ProjectLibraryState,
  activeProjectId: string | null,
  storage?: StorageLike
): ProjectLibraryState {
  const validId =
    activeProjectId && library.projects.some((p) => p.id === activeProjectId) ? activeProjectId : null;
  const nextLibrary: ProjectLibraryState = {
    ...library,
    activeProjectId: validId,
  };
  persistProjectLibrary(nextLibrary, storage);
  return nextLibrary;
}

export function exportProjectJson(project:SavedProjectRecord){return JSON.stringify(project,null,2);}
