import { response } from './response';
self.onmessage = ({ data }) => self.postMessage(response(data));
