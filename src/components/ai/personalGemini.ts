import {studioMixToken} from '../../firebase/studioCloud';

export async function geminiAccount(method:'GET'|'PUT'|'DELETE'|'POST',body?:object,signal?:AbortSignal){
  const token=await studioMixToken();
  const response=await fetch('/api/studio/copilot',{
    method,headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},
    ...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',
    signal:signal?AbortSignal.any([signal,AbortSignal.timeout(24000)]):AbortSignal.timeout(10000),
  });
  if(!response.headers.get('Content-Type')?.includes('application/json'))throw Error('Gemini is nog niet bereikbaar.');
  const result=await response.json() as {configured?:boolean;text?:string;error?:string};
  if(!response.ok)throw Error(result.error??'Gemini is niet beschikbaar.');
  return result;
}
