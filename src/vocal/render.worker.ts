import { processChain } from './render';
self.onmessage = async ({ data: { channels, rate, slots } }) => {
  try {
    const result = await processChain(channels, rate, slots, (index) => self.postMessage({ index }));
    self.postMessage({ result }, { transfer: result.map((x) => x.buffer) });
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
