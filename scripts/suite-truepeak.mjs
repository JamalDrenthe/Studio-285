import { Reconstructed, delay } from '../src/suite/truePeak.ts';
import { encodeStereoWav } from '../src/audio/wavExport.ts';
import { spawnSync } from 'node:child_process';
import { strict as assert } from 'node:assert';
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
const root = process.argv[2] || 'suite-review';
mkdirSync(root, { recursive: true });
const probe = `
import sys,ctypes as c
b=c.CDLL('libebur128.so.1')
b.ebur128_init.restype=c.c_void_p
s=c.c_void_p(b.ebur128_init(2,int(sys.argv[1]),63))
data=sys.stdin.buffer.read()
assert b.ebur128_add_frames_float(s,data,len(data)//8)==0
x=c.c_double()
peak=[]
for i in [0,1]:
 assert b.ebur128_true_peak(s,i,c.byref(x))==0
 peak.append(x.value)
b.ebur128_destroy(c.byref(s))
print(max(peak))`;
function read(x, sr) {
  const p = spawnSync('python3', ['-c', probe, String(sr)], { input: Buffer.from(x.buffer) });
  if (p.status) throw Error(String(p.stderr));
  return 20 * Math.log10(Number(p.stdout));
}
let seed = 285,
  max = -100;
const isp = Float32Array.from(
  { length: 96000 },
  (_, i) => 1.12 * Math.sin((Math.floor(i / 2) * Math.PI) / 2 + Math.PI / 4),
);
assert.ok(read(isp, 48000) > 0);
for (const name of ['TruePeak.wav']) {
  if (existsSync(root + '/' + name)) {
    const b = readFileSync(root + '/' + name);
    const tp = read(
      Float32Array.from(new Int16Array(b.buffer, b.byteOffset + 44, (b.length - 44) / 2), (v) => v / 32768),
      b.readUInt32LE(24),
    );
    console.log(name, tp, 'dBTP');
    assert.ok(tp <= -1);
  }
}
for (const sr of [44100, 48000])
  for (const ahead of [0, 5, 20])
    for (const link of [0, 100]) {
      const wait = delay(sr, ahead),
        frames = sr * 2;
      const processor = new Reconstructed(sr, { ceiling: -1, ahead, link, release: 120 });
      const l = new Float32Array(128),
        r = l.slice(),
        out = new Float32Array(frames * 2),
        original = out.slice();
      for (let i = 0; i < frames + wait; i += 128) {
        for (let j = 0; j < 128; j++) {
          const k = i + j;
          const x =
            k >= frames
              ? 0
              : k === 0 || k === frames - 1
                ? 6
                : k < sr / 2
                  ? Math.sin((k * Math.PI) / 2 + Math.PI / 4) * 1.12
                  : k < sr
                    ? 3 * Math.sin(k * 2 * Math.PI * 0.47)
                    : k < sr * 1.5
                      ? ((seed = (seed * 16807) % 2147483647) / 1073741824 - 1) * 8
                      : Math.sin(k * 0.093) * Math.exp(-(k % 3000) / 160) * 5;
          l[j] = x;
          r[j] = k % 23 === 0 ? -x : x * 0.28;
          if (k < frames) {
            original[2 * k] = l[j];
            original[2 * k + 1] = r[j];
          }
        }
        processor.run(l, r);
        for (let j = 0; j < 128; j++) {
          const k = i + j - wait;
          if (k >= 0 && k < frames) {
            out[2 * k] = l[j];
            out[2 * k + 1] = r[j];
          }
        }
      }
      assert.ok(out[0] && out.at(-2));
      const peak = read(out, sr);
      const blob = await encodeStereoWav({
        length: frames,
        sampleRate: sr,
        getChannelData: (i) => out.filter((_, k) => k % 2 === i),
      });
      const bytes = Buffer.from(await blob.arrayBuffer());
      const pcm = Float32Array.from(
        new Int16Array(bytes.buffer, bytes.byteOffset + 44, frames * 2),
        (x) => x / 32768,
      );
      const wavPeak = read(pcm, sr);
      if (sr === 48000 && ahead === 5 && link === 100) writeFileSync(root + '/PeakProbe.wav', bytes);
      console.log(sr, ahead, link, wait, 'float / PCM dBTP', peak, wavPeak);
      max = Math.max(max, peak, wavPeak);
    }
console.log('Maximum', max);
assert.ok(max <= -1);
