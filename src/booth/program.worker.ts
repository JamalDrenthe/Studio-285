import { measureProgram } from './program';
self.onmessage = ({ data }) => {
  try {
    self.postMessage(measureProgram(data));
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
