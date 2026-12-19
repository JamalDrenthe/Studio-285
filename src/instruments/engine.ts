import { midiToFrequency } from '../utils/musicTheory';
import { defaultGroovePatterns, defaultPadSlots } from './catalog';
import type {
  ArpDivision,
  ChipWave,
  JDInstrumentInstance,
  PadSlotConfig,
} from './types';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buf = noiseCache.get(ctx);
  if (!buf) {
    const len = Math.floor(ctx.sampleRate * 1.5);
    buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let seed = 285285;
    for (let i = 0; i < len; i++) {
      seed = (seed * 16807) % 2147483647;
      data[i] = seed / 1073741824 - 1;
    }
    noiseCache.set(ctx, buf);
  }
  return buf;
}

const pulseWaveCache = new WeakMap<BaseAudioContext, Map<number, PeriodicWave>>();
function getPulseWave(ctx: BaseAudioContext, dutyPct: number): PeriodicWave {
  let map = pulseWaveCache.get(ctx);
  if (!map) {
    map = new Map();
    pulseWaveCache.set(ctx, map);
  }
  const key = Math.round(clamp(dutyPct, 12, 50));
  let wave = map.get(key);
  if (!wave) {
    const duty = key / 100;
    const harmonics = 28;
    const real = new Float32Array(harmonics + 1);
    const imag = new Float32Array(harmonics + 1);
    for (let n = 1; n <= harmonics; n++) {
      imag[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * duty);
    }
    wave = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
    map.set(key, wave);
  }
  return wave;
}

export function arpDivisionBeats(division: ArpDivision = '1/16'): number {
  switch (division) {
    case '1/4':
      return 1;
    case '1/8':
      return 0.5;
    case '1/8T':
      return 1 / 3;
    case '1/16':
    default:
      return 0.25;
  }
}

export type SampleBufferResolver = (assetId: string) => AudioBuffer | undefined;

export interface VoiceHandle {
  release: (when?: number) => void;
  stopNow: () => void;
  onEnded: (callback: () => void) => void;
}

/**
 * Core polyphonic voice synthesizer shared across BOTH realtime AudioContext
 * (live play, keyboard, touch, Web MIDI) AND OfflineAudioContext (deterministic WAV export).
 *
 * When `durationSec` is finite (> 0), schedules automatic release and node cleanup.
 * When `durationSec === undefined`, sustains until `handle.release()` is called (zero stuck notes!).
 */
export function startInstrumentVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  inst: JDInstrumentInstance,
  midiPitch: number,
  when: number,
  velocity: number,
  durationSec?: number,
  sampleResolver?: SampleBufferResolver,
): VoiceHandle {
  const vel = clamp(velocity, 0.04, 1);
  const p = inst.params;
  const masterGain = clamp((p.gain ?? 80) / 100, 0.05, 1.25);
  const startAt = Math.max(ctx.currentTime, when);

  const voiceOut = ctx.createGain();
  voiceOut.connect(dest);

  const stoppables: AudioScheduledSourceNode[] = [];
  const cleanupNodes: AudioNode[] = [voiceOut];
  let released = false;
  let stopped = false, ended = false;
  let finished: (() => void) | undefined;
  const end = () => { if (!ended) { ended = true; finished?.(); } };

  const track = <T extends AudioNode>(n: T): T => {
    cleanupNodes.push(n);
    return n;
  };
  const addSrc = <T extends AudioScheduledSourceNode>(s: T): T => {
    stoppables.push(s);
    cleanupNodes.push(s);
    return s;
  };

  let releaseTime = clamp(p.release ?? 0.45, 0.02, 3.8);

  if (inst.id === 'jd-electrik-piano') {
    // Original warm/bright electric piano: FM tine bell + warm body + velocity brightness + optical tremolo
    const freq = midiToFrequency(midiPitch);
    const tine = clamp((p.tine ?? 48) / 100, 0, 1);
    const warmth = clamp((p.warmth ?? 64) / 100, 0, 1);
    const drive = clamp((p.drive ?? 18) / 100, 0, 1);
    const tremRate = clamp(p.tremoloRate ?? 4.2, 0.5, 10);
    const tremDepth = clamp((p.tremoloDepth ?? 26) / 100, 0, 1);
    releaseTime = clamp(p.release ?? 0.55, 0.08, 2.5);

    const bodyOsc = addSrc(ctx.createOscillator());
    bodyOsc.type = 'sine';
    bodyOsc.frequency.setValueAtTime(freq, startAt);

    const body2 = addSrc(ctx.createOscillator());
    body2.type = 'triangle';
    body2.frequency.setValueAtTime(freq * 2, startAt);

    // Metallic bell tine (FM pair at 14:1 or 7:1 ratio decaying fast)
    const tineMod = addSrc(ctx.createOscillator());
    tineMod.type = 'sine';
    tineMod.frequency.setValueAtTime(freq * 7.01, startAt);
    const tineModGain = track(ctx.createGain());
    tineModGain.gain.setValueAtTime(freq * (0.2 + tine * 1.65) * vel, startAt);
    tineModGain.gain.exponentialRampToValueAtTime(0.01, startAt + 0.14 + tine * 0.16);

    const tineCarrier = addSrc(ctx.createOscillator());
    tineCarrier.type = 'sine';
    tineCarrier.frequency.setValueAtTime(freq, startAt);
    tineMod.connect(tineModGain).connect(tineCarrier.frequency);

    const body2Gain = track(ctx.createGain());
    body2Gain.gain.setValueAtTime((0.08 + drive * 0.22 + (1 - warmth) * 0.12) * vel, startAt);
    body2Gain.gain.exponentialRampToValueAtTime(0.002, startAt + 0.55);

    const tineGain = track(ctx.createGain());
    tineGain.gain.setValueAtTime((0.12 + tine * 0.34) * vel, startAt);
    tineGain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.28 + tine * 0.25);

    const toneFilter = track(ctx.createBiquadFilter());
    toneFilter.type = 'lowpass';
    const maxCut = 1100 + (1 - warmth) * 4800 + vel * 2600;
    toneFilter.frequency.setValueAtTime(clamp(maxCut, 420, 12000), startAt);
    toneFilter.frequency.exponentialRampToValueAtTime(clamp(680 + (1 - warmth) * 1400, 320, 5000), startAt + 1.4);
    toneFilter.Q.value = 0.8 + drive * 1.6;

    const tremGain = track(ctx.createGain());
    tremGain.gain.setValueAtTime(1 - tremDepth * 0.25, startAt);
    if (tremDepth > 0.01) {
      const lfo = addSrc(ctx.createOscillator());
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(tremRate, startAt);
      const lfoAmt = track(ctx.createGain());
      lfoAmt.gain.setValueAtTime(tremDepth * 0.24, startAt);
      lfo.connect(lfoAmt).connect(tremGain.gain);
      lfo.start(startAt);
    }

    const peak = 0.34 * vel * masterGain;
    voiceOut.gain.setValueAtTime(0.0001, startAt);
    voiceOut.gain.linearRampToValueAtTime(peak, startAt + 0.007);
    voiceOut.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * 0.42), startAt + 0.85);

    bodyOsc.connect(toneFilter);
    body2.connect(body2Gain).connect(toneFilter);
    tineCarrier.connect(tineGain).connect(toneFilter);
    toneFilter.connect(tremGain).connect(voiceOut);

    bodyOsc.start(startAt);
    body2.start(startAt);
    tineMod.start(startAt);
    tineCarrier.start(startAt);
  } else if (inst.id === 'jd-chiptune') {
    // 8-bit polyphonic chiptune voice (Pulse/Square/Triangle/Saw/Noise + ADSR + vibrato)
    const freq = midiToFrequency(midiPitch);
    const wave: ChipWave = inst.chipWave ?? 'pulse25';
    const attack = clamp(p.attack ?? 0.006, 0.002, 0.35);
    const decay = clamp(p.decay ?? 0.28, 0.03, 1.8);
    const sustain = clamp((p.sustain ?? 55) / 100, 0.02, 1);
    const duty = clamp(p.duty ?? 25, 12, 50);
    const vibrato = clamp((p.vibrato ?? 14) / 100, 0, 1);
    releaseTime = clamp(p.release ?? 0.14, 0.02, 1.4);

    const filter = track(ctx.createBiquadFilter());
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(wave === 'triangle' ? 4200 : 7800, startAt);

    if (wave === 'noise') {
      const nSrc = addSrc(ctx.createBufferSource());
      nSrc.buffer = getNoiseBuffer(ctx);
      nSrc.loop = true;
      nSrc.playbackRate.setValueAtTime(clamp(freq / 440, 0.25, 4), startAt);
      const bp = track(ctx.createBiquadFilter());
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(clamp(freq * 2, 200, 9000), startAt);
      bp.Q.value = 2.4;
      nSrc.connect(bp).connect(filter);
      nSrc.start(startAt);
    } else {
      const osc = addSrc(ctx.createOscillator());
      if (wave === 'pulse25') {
        osc.setPeriodicWave(getPulseWave(ctx, duty));
      } else {
        osc.type = wave === 'square' ? 'square' : wave === 'sawtooth' ? 'sawtooth' : 'triangle';
      }
      osc.frequency.setValueAtTime(freq, startAt);

      if (vibrato > 0.01) {
        const vib = addSrc(ctx.createOscillator());
        vib.type = 'sine';
        vib.frequency.setValueAtTime(6.2, startAt);
        const vibGain = track(ctx.createGain());
        vibGain.gain.setValueAtTime(freq * 0.016 * vibrato, startAt);
        vib.connect(vibGain).connect(osc.frequency);
        vib.start(startAt);
      }

      osc.connect(filter);
      osc.start(startAt);
    }

    const peak = 0.26 * vel * masterGain;
    const susLevel = Math.max(0.0004, peak * sustain);
    voiceOut.gain.setValueAtTime(0.0001, startAt);
    voiceOut.gain.linearRampToValueAtTime(peak, startAt + attack);
    voiceOut.gain.exponentialRampToValueAtTime(susLevel, startAt + attack + decay);

    filter.connect(voiceOut);
  } else if (inst.id === 'jd-echo-aria') {
    // Atmospheric polyphonic pluck + optional chord/arp voices + built-in spatial tail
    const pluck = clamp((p.pluck ?? 62) / 100, 0, 1);
    const bright = clamp((p.brightness ?? 58) / 100, 0, 1);
    const tailAmt = clamp((p.spaceTail ?? 65) / 100, 0, 1);
    const shimmer = clamp((p.shimmer ?? 35) / 100, 0, 1);
    const chordMode = Math.round(clamp(p.chordSpread ?? 0, 0, 2));
    releaseTime = clamp(p.release ?? 1.35, 0.15, 3.6);

    const offsets = chordMode === 1 ? [0, 4, 7] : chordMode === 2 ? [0, 7, 12, 16] : [0];
    const strumStep = chordMode === 2 ? 0.075 : chordMode === 1 ? 0.018 : 0;

    const bus = track(ctx.createGain());
    bus.gain.value = 1 / Math.sqrt(offsets.length);

    offsets.forEach((semi, idx) => {
      const f = midiToFrequency(midiPitch + semi);
      const t0 = startAt + idx * strumStep;
      const o1 = addSrc(ctx.createOscillator());
      const o2 = addSrc(ctx.createOscillator());
      o1.type = 'triangle';
      o2.type = 'sine';
      o1.frequency.setValueAtTime(f, t0);
      o2.frequency.setValueAtTime(f * 2.002, t0);

      const lp = track(ctx.createBiquadFilter());
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1200 + bright * 5400 * vel, t0);
      lp.frequency.exponentialRampToValueAtTime(340 + bright * 900, t0 + 0.45 + (1 - pluck) * 0.7);

      const g = track(ctx.createGain());
      const pk = 0.3 * vel * masterGain;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(pk, t0 + 0.008 + (1 - pluck) * 0.025);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, pk * 0.25), t0 + 0.45 + (1 - pluck) * 0.5);

      const o2g = track(ctx.createGain());
      o2g.gain.value = 0.12 + shimmer * 0.28;

      o1.connect(lp);
      o2.connect(o2g).connect(lp);
      lp.connect(g).connect(bus);
      o1.start(t0);
      o2.start(t0);
    });

    // Built-in spatial echo tail (works identically realtime & offline)
    bus.connect(voiceOut);
    if (tailAmt > 0.02) {
      const d1 = track(ctx.createDelay(1.2));
      const d2 = track(ctx.createDelay(1.2));
      const fb1 = track(ctx.createGain());
      const fb2 = track(ctx.createGain());
      const tailLp = track(ctx.createBiquadFilter());
      const wet = track(ctx.createGain());
      d1.delayTime.value = 0.22;
      d2.delayTime.value = 0.37;
      fb1.gain.value = clamp(tailAmt * 0.48, 0.05, 0.55);
      fb2.gain.value = clamp(tailAmt * 0.42, 0.05, 0.5);
      tailLp.type = 'lowpass';
      tailLp.frequency.value = 1800 + bright * 2200;
      wet.gain.value = tailAmt * 0.52;

      bus.connect(d1).connect(tailLp).connect(wet).connect(voiceOut);
      d1.connect(fb1).connect(d2).connect(fb2).connect(d1);
      d2.connect(wet);
    }
    voiceOut.gain.setValueAtTime(1, startAt);
  } else if (inst.id === 'jd-opposing-forces') {
    // Two contrasting synth layers: Warm Low (A) vs Bright High (B) with smooth XY Morph
    const freq = midiToFrequency(midiPitch);
    const morphX = clamp((p.morphX ?? 45) / 100, 0, 1);
    const morphY = clamp((p.morphY ?? 38) / 100, 0, 1);
    const subLvl = clamp((p.subLevel ?? 74) / 100, 0, 1);
    const hiLvl = clamp((p.highLevel ?? 68) / 100, 0, 1);
    const detune = clamp(p.detune ?? 14, 0, 50);
    const attack = clamp(p.attack ?? 0.03, 0.004, 1.2);
    releaseTime = clamp(p.release ?? 0.65, 0.08, 2.5);

    // Layer A: Warm Low (sub sine + warm lowpass saw)
    const warmOsc1 = addSrc(ctx.createOscillator());
    const warmOsc2 = addSrc(ctx.createOscillator());
    warmOsc1.type = 'sawtooth';
    warmOsc2.type = 'sine';
    warmOsc1.frequency.setValueAtTime(freq, startAt);
    warmOsc2.frequency.setValueAtTime(freq * 0.5, startAt);
    warmOsc1.detune.setValueAtTime(-detune * (0.5 + morphY * 0.5), startAt);

    const warmFilter = track(ctx.createBiquadFilter());
    warmFilter.type = 'lowpass';
    warmFilter.frequency.setValueAtTime(260 + (1 - morphX) * 900 + morphY * 1400, startAt);
    warmFilter.Q.value = 1.0 + morphY * 5.2;

    const warmGain = track(ctx.createGain());
    warmGain.gain.setValueAtTime(Math.cos(morphX * Math.PI * 0.5) * subLvl * 0.34, startAt);

    warmOsc1.connect(warmFilter);
    warmOsc2.connect(warmFilter);
    warmFilter.connect(warmGain).connect(voiceOut);

    // Layer B: Bright High (octave crystalline triangle + FM shimmer + highpass sheen)
    const brightOsc = addSrc(ctx.createOscillator());
    const brightMod = addSrc(ctx.createOscillator());
    brightOsc.type = 'triangle';
    brightMod.type = 'sine';
    brightOsc.frequency.setValueAtTime(freq * 2, startAt);
    brightOsc.detune.setValueAtTime(detune * (0.6 + morphY * 0.8), startAt);
    brightMod.frequency.setValueAtTime(freq * (3 + Math.round(morphY * 2)), startAt);

    const modGain = track(ctx.createGain());
    modGain.gain.setValueAtTime(freq * (0.15 + morphY * 1.15), startAt);
    brightMod.connect(modGain).connect(brightOsc.frequency);

    const brightFilter = track(ctx.createBiquadFilter());
    brightFilter.type = 'highpass';
    brightFilter.frequency.setValueAtTime(320 + morphX * 650, startAt);

    const brightGain = track(ctx.createGain());
    brightGain.gain.setValueAtTime(Math.sin(morphX * Math.PI * 0.5) * hiLvl * 0.32, startAt);

    brightOsc.connect(brightFilter).connect(brightGain).connect(voiceOut);

    const envPeak = vel * masterGain;
    voiceOut.gain.setValueAtTime(0.0001, startAt);
    voiceOut.gain.linearRampToValueAtTime(envPeak, startAt + attack);

    warmOsc1.start(startAt);
    warmOsc2.start(startAt);
    brightOsc.start(startAt);
    brightMod.start(startAt);
  } else if (inst.id === 'jd-pad-sampler') {
    // 8-pad Sampler with custom sample buffer mapping + trim + pitch + synthesized fallback kit
    const pads = inst.pads?.length ? inst.pads : defaultPadSlots();
    const masterPitch = clamp(p.masterPitch ?? 0, -12, 12);
    const filterHz = clamp(p.filterHz ?? 14000, 400, 18000);
    releaseTime = clamp(p.release ?? 0.22, 0.02, 1.5);

    const pad: PadSlotConfig =
      pads.find((item) => item.midiNote === midiPitch) ??
      pads[((midiPitch - 48) % pads.length + pads.length) % pads.length];
    const pitchSemi = pad.pitch + masterPitch + (midiPitch - pad.midiNote);
    const rate = Math.pow(2, pitchSemi / 12);

    const lp = track(ctx.createBiquadFilter());
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(filterHz, startAt);

    const panner = track(ctx.createStereoPanner());
    panner.pan.setValueAtTime(clamp(pad.pan ?? 0, -1, 1), startAt);
    lp.connect(panner).connect(voiceOut);

    const level = clamp(pad.gain * vel * masterGain, 0.02, 1.4);
    const customBuf = pad.sampleAssetId && sampleResolver?.(pad.sampleAssetId);

    if (customBuf) {
      const src = addSrc(ctx.createBufferSource());
      src.buffer = customBuf;
      src.playbackRate.setValueAtTime(clamp(rate, 0.25, 4), startAt);
      const offset = clamp(pad.trimStart, 0, 0.95) * customBuf.duration;
      const trimLen = Math.max(0.03, (clamp(pad.trimEnd, 0.05, 1) - clamp(pad.trimStart, 0, 0.95)) * customBuf.duration);
      voiceOut.gain.setValueAtTime(level * 0.72, startAt);
      src.connect(lp);
      src.start(startAt, offset, trimLen);
    } else if (!pad.sampleAssetId) {
      // Original synthesized pad presets (zero copied samples)
      synthesizePadHit(ctx, lp, pad.synthPreset, rate, startAt, level, addSrc, track);
      voiceOut.gain.setValueAtTime(1, startAt);
    }
  } else if (inst.id === 'jd-shepard-piano') {
    // Playable Shepard Piano: Gaussian-weighted octave layers (strictly NO autoplay!)
    const layers = Math.round(clamp(p.layers ?? 5, 3, 6));
    const centerMidi = clamp(p.centerMidi ?? 64, 48, 84);
    const spread = clamp(p.spread ?? 14, 8, 24);
    const attack = clamp(p.attack ?? 0.025, 0.005, 0.6);
    const shimmer = clamp((p.shimmer ?? 24) / 100, 0, 1);
    releaseTime = clamp(p.release ?? 0.9, 0.1, 3.0);

    const pc = ((midiPitch % 12) + 12) % 12;
    const baseOctaveMidi = Math.floor((centerMidi - pc) / 12) * 12 + pc;
    const half = Math.floor(layers / 2);

    let weightSum = 0;
    const layerSpecs: { midi: number; weight: number }[] = [];
    for (let k = -half; k <= half; k++) {
      if (layerSpecs.length >= layers) break;
      const m = baseOctaveMidi + k * 12;
      if (m < 24 || m > 108) continue;
      const dist = (m - centerMidi) / spread;
      const weight = Math.exp(-0.5 * dist * dist);
      weightSum += weight;
      layerSpecs.push({ midi: m, weight });
    }

    const norm = Math.max(0.25, weightSum);
    for (const ls of layerSpecs) {
      const f = midiToFrequency(ls.midi);
      const osc = addSrc(ctx.createOscillator());
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, startAt);
      const g = track(ctx.createGain());
      g.gain.setValueAtTime((ls.weight / norm) * 0.42, startAt);
      osc.connect(g).connect(voiceOut);
      osc.start(startAt);

      if (shimmer > 0.02) {
        const over = addSrc(ctx.createOscillator());
        over.type = 'triangle';
        over.frequency.setValueAtTime(f * 2, startAt);
        const og = track(ctx.createGain());
        og.gain.setValueAtTime((ls.weight / norm) * 0.12 * shimmer, startAt);
        over.connect(og).connect(voiceOut);
        over.start(startAt);
      }
    }

    const peak = vel * masterGain;
    voiceOut.gain.setValueAtTime(0.0001, startAt);
    voiceOut.gain.linearRampToValueAtTime(peak, startAt + attack);
  }

  const cleanupAt = (stopAt: number) => {
    for (const s of stoppables) {
      try {
        s.stop(stopAt);
      } catch {}
    }
    const primary = stoppables[0];
    if (primary) {
      primary.onended = () => {
        for (const n of cleanupNodes) {
          try {
            n.disconnect();
          } catch {}
        }
        end();
      };
    } else {
      voiceOut.disconnect();
      end();
    }
  };

  const release = (relWhen?: number) => {
    if (released) return;
    released = true;
    const tRel = Math.max(ctx.currentTime, relWhen ?? ctx.currentTime);
    const tailExtra = inst.id === 'jd-echo-aria' ? clamp((p.spaceTail ?? 65) / 100, 0, 1) * 1.1 : 0;
    const stopAt = tRel + releaseTime + tailExtra + 0.03;
    try {
      voiceOut.gain.cancelScheduledValues(tRel);
      voiceOut.gain.setValueAtTime(Math.max(0.0001, voiceOut.gain.value), tRel);
      voiceOut.gain.exponentialRampToValueAtTime(0.0001, tRel + releaseTime + tailExtra);
    } catch {}
    cleanupAt(stopAt);
  };

  const stopNow = () => {
    if (stopped || ended) return;
    stopped = released = true;
    const now = ctx.currentTime;
    try {
      voiceOut.gain.cancelScheduledValues(now);
      voiceOut.gain.setValueAtTime(Math.max(0.0001, voiceOut.gain.value), now);
      voiceOut.gain.linearRampToValueAtTime(0.0001, now + 0.02);
    } catch {}
    cleanupAt(now + 0.035);
  };

  if (durationSec !== undefined && Number.isFinite(durationSec)) {
    const dur = Math.max(0.03, durationSec);
    release(startAt + dur);
  }

  return { release, stopNow, onEnded: (callback) => { if (ended) callback(); else finished = callback; } };
}

function synthesizePadHit(
  ctx: BaseAudioContext,
  dest: AudioNode,
  preset: PadSlotConfig['synthPreset'],
  rate: number,
  t: number,
  level: number,
  addSrc: <T extends AudioScheduledSourceNode>(s: T) => T,
  track: <T extends AudioNode>(n: T) => T,
) {
  switch (preset) {
    case 'kick': {
      const o = addSrc(ctx.createOscillator());
      const g = track(ctx.createGain());
      o.type = 'sine';
      o.frequency.setValueAtTime(145 * rate, t);
      o.frequency.exponentialRampToValueAtTime(42 * rate, t + 0.12);
      g.gain.setValueAtTime(level * 0.85, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      o.connect(g).connect(dest);
      o.start(t);
      o.stop(t + 0.35);
      return;
    }
    case 'snare': {
      const n = addSrc(ctx.createBufferSource());
      n.buffer = getNoiseBuffer(ctx);
      const hp = track(ctx.createBiquadFilter());
      hp.type = 'highpass';
      hp.frequency.value = 1200 * rate;
      const ng = track(ctx.createGain());
      ng.gain.setValueAtTime(level * 0.55, t);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      n.connect(hp).connect(ng).connect(dest);
      n.start(t);
      n.stop(t + 0.2);

      const o = addSrc(ctx.createOscillator());
      const og = track(ctx.createGain());
      o.type = 'triangle';
      o.frequency.setValueAtTime(210 * rate, t);
      o.frequency.exponentialRampToValueAtTime(118 * rate, t + 0.08);
      og.gain.setValueAtTime(level * 0.45, t);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      o.connect(og).connect(dest);
      o.start(t);
      o.stop(t + 0.15);
      return;
    }
    case 'hat': {
      const n = addSrc(ctx.createBufferSource());
      n.buffer = getNoiseBuffer(ctx);
      const hp = track(ctx.createBiquadFilter());
      hp.type = 'highpass';
      hp.frequency.value = 6800 * clamp(rate, 0.5, 2);
      const g = track(ctx.createGain());
      g.gain.setValueAtTime(level * 0.4, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
      n.connect(hp).connect(g).connect(dest);
      n.start(t);
      n.stop(t + 0.09);
      return;
    }
    case 'rim': {
      const o = addSrc(ctx.createOscillator());
      const g = track(ctx.createGain());
      o.type = 'square';
      o.frequency.setValueAtTime(840 * rate, t);
      o.frequency.exponentialRampToValueAtTime(340 * rate, t + 0.035);
      g.gain.setValueAtTime(level * 0.34, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
      o.connect(g).connect(dest);
      o.start(t);
      o.stop(t + 0.07);
      return;
    }
    case 'chord': {
      for (const ratio of [1, 1.1892, 1.4983, 1.7818]) {
        const o = addSrc(ctx.createOscillator());
        const g = track(ctx.createGain());
        o.type = 'triangle';
        o.frequency.setValueAtTime(261.63 * ratio * rate, t);
        g.gain.setValueAtTime(level * 0.16, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
        o.connect(g).connect(dest);
        o.start(t);
        o.stop(t + 0.48);
      }
      return;
    }
    case 'sub': {
      const o = addSrc(ctx.createOscillator());
      const g = track(ctx.createGain());
      o.type = 'sine';
      o.frequency.setValueAtTime(65.4 * rate, t);
      g.gain.setValueAtTime(level * 0.72, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.52);
      o.connect(g).connect(dest);
      o.start(t);
      o.stop(t + 0.56);
      return;
    }
    case 'bell': {
      for (const [ratio, amp, dec] of [[1, 0.28, 0.55], [2.756, 0.14, 0.35]] as const) {
        const o = addSrc(ctx.createOscillator());
        const g = track(ctx.createGain());
        o.type = 'sine';
        o.frequency.setValueAtTime(523.25 * ratio * rate, t);
        g.gain.setValueAtTime(level * amp, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
        o.connect(g).connect(dest);
        o.start(t);
        o.stop(t + dec + 0.03);
      }
      return;
    }
    case 'sweep': {
      const n = addSrc(ctx.createBufferSource());
      n.buffer = getNoiseBuffer(ctx);
      const bp = track(ctx.createBiquadFilter());
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(420 * rate, t);
      bp.frequency.exponentialRampToValueAtTime(3400 * rate, t + 0.38);
      bp.Q.value = 3.2;
      const g = track(ctx.createGain());
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(level * 0.35, t + 0.12);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.44);
      n.connect(bp).connect(g).connect(dest);
      n.start(t);
      n.stop(t + 0.48);
    }
  }
}

/**
 * Deterministically renders a scheduled note (with Chiptune Arpeggiator expansion when active)
 * for BOTH realtime playback and OfflineAudioContext WAV export.
 */
export function scheduleInstrumentNote(
  ctx: BaseAudioContext,
  dest: AudioNode,
  inst: JDInstrumentInstance,
  midiPitch: number,
  when: number,
  durationSec: number,
  velocity: number,
  bpm = 120,
  sampleResolver?: SampleBufferResolver,
  channel = 0,
): VoiceHandle[] {
  if (inst.id === 'jd-chiptune' && channel === 9) {
    const kick = midiPitch === 36, snare = midiPitch === 38;
    return [chipPercussionVoice(ctx, dest, inst, kick ? 1 : snare ? 3 : 2, when, velocity)];
  }
  if (inst.id === 'jd-chiptune' && inst.arpMode && inst.arpMode !== 'off') {
    const stepSec = (60 / Math.max(20, bpm)) * arpDivisionBeats(inst.arpDivision);
    const octaves = Math.round(clamp(inst.arpOctaves ?? 1, 1, 3));
    const gate = clamp((inst.params.arpGate ?? 68) / 100, 0.2, 0.95);
    const pattern: number[] = [];
    for (let o = 0; o < octaves; o++) {
      pattern.push(midiPitch + o * 12, midiPitch + o * 12 + 7);
    }
    if (inst.arpMode === 'down') pattern.reverse();
    else if (inst.arpMode === 'updown' && pattern.length > 2) {
      pattern.push(...pattern.slice(1, -1).reverse());
    }
    const count = Math.max(1, Math.min(64, Math.ceil(durationSec / stepSec)));
    const voices: VoiceHandle[] = [];
    for (let i = 0; i < count; i++) {
      const idx =
        inst.arpMode === 'random'
          ? Math.abs(Math.imul(i + midiPitch, 1103515245) >>> 8) % pattern.length
          : i % pattern.length;
      const t = when + i * stepSec;
      const noteDur = Math.min(stepSec * gate, Math.max(0.03, when + durationSec - t));
      voices.push(startInstrumentVoice(ctx, dest, inst, clamp(pattern[idx], 12, 118), t, velocity, noteDur, sampleResolver));
    }
    return voices;
  }

  return [startInstrumentVoice(ctx, dest, inst, midiPitch, when, velocity, durationSec, sampleResolver)];
}

function chipPercussionVoice(ctx: BaseAudioContext, dest: AudioNode, inst: JDInstrumentInstance,
  perc: number, when: number, velocity = perc === 2 ? 0.45 : 0.68) {
  const pitch = perc === 1 ? 36 : perc === 2 ? 84 : 62;
  return startInstrumentVoice(ctx, dest,
    { ...inst, chipWave: perc === 1 ? 'triangle' : 'noise', params: { ...inst.params, decay: perc === 2 ? 0.04 : 0.11, sustain: 5, release: 0.03 } },
    pitch, when, velocity, perc === 2 ? 0.04 : 0.09);
}

/**
 * Triggers a single 16th-step of the ChiptuneSynth JD ChipGroove pattern (4 parts: lead, chord, bass, perc).
 */
export function triggerGrooveStep(
  ctx: BaseAudioContext,
  dest: AudioNode,
  inst: JDInstrumentInstance,
  stepIdx: number,
  when: number,
  stepSec: number,
): void {
  const slots = inst.groovePatterns?.length ? inst.groovePatterns : defaultGroovePatterns();
  const slot = slots[clamp(inst.grooveSlot ?? 0, 0, slots.length - 1)] ?? slots[0];
  const s = ((stepIdx % 16) + 16) % 16;

  const leadMidi = slot.steps.lead[s];
  if (leadMidi > 0) {
    startInstrumentVoice(ctx, dest, { ...inst, chipWave: inst.chipWave ?? 'pulse25' }, leadMidi, when, 0.72, stepSec * 0.85);
  }
  const chordMidi = slot.steps.chord[s];
  if (chordMidi > 0) {
    for (const semi of [0, 3, 7]) {
      startInstrumentVoice(ctx, dest, { ...inst, chipWave: 'triangle' }, chordMidi + semi, when, 0.42, stepSec * 2.4);
    }
  }
  const bassMidi = slot.steps.bass[s];
  if (bassMidi > 0) {
    startInstrumentVoice(ctx, dest, { ...inst, chipWave: 'triangle' }, bassMidi, when, 0.82, stepSec * 0.9);
  }
  const perc = slot.steps.perc[s];
  if (perc > 0) chipPercussionVoice(ctx, dest, inst, perc, when);
}

/**
 * Realtime polyphonic instrument host for live keyboard/touch/Web MIDI play,
 * with built-in real AnalyserNode tap (for Waveform Art & Retro Display),
 * live BPM-synced Arpeggiator, live Groovebox audition, and zero stuck notes.
 */
export class LiveInstrumentSession {
  private ctx: AudioContext;
  private bus: GainNode;
  public analyser: AnalyserNode;
  private activeVoices = new Map<number, VoiceHandle>();
  private heldKeys = new Set<number>();
  private latchedKeys = new Set<number>();
  private arpTimer: number | null = null;
  private arpStep = 0;
  private grooveTimer: number | null = null;
  private grooveStep = 0;
  private inst: JDInstrumentInstance;
  private bpm: number;
  private sampleResolver?: SampleBufferResolver;
  private onGrooveStep?: (step: number) => void;
  private onActiveNotesChange?: (notes: number[]) => void;

  constructor(
    ctx: AudioContext,
    dest: AudioNode,
    inst: JDInstrumentInstance,
    bpm: number,
    sampleResolver?: SampleBufferResolver,
    callbacks?: {
      onGrooveStep?: (step: number) => void;
      onActiveNotesChange?: (notes: number[]) => void;
    },
  ) {
    this.ctx = ctx;
    this.inst = inst;
    this.bpm = bpm;
    this.sampleResolver = sampleResolver;
    this.onGrooveStep = callbacks?.onGrooveStep;
    this.onActiveNotesChange = callbacks?.onActiveNotesChange;

    this.bus = ctx.createGain();
    this.bus.gain.value = 1;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.72;
    this.bus.connect(this.analyser);
    this.analyser.connect(dest);
  }

  public update(inst: JDInstrumentInstance, bpm: number): void {
    const arpChanged =
      this.inst.arpMode !== inst.arpMode ||
      this.inst.arpDivision !== inst.arpDivision ||
      this.inst.arpHold !== inst.arpHold ||
      this.bpm !== bpm;
    this.inst = inst;
    this.bpm = bpm;
    if (inst.id === 'jd-chiptune' && !inst.arpHold) {
      this.latchedKeys.clear();
    }
    if (arpChanged) {
      this.syncArpTimer();
    }
  }

  public noteOn(midiPitch: number, velocity = 0.85): void {
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const pitch = clamp(Math.round(midiPitch), 0, 127);
    const useArp = this.inst.id === 'jd-chiptune' && this.inst.arpMode && this.inst.arpMode !== 'off';

    if (useArp) {
      if (this.inst.arpHold && this.heldKeys.size === 0) {
        this.latchedKeys.clear();
      }
      this.heldKeys.add(pitch);
      if (this.inst.arpHold) this.latchedKeys.add(pitch);
      this.emitActive();
      this.syncArpTimer(true);
      return;
    }

    // Re-trigger same note cleanly without overlapping stuck voice
    this.activeVoices.get(pitch)?.stopNow();
    const handle = startInstrumentVoice(
      this.ctx,
      this.bus,
      this.inst,
      pitch,
      this.ctx.currentTime + 0.002,
      velocity,
      undefined,
      this.sampleResolver,
    );
    this.activeVoices.set(pitch, handle);
    this.heldKeys.add(pitch);
    this.emitActive();
  }

  public noteOff(midiPitch: number): void {
    const pitch = clamp(Math.round(midiPitch), 0, 127);
    this.heldKeys.delete(pitch);
    const voice = this.activeVoices.get(pitch);
    if (voice) {
      voice.release();
      this.activeVoices.delete(pitch);
    }
    const useArp = this.inst.id === 'jd-chiptune' && this.inst.arpMode && this.inst.arpMode !== 'off';
    if (useArp && !this.inst.arpHold && this.heldKeys.size === 0) {
      this.stopArp();
    }
    this.emitActive();
  }

  public allNotesOff(): void {
    this.stopArp();
    this.stopGroove();
    this.heldKeys.clear();
    this.latchedKeys.clear();
    this.activeVoices.forEach((v) => v.stopNow());
    this.activeVoices.clear();
    this.emitActive();
  }

  public startGroove(): void {
    this.stopGroove();
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    this.grooveStep = 0;
    const stepMs = (60 / Math.max(20, this.bpm)) * 0.25 * 1000;
    const fire = () => {
      const s = this.grooveStep;
      triggerGrooveStep(this.ctx, this.bus, this.inst, s, this.ctx.currentTime + 0.008, stepMs / 1000);
      this.onGrooveStep?.(s);
      this.grooveStep = (s + 1) % 16;
    };
    fire();
    this.grooveTimer = window.setInterval(fire, Math.max(40, stepMs));
  }

  public stopGroove(): void {
    if (this.grooveTimer !== null) {
      window.clearInterval(this.grooveTimer);
      this.grooveTimer = null;
      this.onGrooveStep?.(-1);
    }
  }

  private syncArpTimer(triggerImmediate = false): void {
    const activeSet = this.inst.arpHold && this.latchedKeys.size ? this.latchedKeys : this.heldKeys;
    const useArp = this.inst.id === 'jd-chiptune' && this.inst.arpMode && this.inst.arpMode !== 'off';
    if (!useArp || activeSet.size === 0) {
      this.stopArp();
      return;
    }
    const stepSec = (60 / Math.max(20, this.bpm)) * arpDivisionBeats(this.inst.arpDivision);
    const fire = () => {
      const notes = Array.from(activeSet).sort((a, b) => a - b);
      if (!notes.length) {
        this.stopArp();
        return;
      }
      const octaves = Math.round(clamp(this.inst.arpOctaves ?? 1, 1, 3));
      const pool: number[] = [];
      for (let o = 0; o < octaves; o++) {
        for (const n of notes) pool.push(clamp(n + o * 12, 12, 118));
      }
      if (this.inst.arpMode === 'down') pool.reverse();
      else if (this.inst.arpMode === 'updown' && pool.length > 2) {
        pool.push(...pool.slice(1, -1).reverse());
      }
      const idx =
        this.inst.arpMode === 'random'
          ? Math.floor(Math.random() * pool.length)
          : this.arpStep % pool.length;
      const pitch = pool[idx];
      const gate = clamp((this.inst.params.arpGate ?? 68) / 100, 0.2, 0.95);
      startInstrumentVoice(this.ctx, this.bus, this.inst, pitch, this.ctx.currentTime + 0.004, 0.82, stepSec * gate, this.sampleResolver);
      this.arpStep++;
    };
    if (this.arpTimer !== null) window.clearInterval(this.arpTimer);
    if (triggerImmediate) {
      this.arpStep = 0;
      fire();
    }
    this.arpTimer = window.setInterval(fire, Math.max(35, stepSec * 1000));
  }

  private stopArp(): void {
    if (this.arpTimer !== null) {
      window.clearInterval(this.arpTimer);
      this.arpTimer = null;
      this.arpStep = 0;
    }
  }

  private emitActive(): void {
    const union = new Set<number>([...this.heldKeys, ...this.latchedKeys]);
    this.onActiveNotesChange?.(Array.from(union).sort((a, b) => a - b));
  }

  public dispose(): void {
    this.allNotesOff();
    try {
      this.bus.disconnect();
      this.analyser.disconnect();
    } catch {}
  }
}
