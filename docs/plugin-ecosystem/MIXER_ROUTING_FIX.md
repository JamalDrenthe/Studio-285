# Mixer insert routing: actual audio, not only artwork

## Signal path

Production instruments, MIDI clips, audio clips and step rows use their existing `mixerInsert` ID. More than one source may explicitly share an insert. The existing AudioWorklet JD Suite processes their summed insert input once, before the existing channel EQ/dynamics, pan and fader. Channel outputs and returns are summed to the Master; Master JD effects process that summed signal once. The existing engine is retained; no parallel duplicate processor chain is added.

Studio Booth now opens the selected insert (or Master 0), keeps that destination when browsing effects, exposes the sources routed to it, and marks whether a DSP device is installed, bypassed, or not yet applied. Master 0 has a separate mixer inspector. Track and Channel Rack routing controls select a valid insert and do not move its existing rack. Changing a step instrument's insert updates saved pattern copies of that same row ID, leaving other rows alone. New synths automatically use an unused insert, or the user explicitly chooses an existing one to share. Built-in mixer indicators reflect actual implemented nodes, not legacy marketing placeholders.

Stopped auditions (instrument host, sample preview, pads and MIDI audition) prepare and mount the same existing insert/Master AudioWorklet graph; no dry fallback is reported as an effected audition. Arrangement transport and WAV exports keep their existing shared routing. Supported live Booth parameters update the mounted worklet on the selected instance; structural add/remove, bypass, routing, non-live controls and recording-safe changes require stopping playback.

## DSP vs analysis/design

The 63 Booth scenes map to **51 supported JD DSP device types** and 12 non-insert tools/scenes. The latter are Spectrum, Loudness, Oscilloscope, Vectorscope, Phase Meter, Cymatic Engine, Reference, Tuner, Spectrogram, AI Mix review, Mix Assistant, Sample Match. They do not change the audio signal just by opening them. Even a mapped DSP scene has visual-only controls that are deliberately not audio parameters; the UI differentiates RACK and VISUAL. Existing specialized algorithms are not replaced with similarly named placeholders. Legacy mixer slots without wired audio processors are explicitly shown as design only.

## Scope / limitations

Vocal Studio currently has an individual rack for each recorded track plus a Master rack. Existing one-to-one linked Production/Vocal tracks retain their rack order, bypass and master chain. Production can intentionally share a mixer insert among multiple sources; moving a shared, effected audio insert to independent Vocal Studio racks is blocked rather than silently cloning a nonlinear processor and its UID. To cross that boundary, use separate inserts or maintain the shared mix in Production. Existing older native multi-voice/Low Light patterns retain their designated voice inserts. No migration of user data, account changes, cloud changes or deployment is included.

## Reproducible verification

Run:
```sh
npm run lint
npm run build
PLAYWRIGHT_CORE=/path/to/playwright-core CHROMIUM_PATH=/path/to/chromium node --import tsx --test --test-concurrency=1 scripts/verify-mixer-insert-routing.test.mjs scripts/verify-extension-routing.test.mjs scripts/booth-mapping.test.ts src/utils/sharedArrangement.test.ts
```

Local Chromium with isolated synthetic fixtures and blocked external traffic verified:
- Adding a Booth effect to Insert A never edits an identical effect already on Insert B; Master remains separately selected as 0 and owns its rack.
- Track and step row selection/assignment, including saved pattern copies, preserves other channels and racks.
- Actual 44.1 kHz exported audio: input A (3 kHz) amplitude 0.031989 → 0.001342 (about -27.54 dB), with B (1 kHz) 0.013695 → 0.013695 when filtering only Insert A. Bypass returns both exactly to the dry measurements; a Master filter attenuates both. Explicitly shared insert attenuates both inputs.
- Actual live arrangement playback and stopped audition measured A about -27.55 dB lower with the filter while B changed by less than 0.001 dB. The live Booth filter frequency control measured A -44.23 → -81.46 dB while B remained -50.887 dB.
- Existing browser tests for instrument record/export and replace/delete tracks passed. Existing linked Vocal/Production routing test produced identical browser WAV bytes for corresponding rack configurations; 51 mapping validation passed.
- Browser tests measure actual processed audio and do not claim a physical iPhone/hardware test. Full CI is required before merge/deploy. Unchanged Booth visualization timing and hardware behavior are outside these DSP measurements.
