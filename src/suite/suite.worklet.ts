import { Processor } from './dsp';
import { latency } from './spec';
import { Reconstructed } from './truePeak';
import { TempoMap } from '../tempo/tempoMap';
declare const currentFrame: number, sampleRate: number;
declare class AudioWorkletProcessor {
  port: MessagePort;
}
declare function registerProcessor(name: string, c: typeof AudioWorkletProcessor): void;
class SuiteNode extends AudioWorkletProcessor {
  fx: Processor;
  origin: number;
  done = false;
  stamp = 0;
  peak = 0;
  out = 0;
  gr = 1;
  worst = 0;
  measurement = false;
  tp?: Reconstructed;
  reference: Float32Array;
  pos = 0;
  delay: number;
  constructor(options?: any) {
    super();
    const { d, bpm, segments, origin, beat, beats } = options.processorOptions;
    this.origin = origin;
    this.fx = new Processor(d, sampleRate, new TempoMap(bpm, segments), beat, beats);
    this.measurement = d.id === 'jd-guard';
    if (this.measurement && d.params.detector) this.tp = new Reconstructed(sampleRate, d.params);
    this.delay = latency(d, sampleRate);
    this.reference = new Float32Array(this.delay + 1);
    this.port.onmessage = (e) => {
      if (e.data === 'dispose') this.done = true;
      else if (e.data?.patterns) this.fx.setPatterns(e.data.patterns);
    };
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    if (this.done) return false;
    const a = inputs[0],
      w = inputs[1],
      out = outputs[0],
      fx = this.fx;
    for (let i = 0; i < out[0].length; i++) {
      const l = a[0]?.[i] ?? 0,
        r = a[1]?.[i] ?? l,
        t = (currentFrame + i) / sampleRate + this.origin;
      fx.run(l, r, t, w?.[0]?.[i], w?.[1]?.[i]);
      out[0][i] = fx.l;
      out[1][i] = fx.r;
    }
    if (this.tp) this.tp.run(out[0], out[1]);
    if (this.measurement) {
      const gain = 10 ** (fx.d.params.input / 20);
      for (let i = 0; i < out[0].length; i++) {
        const l = a[0]?.[i] ?? 0,
          r = a[1]?.[i] ?? l,
          t = (currentFrame + i - this.delay) / sampleRate + this.origin;
        this.reference[this.pos] = Math.max(Math.abs(l), Math.abs(r)) * gain;
        this.pos = (this.pos + 1) % this.reference.length;
        if (t < 0) continue;
        const dry = this.reference[this.pos],
          wet = Math.max(Math.abs(out[0][i]), Math.abs(out[1][i]));
        this.peak = Math.max(this.peak, dry);
        this.out = Math.max(this.out, wet);
        if (dry > 1e-5 && wet / dry < this.gr) {
          this.gr = wet / dry;
          this.worst = t;
        }
        if (++this.stamp >= sampleRate / 30) {
          this.port.postMessage([this.peak, this.out, this.gr, this.worst]);
          this.stamp = 0;
          this.peak = this.out = 0;
          this.gr = 1;
        }
      }
    }
    return true;
  }
}
registerProcessor('jd-suite-v1', SuiteNode);
