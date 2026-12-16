import { impulse, learn } from './spectral';
self.onmessage = ({ data }) => {
  try {
    if (data.x) self.postMessage(learn(data.x, data.rate, data.source));
    else {
      const channels = impulse(data.params, data.rate);
      self.postMessage({ channels }, { transfer: channels.map((x) => x.buffer) });
    }
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
