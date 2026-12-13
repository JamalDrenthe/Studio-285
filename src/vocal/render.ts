import { legacyVocalParameters, renderLegacySlot, type LegacySlot } from '../audio/presets/legacyVocal.ts';
import { hostFft } from '../audio/vendor/legacy-cool-edit/domain/fft.ts';
import type { Convolver } from '../audio/vendor/legacy-cool-edit/domain/effects/fft-filter.ts';
import type { Slot } from './model.ts';

// A worker has no OfflineAudioContext. Overlap-add keeps memory bounded by the kernel length.
export const overlap: Convolver = async (x, h, latency) => {
  const size = 2 ** Math.ceil(Math.log2(h.length * 2)),
    step = size - h.length + 1;
  const hr = new Float64Array(size),
    hi = new Float64Array(size),
    r = hr.slice(),
    im = hi.slice();
  hr.set(h);
  hostFft(hr, hi, 1);
  const out = new Float32Array(x.length);
  for (let pos = 0; pos < x.length; pos += step) {
    r.fill(0);
    im.fill(0);
    r.set(x.subarray(pos, pos + step));
    hostFft(r, im, 1);
    for (let i = 0; i < size; i++) {
      const a = r[i];
      r[i] = a * hr[i] - im[i] * hi[i];
      im[i] = a * hi[i] + im[i] * hr[i];
    }
    hostFft(r, im, -1);
    const start = pos - latency;
    for (let i = Math.max(0, -start); i < Math.min(size, x.length - start); i++)
      out[i + start] += r[i] / size;
  }
  return out;
};
export async function processChain(
  input: Float32Array[],
  rate: number,
  slots: Slot[],
  progress = (n: number) => {},
) {
  let data = input;
  for (const { on, index, values: v } of slots) {
    if (!on) continue;
    const p = legacyVocalParameters(),
      slot = (index + 1) as LegacySlot;
    progress(index);
    switch (slot) {
      case 1:
        p[1].dcLeft = p[1].dcRight = v[0] / 100;
        break;
      case 2:
        [p[2].attackMs, p[2].releaseMs, p[2].inputGainDb, p[2].outputGainDb] = v;
        p[2].points[1].y = 1000 + v[4] * 10;
        p[2].points[2].y = 1000 + v[5] * 10;
        break;
      case 3:
        [
          p[3].totalLengthMs,
          p[3].attackTimeMs,
          p[3].perception,
          p[3].dryPercent,
          p[3].wetPercent,
          p[3].hfAbsorptionMs,
        ] = v;
        data = data.map((x) => {
          const y = new Float32Array(x.length + Math.ceil((rate * v[0]) / 1000));
          y.set(x);
          return y;
        });
        break;
      case 4:
        p[4].points[0].y = p[4].points[1].y = v[0] / 2;
        p[4].points[4].y = p[4].points[5].y = v[1] / 2;
        break;
      case 6:
        [p[6].bands[2].frequencyHz, p[6].bands[2].gainDb, p[6].bands[2].width] = v;
        break;
      case 7:
        p[7].points[1].x += v[0];
        p[7].points[2].x += v[0];
        break;
      case 8:
        [p[8].reduceByDb, p[8].noiseFloorAdjustDb, p[8].spectralDecayPercent] = v;
        break;
      case 9:
        p[9].peakFraction = v[0] / 100;
        break;
      case 10:
        [p[10].limitDb, p[10].boostDb, p[10].lookAheadMs, p[10].releaseMs] = v;
        p[10].linkChannels = !!v[4];
        break;
    }
    data = await renderLegacySlot(slot, data, rate, {
      convolve: overlap,
      parameters: p,
      graphic: v,
      confirmLimiterDefaults: true,
    });
    // Legacy release can overshoot by a fraction of a dB. Scale together to preserve the stereo image.
    if (slot === 10) {
      const ceiling = 10 ** (p[10].limitDb / 20);
      for (const group of p[10].linkChannels ? [data] : data.map((c) => [c])) {
        let peak = 0;
        for (const c of group) for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]));
        if (peak > ceiling) for (const c of group) for (let i = 0; i < c.length; i++) c[i] *= ceiling / peak;
      }
    }
  }
  return data;
}
