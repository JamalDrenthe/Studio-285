// Silent tap. Two preallocated windows are recycled between the audio and UI threads.
class Listener extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const length = sampleRate * (options.processorOptions?.seconds || 4);
    this.pool = [new Float32Array(length), new Float32Array(length)];
    this.i = 0;
    this.closed = false;
    this.port.onmessage = (e) => {
      if (e.data === 'stop') this.closed = true;
      else this.pool.push(e.data);
    };
  }
  process(input) {
    if (this.closed) return false;
    const y = input[0]?.[0];
    if (!y || !this.pool.length) return true;
    for (let i = 0; i < y.length; i++) {
      this.pool[0][this.i++] = y[i];
      if (this.i === this.pool[0].length) {
        let b = this.pool.shift();
        this.port.postMessage(b, [b.buffer]);
        this.i = 0;
        if (!this.pool.length) break;
      }
    }
    return true;
  }
}
registerProcessor('jd-listen', Listener);
