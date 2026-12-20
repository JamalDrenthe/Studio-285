# Shared AudioWorklet extension contract

Approved direction: extend the existing shared effect chain, never introduce a parallel audio engine.

## Existing execution path
Vocal Studio -> vocalRouting; Production -> dawRouting; both -> plan -> prepareSuite -> suiteGraph -> jd-suite-v1 -> Processor.run. Offline preview uses the same graph. Preserve existing routing, IDs and project serialization.

## Extension sequence
1. Add typed device definitions, defaults, presets and parameter validation to spec.ts. Replace positional catalog metadata with keyed metadata before adding devices.
2. Add processor implementations to DSP modules invoked by Processor.run. Explicit dispatch is mandatory: the existing final branch assumes echo/space parameters and is not a generic fallback. Never expose a device before its processor is connected.
3. Keep sample processing allocation-free; preallocate state in constructor; update coefficients at bounded control rate; preserve sample rate and stereo behavior.
4. Define automation eligibility per parameter. The parameter message accepts finite values for automatable keys within the current definition. Active automation takes precedence. Live targets use five millisecond smoothing. Pattern changes retain their original message. Structural changes require remounting at playback restart.
5. Preserve latency and tail contracts in spec.ts and plan(). Returns currently permit only Space and Echo; clip selection is a timed range on an insert, not a general independent clip rack.
6. Extend Editor and Production catalog, storage validators, telemetry and tests together. Preserve old projects. Avoid doubling classic vocal EQ/compression when translating a chain.
7. For AI/offline analysis, use cancellable workers outside the audio thread; feed results into existing graph or clip assets. No parallel playback engine.

## First release
Start with stateless or low-state effects: Clipper, Stereo, Tremolo, AutoPan, then EQ and Compressor. Test unity settings, bypass, finite output, stereo behavior, automation, offline/live parity. ChatGPT runs lint, tests, build and browser audio checks and follows up on failures.

## Current limitations
The shared catalog adds 51 insert IDs. DeClick adds one sample, the Hilbert shifter 31 and the linear EQ 63. A negative Vocal Align offset adds the corresponding number of samples. Positive delays reserve a tail. Formant adds 1024 samples and Vocal Transformer adds 1024 samples plus 20 ms nominal latency. Vocal Rider and Doubler add no dry path latency. Doubler reserves a delay tail. JD Multiband reports crossover delay and tail time. JD Saturator reports 15 samples of latency to the shared rack. See [the work log](IMPLEMENTATION_PLAN_AND_STATUS.md) for evidence and outstanding checks. No production deployment. Existing rack cap is 16 slots; shared returns cap is two. Changes to these limits require explicit validation and performance tests.

Legacy mode 0 uses 1312 samples of compensation. Modes 2 and 3 use 4608 samples. Mackie High has zero reported delay. Switching these modes requires graph remount. A user can still explicitly stack the classic chain and the insert. No project conversion enables both automatically.


## Insert response display

ResponsePanel runs an isolated 1.5 second stereo probe in a temporary module worker only while the panel is visible. It uses Processor and the project latency function at 48 kHz and 120 BPM. No second playback graph, microphone, stream or transport. Static parameters are copied without clip range, external key or automation. The comparison uses a fixed synthetic signal with peaks, noise, tones and a half second tail. Slow echoes beyond the probe window are not measured. Spectrum shows accumulated windowed FFT energy on a log frequency axis. Stereo displays the first second. Output peak warnings refer to the probe only. Category colors follow the Studio 285 Visuals catalog. Labels, keyboard choices and numerical readouts remain available without motion.
