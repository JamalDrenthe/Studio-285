import { writeFileSync } from 'node:fs';
import { encodeStereoWav } from '../src/audio/wavExport.ts';
export function song(rate = 48000, seconds = 4) {
  let phase = 0,
    seed = 42;
  const voice = new Float32Array(rate * seconds),
    left = voice.slice(),
    right = voice.slice();
  for (let i = 0; i < voice.length; i++) {
    const t = (i / rate) % 4,
      j = Math.floor(t / 1.3),
      u = t - 1.3 * j;
    const hz = [224, 256.7, 335.5, 220][j] * 2 ** ((u > 0.65 ? 14 * Math.sin(32 * t) : 0) / 1200);
    phase += (2 * Math.PI * hz) / rate;
    const noise = (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
    const env = Math.max(0, Math.min(1, (u - 0.09) * 30, (1.17 - u) * 15));
    if (j < 3)
      voice[i] =
        env *
          0.25 *
          (Math.sin(phase) +
            0.44 * Math.sin(phase * 2) +
            0.18 * Math.sin(phase * 3) +
            0.09 * Math.sin(phase * 6)) +
        (u < 0.07 ? 0.009 * noise : 0);
    const beat = t % 0.5,
      pulse =
        Math.sin(2 * Math.PI * (55 * beat + 3 * (1 - Math.exp(-beat * 24)))) * Math.exp(-beat * 18) * 0.13 +
        noise * 0.05 * Math.exp((-t % 0.25) * 60);
    const chord = [
      [48, 52, 55, 60],
      [41, 48, 53, 57],
      [43, 47, 50, 55],
      [48, 52, 55, 60],
    ][Math.floor(t)];
    for (let k = 0; k < 4; k++) {
      const s =
        0.049 *
        Math.sin(2 * Math.PI * 440 * 2 ** ((chord[k] - 69) / 12) * t) *
        Math.min(1, (t % 1) * 80, (1 - (t % 1)) * 40);
      left[i] += s;
      right[i] += s * (k % 2 ? 1.15 : 0.72);
    }
    left[i] += pulse;
    right[i] += pulse;
  }
  return { voice, left, right };
}
export async function writeWav(path, rate, left, right = left) {
  const blob = encodeStereoWav({
    length: left.length,
    sampleRate: rate,
    getChannelData: (i) => (i ? right : left),
  });
  writeFileSync(path, new Uint8Array(await blob.arrayBuffer()));
}
if (process.argv[1]?.endsWith('/vocal-fixture.mjs')) {
  const { voice, left, right } = song();
  await writeWav('Stem.wav', 48000, voice);
  await writeWav('Beat.wav', 48000, left, right);
}
