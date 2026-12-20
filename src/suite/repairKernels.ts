import { transform, sineWindow, frameSize as N, hopSize as H } from './spectral';

type Runtime = {
  memory: WebAssembly.Memory;
  __wasm_call_ctors(): void;
  rnnoise_get_frame_size(): number;
  rnnoise_create(model: number): number;
  rnnoise_destroy(state: number): void;
  rnnoise_process_frame(state: number, output: number, input: number): number;
  malloc(bytes: number): number;
  free(pointer: number): void;
};
export async function speechEngine(binary: ArrayBuffer) {
  let lib: Runtime;
  const { instance } = await WebAssembly.instantiate(binary, {
    env: {
      emscripten_memcpy_big: (dest: number, src: number, size: number) => {
        new Uint8Array(lib.memory.buffer).copyWithin(dest, src, src + size);
        return dest;
      },
      emscripten_resize_heap: () => 0,
      __assert_fail: () => {
        throw Error('RNNoise assertion');
      },
    },
  });
  lib = instance.exports as unknown as Runtime;
  lib.__wasm_call_ctors();
  const n = lib.rnnoise_get_frame_size();
  if (n !== 480) throw Error('Unexpected RNNoise frame size');
  return (samples: Float32Array) => {
    const state = lib.rnnoise_create(0);
    if (!state) throw Error('Cannot initialize RNNoise');
    const ptr = lib.malloc(8 * n);
    try {
      if (!ptr) throw Error('Cannot allocate RNNoise frame');
      const input = new Float32Array(lib.memory.buffer, ptr, n);
      const output = new Float32Array(lib.memory.buffer, ptr + 4 * n, n);
      const result = new Float32Array(samples.length);
      // Flush the final delayed frame and discard startup padding.
      for (let start = 0; start < samples.length + n; start += n) {
        for (let j = 0; j < n; j++) input[j] = 32768 * (samples[start + j] ?? 0);
        lib.rnnoise_process_frame(state, ptr + 4 * n, ptr);
        if (start)
          for (let j = 0; j < n && start - n + j < samples.length; j++)
            result[start - n + j] = output[j] / 32768;
      }
      return result;
    } finally {
      if (ptr) lib.free(ptr);
      lib.rnnoise_destroy(state);
    }
  };
}

// Linked stereo masks, with nine neighboring frames and nine frequency bins.
// Keep a small sliding window rather than a full track spectrogram.
const bins = N / 2 + 1;
function frame() {
  return { a: new Float64Array(N), b: new Float64Array(N), power: new Float64Array(bins) };
}
function analyze(x: Float32Array, start: number, f: ReturnType<typeof frame>) {
  for (let i = 0; i < N; i++) f.a[i] = (x[start + i] ?? 0) * sineWindow[i];
  f.b.fill(0);
  transform(f.a, f.b);
  for (let i = 0; i < bins; i++) f.power[i] = f.a[i] ** 2 + f.b[i] ** 2;
}
export function splitHarmonics(left: Float32Array, right: Float32Array) {
  const a = new Float32Array(left.length),
    b = new Float32Array(right.length);
  const queue = Array.from({ length: 9 }, () => ({ l: frame(), r: frame() }));
  const time = new Float64Array(9),
    freq = time.slice();
  function push(start: number) {
    const f = queue.shift()!;
    queue.push(f);
    analyze(left, start, f.l);
    analyze(right, start, f.r);
    for (let i = 0; i < bins; i++) f.l.power[i] += f.r.power[i];
  }
  for (let i = -7; i < 1; i++) push(i * H);
  for (let start = -3 * H; start < left.length; start += H) {
    push(start + 4 * H);
    const { l, r } = queue[4];
    for (let i = 0; i < bins; i++) {
      for (let j = 0; j < 9; j++) {
        time[j] = queue[j].l.power[i];
        freq[j] = l.power[Math.max(0, Math.min(bins - 1, i + j - 4))];
      }
      const h = time.sort()[4],
        p = freq.sort()[4],
        gain = h / (h + p + 1e-20);
      for (const f of [l, r]) {
        f.a[i] *= gain;
        f.b[i] *= gain;
        if (i && i < bins - 1) {
          f.a[N - i] = f.a[i];
          f.b[N - i] = -f.b[i];
        }
      }
    }
    transform(l.a, l.b, true);
    transform(r.a, r.b, true);
    for (let j = Math.max(0, -start); j < N && start + j < a.length; j++) {
      const w = sineWindow[j] / (2 * N);
      a[start + j] += w * l.a[j];
      b[start + j] += w * r.a[j];
    }
  }
  return [a, b];
}

// A soft mask based on the complex difference between channels.
// Equal signals pass unchanged, fully panned signals cancel. No voice classifier.
export function stereoCenter(left: Float32Array, right: Float32Array) {
  if (left.length !== right.length) throw Error('Channel lengths differ');
  const output = new Float32Array(left.length);
  const l = frame(),
    r = frame();
  for (let start = -3 * H; start < left.length; start += H) {
    analyze(left, start, l);
    analyze(right, start, r);
    for (let k = 0; k < bins; k++) {
      const norm = Math.sqrt(l.power[k] + r.power[k]);
      const delta = Math.hypot(l.a[k] - r.a[k], l.b[k] - r.b[k]);
      const gain = norm ? 0.5 * Math.max(0, 1 - delta / norm) : 0;
      l.a[k] = (l.a[k] + r.a[k]) * gain;
      l.b[k] = (l.b[k] + r.b[k]) * gain;
      if (k && k < bins - 1) {
        l.a[N - k] = l.a[k];
        l.b[N - k] = -l.b[k];
      }
    }
    transform(l.a, l.b, true);
    for (let j = Math.max(0, -start); j < N && start + j < output.length; j++)
      output[start + j] += (l.a[j] * sineWindow[j]) / (2 * N);
  }
  return output;
}

// Least squares fit for an aligned instrumental from the same session.
export function subtractBacking(mix: Float32Array[], backing: Float32Array[]) {
  if (
    mix.length !== 2 ||
    backing.length !== 2 ||
    [...mix, ...backing].some((x) => x.length !== mix[0].length)
  )
    throw Error('Use an instrumental with the same start and length as the mix');
  // Search at most 10 ms at the worker's fixed 48 kHz rate. Sample evenly
  // distributed frames, then verify the candidate against the entire recording.
  const length = mix[0].length;
  const radius = Math.min(480, Math.floor(length / 8));
  function fit(offset: number, indices?: Int32Array) {
    let xy = 0,
      xx = 0,
      yy = 0;
    for (let ch = 0; ch < 2; ch++) {
      const a = mix[ch],
        b = backing[ch];
      for (let j = 0; j < (indices ? indices.length : length); j++) {
        const i = indices ? indices[j] : j;
        const x = a[i],
          y = b[i + offset] ?? 0;
        xy += x * y;
        xx += x * x;
        yy += y * y;
      }
    }
    return { offset, gain: yy ? xy / yy : 0, score: xx && yy ? xy / Math.sqrt(xx * yy) : 0 };
  }
  let best = fit(0);
  if (best.score < 0.999999 && radius) {
    const span = length - 2 * radius;
    const count = Math.min(span, 8192);
    // Deterministic jitter avoids locking the probe stride to periodic signals.
    const probes = Int32Array.from(
      { length: count },
      (_, i) => radius + Math.floor(((i + ((i * 0.61803398875) % 1)) * span) / count),
    );
    let candidate = fit(0, probes);
    for (let lag = -radius; lag <= radius; lag++) {
      const current = fit(lag, probes);
      if (Math.abs(current.score) > Math.abs(candidate.score) + 1e-8) candidate = current;
    }
    if (candidate.offset) {
      const checked = fit(candidate.offset);
      if (checked.score > Math.abs(best.score) + 1e-5) best = checked;
    }
  }
  if (!(best.score > 0.15)) throw Error('Backing too different, silent or out of sync');
  return mix.map((x, ch) => x.map((v, i) => v - best.gain * (backing[ch][i + best.offset] ?? 0)));
}
