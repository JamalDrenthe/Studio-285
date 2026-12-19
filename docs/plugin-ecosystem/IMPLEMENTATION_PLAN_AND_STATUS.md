# JD Studio 285 — Implementation plan and status
Updated 2026-12-19. Branch: feature/jd-plugin-ecosystem. Base: main.
Goal: 75 unique plugins/tools (13 initially identified, 62 proposed additions; final inventory subject to audit).

## Non-negotiable architecture
Extend existing shared suiteGraph, jd-suite-v1 AudioWorklet and Processor.run. No second audio engine. Preserve existing Firebase project, project serialization, IDs, routing and production. No paid infrastructure or production merge without approval.

## Plan and status
1. Repository audit — PARTIAL. Inspect audio engine, DSP, registry, mixer, Vocal Studio, Production, master, dependencies and tests. Initial audit committed 8689ff4.
2. DSP Source Registry — OPEN/PARTIAL. Produce DSP_SOURCE_REGISTRY.md and dsp-registry.json for 62 additions. Record algorithm, formula, source/author, license, commercial rights, parameters, realtime cost, limitations and tests. Candidate references: RBJ Audio EQ Cookbook, Faust Libraries, Signalsmith Audio, MusicDSP, DSP Guide. External sources and licenses not yet verified.
3. Shared plugin framework — ARCHITECTURE ONLY. Contract committed 3260e8a. Extend spec.ts, dsp.ts, suite.worklet.ts, graph.ts, editor and production catalog. Reuse presets, automation, latency, telemetry and serialization; implement missing live parameter messaging, MIDI learn and sidechain only where needed.
4. Design system — OPEN. Reuse StudioKnob; add reusable meters, EQ curves, modulation, stereo and pitch controls. Apply current Adaptive UI Engineering and Investbotiq 3D skills; verify actual skill content first.
5. Plugin development — PARTIAL KERNELS ONLY. Packages below.
6. Numerical and integration tests — PARTIAL TEST CODE ONLY. No test execution confirmed.
7. GitHub delivery and JDot handover — branch and interim report created. Final handover pending actual implementation. No merge or deployment.

## Proposed packages (62 additions)
A Mixing & Dynamics (10): Parametric EQ, Dynamic EQ, Compressor, Multiband, Gate, Transient, Saturator, Clipper, Stereo, Channel Strip.
B Vocal (10): Vocal Rider, Doubler, Formant, Vocal Transformer, Breath Control, DeClick, DePlosive, Vocoder, Vocal Align, Vocal Exciter.
C Creative (15): Chorus, Flanger, Phaser, Tremolo, Vibrato, Distortion, Bitcrusher, Filter, Ring Mod, Frequency Shifter, Granular, Shimmer, Resonator, LoFi, AutoPan.
D Mastering (8): Master EQ, Linear Phase EQ, Master Compressor, Maximizer, Multiband Stereo, Harmonic Exciter, Dither, Master AI.
E Analysis (8): Spectrum, Loudness, Oscilloscope, Vectorscope, Phase Meter, Reference, Tuner, Spectrogram.
F AI (10): AI Mix, Stem Separator, Audio Restore, DeReverb, DeClip, AI EQ, Voice Isolate, Smart Dynamics, Mix Assistant, Sample Match.
G Legacy Vocal Rack (1): SpitClear, Mackie High, Heavy & Wide, Kill the Mic Rumble; retain approximation labeling.

## Actual commits
- 8689ff4: docs/plugin-ecosystem/AUDIO_ENGINE_AUDIT.md
- 3260e8a: docs/plugin-ecosystem/PLUGIN_ARCHITECTURE.md
- 19ad02a: docs/plugin-ecosystem/JDOT_HANDOVER.md (interim)
- 0678d1e: src/suite/basicDSP.ts — pure clipping, mid/side, tremolo, pan and phase kernels.
- 0531978: scripts/basic-dsp.test.ts — numerical test definitions for those kernels.

## Exact resume point
Complete source registry and remaining audit. First integrate Clipper, Stereo, Tremolo and AutoPan into existing suite, then Parametric EQ and Compressor. Kernels currently have no runtime caller or UI. Inspect all DeviceId consumers before extending the union. Replace positional catalog metadata with keyed metadata, add fields/presets/validation, explicit DSP dispatch before echo/space fallback, bounded phase state, automation, bypass and tests. Validate pan gain convention for stereo balance and headroom. Do not expose incomplete devices. Existing rack limit 16, returns limit two; retain unless separately validated. Existing clip ranges are not independent clip racks.

## Responsibility split
ChatGPT: research, architecture, source code, interfaces, test definitions and GitHub commits within available access. JDot: remaining unimplemented work if necessary, dependency installation, compilation, lint/test/build execution, browser audio, performance, responsive checks, model inference, preview and approved deployment. Jamal: subjective audio acceptance and publication approval.
JDot commands: npm run lint; npm test; npm run build. Record actual outputs, commit SHA, preview link and per-device validation. Check latest branch before starting to avoid duplicated work.

## Current blockers and verification
Full development environment unavailable during initial work. GitHub read/write verified. No new plugin integrated, no tests/builds executed, no license verification completed, no live deployment. JDot has not been dispatched. Update this report and JDOT_HANDOVER.md after each implementation batch; distinguish written, integrated, tested and accepted.

## Registry milestone (837af4c)
All 62 proposed devices now have candidate algorithms, runtime categories and validation requirements in dsp-registry.json. This is not a verified source/license registry. Next: verify primary sources, formulas and licensing, then integrate the first four kernels. No new runtime integration or tests executed.

## Stateful DSP milestone
809cf8f adds BasicEffect adapter for four effects with stereo output, phase state and dry/wet. a934b1d adds bypass and mono width tests. Adapter is not yet called by Processor.run. Next: inspect all DeviceId consumers, extend spec/catalog and wire explicit dispatch, validate parameters and range transitions. Tests not executed; external source/license verification still open. No deployment.

## 2026-12-19 · Shared processor integration

This entry supersedes the earlier kernel-only status. The Tune X Escape fix is 7de8464. Its Actions run 50544929879 passed lint, build, rendering, Firefox and WebKit steps.

JD Clipper, Stereo, Tremolo and AutoPan now use the existing Processor and jd-suite-v1. The shared catalog uses keyed icons and categories. Existing insert and master validation, presets, selection ranges and automation are reused. The four devices add zero reported delay and no tail. Returns remain Space and Echo only. Stereo width over 100% and AutoPan can increase peak levels. Clipper limits the wet sample only and does not guarantee true peak protection. No external DSP code or dependencies added.

Local validation: Node 24 with TypeScript transformation and explicit local import extensions passed all eight basic DSP tests at this milestone. Range coverage spans 44.1, 48 and 96 kHz. A Node simulation of the worklet at 48 kHz with 128 frame blocks returned expected stereo samples for all four devices. Browser globals were simulated and the unused PeakGuard dependency was excluded. The local browser download failed. The new verify-basic-worklet.test.mjs checks the built worklet in Chromium via OfflineAudioContext. Check branch CI before acceptance.

Next for ChatGPT: verify CI, review Production picker coverage, complete DSP sources and license records before expanding the collection. JDot should check actual device monitoring and export parity, audible range transitions, preset recall, keyboard and touch access, CPU and dropouts in both studios on target hardware. Record browser, sample rate, buffer, commit and results. No production release authorized.

## Source review and linked arrangement regression

The Tune X repair passed [run 204](https://github.com/JamalDrenthe/Studio-285/actions/runs/50544929879), including Escape and preset retention. Commit 97dfd50 added the four suite effects. See [run 205](https://github.com/JamalDrenthe/Studio-285/actions/runs/50545710963) for that revision.

DSP_SOURCE_REGISTRY.md and dsp-registry.json now identify references, local formulas, limitations and processing costs for the first four effects. The other 58 entries remain open. No external code imported. Local Node tests passed 12 of 12, including a new linked arrangement regression that clears the original effects before restoring from a serialized Production snapshot. The current route is Vocal Studio catalog to linked Production mixer via jdRack and jdSuite. A separate Production picker was not found in MixerView or MixerInspector. Direct editing in Production remains open. Next verify actual hardware playback and WAV export against the linked session, then continue the registry and shared controls.
