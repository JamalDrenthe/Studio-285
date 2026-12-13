// Offline, non-destructive legacy vocal processors.
import {
  amplifyChannels,
  AMPLIFY_FACTORY_PRESETS,
  parseAmplifyPreset,
} from '../vendor/legacy-cool-edit/domain/effects/amplify.ts';
import {
  dynamicsChannels,
  DYNAMICS_FACTORY_PRESETS,
  parseDynamicsPreset,
} from '../vendor/legacy-cool-edit/domain/effects/dynamics.ts';
import {
  applyReverb,
  REVERB_FACTORY_PRESETS,
  parseReverbPreset,
} from '../vendor/legacy-cool-edit/domain/effects/reverb.ts';
import {
  warpX,
  filterChannels,
  FILTER_FACTORY_PRESETS,
  parseFilterPreset,
  type Convolver,
} from '../vendor/legacy-cool-edit/domain/effects/fft-filter.ts';
import {
  applyParametricEqualizer,
  PARAMETRIC_EQUALIZER_FACTORY_PRESETS,
  parseParametricEqualizerPreset,
} from '../vendor/legacy-cool-edit/domain/effects/parametric-equalizer.ts';
import {
  applyHissReduction,
  HISS_REDUCTION_FACTORY_PRESETS,
  parseHissReductionPreset,
} from '../vendor/legacy-cool-edit/domain/effects/hiss-reduction.ts';
import { normalizeChannels, normalizeDefaults } from '../vendor/legacy-cool-edit/domain/effects/normalize.ts';
import {
  applyHardLimiting,
  hardLimitingDefaults,
} from '../vendor/legacy-cool-edit/domain/effects/hard-limiting.ts';
const find = (rows: readonly string[], name: string) => {
  const row = rows.find((r) => r.split(',')[0].replaceAll('«', ',') === name);
  if (!row) throw new Error('Missing factory preset: ' + name);
  return row;
};
export function legacyVocalParameters() {
  return {
    1: parseAmplifyPreset(find(AMPLIFY_FACTORY_PRESETS, 'Center Wave')).params,
    2: parseDynamicsPreset(find(DYNAMICS_FACTORY_PRESETS, 'VocalComp, 8:1, -24, FastAttack')).params,
    3: { ...parseReverbPreset(find(REVERB_FACTORY_PRESETS, 'Tight and Close')).params, perception: 0 },
    4: {
      ...parseFilterPreset(find(FILTER_FACTORY_PRESETS, 'Mastering - Heavy & Wide')).params,
      window: 'gaussian' as const,
    },
    5: null,
    6: parseParametricEqualizerPreset(find(PARAMETRIC_EQUALIZER_FACTORY_PRESETS, 'Mackie High (Boost)'))
      .params,
    7: parseFilterPreset(find(FILTER_FACTORY_PRESETS, 'Kill The Mic Rumble')).params,
    8: parseHissReductionPreset(find(HISS_REDUCTION_FACTORY_PRESETS, 'High Hiss Reduction')).params,
    9: { ...normalizeDefaults, peakFraction: 0.7 },
    10: { ...hardLimitingDefaults, limitDb: -6.5 },
  };
}
export type LegacySlot = keyof ReturnType<typeof legacyVocalParameters>;
export const browserConvolve: Convolver = async (samples, coeffs, latency) => {
  const rate = 48000;
  const ctx = new OfflineAudioContext(1, samples.length + coeffs.length, rate);
  const buffer = ctx.createBuffer(1, samples.length, rate);
  buffer.copyToChannel(new Float32Array(samples), 0);
  const ir = ctx.createBuffer(1, coeffs.length, rate);
  ir.copyToChannel(new Float32Array(coeffs), 0);
  const src = ctx.createBufferSource(),
    conv = ctx.createConvolver();
  src.buffer = buffer;
  conv.normalize = false;
  conv.buffer = ir;
  src.connect(conv).connect(ctx.destination);
  src.start();
  return (await ctx.startRendering()).getChannelData(0).slice(latency, latency + samples.length);
};
export async function renderLegacySlot(
  slot: LegacySlot,
  input: readonly Float32Array[],
  rate: number,
  options: {
    convolve?: Convolver;
    reverbSeed?: number;
    confirmLimiterDefaults?: boolean;
    parameters?: ReturnType<typeof legacyVocalParameters>;
    graphic?: number[];
  } = {},
): Promise<Float32Array[]> {
  if (
    ![44100, 48000].includes(rate) ||
    input.length < 1 ||
    input.length > 2 ||
    !input[0].length ||
    input[0].length > rate * 60 * 10 ||
    input.some((c) => c.length !== input[0].length || c.some((v) => !Number.isFinite(v)))
  )
    throw new Error('Invalid legacy audio input');
  if (slot === 5 && !options.graphic) throw new Error('SpitClear curve unavailable');
  if (slot === 10 && !options.confirmLimiterDefaults)
    throw new Error('Confirm unverified limiter defaults before rendering');
  const p = options.parameters ?? legacyVocalParameters(),
    data = input.map((c) => new Float32Array(c)),
    conv = options.convolve ?? browserConvolve;
  let out: readonly Float32Array[];
  switch (slot) {
    case 1:
      out = amplifyChannels(data, p[1]);
      break;
    case 2:
      out = dynamicsChannels(data, rate, p[2]);
      break;
    case 3:
      out = await applyReverb(data, p[3], rate, options.reverbSeed ?? 1, conv);
      break;
    case 4:
      out = await filterChannels(data, p[4], conv);
      break;
    case 5: {
      // 20 half-octave bands, graphic EQ reconstructed from the visible SpitClear sliders.
      const hz = [
        31, 44, 63, 88, 125, 180, 250, 355, 500, 710, 1000, 1400, 2000, 2800, 4000, 5600, 8000, 11300, 16000,
        22000,
      ];
      if (options.graphic?.length !== 20) throw Error('Missing graphic bands');
      const points = hz.map((freq, i) => ({
        x: i === 19 ? 4096 : Math.round(warpX((freq * 8192) / rate)),
        y: 50 + (options.graphic![i] * 100) / 36,
      }));
      out = await filterChannels(
        data,
        { ...p[7], mode: 'logarithmic', min: -18, max: 18, fftSize: 1600, points },
        conv,
      );
      break;
    }
    case 6:
      out = applyParametricEqualizer(data, p[6], rate);
      break;
    case 7:
      out = await filterChannels(data, p[7], conv);
      break;
    case 8:
      out = applyHissReduction(data, p[8], rate);
      break;
    case 9:
      out = normalizeChannels(data, p[9]);
      break;
    case 10:
      out = applyHardLimiting(data, p[10], rate);
      break;
    default:
      throw new Error('Unknown legacy slot');
  }
  if (out.some((c) => c.some((v) => !Number.isFinite(v)))) throw new Error('Non-finite legacy output');
  return out.map((c) => new Float32Array(c));
}
