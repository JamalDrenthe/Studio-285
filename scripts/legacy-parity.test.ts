import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Processor } from '../src/suite/dsp';
import { device, latency } from '../src/suite/spec';
import { TempoMap } from '../src/tempo/tempoMap';
import { stages } from '../src/vocal/model';
import { processChain } from '../src/vocal/render';

test('legacy insert matches the existing offline stages on stereo after delay compensation', async () => {
  const input = [
    Float32Array.from({ length: 12000 }, (_, i) => 0.12 * Math.sin(0.8 * i) + 0.22 * Math.cos(i * 0.006)),
    Float32Array.from({ length: 12000 }, (_, i) => (i === 3040 ? 0.5 : 0)),
  ];
  for (const rate of [44100, 48000])
    for (const [mode, index] of [4, 5, 3, 6].entries()) {
      const d = device('jd-legacy');
      Object.assign(d.params, { amount: 100, mode });
      const reference = await processChain(input, rate, [
        { index, on: true, values: stages[index].params.map((v) => v[1]) },
      ]);
      const fx = new Processor(d, rate, new TempoMap(120)),
        delay = latency(d, rate);
      let error = 0;
      for (let i = 0; i < input[0].length + delay; i++) {
        fx.run(input[0][i] ?? 0, input[1][i] ?? 0, i / rate);
        if (i >= delay)
          error = Math.max(
            error,
            Math.abs(reference[0][i - delay] - fx.l),
            Math.abs(reference[1][i - delay] - fx.r),
          );
      }
      assert.ok(error < 1e-5, rate + ' ' + mode + ' ' + error);
    }
});
