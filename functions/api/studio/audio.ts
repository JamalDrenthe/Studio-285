import {createStudioAudioHandler,type AudioEnv} from './_privateAudio';
const handle=createStudioAudioHandler();
export const onRequest=({request,env}:{request:Request;env:AudioEnv})=>handle(request,env);
