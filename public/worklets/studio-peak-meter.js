// Analysis-only tap. Keep this output silent: the existing master owns playback.
class StudioPeakMeter extends AudioWorkletProcessor {
  left = 0;
  right = 0;
  frames = 0;

  process(inputs, outputs) {
    const input = inputs[0] ?? [];
    const output = outputs[0] ?? [];
    const left = input[0], right = input[1];
    const frames = output[0]?.length ?? left?.length ?? 0;
    for (const channel of output) channel.fill(0);
    for (let i = 0; i < frames; i++) {
      const l = Math.abs(left?.[i] ?? 0);
      const r = Math.abs(right?.[i] ?? 0);
      if (l > this.left) this.left = l;
      if (r > this.right) this.right = r;
    }
    this.frames += frames;
    if (this.frames >= sampleRate / 20) {
      this.port.postMessage([this.left, this.right]);
      this.frames = this.left = this.right = 0;
    }
    return true;
  }
}
registerProcessor('studio-peak-meter', StudioPeakMeter);
