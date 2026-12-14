import type { StepSequencerRow } from '../types/daw';
import { midiToFrequency } from '../utils/musicTheory';

export function createNoiseBuffer(ctx: BaseAudioContext, seconds = 2.0): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buf;
}

export function createImpulseResponse(ctx: BaseAudioContext, durationSec = 2.4, decay = 2.8): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * durationSec);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const ch = impulse.getChannelData(c);
    for (let i = 0; i < length; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
    }
  }
  return impulse;
}

export function triggerSynthVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  midiPitch: number,
  t: number,
  durationSec: number,
  velocity: number,
  voice: 'lead' | 'chord' | 'bass' | 'keys' | 'sub',
  slideToMidi?: number
): void {
  if (voice === 'keys' || voice === 'sub') {
    const fundamental = midiToFrequency(midiPitch - (voice === 'sub' ? 24 : 0));
    const partials = voice === 'keys' ? [[1, .20, .8], [2, .085, .54], [3, .035, .3], [4.006, .012, .13]] :
      [[1, .42, .95], [2, .045, .78]];
    for (const [multiple, level, decay] of partials) {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const tail = Math.max(.07, durationSec * decay);
      oscillator.type = 'sine';
      oscillator.frequency.value = fundamental * multiple;
      gain.gain.setValueAtTime(.0001, t);
      gain.gain.exponentialRampToValueAtTime(Math.max(.0002, velocity * level), t + .008);
      gain.gain.exponentialRampToValueAtTime(.0001, t + tail);
      oscillator.connect(gain).connect(dest);
      oscillator.start(t);
      oscillator.stop(t + tail + .015);
    }
    return;
  }
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const amp = ctx.createGain();

  const baseFreq = midiToFrequency(midiPitch);
  osc1.type = voice === 'chord' ? 'triangle' : 'sawtooth';
  osc2.type = voice === 'bass' ? 'sine' : 'sawtooth';

  osc1.frequency.setValueAtTime(baseFreq, t);
  osc2.frequency.setValueAtTime(baseFreq * (voice === 'bass' ? 0.5 : 1.006), t);

  if (slideToMidi !== undefined) {
    const targetFreq = midiToFrequency(slideToMidi);
    osc1.frequency.exponentialRampToValueAtTime(targetFreq, t + durationSec * 0.85);
    osc2.frequency.exponentialRampToValueAtTime(targetFreq * 1.006, t + durationSec * 0.85);
  }

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(voice === 'bass' ? 580 : 3800, t);
  filter.frequency.exponentialRampToValueAtTime(voice === 'bass' ? 140 : 1200, t + durationSec);
  filter.Q.value = voice === 'lead' ? 3.0 : 1.4;

  const peak = Math.max(0.02, velocity * (voice === 'chord' ? 0.14 : voice === 'bass' ? 0.52 : 0.24));
  amp.gain.setValueAtTime(0.001, t);
  amp.gain.linearRampToValueAtTime(peak, t + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.001, t + durationSec);

  osc1.connect(filter);
  osc2.connect(filter);
  filter.connect(amp);
  amp.connect(dest);

  osc1.start(t);
  osc2.start(t);
  osc1.stop(t + durationSec + 0.02);
  osc2.stop(t + durationSec + 0.02);
}

export function triggerDrumVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer | null,
  row: StepSequencerRow,
  t: number,
  velocity: number,
  pitchOffset: number
): void {
  const gainScale = Math.max(0.05, velocity * row.volume);

  switch (row.synthType) {
    case 'kick': {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(148 * Math.pow(2, pitchOffset / 12), t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.11);
      g.gain.setValueAtTime(gainScale * 1.05, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.3);
      return;
    }
    case 'subKick': {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(88, t);
      osc.frequency.exponentialRampToValueAtTime(34, t + 0.22);
      g.gain.setValueAtTime(gainScale * 0.9, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.44);
      return;
    }
    case 'snare': {
      if (noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 1400;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(gainScale * 0.65, t);
        ng.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
        src.connect(hp);
        hp.connect(ng);
        ng.connect(dest);
        src.start(t);
        src.stop(t + 0.19);
      }
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(210, t);
      osc.frequency.exponentialRampToValueAtTime(115, t + 0.08);
      g.gain.setValueAtTime(gainScale * 0.5, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.14);
      return;
    }
    case 'clap': {
      if (!noiseBuffer) return;
      for (let i = 0; i < 3; i++) {
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1850;
        bp.Q.value = 1.4;
        const g = ctx.createGain();
        const offset = i * 0.012;
        g.gain.setValueAtTime(gainScale * 0.48, t + offset);
        g.gain.exponentialRampToValueAtTime(0.001, t + offset + (i === 2 ? 0.14 : 0.025));
        src.connect(bp);
        bp.connect(g);
        g.connect(dest);
        src.start(t + offset);
        src.stop(t + offset + 0.16);
      }
      return;
    }
    case 'hatClosed':
    case 'hatOpen':
    case 'shaker': {
      if (!noiseBuffer) return;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = row.synthType === 'shaker' ? 5400 : 7200;
      const g = ctx.createGain();
      const decay = row.synthType === 'hatOpen' ? 0.24 : 0.048;
      g.gain.setValueAtTime(gainScale * 0.34, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + decay);
      src.connect(hp);
      hp.connect(g);
      g.connect(dest);
      src.start(t);
      src.stop(t + decay + 0.02);
      return;
    }
    case 'percGlitch': {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(760 * Math.pow(2, pitchOffset / 12), t);
      osc.frequency.exponentialRampToValueAtTime(220, t + 0.055);
      g.gain.setValueAtTime(gainScale * 0.28, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.08);
      return;
    }
    case 'subBass':
      triggerSynthVoice(ctx, dest, 36 + pitchOffset, t, 0.24, gainScale * 0.72, 'bass');
      return;
    case 'leadChop':
      triggerSynthVoice(ctx, dest, 60 + pitchOffset, t, 0.16, gainScale * 0.42, 'lead');
      return;
    case 'vocalSlice': {
      const osc = ctx.createOscillator();
      const f1 = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(midiToFrequency(67 + pitchOffset), t);
      f1.type = 'bandpass';
      f1.frequency.setValueAtTime(1150, t);
      f1.frequency.exponentialRampToValueAtTime(1850, t + 0.12);
      f1.Q.value = 3.2;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(gainScale * 0.36, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(f1);
      f1.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.2);
      return;
    }
    case 'fxImpact': {
      if (!noiseBuffer) return;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(3400, t);
      lp.frequency.exponentialRampToValueAtTime(140, t + 0.5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(gainScale * 0.45, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
      src.connect(lp);
      lp.connect(g);
      g.connect(dest);
      src.start(t);
      src.stop(t + 0.54);
    }
  }
}
