// node --import tsx scripts/measure-stems.mjs /path/to/Whiptails
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { stereoCenter, subtractBacking } from '../src/suite/repairKernels.ts';

const dot = (x, y) => x.reduce((s, v, i) => s + v * y[i], 0);
function read(name) {
  const pcm = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      join(process.argv[2], name + '.opus'),
      '-ac',
      '1',
      '-ar',
      '48000',
      '-f',
      'f32le',
      'pipe:1',
    ],
    { maxBuffer: 16000000 },
  );
  const x = new Float32Array(Uint8Array.from(pcm).buffer);
  const rms = Math.sqrt(dot(x, x) / x.length);
  if (!rms) throw Error('Empty track: ' + name);
  return x.map((v) => (v * 0.04) / rms);
}
const [kick, snare, bass, synth] = ['03_Kick', '04_Snare', '07_Bass1', '09_Synth1'].map(read);
for (const name of ['11_Vox_Dry', '12_Vox_Wet']) {
  const target = read(name);
  for (const centered of [false, true]) {
    const backing = [kick, snare].map((x, ch) =>
      x.map((v, i) => v + (centered ? bass[i] + synth[i] : ch ? synth[i] : bass[i])),
    );
    const mix = backing.map((x) => x.map((v, i) => target[i] + v));
    const average = ([a, b]) => a.map((v, i) => (v + b[i]) / 2);
    function score(x) {
      const g = dot(x, target) / dot(target, target);
      const err = x.map((v, i) => v - g * target[i]);
      return (10 * Math.log10((g * g * dot(target, target)) / dot(err, err))).toFixed(2);
    }
    const reference = backing.map((x) => x.map((v) => v * 0.6));
    console.log(
      name,
      centered ? 'shared bass and synth' : 'panned bass and synth',
      ...[
        average(mix),
        stereoCenter(...mix),
        ...[0, 1, 12, 48, 240].map((n) =>
          average(
            subtractBacking(
              mix,
              reference.map((x) => x.map((_, i) => x[i - n] ?? 0)),
            ),
          ),
        ),
      ].map(score),
    );
  }
}
