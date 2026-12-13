import type { Preset } from './model';

export function equalizer(ctx: BaseAudioContext) {
  const hp = ctx.createBiquadFilter(),
    low = ctx.createBiquadFilter(),
    mid = ctx.createBiquadFilter(),
    high = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.Q.value = -3;
  low.type = 'lowshelf';
  low.frequency.value = 180;
  mid.type = 'peaking';
  high.type = 'highshelf';
  high.frequency.value = 8500;
  hp.connect(low).connect(mid).connect(high);
  function sync(m: Preset) {
    const eq = m.eq && !m.bypass;
    const v = m.live;
    hp.frequency.value = eq ? v.hp : 0;
    low.gain.value = eq ? v.low : 0;
    mid.frequency.value = v.freq;
    mid.Q.value = v.q;
    mid.gain.value = eq ? v.mid : 0;
    high.gain.value = eq ? v.high : 0;
  }
  function response(frequencies: Float32Array<ArrayBuffer>) {
    const mag = new Float32Array(frequencies.length);
    const phase = new Float32Array(mag.length);
    const db = new Float32Array(mag.length);
    for (const filter of [hp, low, mid, high]) {
      filter.getFrequencyResponse(frequencies, mag, phase);
      for (let i = 0; i < mag.length; i++) db[i] += 20 * Math.log10(Math.max(1e-6, mag[i]));
    }
    return db;
  }
  return { input: hp, output: high, sync, response };
}
