type Camera = { yaw: number; pitch: number; zoom: number };
// Retain a bounded history in the selected visual only, never on the audio thread.
export class OutputScope {
  private traces = Array.from({ length: 16 }, () => new Float32Array(512));
  private next = 0;
  private count = 0;
  reset() {
    this.next = 0;
    this.count = 0;
  }
  draw(
    canvas: HTMLCanvasElement,
    left: Float32Array,
    right: Float32Array,
    rate: number,
    mode: string,
    camera: Camera,
  ) {
    const g = canvas.getContext('2d')!,
      w = canvas.width,
      h = canvas.height;
    const d = Math.min(1.6, window.devicePixelRatio || 1);
    g.save();
    g.resetTransform();
    g.fillStyle = '#06101f';
    g.fillRect(0, 0, w, h);
    const height = h * 0.72,
      base = height / 2 + 24 * d;
    g.strokeStyle = '#183048';
    g.lineWidth = d * 0.65;
    for (let i = 0; i <= 8; i++) {
      g.beginPath();
      g.moveTo((w * i) / 8, base - height / 2);
      g.lineTo((w * i) / 8, base + height / 2);
      g.moveTo(0, base + height * (i / 8 - 0.5));
      g.lineTo(w, base + height * (i / 8 - 0.5));
      g.stroke();
    }
    const trace = this.traces[this.next];
    for (let i = 0; i < 256; i++) {
      const k = left.length - 256 + i;
      trace[2 * i] = left[k];
      trace[2 * i + 1] = right[k];
    }
    this.next = (this.next + 1) % 16;
    this.count = Math.min(this.count + 1, 16);
    g.font = 11 * d + 'px monospace';
    g.fillStyle = '#9ec6de';
    if (mode === '2d') {
      const n = Math.min(left.length, Math.floor(left.length / camera.zoom)),
        from = left.length - n;
      g.fillText('L / R · ±1 · ' + ((n * 1000) / rate).toFixed(1) + ' ms', 10 * d, 18 * d);
      for (const [ch, x] of [left, right].entries()) {
        g.beginPath();
        g.strokeStyle = ch ? '#bf9aff' : '#6dffdb';
        g.lineWidth = d;
        for (let i = 0; i < n; i++)
          g.lineTo((i * w) / (n - 1), base + height * ((ch - 0.5) * 0.5 - x[from + i] * 0.24));
        g.stroke();
      }
    } else {
      const { yaw, pitch, zoom } = camera;
      const cy = Math.cos(yaw),
        sy = Math.sin(yaw),
        cp = Math.cos(pitch),
        sp = Math.sin(pitch);
      const length = mode === '4d' ? this.count : 1;
      g.fillText(
        'L × R × ' + (256000 / rate).toFixed(1) + ' ms' + (mode === '4d' ? ' · age by color' : ''),
        10 * d,
        18 * d,
      );
      const size = Math.min(height, w) * 0.39 * zoom;
      for (let age = length - 1; age >= 0; age--) {
        const row = this.traces[(this.next + 15 - age) % 16];
        g.beginPath();
        g.lineWidth = age ? d * 0.75 : 1.55 * d;
        g.strokeStyle = age ? 'rgba(181,142,255,' + (0.34 - age * 0.02) + ')' : '#69ffde';
        for (let i = 0; i < 256; i++) {
          const l = row[2 * i],
            r = row[2 * i + 1],
            z = i / 127.5 - 1;
          const x = cy * l + sy * z,
            depth = cy * z - sy * l,
            y = cp * r - sp * depth;
          const scale = size / Math.max(0.25, 1 + 0.18 * (sp * r + cp * depth));
          g.lineTo(w * 0.5 + x * scale, base - y * scale);
        }
        g.stroke();
      }
    }
    g.restore();
  }
}
