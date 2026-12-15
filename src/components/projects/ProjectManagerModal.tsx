import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  FilePlus2,
  FolderOpen,
  HardDrive,
  Pencil,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { dawAudioEngine } from '../../audio/DawAudioEngine';
import { useDawStore } from '../../store/useDawStore';
import { exportProjectJson, formatProjectFilename, MAX_PROJECT_NAME_LENGTH } from '../../utils/projectStorage';

function formatSavedTime(iso: string): string {
  try {
    const dt = new Date(iso);
    return dt.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const ProjectManagerModal: React.FC = () => {
  const activeModal = useDawStore((s) => s.activeModal);
  const saveAsRequested = useDawStore(s=>s.projectSaveAsRequested);
  const setActiveModal = useDawStore((s) => s.setActiveModal);

  const activeProjectId = useDawStore((s) => s.activeProjectId);
  const activeProjectName = useDawStore((s) => s.activeProjectName);
  const savedProjects = useDawStore((s) => s.savedProjects);
  const lastSavedAt = useDawStore((s) => s.lastSavedAt);
  const projectStorageError = useDawStore((s) => s.projectStorageError);
  const bpm = useDawStore((s) => s.bpm);
  const clipCount = useDawStore((s) => s.playlistClips.length);
  const noteCount = useDawStore((s) => s.pianoRollNotes.length);

  const saveCurrentProject = useDawStore((s) => s.saveCurrentProject);
  const loadSavedProject = useDawStore((s) => s.loadSavedProject);
  const renameSavedProject = useDawStore((s) => s.renameSavedProject);
  const duplicateSavedProject = useDawStore((s) => s.duplicateSavedProject);
  const deleteSavedProject = useDawStore((s) => s.deleteSavedProject);
  const createNewBlankProject = useDawStore((s) => s.createNewBlankProject);
  const resetToDemoProject = useDawStore((s) => s.resetToDemoProject);
  const clearProjectStorageError = useDawStore((s) => s.clearProjectStorageError);

  const [loadingStarter, setLoadingStarter] = useState(false);
  const [nameInput, setNameInput] = useState(activeProjectName);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (activeModal === 'projects') {
      setNameInput(activeProjectName);
      setFeedback(null);
      setRenamingId(null);
      setConfirmDeleteId(null);
      clearProjectStorageError();
    }
    else if(saveAsRequested)useDawStore.setState({projectSaveAsRequested:false});
  }, [activeModal, activeProjectName, clearProjectStorageError, saveAsRequested]);

  if (activeModal !== 'projects') return null;

  const handleSave = async (saveAsNew: boolean) => {
    const res = saveCurrentProject(nameInput, saveAsNew);
    if (!res.ok || !res.project) {
      setFeedback({ kind: 'error', text: res.error ?? 'Could not save arrangement.' });
      return;
    }
    if (res.project.snapshot.vocalSessionId) {
      try {
        const { syncActiveProductionToVocal } = await import('../../vocal/linkedProduction');
        await syncActiveProductionToVocal();
      } catch (e) {
        setFeedback({kind:'error',text:'Saved in Production. Vocal sync failed: '+ (e instanceof Error ? e.message : 'unknown error')});
        return;
      }
    }
    setNameInput(res.project.name);
    setFeedback({
      kind: 'success',
      text: saveAsNew
        ? `Saved new arrangement "${res.project.name}" to browser storage.`
        : `Saved "${res.project.name}" to browser storage.`,
    });
  };

  const handleCreateBlank = () => {
    const trimmed = nameInput.trim();
    const targetName =
      trimmed && trimmed.toLowerCase() !== activeProjectName.toLowerCase()
        ? trimmed
        : `Custom Arrangement ${savedProjects.length + 1}`;
    dawAudioEngine.stop();
    const res = createNewBlankProject(targetName);
    if (!res.ok) {
      setFeedback({ kind: 'error', text: res.error ?? 'Could not create blank arrangement.' });
      return;
    }
    dawAudioEngine.syncMixerState();
    setNameInput(targetName);
    setFeedback({ kind: 'success', text: `Created blank arrangement "${targetName}".` });
  };

  const handleLoad = (id: string, name: string) => {
    dawAudioEngine.stop();
    const ok = loadSavedProject(id);
    if (ok) {
      dawAudioEngine.syncMixerState();
      setNameInput(name);
      setConfirmDeleteId(null);
      setRenamingId(null);
      setFeedback({ kind: 'success', text: `Loaded "${name}".` });
    }
  };

  const handleResetDemo = () => {
    dawAudioEngine.stop();
    resetToDemoProject();
    dawAudioEngine.syncMixerState();
    setFeedback({ kind: 'success', text: 'Restored the Low Light 92 starter arrangement.' });
  };

  const handleCommitRename = (id: string) => {
    const res = renameSavedProject(id, renameDraft);
    if (!res.ok) {
      setFeedback({ kind: 'error', text: res.error ?? 'Could not rename arrangement.' });
      return;
    }
    setRenamingId(null);
    setRenameDraft('');
    setFeedback({ kind: 'success', text: 'Arrangement renamed.' });
  };

  const handleDuplicate = (id: string, name: string) => {
    const res = duplicateSavedProject(id);
    if (!res.ok) {
      setFeedback({ kind: 'error', text: res.error ?? 'Could not duplicate arrangement.' });
      return;
    }
    setFeedback({ kind: 'success', text: `Duplicated "${name}".` });
  };

  const handleConfirmDelete = (id: string, name: string) => {
    const res = deleteSavedProject(id);
    setConfirmDeleteId(null);
    if (!res.ok) {
      setFeedback({ kind: 'error', text: res.error ?? 'Could not delete arrangement.' });
      return;
    }
    setFeedback({ kind: 'success', text: `Deleted "${name}" from browser storage.` });
  };

  const displayedError = feedback?.kind === 'error' ? feedback.text : projectStorageError;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-manager-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={() => setActiveModal(null)}
    >
      <div
        className="w-full max-w-[780px] max-h-[86vh] flex flex-col rounded-xl bg-[#0d121d] border border-cyan-400/30 shadow-[0_0_48px_rgba(0,0,0,0.85)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#121928] border-b border-white/10 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0">
              <HardDrive className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id="project-manager-title" className="text-sm font-bold text-slate-100 tracking-wide">
                Project Arrangements • Local Browser Storage
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Active: <span className="text-cyan-300 font-mono-tabular">{formatProjectFilename(activeProjectName)}</span>
                {' • '}
                <span className="font-mono-tabular">{bpm.toFixed(1)} BPM</span>
                {' • '}
                <span className="font-mono-tabular">{clipCount} Clips</span>
                {' • '}
                <span className="font-mono-tabular">{noteCount} Notes</span>
                {lastSavedAt ? ` • Saved ${formatSavedTime(lastSavedAt)}` : ' • Unsaved Session'}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close Project Manager"
            onClick={() => setActiveModal(null)}
            className="w-8 h-8 rounded-md bg-[#182135] border border-white/10 text-slate-300 hover:text-white hover:border-cyan-400/50 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Save / Name Form */}
        <div className="px-5 py-4 bg-[#101624] border-b border-white/10 space-y-3 shrink-0">
          {activeProjectId&&<button type="button" className="mr-3 rounded bg-slate-800 px-2 py-1 text-xs text-teal-100"
            onClick={()=>{
              const record=savedProjects.find(p=>p.id===activeProjectId);
              if(!record)return;
              const url=URL.createObjectURL(new Blob([exportProjectJson(record)],{type:'application/json'}));
              const link=document.createElement('a');link.href=url;link.download=record.name+'.json';
              document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
            }}>Export saved project JSON</button>}
          <label className="inline-flex items-center gap-2 text-xs text-cyan-200">
            <FolderOpen size={14}/> Open ZIP (WAV + MIDI)
            <input type="file" accept=".zip,application/zip" disabled={loadingStarter}
              onChange={e=>{
                const file=e.target.files?.[0];
                e.target.value='';
                if(!file) return;
                setLoadingStarter(true);
                dawAudioEngine.stop();
                void Promise.all([import('../../vocal/zipSession'),import('../../vocal/storage'),import('../../vocal/linkedProduction')])
                  .then(async ([{openZipSession},{save},{openLinkedProduction}])=>{
                    const {next,library}=await openZipSession(file,bpm,text=>setFeedback({kind:'success',text}));
                    await save(next);
                    openLinkedProduction(next,library);
                    setActiveModal(null);
                  }).catch(e=>setFeedback({kind:'error',text:e instanceof Error?e.message:'ZIP could not be opened.'}))
                  .finally(()=>setLoadingStarter(false));
              }}/>
          </label>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSave(saveAsRequested);
            }}
            className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5"
          >
            <div className="flex-1 min-w-0">
              <label
                htmlFor="project-name-input"
                className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1"
              >
                Arrangement Name
              </label>
              <input
                id="project-name-input"
                type="text"
                value={nameInput}
                maxLength={MAX_PROJECT_NAME_LENGTH + 4}
                onChange={(e) => {
                  setNameInput(e.target.value);
                  if (feedback?.kind === 'error') setFeedback(null);
                }}
                placeholder="e.g. Cyberpunk Drop 142"
                className="w-full h-9 px-3 rounded-md bg-[#090d14] border border-white/15 focus:border-cyan-400 focus:outline-none text-xs text-slate-100 placeholder:text-slate-500 font-medium"
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="submit"
                className="h-9 px-3.5 rounded-md bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/60 text-cyan-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Save className="w-3.5 h-3.5" />
                {saveAsRequested ? 'Save a copy' : activeProjectId ? 'Save' : 'Save Project'}
              </button>
              <button
                type="button"
                onClick={() => handleSave(true)}
                className="h-9 px-3 rounded-md bg-[#161f32] hover:bg-[#1e2a42] border border-white/15 text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Copy className="w-3.5 h-3.5 text-amber-300" />
                Save As New
              </button>
            </div>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCreateBlank}
                className="h-7 px-2.5 rounded bg-[#141c2d] hover:bg-[#1b253b] border border-white/10 text-[11px] font-medium text-slate-300 flex items-center gap-1.5 cursor-pointer"
              >
                <FilePlus2 className="w-3 h-3 text-emerald-400" />
                New Blank Arrangement
              </button>
              <button
                type="button"
                onClick={handleResetDemo}
                className="h-7 px-2.5 rounded bg-[#141c2d] hover:bg-[#1b253b] border border-white/10 text-[11px] font-medium text-slate-300 flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3 text-orange-300" />
                Load Factory Demo
              </button>
            </div>
            <button type="button" disabled={loadingStarter}
              className="min-h-8 rounded border border-emerald-400/40 bg-emerald-400/10 px-2.5 text-[11px] font-semibold text-emerald-100"
              onClick={async () => {
                setLoadingStarter(true);
                setFeedback(null);
                try {
                  const { openEditableLowLight } = await import('../../vocal/editableLowLight');
                  await openEditableLowLight();
                  setActiveModal(null);
                } catch (error) {
                  setFeedback({kind:'error',text:error instanceof Error ? error.message : 'Could not open private starter.'});
                } finally { setLoadingStarter(false); }
              }}>{loadingStarter ? 'Privésporen laden…' : 'Open Low Light 92'}</button>
            <span className="text-[10px] font-mono-tabular text-slate-400">
              {savedProjects.length} saved in this browser
            </span>
          </div>

          {displayedError && (
            <div
              role="alert"
              className="px-3 py-2 rounded-md bg-red-500/15 border border-red-400/50 text-xs text-red-200"
            >
              {displayedError}
            </div>
          )}

          {feedback?.kind === 'success' && (
            <div
              role="status"
              className="px-3 py-2 rounded-md bg-emerald-500/15 border border-emerald-400/45 text-xs text-emerald-200"
            >
              {feedback.text}
            </div>
          )}
        </div>

        {/* Saved Library List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-2.5 bg-[#0b0f17]">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Saved Arrangements Library
            </h3>
            <span className="text-[10px] text-slate-500">
              Saves BPM, Playlist, 20 Mixer Inserts, Channel Rack &amp; Piano Roll
            </span>
          </div>

          {savedProjects.length === 0 ? (
            <div className="rounded-lg border border-dashed border-white/12 bg-[#101624]/60 px-6 py-10 text-center space-y-1.5">
              <FolderOpen className="w-6 h-6 text-slate-500 mx-auto" />
              <p className="text-xs font-semibold text-slate-300">No saved arrangements in this browser yet</p>
              <p className="text-[11px] text-slate-500">
                Enter a name above and click Save Project to store your current arrangement locally.
              </p>
            </div>
          ) : (
            <ul className="space-y-2" aria-label="Saved arrangements">
              {savedProjects.map((proj) => {
                const isActive = proj.id === activeProjectId;
                const isRenaming = renamingId === proj.id;
                const isDeleting = confirmDeleteId === proj.id;

                return (
                  <li
                    key={proj.id}
                    className={`rounded-lg border px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                      isActive
                        ? 'bg-cyan-500/10 border-cyan-400/50'
                        : 'bg-[#121928] border-white/10 hover:border-white/20'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      {isRenaming ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleCommitRename(proj.id);
                          }}
                          className="flex items-center gap-1.5"
                        >
                          <label htmlFor={`rename-${proj.id}`} className="sr-only">
                            Rename {proj.name}
                          </label>
                          <input
                            id={`rename-${proj.id}`}
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            maxLength={MAX_PROJECT_NAME_LENGTH + 4}
                            autoFocus
                            className="h-7 px-2 rounded bg-[#090d14] border border-cyan-400/60 text-xs text-slate-100 focus:outline-none w-56"
                          />
                          <button
                            type="submit"
                            aria-label={`Confirm rename for ${proj.name}`}
                            className="h-7 px-2 rounded bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                            Save
                          </button>
                          <button
                            type="button"
                            aria-label={`Cancel rename for ${proj.name}`}
                            onClick={() => setRenamingId(null)}
                            className="h-7 px-2 rounded bg-[#182135] border border-white/10 text-slate-300 text-[11px] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-bold text-slate-100 truncate">
                            {proj.name}
                          </span>
                          <span className="text-[10px] font-mono-tabular text-slate-500">.flp</span>
                          {isActive && (
                            <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-200">
                              Loaded
                            </span>
                          )}
                        </div>
                      )}

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] font-mono-tabular text-slate-400">
                        <span className="text-amber-300/90">{proj.bpm.toFixed(1)} BPM</span>
                        <span>{proj.clipCount} clips</span>
                        <span>{proj.noteCount} notes</span>
                        <span>Updated {formatSavedTime(proj.updatedAt)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        aria-label={`Load ${proj.name}`}
                        onClick={() => handleLoad(proj.id, proj.name)}
                        className={`h-7 px-2.5 rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer border ${
                          isActive
                            ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-100'
                            : 'bg-[#18233a] hover:bg-cyan-500/20 border-cyan-400/35 text-cyan-200'
                        }`}
                      >
                        <FolderOpen className="w-3 h-3" />
                        Load
                      </button>

                      <button
                        type="button"
                        aria-label={`Rename ${proj.name}`}
                        onClick={() => {
                          setRenamingId(proj.id);
                          setRenameDraft(proj.name);
                          setConfirmDeleteId(null);
                        }}
                        className="h-7 w-7 rounded bg-[#161f32] hover:bg-[#1f2b45] border border-white/10 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
                        title="Rename arrangement"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>

                      <button
                        type="button"
                        aria-label={`Duplicate ${proj.name}`}
                        onClick={() => handleDuplicate(proj.id, proj.name)}
                        className="h-7 w-7 rounded bg-[#161f32] hover:bg-[#1f2b45] border border-white/10 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
                        title="Duplicate arrangement"
                      >
                        <Copy className="w-3 h-3" />
                      </button>

                      {isDeleting ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label={`Confirm delete ${proj.name}`}
                            onClick={() => handleConfirmDelete(proj.id, proj.name)}
                            className="h-7 px-2 rounded bg-red-500/30 border border-red-400 text-red-100 text-[10px] font-bold cursor-pointer"
                          >
                            Delete?
                          </button>
                          <button
                            type="button"
                            aria-label={`Cancel delete ${proj.name}`}
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-7 px-1.5 rounded bg-[#182135] border border-white/10 text-slate-300 text-[10px] cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Delete ${proj.name}`}
                          onClick={() => {
                            setConfirmDeleteId(proj.id);
                            setRenamingId(null);
                          }}
                          className="h-7 w-7 rounded bg-[#161f32] hover:bg-red-500/20 border border-white/10 hover:border-red-400/50 text-slate-400 hover:text-red-300 flex items-center justify-center cursor-pointer"
                          title="Delete arrangement"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
