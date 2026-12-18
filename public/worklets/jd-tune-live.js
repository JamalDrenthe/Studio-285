// JD Tune X · Low-latency real-time YIN pitch detector + pitch-synchronous overlap-add shifter + 4-voice harmony
// Zero allocations inside process(); all buffers pre-allocated in constructor.

const SCALE_PRESETS = {
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  melodicMinor: [0, 2, 3, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  majorPentatonic: [0, 2, 4, 7, 9],
  minorPentatonic: [0, 3, 5, 7, 10],
  blues: [0, 3, 5, 6, 7, 10],
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

class DualTapShifter {
  constructor(bufSize) {
    this.size = bufSize;
    this.mask = bufSize - 1;
    this.buf = new Float32Array(bufSize);
    this.write = 0;
    this.phase = 0;
    this.ratio = 1;
    this.grain = 960;
  }
  reset() {
    this.buf.fill(0);
    this.write = 0;
    this.phase = 0;
    this.ratio = 1;
  }
  processSample(x, targetRatio, grainSamples) {
    const size = this.size;
    const mask = this.mask;
    const buf = this.buf;
    buf[this.write] = x;

    // Smooth ratio to prevent clicks
    this.ratio += (targetRatio - this.ratio) * 0.015;
    this.grain += (grainSamples - this.grain) * 0.005;
    const g = this.grain < 256 ? 256 : this.grain > size * 0.45 ? size * 0.45 : this.grain;

    // Advance phasor according to (1 - ratio) / grain
    let ph = this.phase + (1 - this.ratio) / g;
    ph -= Math.floor(ph);
    this.phase = ph;

    const ph2 = ph >= 0.5 ? ph - 0.5 : ph + 0.5;
    const d1 = ph * g + 2;
    const d2 = ph2 * g + 2;

    const w1 = 0.5 - 0.5 * Math.cos(2 * Math.PI * ph);
    const w2 = 0.5 - 0.5 * Math.cos(2 * Math.PI * ph2);

    const r1 = this.write - d1;
    const i1 = Math.floor(r1);
    const f1 = r1 - i1;
    const s1 = buf[i1 & mask] * (1 - f1) + buf[(i1 + 1) & mask] * f1;

    const r2 = this.write - d2;
    const i2 = Math.floor(r2);
    const f2 = r2 - i2;
    const s2 = buf[i2 & mask] * (1 - f2) + buf[(i2 + 1) & mask] * f2;

    this.write = (this.write + 1) & mask;
    return s1 * w1 + s2 * w2;
  }
}

class Biquad {
  constructor() {
    this.b0 = 1; this.b1 = 0; this.b2 = 0;
    this.a1 = 0; this.a2 = 0;
    this.z1 = 0; this.z2 = 0;
  }
  reset() { this.z1 = 0; this.z2 = 0; }
  setPeaking(fs, freq, q, gainDb) {
    const f = clamp(freq, 20, fs * 0.45);
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * f) / fs;
    const alpha = Math.sin(w0) / (2 * Math.max(0.1, q));
    const cosw = Math.cos(w0);
    const b0 = 1 + alpha * A;
    const b1 = -2 * cosw;
    const b2 = 1 - alpha * A;
    const a0 = 1 + alpha / A;
    const a1 = -2 * cosw;
    const a2 = 1 - alpha / A;
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0;
    this.a1 = a1 / a0; this.a2 = a2 / a0;
  }
  setHighpass(fs, freq, q = 0.707) {
    const f = clamp(freq, 18, fs * 0.45);
    const w0 = (2 * Math.PI * f) / fs;
    const alpha = Math.sin(w0) / (2 * Math.max(0.1, q));
    const cosw = Math.cos(w0);
    const a0 = 1 + alpha;
    this.b0 = ((1 + cosw) / 2) / a0;
    this.b1 = (-(1 + cosw)) / a0;
    this.b2 = ((1 + cosw) / 2) / a0;
    this.a1 = (-2 * cosw) / a0;
    this.a2 = (1 - alpha) / a0;
  }
  setLowpass(fs, freq, q = 0.707) {
    const f = clamp(freq, 40, fs * 0.45);
    const w0 = (2 * Math.PI * f) / fs;
    const alpha = Math.sin(w0) / (2 * Math.max(0.1, q));
    const cosw = Math.cos(w0);
    const a0 = 1 + alpha;
    this.b0 = ((1 - cosw) / 2) / a0;
    this.b1 = (1 - cosw) / a0;
    this.b2 = ((1 - cosw) / 2) / a0;
    this.a1 = (-2 * cosw) / a0;
    this.a2 = (1 - alpha) / a0;
  }
  process(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

class JdTuneLiveProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.fs = sampleRate;
    this.disposed = false;

    // Analysis window: 1024 samples (~21.3ms at 48kHz), hop 256 (~5.3ms)
    this.winSize = 1024;
    this.halfWin = 512;
    this.hopSize = 256;
    this.ring = new Float32Array(this.winSize);
    this.ringPos = 0;
    this.hopCount = 0;
    this.yinBuf = new Float32Array(this.halfWin);
    this.frameBuf = new Float32Array(this.winSize);

    // Dry delay compensation buffer (matches lead shifter nominal delay)
    this.dryDelayBuf = new Float32Array(2048);
    this.dryDelayWrite = 0;

    // Lead pitch shifter + formant filter + classic presence filter
    this.leadShifter = new DualTapShifter(8192);
    this.formantFilter1 = new Biquad();
    this.formantFilter2 = new Biquad();
    this.classicFilter = new Biquad();
    this.classicFilter.setPeaking(this.fs, 3200, 1.1, 2.2);

    // 4 Harmony voices + bus EQ + gate
    this.hShifters = [
      new DualTapShifter(8192),
      new DualTapShifter(8192),
      new DualTapShifter(8192),
      new DualTapShifter(8192),
    ];
    this.hEnv = new Float32Array(4);
    this.hDelayBufs = [
      new Float32Array(4096),
      new Float32Array(4096),
      new Float32Array(4096),
      new Float32Array(4096),
    ];
    this.hDelayWrite = 0;
    this.hEqL = new Biquad();
    this.hEqR = new Biquad();
    this.hGateEnv = 1;
    this.hVoicePeaks = new Float32Array(4);

    // Detection & pitch tracking state
    this.detectedHz = 0;
    this.detectedMidi = 0;
    this.targetMidi = 0;
    this.currentMidi = 0;
    this.slowMidi = 0;
    this.lastValidTarget = -1;
    this.holdTimeSec = 0;
    this.unvoicedFrames = 0;
    this.status = 'no-pitch';
    this.vibratoPhase = 0;
    this.appliedCents = 0;
    this.smoothBypass = 0;
    this.midiTargetNote = -1;

    // Telemetry accumulator
    this.telFrames = 0;
    this.telInterval = Math.round(this.fs / 30);
    this.inPeak = 0;
    this.outPeak = 0;
    this.inRmsAcc = 0;
    this.inRmsCount = 0;

    // Default parameters (updated via port.postMessage)
    this.p = {
      bypass: false,
      classic: false,
      retuneSpeed: 20, // ms
      amount: 100, // 0..100
      flex: 0, // 0..100
      humanize: 0, // 0..100
      naturalVibrato: 0, // -12..12 (0 neutral)
      tracking: 50, // 0..100
      formantPreserve: true,
      formantShift: 0, // -12..+12 semitones (0 = 100%)
      transpose: 0, // -12..+12 st
      detuneCents: 0, // -100..+100 cents
      mix: 100, // 0..100
      lowHz: 110,
      highHz: 660,
      keyRoot: 0,
      scaleMode: 'chromatic',
      allowed: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      noteStates: new Uint8Array(128), // 0=on, 1=bypass, 2=remove
      // Create Vibrato
      vibEnabled: false,
      vibShape: 0, // 0=sine, 1=tri, 2=square
      vibRate: 5.5,
      vibDelay: 0.25,
      vibOnset: 0.25,
      vibDepth: 35, // cents
      // Harmony
      harmonyEnabled: false,
      harmonyIntervalMode: 'scale', // 'scale' | 'fixed'
      harmonyLevelDb: -3,
      harmonyWidth: 50, // 0..100
      harmonyNaturalize: 50,
      harmonyTransitionMs: 125,
      harmonyPitchVar: 8, // cents
      harmonyTimingVar: 12, // ms
      harmonyAttackMs: 45,
      harmonyReleaseMs: 180,
      harmonyEqEnabled: false,
      harmonyEqType: 'highpass', // 'highpass' | 'peaking' | 'lowpass'
      harmonyEqFreq: 180,
      harmonyEqQ: 1.0,
      harmonyEqGain: 0,
      harmonyGateEnabled: false,
      harmonyGateThreshDb: -50,
      voices: [
        { enabled: false, triggered: false, solo: false, mute: false, interval: 7, fixedSemi: 12, pan: 0, levelDb: -9, formant: 0 },
        { enabled: false, triggered: false, solo: false, mute: false, interval: 2, fixedSemi: 4, pan: -45, levelDb: -7, formant: 0 },
        { enabled: false, triggered: false, solo: false, mute: false, interval: 4, fixedSemi: 7, pan: 45, levelDb: -7, formant: 0 },
        { enabled: false, triggered: false, solo: false, mute: false, interval: -7, fixedSemi: -12, pan: 0, levelDb: -8, formant: 0 },
      ],
    };

    if (options?.processorOptions?.config) {
      this.applyConfig(options.processorOptions.config);
    }
    this.updateFilters();

    this.port.onmessage = ({ data }) => {
      if (!data) return;
      if (data === 'dispose' || data.type === 'dispose') {
        this.disposed = true;
        return;
      }
      if (data.type === 'reset') {
        this.leadShifter.reset();
        this.hShifters.forEach((s) => s.reset());
        this.unvoicedFrames = 20;
        this.detectedHz = 0;
        this.detectedMidi = 0;
        this.appliedCents = 0;
        this.status = 'no-pitch';
        return;
      }
      if (data.type === 'midiTarget') {
        this.midiTargetNote = typeof data.note === 'number' ? data.note : -1;
        return;
      }
      if (data.type === 'config' && data.config) {
        this.applyConfig(data.config);
        this.updateFilters();
      }
    };
  }

  applyConfig(cfg) {
    for (const k of Object.keys(cfg)) {
      if (k === 'noteStates' && cfg.noteStates) {
        for (let i = 0; i < 128; i++) this.p.noteStates[i] = cfg.noteStates[i] || 0;
      } else if (k === 'voices' && Array.isArray(cfg.voices)) {
        for (let i = 0; i < 4; i++) {
          if (cfg.voices[i]) Object.assign(this.p.voices[i], cfg.voices[i]);
        }
      } else if (cfg[k] !== undefined) {
        this.p[k] = cfg[k];
      }
    }
  }

  updateFilters() {
    const fShift = this.p.classic ? 0 : this.p.formantShift;
    if (Math.abs(fShift) > 0.05) {
      // Spectral tilt / vocal tract emphasis approximation without altering F0
      this.formantFilter1.setPeaking(this.fs, fShift > 0 ? 2400 : 520, 0.9, Math.abs(fShift) * 0.75);
      this.formantFilter2.setPeaking(this.fs, fShift > 0 ? 480 : 2600, 0.9, -Math.abs(fShift) * 0.65);
    } else {
      this.formantFilter1.setPeaking(this.fs, 1000, 1, 0);
      this.formantFilter2.setPeaking(this.fs, 2000, 1, 0);
    }
    if (this.p.harmonyEqEnabled) {
      if (this.p.harmonyEqType === 'highpass') {
        this.hEqL.setHighpass(this.fs, this.p.harmonyEqFreq);
        this.hEqR.setHighpass(this.fs, this.p.harmonyEqFreq);
      } else if (this.p.harmonyEqType === 'lowpass') {
        this.hEqL.setLowpass(this.fs, this.p.harmonyEqFreq);
        this.hEqR.setLowpass(this.fs, this.p.harmonyEqFreq);
      } else {
        this.hEqL.setPeaking(this.fs, this.p.harmonyEqFreq, this.p.harmonyEqQ, this.p.harmonyEqGain);
        this.hEqR.setPeaking(this.fs, this.p.harmonyEqFreq, this.p.harmonyEqQ, this.p.harmonyEqGain);
      }
    }
  }

  // Fast YIN detector with pre-allocated buffers
  detectPitch() {
    const N = this.winSize;
    const half = this.halfWin;
    const ring = this.ring;
    const frame = this.frameBuf;
    let p = this.ringPos;

    // Copy ring linearly + compute RMS and ZCR (for sibilant/breath protection)
    let energy = 0;
    let zcr = 0;
    let prev = 0;
    for (let i = 0; i < N; i++) {
      const s = ring[p];
      frame[i] = s;
      energy += s * s;
      if (i > 0 && ((s >= 0 && prev < 0) || (s < 0 && prev >= 0))) zcr++;
      prev = s;
      p++;
      if (p >= N) p = 0;
    }

    const rms = Math.sqrt(energy / N);
    const rmsDb = rms > 1e-6 ? 20 * Math.log10(rms) : -120;
    const zcrRate = zcr / N;

    // Silence or strong sibilance (s, t, k, breath): protect unvoiced consonants
    if (rmsDb < -52 || zcrRate > 0.24) {
      this.unvoicedFrames++;
      if (this.unvoicedFrames > 3) {
        this.detectedHz = 0;
        this.status = 'no-pitch';
      }
      return;
    }

    const minLag = Math.max(16, Math.floor(this.fs / Math.max(120, this.p.highHz)));
    const maxLag = Math.min(half - 2, Math.ceil(this.fs / Math.max(40, this.p.lowHz)));
    const yin = this.yinBuf;

    yin[0] = 1;
    let runningSum = 0;
    for (let tau = 1; tau <= maxLag; tau++) {
      let diff = 0;
      for (let i = 0; i < half; i++) {
        const d = frame[i] - frame[i + tau];
        diff += d * d;
      }
      runningSum += diff;
      yin[tau] = runningSum > 1e-12 ? (diff * tau) / runningSum : 1;
    }

    // Tracking 0..100 maps to YIN threshold 0.08..0.28 (lower tracking = stricter)
    const threshold = 0.08 + (this.p.tracking / 100) * 0.2;
    let bestTau = -1;
    let bestVal = 1;

    for (let tau = minLag; tau <= maxLag; tau++) {
      if (yin[tau] < threshold) {
        while (tau + 1 <= maxLag && yin[tau + 1] < yin[tau]) tau++;
        bestTau = tau;
        bestVal = yin[tau];
        break;
      }
      if (yin[tau] < bestVal) {
        bestVal = yin[tau];
        bestTau = tau;
      }
    }

    if (bestTau < minLag || bestVal > Math.min(0.45, threshold + 0.16)) {
      this.unvoicedFrames++;
      this.status = rmsDb > -40 ? 'uncertain' : 'no-pitch';
      if (this.unvoicedFrames > 4) this.detectedHz = 0;
      return;
    }

    // Parabolic interpolation around bestTau
    let betterTau = bestTau;
    if (bestTau > minLag && bestTau < maxLag) {
      const s0 = yin[bestTau - 1];
      const s1 = yin[bestTau];
      const s2 = yin[bestTau + 1];
      const denom = 2 * s1 - s2 - s0;
      if (Math.abs(denom) > 1e-9) {
        betterTau = bestTau + clamp((s2 - s0) / (2 * denom), -0.5, 0.5);
      }
    }

    const hz = this.fs / betterTau;
    if (hz < this.p.lowHz * 0.9 || hz > this.p.highHz * 1.1) {
      this.status = 'uncertain';
      return;
    }

    // Octave jump guard: reject sudden 1-frame octave jump unless sustained
    if (this.detectedHz > 0) {
      const r = hz / this.detectedHz;
      if ((r > 1.88 && r < 2.12) || (r > 0.47 && r < 0.53)) {
        if (bestVal > 0.1) {
          this.status = 'uncertain';
          return;
        }
      }
    }

    this.unvoicedFrames = 0;
    this.detectedHz = hz;
    this.status = bestVal <= threshold ? 'voice' : 'uncertain';

    // Convert Hz to MIDI relative to A4 detune
    const a4 = 440 * Math.pow(2, this.p.detuneCents / 1200);
    const midi = 69 + 12 * Math.log2(hz / a4);
    this.detectedMidi = midi;

    // Resolve target note
    const target = this.resolveTarget(midi);
    if (target === null) {
      // Bypassed note or empty scale -> follow input cleanly
      this.targetMidi = midi;
      this.appliedCents = 0;
      return;
    }

    if (Math.round(target) !== Math.round(this.targetMidi)) {
      this.holdTimeSec = 0;
      this.slowMidi = midi;
    } else {
      this.holdTimeSec += this.hopSize / this.fs;
    }
    this.targetMidi = target;
  }

  getScaleDegrees() {
    if (this.p.scaleMode === 'custom') return this.p.allowed;
    return SCALE_PRESETS[this.p.scaleMode] || SCALE_PRESETS.chromatic;
  }

  resolveTarget(midi) {
    // MIDI Target Notes override
    if (this.midiTargetNote >= 0 && this.midiTargetNote <= 127) {
      return this.midiTargetNote;
    }

    // Check closest chromatic note first for Bypass state
    const nearestChromatic = clamp(Math.round(midi), 0, 127);
    if (this.p.noteStates[nearestChromatic] === 1) {
      // Bypass note: pass through untouched
      return null;
    }

    const degs = this.getScaleDegrees();
    const root = this.p.keyRoot | 0;

    // Find closest allowed note (state === 0 and in scale)
    let bestNote = -1;
    let bestDist = 999;
    const lo = Math.max(0, Math.floor(midi) - 12);
    const hi = Math.min(127, Math.ceil(midi) + 12);
    for (let n = lo; n <= hi; n++) {
      if (this.p.noteStates[n] === 2) continue; // Removed
      if (this.p.noteStates[n] === 1) continue; // Bypassed
      const pc = (((n - root) % 12) + 12) % 12;
      let inScale = false;
      for (let i = 0; i < degs.length; i++) {
        if (degs[i] === pc) { inScale = true; break; }
      }
      if (!inScale) continue;
      let dist = Math.abs(midi - n);
      // Small hysteresis (0.12 semitone) favors previous valid target to avoid boundary chatter
      if (n === this.lastValidTarget) dist -= 0.12;
      if (dist < bestDist) {
        bestDist = dist;
        bestNote = n;
      }
    }

    if (bestNote < 0) return null;
    this.lastValidTarget = bestNote;
    return bestNote;
  }

  diatonicShift(baseMidi, voice) {
    if (this.p.harmonyIntervalMode === 'fixed') {
      return baseMidi + (voice.fixedSemi || 0);
    }
    const degs = this.getScaleDegrees();
    const root = this.p.keyRoot | 0;
    const steps = voice.interval | 0;
    if (!degs.length || steps === 0) return baseMidi;
    // Build scale around baseMidi
    const rounded = Math.round(baseMidi);
    let bestIdx = 0;
    let bestDist = 999;
    const scaleNotes = [];
    for (let n = Math.max(0, rounded - 36); n <= Math.min(127, rounded + 36); n++) {
      const pc = (((n - root) % 12) + 12) % 12;
      for (let i = 0; i < degs.length; i++) {
        if (degs[i] === pc) {
          const idx = scaleNotes.length;
          scaleNotes.push(n);
          const d = Math.abs(n - baseMidi);
          if (d < bestDist) { bestDist = d; bestIdx = idx; }
          break;
        }
      }
    }
    if (!scaleNotes.length) return baseMidi;
    const targetIdx = clamp(bestIdx + steps, 0, scaleNotes.length - 1);
    return scaleNotes[targetIdx] + (baseMidi - scaleNotes[bestIdx]);
  }

  process(inputs, outputs) {
    if (this.disposed) return false;
    const input = inputs[0];
    const output = outputs[0];
    if (!output || !output.length) return true;
    const outL = output[0];
    const outR = output[1] || output[0];
    const inL = input && input[0] ? input[0] : null;
    const inR = input && input[1] ? input[1] : inL;
    const len = outL.length;

    if (!inL) {
      outL.fill(0);
      if (outR !== outL) outR.fill(0);
      return true;
    }

    const dtBlock = len / this.fs;
    const p = this.p;

    // Feed ring buffer & run YIN every hopSize samples
    for (let i = 0; i < len; i++) {
      const mono = inR && inR !== inL ? 0.5 * (inL[i] + inR[i]) : inL[i];
      const absIn = Math.abs(mono);
      if (absIn > this.inPeak) this.inPeak = absIn;
      this.inRmsAcc += mono * mono;
      this.inRmsCount++;

      this.ring[this.ringPos] = mono;
      this.ringPos++;
      if (this.ringPos >= this.winSize) this.ringPos = 0;
      this.hopCount++;
      if (this.hopCount >= this.hopSize) {
        this.hopCount = 0;
        this.detectPitch();
      }
    }

    // Compute pitch correction shift (in semitones) for this block
    let shiftSemi = 0;
    if (this.detectedHz > 0 && !p.bypass) {
      const rawDiff = this.targetMidi - this.detectedMidi;
      // Slow pitch center tracker for Natural Vibrato separation
      this.slowMidi += (this.detectedMidi - this.slowMidi) * 0.18;
      const fastVib = this.detectedMidi - this.slowMidi;

      // Retune Speed smoothing (0 ms = immediate, higher ms = exponential glide)
      let effSpeedMs = p.retuneSpeed;
      // Humanize: relax retune speed on sustained notes (>160 ms)
      if (p.humanize > 0 && this.holdTimeSec > 0.16) {
        const sustainFactor = clamp((this.holdTimeSec - 0.16) / 0.35, 0, 1);
        effSpeedMs += (p.humanize / 100) * sustainFactor * 160;
      }

      // Flex (Modern only): reduce correction when far from target (glides/slides)
      let flexScale = 1;
      if (!p.classic && p.flex > 0) {
        const distFromTarget = Math.abs(rawDiff);
        flexScale = 1 - (p.flex / 100) * clamp(distFromTarget * 1.4, 0, 0.85);
      }

      // Natural Vibrato (-12..+12): scale existing fast periodic motion
      const vibScale = p.naturalVibrato / 12; // -1..+1
      const vibAdjust = fastVib * vibScale * 0.85;

      // Create Vibrato (artificial LFO per sustained note)
      let synthVib = 0;
      if (p.vibEnabled && this.holdTimeSec > p.vibDelay) {
        const onset = p.vibOnset > 0.005 ? clamp((this.holdTimeSec - p.vibDelay) / p.vibOnset, 0, 1) : 1;
        this.vibratoPhase = (this.vibratoPhase + p.vibRate * dtBlock) % 1;
        let lfo = Math.sin(2 * Math.PI * this.vibratoPhase);
        if (p.vibShape === 1) lfo = 4 * Math.abs(this.vibratoPhase - 0.5) - 1;
        else if (p.vibShape === 2) lfo = this.vibratoPhase < 0.5 ? 1 : -1;
        synthVib = (lfo * p.vibDepth * onset) / 100;
      }

      const desiredMidi = this.detectedMidi + (rawDiff * (p.amount / 100) * flexScale) + vibAdjust + synthVib;

      if (this.currentMidi === 0 || effSpeedMs <= 0.5) {
        this.currentMidi = desiredMidi;
      } else {
        const alpha = 1 - Math.exp((-dtBlock * 1000) / Math.max(1, effSpeedMs));
        this.currentMidi += (desiredMidi - this.currentMidi) * alpha;
      }

      shiftSemi = clamp(this.currentMidi - this.detectedMidi, -12, 12);
      this.appliedCents = shiftSemi * 100;

      // Global Transpose (disabled in Classic mode per Pro X spec)
      if (!p.classic && p.transpose !== 0) {
        shiftSemi = clamp(shiftSemi + p.transpose, -24, 24);
      }
    } else {
      this.currentMidi = this.detectedMidi;
      this.appliedCents = 0;
      shiftSemi = 0;
    }

    const leadRatio = Math.pow(2, shiftSemi / 12);
    // Pitch-synchronous grain size: ~2 fundamental periods clamped to [384..1400] samples
    const grainSamples = this.detectedHz > 0
      ? clamp(Math.round((this.fs / this.detectedHz) * 2), 384, 1400)
      : 768;
    const dryDelaySamples = Math.min(1800, Math.round(grainSamples * 0.5));
    const mixWet = p.mix / 100;
    const mixDry = 1 - mixWet;
    const applyFormant = !p.classic && Math.abs(p.formantShift) > 0.05;

    // Harmony voice setup
    const anyHarmonySolo = p.voices.some((v) => v.solo);
    const hLevelGain = Math.pow(10, p.harmonyLevelDb / 20);
    const atkCoeff = 1 - Math.exp((-1) / Math.max(1, (p.harmonyAttackMs * 0.001) * this.fs));
    const relCoeff = 1 - Math.exp((-1) / Math.max(1, (p.harmonyReleaseMs * 0.001) * this.fs));
    const widthAmt = clamp(p.harmonyWidth / 50, 0, 2); // 0=mono, 1=neutral(50), 2=wide(100)

    // Pre-compute harmony ratios for this block
    const hRatios = [1, 1, 1, 1];
    const hActive = [false, false, false, false];
    const hGains = [0, 0, 0, 0];
    const hPans = [0, 0, 0, 0];
    const hDelays = [0, 0, 0, 0];
    const baseMidi = this.detectedHz > 0 ? this.detectedMidi + shiftSemi : 60;

    if (p.harmonyEnabled && !p.bypass) {
      for (let v = 0; v < 4; v++) {
        const vc = p.voices[v];
        const on = (vc.enabled || vc.triggered) && !vc.mute && (!anyHarmonySolo || vc.solo);
        hActive[v] = on;
        const targetH = this.diatonicShift(baseMidi, vc);
        // Deterministic subtle per-voice pitch variation in cents
        const varSign = v % 2 === 0 ? 1 : -1;
        const pitchSpread = (p.harmonyPitchVar * (0.4 + 0.2 * v) * varSign) / 100;
        const hSemi = clamp(targetH - baseMidi + pitchSpread, -24, 24);
        hRatios[v] = Math.pow(2, hSemi / 12);
        hGains[v] = Math.pow(10, (vc.levelDb ?? -6) / 20);
        hPans[v] = clamp((vc.pan ?? 0) / 100, -1, 1);
        // Realizable positive timing spread for live mode (0..50 ms)
        hDelays[v] = Math.min(3800, Math.round(((p.harmonyTimingVar * v) / 3) * 0.001 * this.fs));
      }
    }

    // Gate on Harmony bus (Internal follows lead RMS)
    const blockRms = Math.sqrt(this.inRmsAcc / Math.max(1, this.inRmsCount));
    const blockDb = blockRms > 1e-6 ? 20 * Math.log10(blockRms) : -120;
    const gateTarget = !p.harmonyGateEnabled || blockDb >= p.harmonyGateThreshDb ? 1 : 0;

    for (let i = 0; i < len; i++) {
      const mono = inR && inR !== inL ? 0.5 * (inL[i] + inR[i]) : inL[i];

      // Smooth bypass crossfade
      this.smoothBypass += ((p.bypass ? 1 : 0) - this.smoothBypass) * 0.005;

      // Latency-compensated dry sample
      this.dryDelayBuf[this.dryDelayWrite] = mono;
      const dryIdx = (this.dryDelayWrite - dryDelaySamples) & 2047;
      const dryDelayed = this.dryDelayBuf[dryIdx];
      this.dryDelayWrite = (this.dryDelayWrite + 1) & 2047;

      // Lead pitch shift
      let wet = this.leadShifter.processSample(mono, leadRatio, grainSamples);
      if (applyFormant) {
        wet = this.formantFilter2.process(this.formantFilter1.process(wet));
      } else if (p.classic) {
        wet = this.classicFilter.process(wet);
      }

      const leadSample = dryDelayed * mixDry + wet * mixWet;

      // 4-voice Harmony bus (fed from corrected lead)
      let hL = 0;
      let hR = 0;
      this.hGateEnv += (gateTarget - this.hGateEnv) * 0.003;
      if (p.harmonyEnabled && !p.bypass) {
        for (let v = 0; v < 4; v++) {
          const targetEnv = hActive[v] ? 1 : 0;
          const coeff = targetEnv > this.hEnv[v] ? atkCoeff : relCoeff;
          this.hEnv[v] += (targetEnv - this.hEnv[v]) * coeff;
          if (this.hEnv[v] < 1e-4) continue;

          // Realizable timing offset delay
          const dbuf = this.hDelayBufs[v];
          dbuf[this.hDelayWrite] = wet;
          const hSrc = dbuf[(this.hDelayWrite - hDelays[v]) & 4095];

          const vs = this.hShifters[v].processSample(hSrc, hRatios[v], grainSamples) * this.hEnv[v] * hGains[v];
          const absV = Math.abs(vs);
          if (absV > this.hVoicePeaks[v]) this.hVoicePeaks[v] = absV;

          // Equal-power pan
          const angle = (hPans[v] + 1) * 0.25 * Math.PI;
          hL += vs * Math.cos(angle);
          hR += vs * Math.sin(angle);
        }
        this.hDelayWrite = (this.hDelayWrite + 1) & 4095;

        if (p.harmonyEqEnabled) {
          hL = this.hEqL.process(hL);
          hR = this.hEqR.process(hR);
        }

        // Stereo width (Mid/Side)
        const mid = 0.5 * (hL + hR);
        const side = 0.5 * (hL - hR) * widthAmt;
        hL = (mid + side) * hLevelGain * this.hGateEnv;
        hR = (mid - side) * hLevelGain * this.hGateEnv;

        // Soft safety limiter on 4-voice harmony sum
        hL = Math.tanh(hL);
        hR = Math.tanh(hR);
      }

      const finalL = dryDelayed * this.smoothBypass + (leadSample + hL) * (1 - this.smoothBypass);
      const finalR = dryDelayed * this.smoothBypass + (leadSample + hR) * (1 - this.smoothBypass);
      outL[i] = finalL;
      if (outR !== outL) outR[i] = finalR;

      const absOut = Math.max(Math.abs(finalL), Math.abs(finalR));
      if (absOut > this.outPeak) this.outPeak = absOut;
    }

    this.telFrames += len;
    if (this.telFrames >= this.telInterval) {
      this.telFrames = 0;
      const rms = Math.sqrt(this.inRmsAcc / Math.max(1, this.inRmsCount));
      this.port.postMessage({
        type: 'meter',
        inputMidi: this.detectedHz > 0 ? this.detectedMidi : 0,
        targetMidi: this.detectedHz > 0 ? this.targetMidi : 0,
        outputMidi: this.detectedHz > 0 ? this.currentMidi : 0,
        correctionCents: this.detectedHz > 0 ? this.appliedCents : 0,
        status: this.status,
        inputPeak: this.inPeak,
        outputPeak: this.outPeak,
        rms,
        voiceLevels: [this.hVoicePeaks[0], this.hVoicePeaks[1], this.hVoicePeaks[2], this.hVoicePeaks[3]],
        algoLatencyMs: ((this.winSize * 0.5 + grainSamples * 0.5) / this.fs) * 1000,
      });
      this.inPeak = 0;
      this.outPeak = 0;
      this.inRmsAcc = 0;
      this.inRmsCount = 0;
      this.hVoicePeaks.fill(0);
    }

    return true;
  }
}

registerProcessor('jd-tune-live', JdTuneLiveProcessor);
