import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureProgram } from '../src/booth/program';
import { encodeStereoWav } from '../src/audio/wavExport';
for (const sampleRate of [44100, 48000])
  test('Program loudness, silence and intersample peak at ' + sampleRate, async () => {
    const length = sampleRate * 10,
      data = new Float32Array(length);
    const read = async () =>
      measureProgram(await encodeStereoWav({ length, sampleRate, getChannelData: () => data }).arrayBuffer());
    const silence = await read();
    assert.equal(silence.lufs, null);
    assert.equal(silence.peak, null);
    assert.equal(silence.truePeak, null);
    for (let i = sampleRate * 9; i < length; i++)
      data[i] =
        0.5 *
        Math.sin(Math.PI / 4 + (Math.PI * i) / 2) *
        Math.min(1, (length - i) / 1000, (i - sampleRate * 9) / 1000);
    const burst = await read();
    assert.ok(burst.lufs !== null);
    assert.ok(
      Math.abs(burst.peak! + 9.031) < 0.02 && Math.abs(burst.truePeak! + 6.02) < 0.1,
      JSON.stringify(burst),
    );
    for (let i = 0; i < length; i++) data[i] = 0.1 * Math.sin((2 * Math.PI * 1000 * i) / sampleRate);
    const tone = await read();
    assert.ok(Math.abs(tone.lufs! + 20) < 0.15, JSON.stringify(tone));
  });
