// node --import tsx scripts/measure-adaptive.mjs /path/to/Whiptails
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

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
import { Processor } from '../src/suite/dsp.ts';
import { device, latency } from '../src/suite/spec.ts';
import { TempoMap } from '../src/tempo/tempoMap.ts';
const rate = 48000;
function run(id, x, params = {}) {
  const d = device(id);
  Object.assign(d.params, params);
  const proc = new Processor(d, rate, new TempoMap(120));
  const delay = latency(d, rate);
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length + delay; i++) {
    const v = x[i] ?? 0;
    proc.run(v, v, i / rate);
    if (i >= delay) out[i - delay] = proc.l;
  }
  return out;
}
const power = (x) => dot(x, x);
const peak = (x) => x.reduce((s, v) => Math.max(s, Math.abs(v)), 0);
const delta = (x, y) => x.map((v, i) => v - y[i]);
const dB = (x) => 10 * Math.log10(x);
console.log(
  'Track | DeClip error improvement | master RMS | sample peak | EQ RMS change | tail RMS change (dB)',
);
for (const name of ['03_Kick', '04_Snare', '07_Bass1', '09_Synth1', '11_Vox_Dry', '12_Vox_Wet']) {
  const raw = read(name),
    max = peak(raw);
  const x = raw.map((v) => v / max);
  const clipped = x.map((v) => Math.max(-0.8, Math.min(0.8, v)));
  const fixed = run('jd-declip', clipped, { clip: 0.8 });
  const master = run('jd-auto-master', x);
  const eq = run('jd-balance', x);
  const room = run('jd-dereverb', x);
  console.log(
    name,
    ...[
      dB(power(delta(x, clipped)) / power(delta(x, fixed))),
      dB(power(master) / x.length),
      2 * dB(peak(master)),
      dB(power(eq) / power(x)),
      dB(power(room) / power(x)),
    ].map((v) => v.toFixed(2)),
  );
}
