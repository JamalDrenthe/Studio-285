// Short, repeatable broadband pulses at a peak below -30 dBFS.
export function probe(rate: number) {
  const pulse = new Float32Array(Math.round(rate * 0.008));
  let seed = 285;
  for (let i = 0; i < pulse.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pulse[i] = (seed / 2147483648 - 1) * 0.03 * Math.sin((Math.PI * i) / pulse.length);
  }
  return pulse;
}
export function delayMs(samples: Float32Array, rate: number) {
  const pulse = probe(rate);
  const power = pulse.reduce((n, x) => n + x * x, 0);
  const error = () =>
    Error('No stable loopback within 250 ms. Check the cable and input level. Rec shift unchanged.');
  const delays = [0, 0.35].map((seconds) => {
    const start = Math.round(seconds * rate);
    let best = 0,
      delay = -1;
    for (let i = 0; i <= Math.round(0.3 * rate); i++) {
      let dot = 0,
        energy = 0;
      for (let j = 0; j < pulse.length; j++) {
        const x = samples[start + i + j];
        dot += pulse[j] * x;
        energy += x * x;
      }
      if (energy < pulse.length * 1e-8) continue;
      const score = Math.abs(dot) / Math.sqrt(power * energy);
      if (score > best) {
        best = score;
        delay = i;
      }
    }
    if (best < 0.48 || delay > rate * 0.25) throw error();
    return delay;
  });
  if (Math.abs(delays[0] - delays[1]) > rate * 0.001) throw error();
  return Math.round(((delays[0] + delays[1]) * 500) / rate);
}

export async function measureLoopback(ctx: AudioContext, input: AudioNode, signal: AbortSignal) {
  const rate = ctx.sampleRate;
  const samples = new Float32Array(Math.round(0.7 * rate));
  const data = ctx.createBuffer(1, samples.length, rate);
  const pulse = probe(rate);
  data.copyToChannel(pulse, 0);
  data.copyToChannel(pulse, 0, Math.round(0.35 * rate));
  const tone = ctx.createBufferSource();
  tone.buffer = data;
  const capture = new AudioWorkletNode(ctx, 'vocal-capture', {
    channelCount: 1,
    channelCountMode: 'explicit',
  });
  let timer: number | undefined;
  try {
    input.connect(capture).connect(ctx.destination);
    tone.connect(ctx.destination);
    const cue = Math.ceil((ctx.currentTime + 0.25) * rate);
    await new Promise<void>((resolve, reject) => {
      let at = 0;
      signal.onabort = () => reject(Error('Measurement stopped'));
      timer = window.setTimeout(() => reject(Error('Loopback timed out')), 3500);
      capture.port.onmessage = ({ data }) => {
        if (data === 'done') return at === samples.length ? resolve() : reject(Error('Incomplete loopback'));
        if (data instanceof Float32Array) {
          samples.set(data, at);
          at += data.length;
        }
      };
      capture.port.postMessage({ cue, start: cue, frames: samples.length, passes: 1 });
      tone.start(cue / rate);
    });
    return delayMs(samples, rate);
  } finally {
    clearTimeout(timer);
    signal.onabort = null;
    tone.disconnect();
    capture.port.postMessage('stop');
    capture.port.close();
    capture.disconnect();
    input.disconnect();
  }
}
