import {inspect,type Capture} from './inspect';
self.onmessage=({data}:MessageEvent<Capture>)=>self.postMessage(inspect(data));
