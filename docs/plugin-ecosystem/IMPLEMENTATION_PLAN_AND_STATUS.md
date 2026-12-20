# JD Studio 285 implementation plan and work log

Updated 20 December 2026 on feature/jd-plugin-ecosystem. ChatGPT owns implementation, verification, Git updates and follow up on failed checks. See [JDot scope](JDOT_HANDOVER.md) for conditional physical device checks only.

## Current state

Six new vocal processors follow the first sixteen. The baseline below records the original sixteen. Formant, Vocal Transformer, Vocal Rider, Doubler, Multiband, Channel Strip, Transient, Dynamic EQ, Gate, Saturator, Parametric EQ, Compressor, Clipper, Stereo, Tremolo and AutoPan use the existing suiteGraph, jd-suite-v1 AudioWorklet and Processor.run. The initial count of 13 existing tools still needs a deduplication audit before claiming 75 distinct tools. Preserve IDs, routing, serialization and the existing Firebase project. No paid infrastructure, merge or release authorized.

## Plan and remaining work for ChatGPT

1. Complete [the audit](AUDIO_ENGINE_AUDIT.md). Trace the Production picker and inspect existing breath and click processing before adding controls.
2. Maintain [the source notes](DSP_SOURCE_REGISTRY.md) and [machine readable registry](dsp-registry.json). Sixteen entries have formulas and reference notes. Research the remaining 46, including license and commercial reuse checks before importing code.
3. Extend the [shared framework](PLUGIN_ARCHITECTURE.md). Direct Production editing, live parameter updates, MIDI learn and sidechain support remain open. Reuse existing validation, presets, automation, telemetry and latency handling.
4. Reuse StudioKnob and existing visualizers. Implement responsive controls and test keyboard, touch emulation, zoom, focus and narrow layouts. Verify current design guidance before UI changes.
5. Continue the vocal package with Breath Control and DeClick after checking reuse and sources. Track each device separately through implementation, integration, testing and listening acceptance.
6. Run locked installation, lint, build, numerical and browser tests through available environments and GitHub Actions. Check preview, offline and realtime routing, actual browser exports, storage, transitions, latency, tails and performance. Own WASM builds and model validation where applicable. A missing local dependency alone does not transfer a task.
7. Push each coherent change to the feature branch. Record changed scope, evidence, limitations and next work here. Verify the remote SHA and inspect the matching Actions run. Fix failures and rerun. Keep [the handover](JDOT_HANDOVER.md) limited to demonstrated access gaps. Jamal decides sound acceptance and release.

## Next verification

Compare full browser exports from both studios including routing and master. Check live playback against offline output, selection boundaries, persisted presets and direct Production controls. The new WAV test covers the shared processors and encoder in isolation from the browser mixers. Physical listening acceptance remains open.

## Work log

Production now reuses the automation curve editor. Added keyboard point creation and value changes for both editors. Chromium confirmed MIDI CC mapping with synthetic events, ignored a different CC, edited a lane by keyboard, and measured the output of a running AudioContext before and after a wet control update. Local 60 tests passed. No physical MIDI device involved.


Both studios now offer the local mix planner. Vocal fader review does not modify the project until applied. Sample Match supports ranked multi-file retrieval. Chromium checked a known sample against itself and displayed the Vocal mix proposal. Local 60 tests passed. Actions 221 and 222 succeeded.


Offline repair and stems. Added cancellable local RNNoise file processing and harmonic versus percussive separation in both studios. Model binary matched upstream package and includes the binary notice. Browser test verified speech WAV length and harmonic export availability. Node tests checked reset, length, noise reduction and sinusoid versus impulse separation. Local 60 tests passed, including Chromium. Actions 220 passed.


Fixed Actions 223 diagnostics for the control parameter binding and optional linked track. The Vocal graph now synchronizes changed eligible parameters when updating an existing session. Added processed mix capture in Vocal and a Chromium test feeding the compressor key from a different track and changing the wet level during suspended rendering. Local 58 tests passed. Focused TypeScript checks with strict null checks passed after the corrections.


Linked rack safety. Classic vocal processors retain their original positions and reserve slots within the Production cap. Saved projects validate the reservation. Additional automatable controls receive smoothed updates. Added browser route switching and regression coverage for mixed classic and suite slots. Local 58 tests passed. Actions 219 passed.


Vocal Align. Added a cancellable reference comparison in both studios with explicit application of the suggested offset. Negative shifts use delayed dry compensation. Test includes offsets in both directions, silence rejection and advance impulse placement. Local 57 checks passed including both Chromium export fixtures. Actions 217 and 218 succeeded.


Loudness follow up. Added gated stereo LUFS for the captured interval and calibration checks at 44.1, 48 and 96 kHz. Both analysis tests passed locally. Reviewed ITU, EBU, RBJ and DSP reference material and recorded links. Eight second capture is not full programme measurement.


Chromium verification on 367d970. All 35 additional inserts in four fixtures retained their rack data and produced identical 48 kHz WAV bytes across routing adapters. Separate application tests rendered the same half second synthetic clip through VocalAudio.renderMix and DawAudioEngine.exportArrangementWav. Both 48 kHz Vocal and 44.1 kHz Production stereo files showed the expected power reduction with Filter and Linear Phase EQ enabled. Verified adding and bypassing Chorus in Production, switching to DeClick via keyboard in Vocal and running the analysis worker. Dialog width checked at 320, 768 and 1440. This does not establish parity of the two full mixers. Actions 214 and 216 passed.


Added nine local signal processors including an approximate legacy selector. Added local AI Mix review entry in Production. Local 20 tests passed, including exact center plus sides reconstruction. Center extraction cannot distinguish a singer from other centered instruments. Learned separation, restoration and master model evaluation remain open.


Inspection. Eight analysis views plus pairwise Sample Match and rule based Mix Assistant share a cancellable FFT worker. Vocal reads the source or a mix, Production renders a mix excerpt. Captures limited to eight seconds. Loudness reports RMS only. References are measured overlays. No model or cloud service. Local 18 tests passed. Actions 217 passed typecheck and build.


Production mixer inspector now edits shared inserts and master with the 16 slot guard. Indexed signal taps use linked track IDs and feed compressor input 2. Bounded messages update automatable Production parameters; routing and presets apply at playback restart. MIDI learn lasts while its control is mounted. Local tests passed 17 including keyed compression. Actions 216 passed typecheck and build. Browser and physical controls pending.


Actions 215 reported TS2367 in the creative fixture. Removed the unreachable breath stimulus from nonvocal fixtures. Added seven mastering processors including reuse of mixingDSP for EQ and compression. Local 16 tests passed including linear phase symmetry, ceiling and dither checks. Master AI requires separate evaluation.


Creative group. Added 13 explicit processors and a separate rack fixture covering two presets per device, compensated dry timing, stereo response and bypass at three sample rates. Local run passed 14 tests and the DSP typecheck. Worklet, performance, musical quality and full export still require validation. Vocal commit a9fbd89 verified on GitHub, Actions 214 started.


Local verification with Node 24 and tsx passed 13 tests including the existing vocal suite. Standalone TypeScript check of dsp.ts passed.


Vocal repair fixture. Breath Control, DeClick, DePlosive, Vocoder, manual Vocal Align and Vocal Exciter now use the shared Processor. Added isolated spike, step, preset, bypass, compensated dry and stereo response tests. Automatic alignment and real voice acceptance remain open.


* 20 December 2026. Added JD Formant and JD Vocal Transformer with six presets and sample rate aware delay and tail compensation. Local Node 24 passed 44 of 44 tests in scripts/basic-dsp.test.ts, scripts/mixing-dsp.test.ts, scripts/vocal-dsp.test.ts and src/utils/sharedArrangement.test.ts with explicit local import extensions. Includes synthetic vowels, octave shifts, neutral reconstruction, tail bounds and sixteen insert linked WAV comparison. The rack test reaches the existing 16 slot cap. Split future test chains across tracks or fixtures. Chromium worklet test now covers sixteen devices. [Branch runs](https://github.com/JamalDrenthe/Studio-285/actions/workflows/studio.yml?query=branch%3Afeature%2Fjd-plugin-ecosystem) track this change. Direct Production editing, browser mixer export parity, real vocal evaluation and hardware listening remain open.
* a7dce87. [Previous run](https://github.com/JamalDrenthe/Studio-285/actions/runs/50564887076) passed 262 tests. Added JD Vocal Rider and JD Doubler, six presets, five millisecond selection fades, automation and tail accounting. Local Node 24 passed 39 of 39 tests in scripts/basic-dsp.test.ts, scripts/mixing-dsp.test.ts, scripts/vocal-dsp.test.ts and src/utils/sharedArrangement.test.ts with explicit local import extensions. Includes stereo level steps, delay impulses, decorrelation and fourteen insert linked WAV comparison. Chromium worklet test now covers fourteen devices. [Branch runs](https://github.com/JamalDrenthe/Studio-285/actions/workflows/studio.yml?query=branch%3Afeature%2Fjd-plugin-ecosystem) track this change. Direct Production editing, browser mixer export parity and listening on physical equipment remain open.
* 2ee0968. [Previous run](https://github.com/JamalDrenthe/Studio-285/actions/runs/50556432263) passed 256 tests. All ten proposed Mixing and Dynamics devices are now integrated on the feature branch. JD Multiband and JD Channel Strip add six presets. Local Node 24 passed 33 of 33 tests across scripts/basic-dsp.test.ts, scripts/mixing-dsp.test.ts and src/utils/sharedArrangement.test.ts with local import extensions. Verified neutral recombination, per band response, timing, filter tail, strip equivalence and twelve insert linked WAV output. Chromium regression now checks twelve devices. [Branch runs](https://github.com/JamalDrenthe/Studio-285/actions/workflows/studio.yml?query=branch%3Afeature%2Fjd-plugin-ecosystem) track this change. Direct Production editing, full browser mixer export parity and hardware listening remain open.
* b19edef. [Run 210](https://github.com/JamalDrenthe/Studio-285/actions/runs/50553163247) passed 251 tests. Added JD Transient and single band JD Dynamic EQ with six presets, linked stereo processing and automation. Local Node 24 passed 28 of 28 tests in scripts/basic-dsp.test.ts, scripts/mixing-dsp.test.ts and src/utils/sharedArrangement.test.ts with local import extensions. Includes stereo onset, sustained gain, out of band rejection, low sample rate stability and ten insert linked WAV comparison. Chromium regression now checks ten devices. See [branch runs](https://github.com/JamalDrenthe/Studio-285/actions/workflows/studio.yml?query=branch%3Afeature%2Fjd-plugin-ecosystem) for the corresponding checks. Full mixer export parity, direct Production editing and hardware listening remain open.
* cdfb6ae. [Run 209](https://github.com/JamalDrenthe/Studio-285/actions/runs/50550066238) passed 247 tests. Added JD Gate and JD Saturator with six presets and selected automation controls. Reused the Denoise gate detector and added oversampling to Saturator. Local Node 24 verification passed 24 of 24 tests across scripts/basic-dsp.test.ts, scripts/mixing-dsp.test.ts and src/utils/sharedArrangement.test.ts. Includes legacy detector comparison, alias measurement, 15 sample alignment and linked PCM comparison with eight inserts. Chromium render coverage now includes both devices. See [branch runs](https://github.com/JamalDrenthe/Studio-285/actions/workflows/studio.yml?query=branch%3Afeature%2Fjd-plugin-ecosystem) for the corresponding build and browser results. Full mixer export parity, hardware listening and direct Production editing remain open.

* a1f9c3c. [Run 208](https://github.com/JamalDrenthe/Studio-285/actions/runs/50548934431) passed 241 tests. Added JD Parametric EQ and JD Compressor to the shared processor and catalog. Three independent peaking bands, a linked peak detector, variable knee, six presets, range selection, wet mix and selected automation controls. Existing vocal and mixer processing stays unchanged. Source notes and registry updated. Local Node 24 tests passed 18 of 18, including six insert PCM comparison at three rates. Chromium regression now checks six inserts. Verify this revision in [Actions](https://github.com/JamalDrenthe/Studio-285/actions/workflows/studio.yml?query=branch%3Afeature%2Fjd-plugin-ecosystem). No separate Production editor, listening acceptance or release in this change.

* 1422711. [Run 207](https://github.com/JamalDrenthe/Studio-285/actions/runs/50547447603) passed 236 tests. Corrected ownership in four documents. Added a linked insert WAV regression to src/utils/sharedArrangement.test.ts. Node 24 with local TypeScript transformation and explicit import extensions passed 13 of 13 tests across scripts/basic-dsp.test.ts and src/utils/sharedArrangement.test.ts. At 44100, 48000 and 96000 Hz, the four inserts produced identical WAV bytes before and after serializing the Production snapshot. Each render differed from bypass. [Branch checks](https://github.com/JamalDrenthe/Studio-285/actions/workflows/studio.yml?query=branch%3Afeature%2Fjd-plugin-ecosystem) track the pushed revision.
* a1cc701 added source references and linked project restoration. [Run 206](https://github.com/JamalDrenthe/Studio-285/actions/runs/50545986609) passed 235 tests across six groups, including the built Chromium worklet render and linked rack restoration.
* 97dfd50 integrated the four processors, catalog entries, presets and browser rendering test. [Run 205](https://github.com/JamalDrenthe/Studio-285/actions/runs/50545710963) passed.
* 7de8464 fixed Tune X Escape handling. [Run 204](https://github.com/JamalDrenthe/Studio-285/actions/runs/50544929879) passed, including close, preset retention and Escape.
* 837af4c recorded 62 candidates. 809cf8f and a934b1d added the adapter and bypass tests.

## Proposed packages (62 additions)
A Mixing & Dynamics (10): Parametric EQ, Dynamic EQ, Compressor, Multiband, Gate, Transient, Saturator, Clipper, Stereo, Channel Strip.
B Vocal (10): Vocal Rider, Doubler, Formant, Vocal Transformer, Breath Control, DeClick, DePlosive, Vocoder, Vocal Align, Vocal Exciter.
C Creative (15): Chorus, Flanger, Phaser, Tremolo, Vibrato, Distortion, Bitcrusher, Filter, Ring Mod, Frequency Shifter, Granular, Shimmer, Resonator, LoFi, AutoPan.
D Mastering (8): Master EQ, Linear Phase EQ, Master Compressor, Maximizer, Multiband Stereo, Harmonic Exciter, Dither, Master AI.
E Analysis (8): Spectrum, Loudness, Oscilloscope, Vectorscope, Phase Meter, Reference, Tuner, Spectrogram.
F AI (10): AI Mix, Stem Separator, Audio Restore, DeReverb, DeClip, AI EQ, Voice Isolate, Smart Dynamics, Mix Assistant, Sample Match.
G Legacy Vocal Rack (1): SpitClear, Mackie High, Heavy & Wide, Kill the Mic Rumble; retain approximation labeling.

## Initial commits
- 8689ff4: docs/plugin-ecosystem/AUDIO_ENGINE_AUDIT.md
- 3260e8a: docs/plugin-ecosystem/PLUGIN_ARCHITECTURE.md
- 19ad02a: docs/plugin-ecosystem/JDOT_HANDOVER.md (interim)
- 0678d1e: src/suite/basicDSP.ts — pure clipping, mid/side, tremolo, pan and phase kernels.
- 0531978: scripts/basic-dsp.test.ts — numerical test definitions for those kernels.
