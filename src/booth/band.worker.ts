import { editBand } from './band';
self.onmessage = ({ data: { channels, rate, low, high, db } }) => {
  try {
    const result = channels.map((x: Float32Array) => editBand(x, rate, low, high, db));
    self.postMessage({ result }, { transfer: result.map((x: Float32Array) => x.buffer) });
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
