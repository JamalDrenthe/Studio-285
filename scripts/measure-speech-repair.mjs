// Optional local benchmark: node --import tsx scripts/measure-speech-repair.mjs
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { speechEngine } from '../src/suite/repairKernels.ts';
const bin = fs.readFileSync(
  createRequire(import.meta.url).resolve('@sapphi-red/web-noise-suppressor/rnnoise.wasm'),
);
const run = await speechEngine(Uint8Array.from(bin).buffer);
const voice = Float32Array.from(
  new Float32Array(
    Uint8Array.from(
      execFileSync(
        'ffmpeg',
        [
          '-v',
          'error',
          '-f',
          'lavfi',
          '-i',
          "flite=text='She sang softly before the chorus. Please keep the clear bright signal and reduce the steady background noise.':voice=slt",
          '-ar',
          '48000',
          '-ac',
          '1',
          '-f',
          'f32le',
          'pipe:1',
        ],
        { maxBuffer: 8000000 },
      ),
    ).buffer,
  ),
);
console.log('Input SNR, SI-SDR at 0, 25, 50, 75 and 100 percent wet (dB)');
let seed = 12345;
const energy = (x) => x.reduce((s, v) => s + v * v, 0);
const e = energy(voice),
  rms = Math.sqrt(e / voice.length);
for (const snr of [0, 5, 10, 20]) {
  const noisy = voice.map(
    (x) =>
      x + Math.sqrt(12) * rms * 10 ** (-snr / 20) * ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5),
  );
  const input = run(noisy);
  function score(x) {
    const g = x.reduce((s, v, i) => s + voice[i] * v, 0) / e;
    return (10 * Math.log10((g * g * e) / energy(x.map((v, i) => v - voice[i] * g)))).toFixed(2);
  }
  console.log(
    snr,
    [0, 0.25, 0.5, 0.75, 1].map((m) => score(input.map((v, i) => noisy[i] + m * (v - noisy[i])))),
  );
}
