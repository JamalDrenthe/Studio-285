import { useState } from 'react';
import { Lock, RotateCcw } from 'lucide-react';
import { FLAT_NAMES, SHARP_NAMES, type NoteState } from '../tuneX';

type TuneKeyboardProps = {
  root: number;
  allowedDegrees: number[];
  noteStates: Record<number, NoteState>;
  inputMidi: number;
  targetMidi: number;
  lowMidi: number;
  highMidi: number;
  useFlats: boolean;
  isCustomScale: boolean;
  midiLearning: boolean;
  onToggleNote: (midi: number, mode: 'bypass' | 'remove', allOctaves: boolean) => void;
  onResetOctave: (octave: number) => void;
  onResetScale: () => void;
  onToggleMidiLearn: () => void;
};

const IS_BLACK = [false, true, false, true, false, false, true, false, true, false, true, false];

export function TuneKeyboard({
  root,
  allowedDegrees,
  noteStates,
  inputMidi,
  targetMidi,
  lowMidi,
  highMidi,
  useFlats,
  isCustomScale,
  midiLearning,
  onToggleNote,
  onResetOctave,
  onResetScale,
  onToggleMidiLearn,
}: TuneKeyboardProps) {
  const [editMode, setEditMode] = useState<'bypass' | 'remove'>('remove');
  const [latch, setLatch] = useState(true);
  const [allOctaves, setAllOctaves] = useState(true);
  const [startOctave, setStartOctave] = useState(2); // C2..C6

  const startMidi = (startOctave + 1) * 12; // C2 = 36
  const totalNotes = 49; // 4 octaves + top C
  const notes = Array.from({ length: totalNotes }, (_, i) => startMidi + i);
  const names = useFlats ? FLAT_NAMES : SHARP_NAMES;

  const activeInput = inputMidi > 0 ? Math.round(inputMidi) : -1;
  const activeTarget = targetMidi > 0 ? Math.round(targetMidi) : -1;

  // Check if all target notes are removed/bypassed
  const anyEnabled = notes.some((m) => {
    const pc = (((m - root) % 12) + 12) % 12;
    return allowedDegrees.includes(pc) && (noteStates[m] ?? 0) === 0;
  });

  const handlePress = (midi: number) => {
    onToggleNote(midi, editMode, allOctaves);
  };

  return (
    <div className="tx-kb-wrap">
      <div className="tx-kb-bar">
        <div className="tx-kb-group">
          <button
            type="button"
            className={`tx-kb-mode${editMode === 'bypass' ? ' is-amber' : ''}`}
            aria-pressed={editMode === 'bypass'}
            onClick={() => setEditMode('bypass')}
            title="Bypass: gezongen noot passeert zonder automatische correctie (amber)"
          >
            <span className="tx-dot tx-dot-amber" /> Bypass
          </button>
          <button
            type="button"
            className={`tx-kb-mode${editMode === 'remove' ? ' is-blue' : ''}`}
            aria-pressed={editMode === 'remove'}
            onClick={() => setEditMode('remove')}
            title="Remove: sla noot over en kies dichtstbijzijnde toegestane toon"
          >
            <span className="tx-dot tx-dot-dim" /> Remove
          </button>
          <button
            type="button"
            className={`tx-chip-btn${latch ? ' is-active' : ''}`}
            aria-pressed={latch}
            onClick={() => setLatch(!latch)}
          >
            {latch ? 'Latch' : 'Momentary'}
          </button>
          <button
            type="button"
            className={`tx-chip-btn${allOctaves ? ' is-active' : ''}`}
            aria-pressed={allOctaves}
            onClick={() => setAllOctaves(!allOctaves)}
          >
            All Octaves
          </button>
        </div>

        <div className="tx-kb-group">
          {isCustomScale && <span className="tx-custom-pill">Aangepaste schaal</span>}
          {!anyEnabled && (
            <span className="tx-warn-pill" role="status">
              Geen doelnoten actief · klik Reset Scale om doelen te activeren
            </span>
          )}
          <button type="button" className="tx-chip-btn" onClick={() => setStartOctave((o) => Math.max(0, o - 1))}>
            ‹ Oct
          </button>
          <span className="tx-oct-label">
            C{startOctave}–C{startOctave + 4}
          </span>
          <button type="button" className="tx-chip-btn" onClick={() => setStartOctave((o) => Math.min(5, o + 1))}>
            Oct ›
          </button>
          <button type="button" className="tx-chip-btn" onClick={() => onResetOctave(startOctave)}>
            Reset Octave
          </button>
          <button type="button" className="tx-chip-btn" onClick={onResetScale}>
            <RotateCcw size={11} /> Reset Scale
          </button>
          <button
            type="button"
            className={`tx-chip-btn${midiLearning ? ' is-active' : ''}`}
            aria-pressed={midiLearning}
            onClick={onToggleMidiLearn}
          >
            <Lock size={11} /> {midiLearning ? 'MIDI Learn…' : 'Learn Scale (MIDI)'}
          </button>
        </div>
      </div>

      <div className="tx-kb-legend" aria-label="Legenda klavier">
        <span><b aria-hidden="true">●</b> Gemeten noot</span>
        <span><b aria-hidden="true">◆</b> Doeltoon</span>
        <span><b aria-hidden="true">⬚</b> Bypass</span>
        <span><b aria-hidden="true">×</b> Uitgeschakeld</span>
      </div>

      <div className="tx-kb-scroll" role="group" aria-label="Pianoklavier doelnoten">
        <div className="tx-kb-keys">
          {notes.map((midi) => {
            const pc = midi % 12;
            const black = IS_BLACK[pc];
            const inScale = allowedDegrees.includes((((midi - root) % 12) + 12) % 12);
            const state: NoteState = noteStates[midi] ?? (inScale ? 0 : 2);
            const inRange = midi >= lowMidi && midi <= highMidi;
            const isInput = midi === activeInput;
            const isTarget = midi === activeTarget;
            const oct = Math.floor(midi / 12) - 1;
            const lbl = `${names[pc]}${oct}`;
            const roleNotes = [
              state === 1 ? 'Bypass' : state === 2 ? 'Removed' : 'On',
              isInput ? 'Gemeten noot' : '',
              isTarget ? 'Doeltoon' : '',
            ]
              .filter(Boolean)
              .join(', ');

            return (
              <button
                key={midi}
                type="button"
                aria-label={`${lbl} (${roleNotes})`}
                className={[
                  'tx-key',
                  black ? 'tx-key-black' : 'tx-key-white',
                  state === 1 ? 'is-bypass' : state === 2 ? 'is-remove' : 'is-on',
                  inRange ? 'in-range' : '',
                  isInput ? 'is-input' : '',
                  isTarget ? 'is-target' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onPointerDown={() => handlePress(midi)}
                onPointerUp={() => {
                  if (!latch) handlePress(midi);
                }}
              >
                {isTarget && (
                  <span className="tx-key-target-mark" title="Doeltoon" aria-hidden="true">
                    ◆
                  </span>
                )}
                {isInput && (
                  <span className="tx-key-input-mark" title="Gemeten noot" aria-hidden="true">
                    ●
                  </span>
                )}
                {!black && pc === 0 && <span className="tx-key-oct">C{oct}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
