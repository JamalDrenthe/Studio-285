# DSP source registry

Reviewed 19 December 2026. Four of 62 proposed devices have implementation notes. The other 58 entries in dsp-registry.json remain candidates. References document related mathematics. No source code, assets or dependencies were imported from them. The review does not grant permission to redistribute their content or certify commercial rights for the entire project. Check licenses separately before importing any implementation.

The local source is src/suite/basicDSP.ts at 97dfd50. Shared processing uses Processor.run in src/suite/dsp.ts. See fields and presets in src/suite/spec.ts for allowed ranges. All four use linear wet interpolation y=x+(wet-x)*mix/100. Modulation advances by 2*pi*rate/sampleRate radians per frame, wrapping at 2*pi. The oscillator continues outside a selected range. A disabled device passes the input through. No additional buffer latency or effect tail is requested. Costs below describe operations, not benchmarks.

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

## Reproduction

Run bun run lint, bun run build and npm test with the browser dependencies specified in .github/workflows/studio.yml. The numerical tests are in scripts/basic-dsp.test.ts. The Chromium render checks both channels with scripts/verify-basic-worklet.test.mjs. The linked session test is in src/utils/sharedArrangement.test.ts. Check real hardware, export parity and audible discontinuities separately.
