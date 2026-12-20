import url from '@sapphi-red/web-noise-suppressor/rnnoise.wasm?url';
import { speechEngine, splitHarmonics, stereoCenter, subtractBacking } from './repairKernels';
import { encodeStereoWav } from '../audio/wavExport';
self.onmessage = async ({ data }) => {
  try {
    const { left, right, mode } = data as { left: Float32Array; right: Float32Array; mode: string };
    let main: Float32Array[];
    if (mode === 'harmonic') main = splitHarmonics(left, right);
    else if (mode === 'center') {
      const center = stereoCenter(left, right);
      main = [center, center];
    } else if (mode === 'backing') main = subtractBacking([left, right], data.backing);
    else {
      const response = await fetch(url);
      if (!response.ok) throw Error('RNNoise unavailable');
      const denoise = await speechEngine(await response.arrayBuffer());
      if (mode === 'voice') {
        const mono = denoise(left.map((x, i) => (x + right[i]) / 2));
        main = [mono, mono];
      } else {
        const amount = Math.max(0, Math.min(1, data.strength / 100));
        main = [left, right].map((source) => {
          const wet = denoise(source);
          for (let i = 0; i < wet.length; i++) wet[i] = source[i] + amount * (wet[i] - source[i]);
          return wet;
        });
      }
    }
    const rest = [left, right].map((x, ch) => x.map((v, i) => v - main[ch][i]));
    let peak = 1;
    for (const channel of [...main, ...rest]) for (const x of channel) peak = Math.max(peak, Math.abs(x));
    if (!Number.isFinite(peak)) throw Error('Invalid output');
    if (peak > 1)
      for (const channel of new Set([...main, ...rest]))
        for (let i = 0; i < channel.length; i++) channel[i] /= peak;
    const wav = (pair: Float32Array[]) =>
      encodeStereoWav({ length: left.length, sampleRate: 48000, getChannelData: (i) => pair[i].slice() });
    self.postMessage({ main: wav(main), rest: wav(rest), peak });
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
