import {readBlock} from './effectBlock';
import { LegacyInsert } from './legacyInsert';
import { Adaptive, adaptiveIds } from './adaptiveDSP';
import { Master, masterIds } from './masterDSP';
import { Creative, creativeIds, bufferSeconds } from './creativeDSP';
import { VocalRepair, repairIds } from './vocalRepair';
import { VoiceShift } from './voiceShift';
import { VocalRider, Doubler } from './vocalDSP';
import { ParametricEQ, StereoCompressor, Saturator, Transient, DynamicEQ, Multiband, ChannelStrip } from './mixingDSP';
import { BasicEffect } from './basicDSP';
import { fields, automatable, delayMs, valueAt, latency, type Device } from './spec';
import { Spectral } from './spectral';
import { TempoMap, PPQN } from '../tempo/tempoMap';
export const db = (v: number) => 10 ** (v / 20);
const follow = (ms: number, sr: number) => (ms ? 1 - Math.exp(-1000 / (ms * sr)) : 1);
class Ring {
  l: Float32Array;
  r: Float32Array;
  pos = 0;
  filled = 0;
  constructor(public n: number) {
    this.l = new Float32Array(n);
    this.r = this.l.slice();
  }
  put(l: number, r: number) {
    this.pos = (this.pos + 1) % this.n;
    this.l[this.pos] = l;
    this.r[this.pos] = r;
    this.filled++;
  }
  read(a: Float32Array, delay: number) {
    if (delay < 0 || delay >= this.n - 1 || delay >= this.filled) return 0;
    const i = Math.floor(delay),
      k = this.pos >= i ? this.pos - i : this.pos + this.n - i;
    return a[k] + (delay - i) * (a[k ? k - 1 : this.n - 1] - a[k]);
  }
}
// Monotonic queue includes the output sample and every sample in the lookahead.
class Peak {
  private q: Float64Array;
  private indices: Float64Array;
  private first = 0;
  private end = 0;
  private count = 0;
  gain = 1;
  soft = 1;
  constructor(public size: number) {
    this.q = new Float64Array(size + 2);
    this.indices = this.q.slice();
  }
  push(x: number) {
    const n = this.q.length;
    while (this.first !== this.end && this.indices[this.first] < this.count - this.size)
      this.first = (this.first + 1) % n;
    while (this.first !== this.end && this.q[(this.end + n - 1) % n] <= x) this.end = (this.end + n - 1) % n;
    this.q[this.end] = x;
    this.indices[this.end] = this.count++;
    this.end = (this.end + 1) % n;
    return this.q[this.first];
  }
  update(
    peak: number,
    linked: number,
    link: number,
    threshold: number,
    limit: number,
    attack: number,
    release: number,
  ) {
    const level = Math.max(1e-12, peak + (linked - peak) * link);
    const want = Math.min(1, Math.sqrt(threshold / level));
    this.soft += (want - this.soft) * (this.soft > want ? attack : release);
    const bound = Math.min(this.soft, limit / level);
    this.gain = Math.min(bound, this.gain + release * (bound - this.gain));
    return this.gain;
  }
}
class Filter {
  hi = 0;
  lo = 0;
  run(x: number, a: number, b: number) {
    this.hi += a * (x - this.hi);
    this.lo += b * (this.hi - this.lo);
    return this.hi - this.lo;
  }
}
class Notch {
  a: number;
  x = 0;
  y = 0;
  u = 0;
  v = 0;
  constructor(f: number, sr: number) {
    this.a = 2 * Math.cos((2 * Math.PI * f) / sr);
  }
  run(x: number) {
    const z = x - this.a * this.x + this.y + 0.998 * this.a * this.u - 0.998 ** 2 * this.v;
    this.y = this.x;
    this.x = x;
    this.v = this.u;
    this.u = z;
    return z;
  }
}
export class Processor {
  l = 0;
  r = 0;
  gr = 1;
  wetL = 0;
  wetR = 0;
  echoLeftMs = 0;
  echoRightMs = 0;
  gridPhase = 0;
  gridDelayMs = 0;
  gridVol = 1;
  cleanGateOpen = true;
  private vocalStart = 0;
  private vocalEnd = 0;
  private insert?: LegacyInsert | Adaptive | Master | Creative | VocalRepair | BasicEffect | ParametricEQ | StereoCompressor | Saturator | Transient | DynamicEQ | Multiband | ChannelStrip | VocalRider | Doubler | VoiceShift;
  private ring: Ring;
  private left: Peak;
  private right: Peak;
  private sl?: Spectral;
  private sr?: Spectral;
  private filtL = new Filter();
  private filtR = new Filter();
  private hum: Notch[] = [];
  private hold = 0;
  private gateFloor = 0;
  private closeThreshold = 0;
  private open = false;
  private envelope = 0;
  private head = 0;
  private previous = 0;
  private glide = 1;
  private phase = 0;
  private oldDelay = 0;
  private previousRead = 0;
  private fade = 1;
  private prevPattern = -1;
  private automation: string[];
  private blockMix=false;
  private attack: number;
  private release: number;
  private high: number;
  private low: number;
  private wait: number;
  private inc = 0;
  private out = 1;
  private threshold = 0;
  private ceiling = 1;
  private inGain = 1;
  private duck = 1;
  private interval = 0;
  private gridStart = 0;
  private gridTicks = 0;
  constructor(
    public d: Device,
    public rate: number,
    public map: TempoMap,
    public beat = PPQN,
    public beats = 4,
  ) {
    const p = d.params;
    if (d.id === 'jd-clipper' || d.id === 'jd-stereo' || d.id === 'jd-tremolo' || d.id === 'jd-autopan')
      this.insert = new BasicEffect(d.id, rate);
    else if (d.id === 'jd-vocal-rider') this.insert = new VocalRider(rate);
    else if (d.id === 'jd-multiband') this.insert = new Multiband(rate, p);
    else if (d.id === 'jd-channel-strip') this.insert = new ChannelStrip(rate);
    else if (d.id === 'jd-transient') this.insert = new Transient(rate);
    else if (d.id === 'jd-dynamic-eq') this.insert = new DynamicEQ(rate);
    else if (d.id === 'jd-saturator') this.insert = new Saturator();
    else if (d.id === 'jd-eq' || d.id === 'jd-master-eq') this.insert = new ParametricEQ(rate);
    else if (d.id === 'jd-compressor' || d.id === 'jd-master-comp') this.insert = new StereoCompressor(rate);
    const shifting = d.id === 'jd-formant' || d.id === 'jd-vocal-transformer';
    if (adaptiveIds.has(d.id)) this.insert = new Adaptive(d.id, rate);
    if (d.range && (d.id==='jd-legacy' || adaptiveIds.has(d.id) || masterIds.has(d.id) || creativeIds.has(d.id) || repairIds.has(d.id) || shifting || d.id === 'jd-vocal-rider' || d.id === 'jd-doubler')) {
      this.vocalStart = map.ticksToSeconds(d.range[0]);
      this.vocalEnd = map.ticksToSeconds(d.range[1]);
    }
    this.automation = Object.keys(d.automation ?? {});
    this.blockMix=!!readBlock(d.automation?.mix);
    this.wait = p.detector ? 0 : latency(d, rate);
    this.left = new Peak(this.wait);
    this.right = new Peak(this.wait);
    const slow = Math.min(map.baseBpm, ...map.segments.map((x) => x.bpm));
    this.ring = new Ring(
      4 +
        Math.ceil(
          d.id === 'jd-grid'
            ? rate * 24
            : d.id === 'jd-echo'
              ? rate * Math.max(4.1, delayMs(p, slow) * 0.001 + 0.05)
              : d.id === 'jd-linear-eq' ? 127
              : creativeIds.has(d.id) ? rate * bufferSeconds(d.id)
              : d.id === 'jd-vocal-align' ? rate * 0.151
              : d.id === 'jd-doubler'
                ? rate * (p.delayMs + p.spreadMs + p.driftMs) / 1000
                : shifting ? Math.max(this.wait, 2 * Math.round(0.02 * rate)) : this.wait,
        ),
    );
    if (d.id==='jd-legacy') this.insert=new LegacyInsert(p.mode,rate,this.wait,this.ring);
    if (masterIds.has(d.id)) this.insert = new Master(d.id, rate, this.ring);
    if (creativeIds.has(d.id)) this.insert = new Creative(d.id, rate, this.ring);
    if (repairIds.has(d.id)) this.insert = new VocalRepair(d.id, rate, this.ring);
    if (shifting && d.enabled) this.insert = new VoiceShift(rate, this.wait, this.ring);
    if (d.id === 'jd-doubler') this.insert = new Doubler(rate, this.ring);
    if (d.id === 'jd-clean') {
      if (p.mode !== 2) {
        this.sl = new Spectral(d, rate);
        this.sr = new Spectral(d, rate);
      }
      if (p.hum)
        this.hum = Array.from({ length: 6 }, (_, i) => new Notch((1 + (i >> 1)) * (p.hum === 1 ? 50 : 60), rate));
    }
    if (d.id === 'jd-gate') this.envelope = db(-p.minimum);
    this.attack = follow(p.attack, rate);
    this.release = follow(p.release, rate);
    this.high = 1 - Math.exp((-2 * Math.PI * p.high) / rate);
    this.low = 1 - Math.exp((-2 * Math.PI * p.low) / rate);
    this.gridTicks = beat * [1, beats / 2, beats, beats * 2, beats * 4][p.length];
    this.gridStart = d.range?.[0] ?? 0;
    this.update(0);
  }
  private liveKeys:string[]=[];
  private liveTargets:Record<string,number>={};
  setParameter(key: string, value: number) {
    const { id, params, automation } = this.d;
    if (!automatable(id,key) || !Number.isFinite(value) || key === 'pattern' ||
        (automation?.[key] && !automation[key].off) || (key==='ceiling' && params.detector)) return false;
    const [, , min, max] = fields[id][key];
    if (value < min || value > max) return false;
    if (!Object.hasOwn(this.liveTargets,key)) this.liveKeys.push(key);
    this.liveTargets[key]=value;
    return true;
  }
  setPatterns(points: [number, number][]) {
    if (this.d.id !== 'jd-grid') return;
    this.d.automation = { ...this.d.automation, pattern: { shape: 'step', points } };
    this.automation = Object.keys(this.d.automation);
  }
  retime(map:TempoMap){
    this.map=map;
    if(this.vocalEnd&&this.d.range){
      this.vocalStart=map.ticksToSeconds(this.d.range[0]);
      this.vocalEnd=map.ticksToSeconds(this.d.range[1]);
    }
  }
  private update(tick: number) {
    const { d, rate } = this,
      p = d.params;
    for(let i=0;i<this.liveKeys.length;i++){
      const k=this.liveKeys[i];
      p[k]+=(this.liveTargets[k]-p[k])*Math.min(1,32/(0.005*rate));
    }
    for (let j = 0; j < this.automation.length; j++) {
      const k = this.automation[j],
        v = valueAt(d.automation![k], tick, p[k]);
      p[k] = k === 'pattern' ? Math.round(v) : p[k] + (v - p[k]) * Math.min(1, 32 / (0.002 * rate));
    }
    if (this.insert) {
      this.insert.configure(p);
      return;
    }
    this.out = db(p.out ?? 0);
    this.inGain = db(p.input ?? 0);
    this.threshold = db(p.threshold ?? 0);
    if (d.id === 'jd-gate' || (d.id === 'jd-clean' && p.mode === 2)) {
      this.gateFloor = db(-p.minimum);
      this.closeThreshold = this.threshold * db(-p.hysteresis);
    }
    this.ceiling = p.detector ? Infinity : db(p.ceiling ?? 0) - 1.2 / 32767;
    this.duck = db(-p.depth);
    if (d.id === 'jd-echo') {
      this.interval = (rate * delayMs(p, this.map.bpmAtTick(tick))) / 1000;
      if (!this.head) this.previous = this.head = this.interval;
      if (p.mode !== 4 && Math.abs(this.head - this.interval) > 0.01) {
        if (this.glide >= 1) {
          this.previous = this.head;
          this.glide = 0;
          this.head = this.interval;
        }
      }
    }
  }
  private grid(l: number, r: number, t: number, seconds: number) {
    const { d, ring: b, rate, map } = this,
      p = d.params,
      k = p.pattern,
      c = d.curves?.[k];
    b.put(l, r);
    const cycle = this.gridTicks,
      pos = (t - this.gridStart + 1e-7) % cycle,
      u = pos / cycle;
    const start = Math.max(0, t - pos),
      step = k === 1 ? PPQN / 2 : k === 2 ? PPQN / 4 : PPQN / 3;
    let delta = 0,
      vol = 1;
    if (k >= 1 && k <= 3) delta = Math.floor(pos / step) * step;
    if (k === 4) {
      delta = (pos * u) / 2;
      vol = Math.min(1, (1 - u) * 7);
    }
    if (k === 5) {
      delta = pos * (1 - u);
      vol = Math.min(1, u * 14);
    }
    if (k === 6) delta = 2 * (pos % (cycle / 2));
    if (k === 7) delta = pos * (0.48 + 0.38 * Math.sin(6 * Math.PI * u));
    if (k === 8) delta = pos * 0.5;
    if (k === 9) delta = (pos * u * u) / 3;
    if (k === 10) {
      const s = Math.floor(16 * u);
      delta = (((Math.imul(s + p.seed, 1103515245) >>> 8) % (s + 1)) * cycle) / 16;
    }
    if (k === 11) vol = 0.1 + 0.9 * Math.sqrt((pos % this.beat) / this.beat);
    if (c) {
      delta = c.time.off ? 0 : valueAt(c.time, u, delta / cycle) * cycle;
      vol = c.volume.off ? 1 : valueAt(c.volume, u, vol);
    }
    const delay = delta ? Math.max(0, (seconds - map.ticksToSeconds(Math.max(0, t - delta))) * rate) : 0;
    if (Math.abs(delay - this.oldDelay) > rate * 0.002 || k !== this.prevPattern) {
      this.previousRead = this.oldDelay;
      this.fade = this.prevPattern === -1 ? 1 : 0;
      this.prevPattern = k;
    }
    this.fade = Math.min(1, this.fade + 1 / (0.002 * rate));
    const mix = p.mix / 100,
      old = 1 - this.fade;
    let uL = b.read(b.l, delay),
      uR = b.read(b.r, delay);
    if (delay < this.oldDelay - 0.5 && Math.abs(delay - this.oldDelay) < 5) {
      const a = Math.max(0, delay - 1);
      uL = (uL * 2 + b.read(b.l, delay + 1) + b.read(b.l, a)) * 0.25;
      uR = (uR * 2 + b.read(b.r, delay + 1) + b.read(b.r, a)) * 0.25;
    }
    this.l = l + ((uL * this.fade + (old ? b.read(b.l, this.previousRead) * old : 0)) * vol - l) * mix;
    this.r = r + ((uR * this.fade + (old ? b.read(b.r, this.previousRead) * old : 0)) * vol - r) * mix;
    this.oldDelay = delay;
    this.gridPhase = u;
    this.gridDelayMs = (delay * 1000) / rate;
    this.gridVol = vol;
  }
  run(l: number, r: number, seconds: number, wetL = 0, wetR = 0) {
    const { rate, d, ring: b } = this,
      p = d.params;
    this.l = l;
    this.r = r;
    this.gr = 1;
    if (!d.enabled || d.id === 'jd-key' || seconds < -1e-8) return;
    const controlTime = d.id === 'jd-multiband' || this.insert instanceof VoiceShift || this.insert instanceof VocalRepair || this.insert instanceof Creative || this.insert instanceof Master || this.insert instanceof Adaptive || this.insert instanceof LegacyInsert ? seconds - this.wait / rate : seconds;
    const t = this.map.secondsToTicks(Math.max(0, controlTime)) + 1e-8;
    if ((this.inc++ & 31) === 0) this.update(t);
    if(this.blockMix)p.mix=valueAt(d.automation!.mix,t,0);
    if (d.id === 'jd-grid' && d.automation?.pattern && !d.automation.pattern.off)
      p.pattern = valueAt(d.automation.pattern, t, p.pattern);
    const inside = !d.range || (t >= d.range[0] && t < d.range[1]);
    if (this.insert) {
      if (d.sidechain && this.insert instanceof StereoCompressor)
        this.insert.process(l, r, p, inside, wetL, wetR);
      else this.insert.process(l, r, p, inside);
      if (this.insert instanceof StereoCompressor && inside) this.gr = this.insert.reduction;
      if (this.vocalEnd && inside) {
        const fade = Math.max(0, Math.min(1, (controlTime - this.vocalStart) * 200, (this.vocalEnd - controlTime) * 200));
        const dryL = this.insert instanceof VoiceShift || this.insert instanceof VocalRepair || this.insert instanceof Creative || this.insert instanceof Master || this.insert instanceof Adaptive || this.insert instanceof LegacyInsert ? this.insert.dryL : l;
        const dryR = this.insert instanceof VoiceShift || this.insert instanceof VocalRepair || this.insert instanceof Creative || this.insert instanceof Master || this.insert instanceof Adaptive || this.insert instanceof LegacyInsert ? this.insert.dryR : r;
        this.l = dryL + fade * (this.insert.l - dryL);
        this.r = dryR + fade * (this.insert.r - dryR);
      } else {
        this.l = this.insert.l;
        this.r = this.insert.r;
      }
      return;
    }
    const mix = p.mix / 100;
    if (d.id === 'jd-guard') {
      l *= this.inGain;
      r *= this.inGain;
      b.put(l, r);
      const a = this.left.push(Math.abs(l)),
        z = this.right.push(Math.abs(r)),
        link = p.link / 100,
        both = Math.max(a, z);
      const x = this.left.update(a, both, link, this.threshold, this.ceiling, this.attack, this.release);
      const y = this.right.update(z, both, link, this.threshold, this.ceiling, this.attack, this.release);
      this.l = b.read(b.l, this.wait) * x;
      this.r = b.read(b.r, this.wait) * y;
      this.gr = Math.min(x, y);
      return;
    }
    if (d.id === 'jd-grid') {
      if (inside) this.grid(l, r, t, seconds);
      else {
        b.put(l, r);
        this.oldDelay = 0;
        this.prevPattern = -1;
      }
      return;
    }
    const peak = Math.max(Math.abs(l), Math.abs(r));
    if (d.id === 'jd-clean' || d.id === 'jd-gate') {
      if (d.id === 'jd-clean') b.put(l, r);
      for (let i = 0; i < this.hum.length; i += 2) {
        l = this.hum[i].run(l);
        r = this.hum[i + 1].run(r);
      }
      const gating = d.id === 'jd-gate' || p.mode === 2;
      if (gating) {
        if (peak > this.threshold) {
          this.open = true;
          this.hold = (rate * p.hold) / 1000;
        } else if (peak < this.closeThreshold && --this.hold <= 0) this.open = false;
        this.envelope +=
          ((this.open ? 1 : this.gateFloor) - this.envelope) * (this.open ? this.attack : this.release);
        l *= this.envelope;
        r *= this.envelope;
      } else {
        l = this.sl!.process(l);
        r = this.sr!.process(r);
      }
      const a = d.id === 'jd-gate' ? this.l : b.read(b.l, this.wait),
        z = d.id === 'jd-gate' ? this.r : b.read(b.r, this.wait),
        time = seconds - this.wait / rate;
      const wet = d.range
        ? mix *
          Math.max(
            0,
            Math.min(
              1,
              (time - this.map.ticksToSeconds(d.range[0])) * 200,
              (this.map.ticksToSeconds(d.range[1]) - time) * 200,
            ),
          )
        : mix;
      this.l = a + wet * (l - a);
      this.r = z + wet * (r - z);
      this.cleanGateOpen = gating ? this.open : true;
      return;
    }
    this.envelope +=
      ((peak > this.threshold ? 1 : 0) - this.envelope) * (peak > this.threshold ? this.attack : this.release);
    if (d.id === 'jd-echo') {
      if (p.mode === 4) this.head += (this.interval - this.head) * 0.0004;
      const mod = p.mod * rate * 0.001 * Math.sin(this.phase);
      this.phase += (2 * Math.PI * 0.37) / rate;
      const next = Math.max(0, this.head + mod - 1),
        other = Math.max(0, (p.link ? this.head : p.right * rate * 0.001) - mod - 1);
      this.glide = Math.min(1, this.glide + 1 / (rate * 0.012));
      let a = b.read(b.l, next),
        z = b.read(b.r, other);
      if (this.glide < 1) {
        a += (b.read(b.l, this.previous - 1) - a) * (1 - this.glide);
        if (p.link) z += (b.read(b.r, this.previous - 1) - z) * (1 - this.glide);
      }
      if (p.mode === 5) {
        a += 0.45 * b.read(b.l, next * 0.5);
        z += 0.45 * b.read(b.r, other * 0.75);
      }
      wetL = this.filtL.run(a, this.high, this.low);
      wetR = this.filtR.run(z, this.high, this.low);
      this.echoLeftMs = ((next + 1) * 1000) / rate;
      this.echoRightMs = ((other + 1) * 1000) / rate;
      const scale = Math.max(100, ((p.feedback + p.cross) * (p.mode === 5 ? 1.55 : 1)) / 0.96);
      const mono = (l + r) * 0.5,
        ping = p.mode === 2,
        feed = inside ? p.feed / 100 : 0;
      const same = ping ? p.cross / scale : p.feedback / scale,
        cross = ping ? p.feedback / scale : p.cross / scale;
      const x = feed * (ping || !p.mode ? mono : l) + wetL * same + wetR * cross,
        y = feed * (ping ? 0 : !p.mode ? mono : r) + wetR * same + wetL * cross;
      const drive = p.drive * 0.025;
      b.put(
        drive ? Math.tanh(x * drive) / drive : Math.min(8, Math.max(-8, x)),
        drive ? Math.tanh(y * drive) / drive : Math.min(8, Math.max(-8, y)),
      );
    }
    this.wetL = wetL;
    this.wetR = wetR;
    const width = (d.id === 'jd-space' ? p.width : p.spread) / 100,
      mid = (wetL + wetR) / 2;
    const g = mix * (1 - this.envelope * (1 - this.duck));
    const dry = p.wetOnly ? 0 : d.id === 'jd-echo' && d.range ? 1 : 1 - mix;
    this.l = (l * dry + (mid + (wetL - mid) * width) * g) * this.out;
    this.r = (r * dry + (mid + (wetR - mid) * width) * g) * this.out;
  }
}
