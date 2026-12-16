import { init } from '@libraz/libsonare';
import wasm from '@libraz/libsonare/wasm?url';
import { identify } from './analysis';
import { analyzeChannelData } from 'realtime-bpm-analyzer/node';
self.onmessage = async ({ data }) => {
  try {
    await init({ locateFile: () => wasm });
    const r = identify(data.x, data.rate, data.name, data.details, data.live);
    if (!data.live && data.x.length >= data.rate * 3)
      r.alternative = (await analyzeChannelData(data.x, data.rate))?.bpmExact;
    self.postMessage({ r });
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
