/* Two-channel WSOLA and transient slicing. The project rate advances a sample-absolute
 * source cursor; individual grains/slices advance only at native sample rate. */
class StudioClipTimeStretch extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'rate', defaultValue: 1, minValue: .015, maxValue: 64, automationRate: 'a-rate' }];
  }

  constructor(options) {
    super();
    const p = options.processorOptions;
    this.channels = p.channels;
    this.sourceRate = p.sourceRate;
    this.native = p.sourceRate / sampleRate;
    this.slice = p.mode === 'slice';
    this.boundaries = p.boundaries || new Uint32Array(0);
    this.startAt = Infinity;
    this.stopAt = Infinity;
    this.position = 0;
    this.sourceStart = 0;
    this.limit = 0;
    this.frames = 0;
    this.hop = Math.max(32, Math.round(sampleRate * .016));
    this.fade = Math.max(16, Math.round(sampleRate * .002));
    this.maxSearch = Math.max(12, Math.round(p.sourceRate * .009));
    this.compare = Math.max(24, Math.round(sampleRate * .008));
    this.head = 0;
    this.previous = 0;
    this.sliceEnd = Infinity;
    this.nextSlice = 0;
    this.age = 0;
    this.endPosted = false;
    this.port.onmessage = ({ data }) => {
      if (data.type === 'start' && this.startAt === Infinity) {
        this.startAt = data.frame;
        this.limit = Math.min(this.channels[0].length, data.sourceEnd);
        this.position = this.sourceStart = this.head = this.previous = data.sourceOffset;
        if (this.slice) {
          let lo = 0, hi = this.boundaries.length;
          while (lo < hi) {
            const m = (lo + hi) >>> 1;
            if (this.boundaries[m] <= this.position) lo = m + 1;
            else hi = m;
          }
          this.nextSlice = lo;
          this.sliceEnd = Math.min(this.limit, this.boundaries[lo] ?? Infinity);
        }
      } else if (data.type === 'stop') {
        this.stopAt = data.frame;
      }
    };
  }

  read(channel, index) {
    if (index < this.sourceStart || index >= this.limit) return 0;
    const i = index | 0;
    const next = i + 1 < this.limit ? channel[i + 1] : channel[i];
    return channel[i] + (next - channel[i]) * (index - i);
  }

  chooseHead(nominal, reference) {
    nominal = Math.min(this.limit - 1, Math.max(this.sourceStart, nominal));
    if (Math.abs(nominal - reference) < 1) return nominal;
    const c = this.channels[0];
    const search = this.maxSearch;
    const upper = Math.min(Math.floor(this.limit - 1), Math.round(nominal) + search);
    const lower = Math.max(Math.ceil(this.sourceStart), Math.round(nominal) - search);
    const scratch = Math.max(2, Math.round(this.sourceRate / 8000));
    // Coarse normalized correlation followed by a small sample-level refinement.
    // Probe stereo's second side only when the first is silent.
    let channel = c, energy = 0;
    for (let i=0; i<this.compare; i+=scratch) {
      const r = this.read(channel, reference + i * this.native);
      energy += r*r;
    }
    if (energy < .00001 && this.channels.length > 1) {
      channel = this.channels[1]; energy = 0;
      for (let i=0; i<this.compare; i+=scratch) {
        const r = this.read(channel, reference + i * this.native);
        energy += r*r;
      }
    }
    if (energy < .00001) return nominal;
    let best = Math.round(nominal), score = -Infinity;
    const probe = (start) => {
      let dot = 0, power = 0;
      for (let i=0; i<this.compare; i+=scratch) {
        const shift = i*this.native;
        const a = this.read(channel, reference + shift);
        const b = this.read(channel, start + shift);
        dot += a*b; power += b*b;
      }
      const match = power > .00001 ? dot / Math.sqrt(energy * power) - .055 * Math.abs(start - nominal)/search : -1;
      if (match > score) { score = match; best = start; }
    };
    for (let s=lower; s<=upper; s+=scratch) probe(s);
    const rough = best;
    for (let s=Math.max(lower,rough-scratch); s<=Math.min(upper,rough+scratch); s++) probe(s);
    return best;
  }

  end() {
    if (!this.endPosted) { this.endPosted = true; this.port.postMessage('ended'); }
    return false;
  }

  process(_inputs, outputs, parameters) {
    const out = outputs[0], rates = parameters.rate;
    if (!out?.length) return true;
    const n = out[0].length;
    for (let i=0; i<n; i++) {
      const frame = currentFrame + i;
      if (frame >= this.stopAt + this.fade) return this.end();
      if (frame < this.startAt) continue;
      if (this.position >= this.limit) return this.end();
      const rate = rates.length > 1 ? rates[i] : rates[0];
      const advance = rate * this.native;
      const edge = Math.min(1, (this.frames+1) / this.fade,
        (this.limit - this.position) / (this.fade * advance),
        (this.stopAt + this.fade - frame) / this.fade);
      if (this.slice) {
        while (this.nextSlice < this.boundaries.length && this.position >= this.boundaries[this.nextSlice]) {
          this.previous = this.head;
          this.head = this.boundaries[this.nextSlice++];
          this.sliceEnd = Math.min(this.limit, this.boundaries[this.nextSlice] ?? Infinity);
          this.age = 0;
        }
        // Do not play the next transient early when stretching the current slice.
        const tail = Math.max(0, Math.min(1,(this.sliceEnd-this.head)/(this.fade*this.native)));
        const entry = Math.min(1, (this.age+1) / this.fade);
        for (let c=0; c<out.length; c++) {
          const source = this.channels[c];
          out[c][i] = this.read(source, this.head) * tail * entry * edge;
        }
        this.head += this.native;
        this.age++;
      } else {
        if (this.frames > 0 && this.age >= this.hop) {
          this.previous = this.head;
          this.head = this.chooseHead(this.position,this.previous);
          this.age = 0;
        }
        const blend = this.frames < this.hop ? 1 : .5 - .5 * Math.cos(Math.PI*this.age/this.hop);
        for (let c=0; c<out.length; c++) {
          const source = this.channels[c];
          out[c][i] = (this.read(source,this.previous)*(1-blend)+this.read(source,this.head)*blend)*edge;
        }
        this.head += this.native;
        this.previous += this.native;
        this.age++;
      }
      this.frames++;
      this.position += advance;
    }
    return true;
  }
}
registerProcessor('jd-clip-time-stretch-v1', StudioClipTimeStretch);
