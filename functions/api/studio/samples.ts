import {createPrivateSampleHandler,type SampleEnv} from './_privateSamples';
const handler=createPrivateSampleHandler();
export const onRequest=({request,env}:{request:Request;env:SampleEnv})=>handler(request,env);
