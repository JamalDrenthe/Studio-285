import { init } from '@libraz/libsonare';
import wasm from '@libraz/libsonare/wasm?url';
import { analyze, findKeys } from './analyze';
import { processPitch } from './process';
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'render') {
      const output = processPitch(data.channels, data.edit, data.rate);
      self.postMessage({ output }, { transfer: output.map((x) => x.buffer as ArrayBuffer) });
    } else {
      await init({ locateFile: () => wasm });
      const output =
        data.type === 'key'
          ? findKeys(data.samples, data.rate, data.source)
          : analyze(data.samples, data.rate, (v) => self.postMessage({ progress: Math.round(100 * v) }));
      self.postMessage({ output });
    }
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : String(e) });
  }
};
