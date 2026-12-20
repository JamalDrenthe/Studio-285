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
  private positions: {frame:number;origin:number;map?:TempoMap}[]=[];
  private cursor=0;
  done = false;
  stamp = 0;
  peak = 0;
  out = 0;
  gr = 1;
  worst = 0;
  measurement = false;
  telemetry = false;
  tp?: Reconstructed;
  reference: Float32Array;
  pos = 0;
  delay: number;
  // Non-invasive telemetry accumulators (never affect audio output)
  compressorMeter = false;
  minimumGain = 1;
  tCount = 0;
  tDryPeak = 0;
  tOutPeak = 0;
  tWetPeakL = 0;
  tWetPeakR = 0;
  tWetSqL = 0;
  tWetSqR = 0;
  tWetCross = 0;
  tDrySq = 0;
  tOutSq = 0;
  constructor(options?: any) {
    super();
    const { d, bpm, segments, origin, beat, beats, telemetry } = options.processorOptions;
    this.origin = origin;
    this.fx = new Processor(d, sampleRate, new TempoMap(bpm, segments), beat, beats);
    this.compressorMeter = telemetry === true && (d.id === 'jd-compressor' || d.id === 'jd-master-comp');
    this.measurement = d.id === 'jd-guard';
    this.telemetry =
      telemetry === true && (d.id === 'jd-space' || d.id === 'jd-echo' || d.id === 'jd-clean' || d.id === 'jd-grid');
    if (this.measurement && d.params.detector) this.tp = new Reconstructed(sampleRate, d.params);
    this.delay = latency(d, sampleRate);
    this.reference = new Float32Array(this.delay + 1);
    this.port.onmessage = (e) => {
      if (e.data === 'dispose') this.done = true;
      else if(e.data?.position){
        const {frame,origin,tempo}=e.data.position;
        if(!Number.isSafeInteger(frame)||!Number.isFinite(origin))return;
        // A new transport edit supersedes any future wraps scheduled during lookahead.
        this.positions=this.positions.slice(this.cursor).filter(p=>p.frame<frame);
        this.cursor=0;
        this.positions.push({frame,origin,map:tempo&&new TempoMap(tempo.bpm,tempo.segments)});
        if(e.data.position.ack)this.port.postMessage({scheduledFrame:frame});
      }
      else if (typeof e.data?.parameter === 'string') this.fx.setParameter(e.data.parameter, e.data.value);
      else if (e.data?.patterns) this.fx.setPatterns(e.data.patterns);
    };
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    if (this.done) return false;
    const a = inputs[0],
      w = inputs[1],
      out = outputs[0],
      fx = this.fx,
      id = fx.d.id;
    for (let i = 0; i < out[0].length; i++) {
      while(this.cursor<this.positions.length&&currentFrame+i>=this.positions[this.cursor].frame){
        const position=this.positions[this.cursor++];
        this.origin=position.origin;
        if(position.map)fx.retime(position.map);
      }
      const l = a[0]?.[i] ?? 0,
        r = a[1]?.[i] ?? l,
        t = (currentFrame + i) / sampleRate + this.origin;
      fx.run(l, r, t, w?.[0]?.[i], w?.[1]?.[i]);
      out[0][i] = fx.l;
      out[1][i] = fx.r;
      if (this.compressorMeter && t >= 0) {
        this.minimumGain = Math.min(this.minimumGain,fx.gr);
        if (++this.tCount >= sampleRate / 30) {
          this.port.postMessage({ reductionDb: -20*Math.log10(Math.max(1e-6,this.minimumGain)), t });
          this.tCount = 0;
          this.minimumGain = 1;
        }
      }
      if (this.telemetry && t >= 0) {
        const dryAbs = Math.max(Math.abs(l), Math.abs(r));
        const outAbs = Math.max(Math.abs(fx.l), Math.abs(fx.r));
        if (dryAbs > this.tDryPeak) this.tDryPeak = dryAbs;
        if (outAbs > this.tOutPeak) this.tOutPeak = outAbs;
        this.tDrySq += l * l + r * r;
        this.tOutSq += fx.l * fx.l + fx.r * fx.r;
        if (id === 'jd-space' || id === 'jd-echo') {
          const wl = fx.wetL;
          const wr = fx.wetR;
          const awl = Math.abs(wl);
          const awr = Math.abs(wr);
          if (awl > this.tWetPeakL) this.tWetPeakL = awl;
          if (awr > this.tWetPeakR) this.tWetPeakR = awr;
          this.tWetSqL += wl * wl;
          this.tWetSqR += wr * wr;
          this.tWetCross += wl * wr;
        }
        if (++this.tCount >= sampleRate / 30) {
          const n = this.tCount;
          if (id === 'jd-space') {
            const rmsL = Math.sqrt(this.tWetSqL / n);
            const rmsR = Math.sqrt(this.tWetSqR / n);
            const denom = Math.sqrt(this.tWetSqL * this.tWetSqR);
            const correlation = denom > 1e-12 ? Math.max(-1, Math.min(1, this.tWetCross / denom)) : 0;
            this.port.postMessage({
              kind: 'jd-space',
              t,
              dryPeak: this.tDryPeak,
              wetPeakL: this.tWetPeakL,
              wetPeakR: this.tWetPeakR,
              wetRmsL: rmsL,
              wetRmsR: rmsR,
              outPeak: this.tOutPeak,
              correlation,
            });
          } else if (id === 'jd-echo') {
            this.port.postMessage({
              kind: 'jd-echo',
              t,
              dryPeak: this.tDryPeak,
              wetPeakL: this.tWetPeakL,
              wetPeakR: this.tWetPeakR,
              outPeak: this.tOutPeak,
              leftMs: fx.echoLeftMs,
              rightMs: fx.echoRightMs,
            });
          } else if (id === 'jd-clean') {
            const dryRms = Math.sqrt(this.tDrySq / (2 * n));
            const outRms = Math.sqrt(this.tOutSq / (2 * n));
            const reductionDb =
              dryRms > 1e-5 ? Math.max(0, 20 * Math.log10(dryRms / Math.max(1e-6, outRms))) : 0;
            this.port.postMessage({
              kind: 'jd-clean',
              t,
              dryPeak: this.tDryPeak,
              outPeak: this.tOutPeak,
              reductionDb,
              gateOpen: fx.cleanGateOpen,
            });
          } else if (id === 'jd-grid') {
            this.port.postMessage({
              kind: 'jd-grid',
              t,
              phase: fx.gridPhase,
              delayMs: fx.gridDelayMs,
              vol: fx.gridVol,
              pattern: fx.d.params.pattern,
              dryPeak: this.tDryPeak,
              outPeak: this.tOutPeak,
            });
          }
          this.tCount = 0;
          this.tDryPeak = 0;
          this.tOutPeak = 0;
          this.tWetPeakL = 0;
          this.tWetPeakR = 0;
          this.tWetSqL = 0;
          this.tWetSqR = 0;
          this.tWetCross = 0;
          this.tDrySq = 0;
          this.tOutSq = 0;
        }
      }
    }
    if (this.tp) this.tp.run(out[0], out[1]);
    if (this.measurement) {
      const gain = 10 ** (fx.d.params.input / 20);
      for (let i = 0; i < out[0].length; i++) {
        while(this.cursor<this.positions.length&&currentFrame+i>=this.positions[this.cursor].frame){
        const position=this.positions[this.cursor++];
        this.origin=position.origin;
        if(position.map)fx.retime(position.map);
      }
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
