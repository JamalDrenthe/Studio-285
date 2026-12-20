# JD Audio Plugin Ecosystem: initial audit

Historical baseline before suite expansion. See [the work log](IMPLEMENTATION_PLAN_AND_STATUS.md) for current validation.

## Evidence
- package.json: React 19, Vite 8, TypeScript 7 declared; existing @audio/tune family, @audio/dynamics-limiter, signalsmith-stretch, @soundtouchjs/audio-worklet, @sapphi-red/web-noise-suppressor, libsonare, Tone and Three. Verify lockfile and licenses before adding dependencies.
- src/vocal/model.ts: existing legacy stages Center Wave, VocalComp 8:1, Tight and Close, Heavy & Wide, SpitClear (explicit approximation), Mackie High Boost, Kill the Mic Rumble, High Hiss Reduction, Normalize, Hard Limiting. Existing live EQ, gate, compression, de-essing, room, echo, ducking and LFO pan parameters.
- src/vocal/audio.ts: existing suiteGraph, vocalRouting, master plugin, equalizer, vocal-clean, studio-compressor, vocal-duck worklets, stereo panner, oscillator, convolver, delay, analyser, clip time stretch and Tune X integration.
- src/suite/spec.ts and Editor.tsx: existing typed device registry, presets, automation, latency, telemetry, preview and StudioKnob. Six suite devices. Catalog currently uses positional icon/group arrays; extending registry requires updating these safely.
- src/vocal/PluginCatalog.tsx: four classic track plugins and four clip tools, one overlapping Tune X.

## Architectural decision
Extend existing suite rather than introduce a parallel audio graph. Preserve existing IDs, serialized state and classic vocal chains. Extract reusable DSP only after inspecting implementations and verifying parity. Expose existing processing as independent devices where appropriate; do not duplicate processing or apply it twice.

## First implementation candidates
Parametric EQ, Compressor, Gate, AutoPan and Legacy Vocal Rack: inspect existing processors first. Preserve approximate labeling for legacy presets. Signalsmith and noise suppression dependencies already exist; do not add redundant libraries.

## Acceptance gates
Inspect suite graph, edit, storage validation, preview and production integration before changing DeviceId. Add migration and regression tests. Verify live and offline parity, bypass, automation, routing, sample rates, finite output, latency and UI. AI devices require model/license/runtime validation. No cloud spend, main merge or deployment authorized in this phase.

## Follow up by ChatGPT

The initial six device registry now has sixteen additional entries. The Vocal catalog uses keyed metadata. Linked Production playback receives jdRack and jdSuite through sharedArrangement.ts. Browser rendering and serialized rack restoration passed in run 206. Verify full mixer exports and direct Production editing separately. ChatGPT owns installation, build, tests and remaining audit work.

## EQ and compressor reuse review

src/vocal/equalizer.ts connects native high pass, shelf and mid filters. public/worklets/vocal.js contains the linked StudioCompressor detector. src/audio/DawAudioEngine.ts uses native EQ filters and DynamicsCompressorNode. These depend on their respective graphs. mixingDSP.ts uses the same linked detector principle and adds a variable knee, plus three independent peaking sections inside the existing suite processor. No additional context, duplicate automatic processing or project migration. Users can deliberately stack these inserts with their original mixer settings.

## Gate and saturation reuse review

JD Gate shares the Denoise detector and range fades. Its initial gain equals the closed floor. Legacy Denoise retains its original startup state and hum filtering. JD Echo uses tanh in a feedback path and JD Clipper uses a ceiling. JD Saturator instead normalizes its curve at unit input and filters the nonlinear residual. The rack latency contract aligns the 15 sample delay, including dry mix and selection boundaries.

## Transient and Dynamic EQ review

No dedicated equivalents were found in the inspected vocal worklet, vocal EQ, DawAudioEngine or suite processor. Both additions use the shared processor and catalog. Dynamic EQ uses a fixed parallel bandpass with a level dependent gain. It keeps filter coefficients independent of detector modulation. No extra graph, dependency or reported latency.

## Multiband and Channel Strip review

The inspected suite processor, vocal worklet, vocal audio and DAW engine had no dedicated three band crossover. Multiband uses aligned complementary splits and three instances of the existing stereo compressor. Channel Strip composes the existing parametric EQ and compressor without inserting additional graph nodes. No changes to classic mixer defaults.

## Vocal level and doubling review

The inspected vocal and Production audio files and suite processor did not expose a standalone gain rider or doubler. Browser microphone auto gain remains disabled. The new rider operates inside the insert chain. Doubler reuses the suite Ring with independent fractional taps and no feedback. No changes to microphone capture or source takes.

## Formant and pitch review

The live Tune X worklet uses two interpolated taps and a formant filter. The offline pitch path uses overlapping grains. VoiceShift uses shared Ring storage, the live delay principle and spectral.ts FFT primitives inside the suite. Both inserts operate independently of note correction. The tests use synthetic signals and leave real vocal quality open.

## Repair and Production trace

Inspected public/worklets/vocal.js, src/vocal/audio.ts and model.ts. No independent Breath Control or DeClick slot was found. The existing suite Denoise gate does not interpolate isolated samples. PluginCatalog delegates to Catalog. MixerInspector currently edits native controls. sharedArrangement maps jdRack and jdSuite into dawRouting. Preserve separate classic slots.

## Catalog reconciliation and export verification

The initial six suite IDs were Key, Clean, Space, Echo, Grid and Guard. PluginCatalog has four classic track IDs and four clip actions. Tune X occurs in both. The union is 13 identifiers, including actions. There are now 57 IDs in spec.ts including the six originals. Adding the seven classic or clip IDs gives 64 distinct catalog identifiers. Ten inspection views and the existing mix planner are not additional insert IDs. A headline of 75 independent plug-ins would be misleading.

ProductionRack updates MixerChannel.jdRack or the master in channel zero. jdClassicSlots reserves linked classic positions. jdSourceId links external keys to the same track across the two routing adapters. Both route builders use suiteGraph. VocalAudio.renderMix renders at 48 kHz. DawAudioEngine.exportArrangementWav renders at 44.1 kHz. Compare output level and timing across full mixers, not raw bytes at different sample rates. scripts/verify-extension-routing.test.mjs separately compares routing adapters at an identical 48 kHz with the same master. scripts/verify-suite-exports.test.mjs exercises actual exports, the shared live processor, MIDI and controls in Chromium.

## Processor timing on the development host

Run node --import tsx scripts/profile-suite-extensions.ts. Node 24, one warmup, median of three single second CPU loops in milliseconds of wall time. One processor group at a time. This does not measure browser callback deadlines or hardware round trips.

| Group | Slots | 44.1 kHz | 48 kHz | 96 kHz |
| --- | --- | --- | --- | --- |
| Vocal | 6 | 31 | 37 | 74 |
| Creative | 13 | 71 | 85 | 174 |
| Mastering | 7 | 70 | 80 | 153 |
| Local DSP and legacy after FIR update | 9 | 58 | 65 | 128 |

## Speech repair strength

Run node --import tsx scripts/measure-speech-repair.mjs on a host with FFmpeg and the flite filter. This optional development check generates one synthetic utterance and deterministic additive noise. It measures scale invariant signal to distortion ratio against clean synthesized speech. Higher is better for this signal. The example is not evidence about real singers or music.

| Input SNR | Dry | 25% | 50% | 75% | 100% |
| --- | --- | --- | --- | --- | --- |
| 0 | 0.01 | 1.96 | 4.37 | 7.07 | 8.62 |
| 5 | 4.99 | 7.07 | 9.53 | 11.90 | 12.42 |
| 10 | 10.01 | 11.97 | 13.82 | 14.70 | 13.84 |
| 20 | 20.01 | 20.77 | 19.35 | 17.04 | 14.82 |

Chose a conservative 25% initial stereo repair blend because full suppression damaged the cleaner test. This control does not affect the separate center extraction or harmonic separation modes.


## Controlled stem experiment, 20 December 2026

Run `node --import tsx scripts/measure-stems.mjs /path/to/AlbertKader_Whiptails` with FFmpeg. Use the six Opus files named in the script from [Albert Kader, Whiptails via waveform playlist](https://github.com/naomiaro/waveform-playlist/tree/abc0e5679e82f535162e1996978ed456d06d8247/website/static/media/audio/AlbertKader_Whiptails). [Source credits](https://github.com/naomiaro/waveform-playlist/blob/abc0e5679e82f535162e1996978ed456d06d8247/website/src/components/AudioCredits.tsx) identify Cambridge Music Technology and CC BY 4.0. No recordings distributed. Decode mono at 48 kHz, normalize each stem to 0.04 RMS. Place kick left and snare right. Put bass left and synth right or both in the center. Add the same vocal to both channels. Reference is exactly the constructed backing scaled by 0.6. Metric is projected target energy divided by residual energy in dB before WAV quantization, higher is better.

| Vocal | Bass and synth | Mono mix | Stereo center | Matched subtraction |
| --- | --- | ---: | ---: | ---: |
| Dry | Panned | 0.04 | 12.12 | 51.95 |
| Wet | Panned | 0.08 | 10.69 | 96.07 |
| Dry | Center | −4.02 | −2.35 | 44.20 |
| Wet | Center | −3.94 | −2.35 | 55.92 |

One recording with controlled remixes. Same source reference is an ideal cancellation test. Unknown mastering, timing drift, vocal correlation with backing and centered instruments can cause leakage. Wet is an effects stem, not a measured room response. No evidence of independent instrument identification or general vocal extraction.

### Time offset stress test

The final five score columns of measure-stems.mjs use backing delays of 0, 1, 12, 48 and 240 samples at 48 kHz. Before correction a 48 sample offset reduced the four subtraction scores to 0.24, −3.91, 0.29 and −3.82 dB respectively. With compensation they were 51.95, 44.20, 96.04 and 55.92 dB. The worker searches up to 480 samples in either direction, checks the candidate over the entire input and uses zero padding at missing edges. The synthetic regression covers both signs at the search limit. No tempo correction, drift tracking, or guarantee for repeating passages. Keep the two exports aligned and of identical duration.

## Adaptive measurements after f6a8537

Run `node --import tsx scripts/measure-adaptive.mjs /path/to/AlbertKader_Whiptails` on the same six files credited above. Mono at 48 kHz, peak normalized. Apply default settings separately. DeClip threshold 0.8 on artificially hard clipped copies. Positive improvement means lower squared error relative to unclipped input. Master RMS and sample peak in dBFS, last two columns are whole file RMS changes in dB. These level changes do not quantify subjective quality or isolated room suppression.

| Input | DeClip improvement dB | Master RMS | Master peak | EQ | DeReverb |
| --- | ---: | ---: | ---: | ---: | ---: |
| Kick | 0.52 | −15.40 | −1.07 | −1.77 | −0.57 |
| Snare | 7.37 | −26.97 | −1.00 | 0.17 | −0.93 |
| Bass | 4.19 | −18.48 | −1.00 | −2.05 | −1.59 |
| Synth | 8.43 | −18.38 | −1.43 | 0.19 | −0.75 |
| Dry vocal | 2.89 | −21.14 | −1.00 | 0.19 | −0.47 |
| Wet vocal | 3.15 | −20.08 | −1.00 | 0.18 | −0.56 |

The RMS target is bounded by the adjustment range and sample ceiling. PeakGuard remains the true peak path. Tests at 24, 44.1, 48 and 96 kHz cover signed stereo, pure tones, peak recovery, tail attenuation and sustained notes. DeClip skips long or nonflat overloads. Its test fixture now supplies a descending positive flank after the flat top to distinguish clipping from a discontinuity.

## Browser and reflection checks

Chromium with a two second stereo probe in OfflineAudioContext, DeClip → DeReverb → Adaptive EQ → Auto Master, compared with successive Float32 buffers through Processor. At 24, 44.1, 48 and 96 kHz the largest observed absolute sample difference was zero. Maximum output was 0.891251 on every run. The regression permits 0.000001 absolute error. This measures rendering, not real device latency.

measure-adaptive.mjs adds 96 reproducible synthetic reflections to the dry vocal and synth, starting at 24 ms with aggregate reflection RMS half the source RMS. Below is the reduction in squared error against the original in dB using default DeReverb.

| Source | 250 ms | 600 ms | 1200 ms |
| --- | ---: | ---: | ---: |
| Dry vocal | 1.35 | 1.99 | 1.97 |
| Synth | 0.72 | 0.84 | 0.68 |

No physical room measurement. The local browser enumerated no media devices, and the host exposed no sound device. A running AudioContext reported 44.1 kHz and 10 ms base latency. That figure is not a loopback measurement.
