# DSP source registry

Updated 20 December 2026. All 62 planned entries have scope notes in dsp-registry.json. The first section describes the initial sixteen. Later sections document the additional processors, workers and limitations. References document related mathematics. The new file repair worker uses an existing WASM package with its redistribution notice. No model downloads are performed at runtime beyond loading the packaged asset. The review does not grant permission to redistribute their content or certify commercial rights for the entire project. Check licenses separately before importing any implementation.

The local sources are src/suite/basicDSP.ts, src/suite/mixingDSP.ts, src/suite/vocalDSP.ts and src/suite/voiceShift.ts. Shared processing uses Processor.run in src/suite/dsp.ts. See fields and presets in src/suite/spec.ts for allowed ranges. All sixteen use linear wet interpolation y=x+(wet-x)*mix/100. Modulation advances by 2*pi*rate/sampleRate radians per frame, wrapping at 2*pi. The oscillator continues outside a selected range. A disabled device passes the input through. Saturator reports 15 samples of delay. Multiband reports a variable delay and filter tail as described below. Costs below describe operations, not benchmarks.

## JD Clipper

[Csound manual contributors](https://csound.com/manual/opcodes/clip/) covers the underlying technique. Hard clamp or smooth tanh saturation uses drive, ceiling, mode, mix.

C = 10^(ceiling/20), z = x * 10^(drive/20) / C. Wet = C * clamp(z,-1,1) or C * tanh(z).

Two clamps or two tanh calls per stereo frame. Gain coefficients refresh every 32 frames. No oversampling. Aliasing possible. Only the wet sample is bounded. The Csound normalized piecewise tanh variant differs from our smooth curve.

## JD Stereo

[Hack Audio](https://hackaudio.com/tutorial-courses/learn-audio-programming-table-of-contents/digital-signal-processing/stereo-audio/mid-side-processing/ms-decoding/) covers the underlying technique. Mid and side scaling uses width, mix.

M=(L+R)/2, S=(L-R)/2. Wet=(M+w*S,M-w*S), w=width/100.

Sums, differences and scalar multiplies. Width above 100% can raise peaks. Mono summing discards the side channel. No independent balance control.

## JD Tremolo

[Tamara Smyth, UC San Diego](https://musicweb.ucsd.edu/~trsmyth/am171/Amplitude_Modulation.html) covers the underlying technique. Unipolar amplitude modulation uses rate, depth, mix.

Wet=x*(1-depth/100*(1+sin(phase))/2). Both channels share one gain.

One sine per stereo frame. Free running from processor start. No tempo sync. Full depth can mute the signal periodically.

## JD AutoPan

[W3C Audio Working Group](https://www.w3.org/TR/2026/WD-webaudio-1.1-20260922/#panning-algorithm) covers the underlying technique. Sinusoidal equal power balance with unity center uses rate, depth, mix.

p=sin(phase)*depth/100, a=(p+1)*pi/4. Wet=sqrt(2)*(L*cos(a),R*sin(a)).

One oscillator and two trigonometric gain evaluations per frame. Uses the mono equal power law scaled to unity at center on separate channels. No crossfeed. Extreme gain can reach +3.01 dB. This differs from native stereo panning.

## JD Parametric EQ

[Robert Bristow-Johnson, Audio EQ Cookbook](https://www.w3.org/TR/audio-eq-cookbook/) provides the mathematical reference. A=10^(gain/40), w=2*pi*min(f/Fs,0.49), alpha=sin(w)/(2Q). Divide b=[1+alpha*A,-2*cos(w),1-alpha*A] and a=[1+alpha/A,-2*cos(w),1-alpha/A] by a[0].

Controls include lowHz, lowQ, lowGain, midHz, midQ, midGain, highHz, highQ, highGain, out, mix. Three stereo biquad sections. Cache unchanged coefficients. Peaking sections only. Only band gains, output and mix are automated. High boosts require headroom. No separate ring out buffer.

## JD Compressor

[Dimitrios Giannoulis, Michael Massberg and Joshua D. Reiss](https://www.eecs.qmul.ac.uk/~josh/documents/2012/GiannoulisMassbergReiss-dynamicrangecompression-JAES2012.pdf) provides the mathematical reference. Peak follows max(abs(L),abs(R)) with exp(-1000/(Fs*timeMs)). For excess x in dB and knee K, D=max(x,0) outside the knee, D=(x+K/2)^2/(2*K) within it. Gain in dB=(1/ratio-1)*D+out.

Controls include threshold, ratio, knee, attack, release, out, mix. One linked envelope and gain computation per stereo frame. Log and exponential above knee onset. No lookahead, no sidechain input or true peak ceiling. Ratio, threshold, output and mix support automation.

## JD Gate

[Apple, Logic Pro gate control reference](https://support.apple.com/en-lb/guide/logicpro/lgcef1bec259/mac) covers the underlying concept. Open above 10^(threshold/20). Count down hold below 10^((threshold-hysteresis)/20). Smooth gain toward unity or 10^(-minimum/20) with coefficient 1-exp(-1000/(Fs*timeMs)).

Controls include threshold, hysteresis, minimum, attack, hold, release, mix. Linked stereo peak, threshold comparisons, one envelope per frame. No external key or lookahead. Hold counts frames below the closing threshold, pausing in the hysteresis band. Only threshold and mix support automation.

## JD Saturator

[Elementary Audio, waveshaping reference](https://www.elementary.audio/docs/tutorials/distortion-saturation-wave-shaping) covers the underlying concept. k=10^(drive/20)-1. Shape f(x)=tanh(k*x)/tanh(k) with identity at k=0. Filter the residual f(x)-x at double rate, add aligned dry signal and apply wet output gain before mixing.

Controls include drive, out, mix. Two symmetric 31 tap halfband FIR stages and four tanh calls per stereo frame at nonzero drive. 15 samples of reported latency. Aliasing reduced, still possible. No peak limiter. Drive, output and mix support automation.

The Saturator uses a Blackman windowed sinc with a direct center phase and a symmetric interpolation phase. See [Neil Robertson on halfband decimation](https://www.dsprelated.com/blogimages/NeilRobertson/Cascaded_Multiplierless_Halfband_Decimators.pdf) for design context. At 48 kHz, a one second 10 kHz sine with peak 0.5 through Drum Crunch produced an 18 kHz component at minus 15.95 dBc before filtering and minus 51.58 dBc after. This test measures one alias frequency only.

## JD Transient

[SPL, Transient Designer 2 control reference](https://spl.audio/wp-content/uploads/transient_designer_2_9946_manual.pdf#page=10) provides design context. Fast and slow followers track max(abs(L),abs(R)) using 1-exp(-1000/(Fs*ms)). Onset=max(0,fast-slow)/max(fast,1e-6). Wet gain in dB=sustain+(punch-sustain)*onset+out.

Controls include punch, sustain, windowMs, release, out, mix. Two one pole followers, one shared stereo gain per sample. Broadband. Fast attack and release are fixed at 0.5 and 8 ms. Window and release control the slow follower. No lookahead or peak limiting.

## JD Dynamic EQ

[Robert Bristow-Johnson, Audio EQ Cookbook](https://www.w3.org/TR/audio-eq-cookbook/) provides design context. w=2*pi*min(f/Fs,0.49), alpha=sin(w)/(2Q). Divide b=[alpha,0,-alpha] and a=[1+alpha,-2*cos(w),1-alpha] by a[0]. Track the stereo band peak with attack and release. Gain in dB=sign(range)*min(abs(range),max(0,levelDb-threshold)*(1-1/ratio)). Add (10^(gain/20)-1)*band to dry before wet output trim.

Controls include frequency, q, threshold, ratio, rangeDb, attack, release, out, mix. One stereo biquad and linked envelope. Logarithm and gain conversion above threshold. One band per insert. No external sidechain. Center and Q are static during playback. Positive range may increase peaks.

The [FabFilter dynamic EQ guide](https://www.fabfilter.com/help/pro-q/using/dynamic-eq) describes dynamic band controls. This implementation uses a fixed bandpass filter with variable parallel gain. The transient detector uses one normalized envelope difference. Neither implementation aims to reproduce a commercial processor exactly.

## JD Multiband

[Steven W. Smith, The Scientist and Engineer’s Guide to Digital Signal Processing](https://www.dspguide.com/CH15.PDF) provides design context. For each split f, N=max(2,round(0.319*Fs/f)). Apply four length N moving averages. Align the upper and lower filters to D=2*(Nlow-1) frames. Bands are low, upper minus low, and delayed input minus upper. Sum the individually compressed and trimmed bands. Mix with the delayed input.

Controls include splitLow, splitHigh, lowThreshold, lowRatio, lowGain, midThreshold, midRatio, midGain, highThreshold, highRatio, highGain, attack, release, out, mix. 16 running averages and three stereo compressors per frame. Delay and storage depend on the lower split. Broad transitions and approximate split frequencies due to integer windows. Shared attack and release. Split points fixed during playback. Unequal processing may cause pre ringing. Default delay at 48 kHz is 120 frames. Tail allowance after delay compensation is 0.638/splitLow seconds.

## JD Channel Strip

[Robert Bristow-Johnson, Audio EQ Cookbook](https://www.w3.org/TR/audio-eq-cookbook/) provides design context. Wet=outputGain*compressor(EQ(inputGain*x)). Internal stages use unity trim and full mix. Interpolate once with the original input.

Controls include input, lowGain, midHz, midQ, midGain, highGain, threshold, ratio, knee, attack, release, out, mix. One ParametricEQ and one StereoCompressor per insert, state allocated on construction. Fixed 150 Hz and 8 kHz peaking sections with Q=1. Mid center and Q adjustable. No lookahead or limiting. Existing mixer settings remain independent.

For Multiband see also [spectral inversion](https://dspguide.com/ch14/5.htm). This design supersedes the preliminary Linkwitz Riley candidate to preserve the original waveform at neutral settings after delay compensation. Channel Strip reuses the JD Compressor described above.

## JD Vocal Rider

[Csound manual contributors](https://csound.com/manual/opcodes/rms/) provides DSP background. Smooth each squared channel with coefficient 1-exp(-1/(0.04*Fs)). Divide target amplitude by the larger RMS, clamp the correction to the boost and cut bounds and smooth gain with coefficient 1-exp(-1000/(timeMs*Fs)). Return toward unity below the floor or after 15 ms of quiet.

Controls include targetDb, maxBoost, maxCut, floorDb, attack, release, out, mix. Two power followers, shared square root, bounded gain and smoothing per stereo frame. No voice classification, instrumental reference or peak limiting. Loud background sound can affect the detector. Target, output and mix are automatable.

## JD Doubler

[Julius O. Smith III, Physical Audio Signal Processing](https://www.dsprelated.com/freebooks/pasp/Fractional_Delay_Filters.html) provides DSP background. Delay times in ms are base+drift*sin(phase) and base+offset-drift*sin(phase). Phase increments by 2*pi*rate/Fs per frame. Read both channels separately from the shared stereo ring. Tail budget is base+offset+drift+1 ms.

Controls include delayMs, spreadMs, driftMs, rate, out, mix. Two interpolated reads and one shared sinusoid per stereo frame. Buffer allocated at construction. Synthetic double, no independent take. Mono summing can introduce comb filtering. Rate, output and mix are automatable. Selections exclude earlier audio and fade to dry at the end.

Both vocal effects retain the dry path and use a five millisecond selection fade. See scripts/vocal-dsp.test.ts for signal tests.

## JD Formant

[Julius O. Smith III, Spectral Audio Signal Processing](https://www.dsprelated.com/freebooks/sasp/Spectral_Envelope_Examples.html) provides DSP background. Smooth summed channel power E twice across frequency with a box filter. For semitone shift s, interpolate E at k/2^(s/12). Scale bin k by the square root of shifted over original power with a relative floor, bounded between 0.25 and 4. Blend by strength and taper near DC and above 7.5 kHz.

Controls include formant, smoothingHz, strength, out, mix. Four 1024 point FFTs per 256 stereo frames, two linear power smoothing passes, preallocated state. 1024 sample latency. Estimated envelope only. Cannot synthesize absent harmonics. Large changes can color sibilants and smear transients. Formant, strength, output and mix support automation.

## JD Vocal Transformer

[Gary Scavone, McGill University, Pitch Shifting](https://caml.music.mcgill.ca/~gary/307/week5/node11.html) provides DSP background. Pitch ratio R=2^(transpose/12). Advance a wrapping phase by (1-R)/span. Read two taps half a cycle apart with complementary raised cosine gains. Sample the shifted spectrum envelope at k*R/2^(formant/12) to compensate the pitch change at full strength.

Controls include transpose, formant, smoothingHz, strength, out, mix. Formant processing plus two interpolated stereo reads over a 40 ms span. Nominal latency of 1024 samples plus 20 ms. Pitch is static per render. Strength controls envelope correction. Large shifts may introduce modulation, aliasing or grain artifacts. No claim of naturalness on real takes.

Both effects use the existing sine window, FFT and 256 sample hop. The suite compensates dry timing, applies selection fades and budgets the tail using the render sample rate. Real vocal intelligibility, latency on physical interfaces and performance across devices still need evaluation.

## Reproduction

Run bun run lint, bun run build and npm test with the browser dependencies specified in .github/workflows/studio.yml. The numerical tests are in scripts/basic-dsp.test.ts and scripts/mixing-dsp.test.ts. The Chromium render checks both channels with scripts/verify-basic-worklet.test.mjs. The linked session test is in src/utils/sharedArrangement.test.ts. Check real hardware, export parity and audible discontinuities separately.

## Vocal · vocalRepair.ts

* Breath Control. Linked 10 ms power and 2.5 kHz high pass power ratio qualify quiet bright passages. Smooth attenuation over 5 and 60 ms. Heuristic, may affect fricatives.
* DeClick. One sample lookahead. Replace isolated extrema with the mean of similar neighbors.
* DePlosive. Linked low band peak triggers smooth subtraction of a one pole low pass.
* Vocoder. Eight logarithmically spaced resonant bands modulate matching saw carrier bands with rectified envelopes.
* Vocal Align. Manual positive time offset using fractional delay. No automatic reference alignment.
* Vocal Exciter. Add scaled tanh of the high pass residual.

Independent math in src/suite/vocalRepair.ts. No new dependencies, model weights or third party code. Controls and presets in spec.ts.

## Creative · creativeDSP.ts

* Chorus. Stereo sine modulated fractional taps at 18 ms, mixed with dry.
* Flanger. Short swept comb with bounded feedback at 3 ms.
* Phaser. Four cascaded first order allpasses summed with dry.
* Vibrato. Sinusoidal delay variation around 4 ms.
* Distortion. Biased arctangent waveshaping with DC offset subtraction.
* Bitcrusher. Sample hold with signed uniform quantization.
* Filter. One pole exponential low pass or complementary high pass.
* Ring Mod. Multiplication by a sinusoidal oscillator.
* Frequency Shifter. Windowed 63 tap Hilbert transformer with delayed in phase signal and complex rotation.
* Granular. Two staggered Hann weighted read heads with interval set by pitch ratio.
* Shimmer. Octave grain pair in a damped delay feedback loop.
* Resonator. Fractional comb with gain capped at 0.95.
* LoFi. Low pass after sample hold quantization.

Independent math in src/suite/creativeDSP.ts. No new dependencies, model weights or third party code. Controls and presets in spec.ts.

## Mastering · masterDSP.ts

* Master EQ. Three shared parametric bands with mastering defaults.
* Linear Phase EQ. Symmetric 127 tap Hann windowed sinc with complementary high band and 63 samples group delay.
* Master Compressor. Shared linked stereo compressor with slower attack and low ratio.
* Maximizer. Instantaneous linked sample ceiling with exponential recovery. No true peak guarantee.
* Multiband Stereo. Split the side signal into complementary bands and scale independently before reconstruction.
* Harmonic Exciter. Add a saturating high band residual with linear component removed.
* Dither. Seeded triangular dither at one quantization step peak amplitude before rounding. Use as final insert.

Independent math in src/suite/masterDSP.ts. No new dependencies, model weights or third party code. Controls and presets in spec.ts.

## Local inspection

* Spectrum. 96 sine window FFT frames with 1024 samples, strongest channel.
* Loudness. Stereo RMS and gated LUFS for the measured interval. See the follow up review.
* Oscilloscope. Up to 512 samples near maximum block energy.
* Vectorscope. Side versus mid trajectory near maximum block energy.
* Phase Meter. Normalized cross product over capture.
* Reference. Overlay magnitude spectra with RMS offset. No audio switching.
* Tuner. Normalized autocorrelation peaks, A4 at 440 Hz.
* Spectrogram. 96 time slices by 64 pooled frequency bands.
* Sample Match. Pairwise cosine similarity of FFT magnitude vectors. No database retrieval.
* Mix Assistant. Rule based peak, phase and bass checks. No learned model.

## Local DSP · adaptiveDSP.ts

* Master AI. Rule based RMS gain matching with linked sample ceiling and 100 ms gain recovery. No trained master model.
* Stem Separator. Mid or stereo residual. The two outputs recombine exactly. No instrument recognition.
* Audio Restore. Remove slow DC drift and attenuate low energy material below a soft floor.
* DeReverb. Compare short and long stereo peak envelopes in two bands to attenuate decays. This can affect sustained music.
* DeClip. Interpolate flat runs of 2 to 62 samples with both boundary slopes and 64 samples of compensated latency. May exceed unity.
* AI EQ. Adaptive low and high shelves using stereo energy ratios. No trained model.
* Voice Isolate. Band limited mid with adjustable side rejection. Centered instruments remain.
* Smart Dynamics. Short RMS target follower with bounded boost, cut and silence hold.

Independent math in src/suite/adaptiveDSP.ts. No new dependencies, model weights or third party code. Controls and presets in spec.ts.

## Legacy · adaptiveDSP.ts

* Legacy Vocal Rack. Approximate JD vocal stages using the existing peaking filters, side split and rumble high pass. Does not enable the classic track chain.

Independent math in src/suite/adaptiveDSP.ts. No new dependencies, model weights or third party code. Controls and presets in spec.ts.

AI Mix uses the existing local review path in Production. No cloud requests initiated in verification. The local DSP group does not supply trained source separation, voice identification, or mastering models. Legacy references src/vocal/model.ts controls and reuses PeakBand. Verify against existing offline presets before claiming parity.

## Follow up reference review

Reference mathematics only. No external code, text or assets included. The stereo loudness worker uses Annex 1 filter parameters at 48 kHz, a bilinear rate transformation and dual gating. Calibration tests cover a 997 Hz signal and suppression of quiet blocks. Not a complete EBU compliance suite. RMS remains visible independently. The EBU reference concerns meter validation. The other references support modulation, biquads, overlapping windows and Hilbert filtering, not equivalence to any commercial product.

* https://www.itu.int/dms_pubrec/itu-r/rec/bs/R-REC-BS.1770-5-202311-I!!PDF-E.pdf
* https://tech.ebu.ch/docs/tech/tech3341.pdf
* https://www.dsprelated.com/freebooks/pasp/Flanging.html
* https://www.w3.org/TR/audio-eq-cookbook/
* https://www.dsprelated.com/freebooks/sasp/Overlap_Add_OLA_STFT_Processing.html
* https://www.dsprelated.com/freebooks/sasp/Filtering_Windowing_Ideal_Hilbert_Transform.html

Vocal Align now supports both offset directions. Correlate positive energy changes in 1 ms bins across the first eight seconds. Reject weak and ambiguous peaks. Apply one reviewed shift within 150 ms in either direction. A negative offset reserves rack latency for the advance. The alignment worker compares first channels and works on file starts. It does not time warp individual syllables.

## Offline speech and separation

The existing @sapphi-red/web-noise-suppressor 0.4.2 package supplies rnnoise.wasm. Compared with dist/rnnoise.wasm from @shiguredo/rnnoise-wasm 2022.2.0. Both SHA256 values were 8b60a2ab88fdae2d1a9f940249d0eb072f28ba8e796f7304347b4e07839c8853. Consulted the distribution README, frame interface and https://github.com/shiguredo/rnnoise/blob/master/COPYING for the WASM license. Included that binary notice in public/NOTICE-rnnoise.txt. No wrapper code copied. The worker calls the binary directly on 48 kHz samples at signed PCM scale. A fresh state is used per channel. Model quality on singing and music is not established.

Harmonic separation uses a local implementation of linked power medians, complementary residual and the existing windowed FFT. Related method: Derry FitzGerald, Harmonic/Percussive Separation Using Median Filtering, DAFx 2010, https://www.audiolabs-erlangen.de/resources/aps-w23/papers/2010_FitzGerald_HarmonicPercussiveSep_DAFx.pdf . No external implementation included. A file is limited to 90 seconds, two channels and 64 MB. Both outputs receive the same peak protection before 16 bit WAV encoding.

Vocal AutoBalance reuses the existing localMixPlan on up to eight seconds of loaded material per active track before inserts. Sample Match ranks up to 24 local files using magnitude cosine similarity. No learned embedding or remote service.

## Legacy follow up

The early side width approximation is retired. Heavy & Wide follows the repository frequency response. LegacyInsert applies partitioned convolution using the existing filter data and a stereo complex FFT. Mackie uses the existing 12 kHz constant Q parameterization. The original implementation and public notice both specify the MIT license. scripts/legacy-parity.test.ts checks against processChain using the repository defaults at full strength. The SpitClear source curve is itself approximate.
