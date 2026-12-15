import { encodeStudioMp3 } from './studioMp3';
self.onmessage=(event:MessageEvent<ArrayBuffer>)=>{
 try{self.postMessage({mp3:encodeStudioMp3(event.data)});}
 catch(error){self.postMessage({error:error instanceof Error?error.message:'MP3 encoding failed.'});}
};
