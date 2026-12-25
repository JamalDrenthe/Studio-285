# Project key and compact mixer commands

## What is analyzed

Production and Vocal Studio share the existing portable `pitchKey` field, used by Piano Roll and pitch editors. Automatic detection combines duration/velocity-weighted pitched MIDI and chroma from real local audio using the existing libsonare WASM package inside a cancellable dedicated worker. It samples up to 16 distinct source regions and 32 windows (up to 2 seconds each) distributed across their lengths, after an idle debounce. It never sends PCM or generates audio, never downloads missing samples, and pauses scans during playback or recording. Native Production pattern note evidence remains available in a linked Vocal session; muted clips/tracks and percussion MIDI are excluded. The bounded estimate describes source tonality rather than rendering the entire mix, and cannot guarantee musicological key or account fully for time-varying pitch correction, transposition of imported audio/rack samples, modulatory arrangements, missing assets or tonal/noisy effects.

Correlation of the audio/MIDI pitch-class histogram to rotating major/minor tonal profiles provides a heuristic *score*, not a calibrated probability. A sparse chord, single pitch, silence, flat/noisy spectrum or near-tied candidates return Unknown instead of an invented key. A missing source count is shown in the settings dialog. Automatic fingerprints avoid repeated scans on unchanged sources and are retained across saves. Manual keys are locked, never replaced by automatic scanning, and can be changed without playing audio. Older manually selected or imported key metadata remains authoritative until the user explicitly enables automatic analysis.

The existing browser-local project library and Vocal session save contain the key and auto evidence; portable session/cloud serialization retains them. No database or infrastructure changes.

## Interface

The same accessible Key control sits in the BPM area on both screens. Mixer and Master now appear immediately after Help in the small top command bar, using the same typography, with compact reflow on mobile. Production's Mixer workspace tab remains as workspace navigation; the standalone large Vocal Mixer/Master buttons are removed. Before a legacy Vocal project activates the canonical mixer, the legacy Master panel remains accessible; afterward Master opens the real common Master inspector. Track FX remains separate upstream source processing.

Source skill: JD Adaptive UI Engineering and GitHub workflow, agent-skills-jd revision 4b741e92f3007f3fdb942f37c4fdcdfb2b123fe6. Tests: `src/utils/projectKey.test.ts`, `scripts/verify-project-key.test.mjs`, extended `scripts/verify-adaptive-studio.test.mjs`.
