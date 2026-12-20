import { estimateOffset } from './alignment';
self.onmessage = ({ data }) => self.postMessage(estimateOffset(data.source, data.reference, data.rate));
