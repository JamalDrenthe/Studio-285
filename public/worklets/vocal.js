// Record the input before inserts. Match the first captured frame to the transport clock.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(4096);
    this.n = 0;
    this.start = Infinity;
    this.size = Infinity;
    this.limit = Infinity;
    this.pass = 0;
    this.written = 0;
    this.port.onmessage = ({ data }) => {
      if (this.done) return;
      if (data === 'stop') return this.end();
      if (typeof data === 'number') { this.start = data; return; }
      if (data.type === 'finish') {
        this.limit = data.enabled ? Math.min(this.pass + 1, this.fixed) : this.fixed;
        return;
      }
      this.start = data.start;
      this.cue = data.cue;
      this.size = data.frames;
      this.limit = this.fixed = data.passes || Infinity;
    };
  }
  flush() {
    if (!this.n) return;
    const samples = this.buffer.slice(0, this.n);
    this.port.postMessage(samples, [samples.buffer]);
    this.n = 0;
  }
  end() {
    this.flush();
    this.done = true;
    this.port.postMessage('done');
  }
  process([input, backing], [output]) {
    if (this.done) return false;
    const frames = output[0].length;
    // The cue input is never mixed into the dry capture. Gate it on the exact
    // audible boundary even when recording compensation shifts the input.
    if (backing && this.cue !== undefined) {
      const count = Math.min(frames, this.cue + this.limit * this.size - currentFrame);
      for (let c = 0; c < output.length; c++) {
        const channel = backing[c] || backing[0];
        if (channel) for (let i = 0; i < count; i++) output[c][i] = channel[i];
      }
    }
    const x = input[0];
    for (let i = Math.max(0, this.start - currentFrame); i < frames && this.pass < this.limit; i++) {
      this.buffer[this.n++] = x?.[i] ?? 0;
      if (this.n === this.buffer.length) this.flush();
      if (++this.written === this.size) {
        this.flush();
        this.port.postMessage({ type: 'pass', number: ++this.pass });
        this.written = 0;
      }
    }
    if (this.pass === this.limit && currentFrame + frames >= this.cue + this.limit * this.size) this.end();
    return !this.done;
  }
}
class Duck extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'amount', defaultValue: 0, automationRate: 'k-rate' }];
  }
  constructor() {
    super();
    this.port.onmessage = (e) => {
      if (e.data === 'dispose') this.done = true;
    };
    this.env = 0;
    this.attack = Math.exp(-1 / (0.005 * sampleRate));
    this.release = Math.exp(-1 / (0.18 * sampleRate));
  }
  process([input, key], [output], { amount }) {
    if (this.done) return false;
    if (amount[0] === 0) {
      if (input.length) {
        output[0].set(input[0]);
        output[1].set(input[1] ?? input[0]);
      }
      this.env = 0;
      return true;
    }
    for (let i = 0; i < output[0].length; i++) {
      const v = Math.max(Math.abs(key[0]?.[i] || 0), Math.abs(key[1]?.[i] || 0));
      const a = v > this.env ? this.attack : this.release;
      this.env = a * this.env + (1 - a) * v;
      const reduction = Math.min(amount[0], Math.max(0, (20 * Math.log10(this.env + 1e-6) + 32) * 0.75));
      const gain = 10 ** (-reduction / 20);
      for (let c = 0; c < output.length; c++) output[c][i] = (input[c]?.[i] ?? input[0]?.[i] ?? 0) * gain;
    }
    return true;
  }
}
class PeakLimit extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'ceiling', defaultValue: 0.89, automationRate: 'k-rate' }];
  }
  constructor() {
    super();
    this.port.onmessage = (e) => {
      if (e.data === 'dispose') this.done = true;
    };
    this.gain = 1;
    this.speed = 1 - Math.exp(-1 / (sampleRate * 0.075));
  }
  process([input], [out], { ceiling }) {
    if (this.done) return false;
    for (let i = 0; i < out[0].length; i++) {
      const l = input[0]?.[i] ?? 0,
        r = input[1]?.[i] ?? l;
      this.gain = Math.min(
        this.gain + (1 - this.gain) * this.speed,
        ceiling[0] / Math.max(0.00001, Math.abs(l), Math.abs(r)),
      );
      out[0][i] = l * this.gain;
      out[1][i] = r * this.gain;
    }
    return true;
  }
}
registerProcessor('vocal-capture', Capture);
registerProcessor('vocal-duck', Duck);
registerProcessor('vocal-limit', PeakLimit);

// Linked downward expansion and a split-band de-esser. At zero amount this is a transparent pass-through.
class VoiceClean extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return ['gate', 'deEss'].map((name) => ({ name, defaultValue: 0, automationRate: 'k-rate' }));
  }
  constructor() {
    super();
    this.port.onmessage = (e) => {
      if (e.data === 'dispose') this.done = true;
    };
    this.low = [0, 0];
    this.cut = 1 - Math.exp((-2 * Math.PI * 5100) / sampleRate);
    this.env = 0;
    this.hiss = 0;
    this.attenuation = 1;
    this.open = 1;
    this.fast = 1 - Math.exp(-1 / (0.001 * sampleRate));
    this.slow = 1 - Math.exp(-1 / (0.085 * sampleRate));
  }
  process([input], [out], { gate, deEss }) {
    if (this.done) return false;
    if (!input.length) return true;
    const floor = gate[0] === 0 ? 0 : 10 ** (gate[0] / 20);
    for (let i = 0; i < out[0].length; i++) {
      const l = input[0][i],
        r = input[1]?.[i] ?? l;
      this.low[0] += this.cut * (l - this.low[0]);
      this.low[1] += this.cut * (r - this.low[1]);
      const left = l - this.low[0],
        right = r - this.low[1];
      this.env = Math.max(this.env * (1 - this.slow), Math.abs(l), Math.abs(r));
      this.hiss = Math.max(this.hiss * (1 - this.fast), Math.abs(left), Math.abs(right));
      const s = Math.min(1, Math.max(0, (this.hiss - 0.018) * 9));
      const target = deEss[0] ? 10 ** ((-s * deEss[0]) / 20) : 1;
      this.attenuation += (target - this.attenuation) * (target < this.attenuation ? this.fast : this.slow);
      const level = floor ? Math.min(1, (this.env / floor) ** 2) : 1;
      this.open += (level - this.open) * (level > this.open ? this.fast : this.slow);
      out[0][i] = (l + left * (this.attenuation - 1)) * this.open;
      out[1][i] = (r + right * (this.attenuation - 1)) * this.open;
    }
    return true;
  }
}
registerProcessor('vocal-clean', VoiceClean);

// Linked peak detector. The DAW controls level separately, so a ratio of 1 is true unity.
class StudioCompressor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return Object.entries({ threshold: -18, ratio: 1, attack: 0.01, release: 0.12 }).map(
      ([name, defaultValue]) => ({ name, defaultValue, automationRate: 'k-rate' }),
    );
  }
  constructor() {
    super();
    this.port.onmessage = (e) => {
      if (e.data === 'dispose') this.done = true;
    };
    this.peak = 0;
  }
  process([input], [out], { threshold, ratio, attack, release }) {
    if (this.done) return false;
    if (!input.length) {
      this.peak = 0;
      return true;
    }
    const up = Math.exp(-1 / (sampleRate * Math.max(0.00001, attack[0])));
    const down = Math.exp(-1 / (sampleRate * Math.max(0.001, release[0])));
    const knee = 10 ** (threshold[0] / 20),
      slope = 1 / ratio[0] - 1;
    for (let i = 0; i < out[0].length; i++) {
      const l = input[0][i],
        r = input[1]?.[i] ?? l;
      const x = Math.max(Math.abs(l), Math.abs(r));
      const a = x > this.peak ? up : down;
      this.peak = x + a * (this.peak - x);
      const g = this.peak > knee && slope !== 0 ? (this.peak / knee) ** slope : 1;
      out[0][i] = l * g;
      out[1][i] = r * g;
    }
    return true;
  }
}
registerProcessor('studio-compressor', StudioCompressor);
