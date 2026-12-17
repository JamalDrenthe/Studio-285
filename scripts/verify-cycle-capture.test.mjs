import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const worklet = readFileSync(new URL('../public/worklets/vocal.js', import.meta.url), 'utf8');

function capture(passes, shift = 0) {
  const messages = [];
  let Capture;
  const clock = {
    currentFrame: 0,
    sampleRate: 48000,
    AudioWorkletProcessor: class {
      port = { postMessage: (m) => messages.push(m) };
    },
    registerProcessor(name, processor) {
      if (name === 'vocal-capture') Capture = processor;
    },
  };
  runInNewContext(worklet, clock);
  const processor = new Capture();
  const send = (data) => processor.port.onmessage({ data });
  const cue = 317,
    frames = 4291,
    start = cue + shift;
  send({ cue, start, frames, passes });
  function block() {
    const dry = Float32Array.from({ length: 128 }, (_, i) => clock.currentFrame + i);
    const out = new Float32Array(128);
    processor.process([[dry], [new Float32Array(128).fill(-1)]], [[out]]);
    clock.currentFrame += 128;
    return out;
  }
  return { clock, messages, frames, start, cue, send, block };
}

test('Cycle boundaries split render quanta and capture chunks without losing or repeating any frames', () => {
  for (const compensation of [-180, 0, 180]) {
    const { clock, messages, frames, start, cue, block } = capture(3, compensation);
    while (clock.currentFrame < Math.max(start, cue) + frames * 3 + 128) {
      const at = clock.currentFrame,
        out = block();
      for (let i = 0; i < out.length; i++) assert.equal(out[i], at + i < cue + frames * 3 ? -1 : 0);
    }
    let frame = start,
      n = 0;
    for (const event of messages) {
      if (event.type === 'pass') assert.equal(frame, start + ++n * frames);
      else if (event !== 'done') for (const sample of event) assert.equal(sample, frame++);
    }
    assert.equal(n, 3);
    assert.equal(messages.at(-1), 'done');
    assert.equal(frame, start + 3 * frames);
  }
});

test('Finish is cancellable, scheduled stop has no extra take and immediate stop keeps only received audio', () => {
  for (const finish of [true, false]) {
    const { clock, messages, frames, start, send, block } = capture(0);
    send({ type: 'finish', enabled: true });
    send({ type: 'finish', enabled: false });
    while (clock.currentFrame < start + frames * 3 + 210) block();
    if (finish) {
      send({ type: 'finish', enabled: true });
      while (clock.currentFrame < start + frames * 4 + 128) block();
    } else send('stop');
    assert.equal(messages.filter((e) => e.type === 'pass').length, finish ? 4 : 3);
    assert.equal(
      messages.reduce((n, x) => n + (x.BYTES_PER_ELEMENT ? x.length : 0), 0),
      finish ? frames * 4 : clock.currentFrame - start,
    );
    assert.equal(messages.at(-1), 'done');
  }
});
