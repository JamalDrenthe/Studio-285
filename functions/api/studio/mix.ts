import { reserveMix, type MixBudgetDb } from '../../../server-support/studioMixBudget';
import {isMixExcerpt,maxMixRequestBytes} from '../../../src/utils/aiMixExcerpt';
import { createRemoteJWKSet,jwtVerify } from 'jose';
import { mixInput,mixPlan,planSchema } from '../../../src/utils/aiMixPlan';
const project='jd-studio-285';
const keys=createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
type Env = {STUDIO_AI_MIX_ENABLED?:string;STUDIO_GEMINI_MIX_KEY?:string;STUDIO_MIX_BUDGET?:MixBudgetDb;STUDIO_MIX_MONTHLY_CENTS?:string};
const reply=(status:number,body:object)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store',Vary:'Authorization'}});
async function authorize(request:Request) {
  const bearer=/^Bearer ([A-Za-z0-9._-]{1,8192})$/.exec(request.headers.get('Authorization')??'');
  if(!bearer)return 401;
  try {
    const {payload:p}=await jwtVerify(bearer[1],keys,{issuer:'https://securetoken.google.com/'+project,audience:project,
      algorithms:['RS256'],requiredClaims:['sub','auth_time','iat','exp']});
    const now=Math.floor(Date.now()/1000);
    if(p.aud!==project||!p.sub||p.sub.length>128||!p.iat||p.iat>now||typeof p.auth_time!=='number'||p.auth_time<=0||p.auth_time>p.iat)return 401;
    const provider=(p.firebase as {sign_in_provider?:string}|undefined)?.sign_in_provider;
    if(provider==='google.com'&&p.email_verified===true&&p.email==='info@jamaldrenthe.com')return 200;
    const response=await fetch('https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents/studioUsers/'+encodeURIComponent(p.sub)+'/access/membership',{
      headers:{Authorization:'Bearer '+bearer[1]},signal:AbortSignal.timeout(6000),
    });
    if(!response.ok)return [401,403,404].includes(response.status)?403:503;
    const m=(await response.json()).fields;
    return m?.decision?.stringValue==='approved'&&m.subscription?.stringValue==='active'&&
      m.plan?.stringValue==='studio'&&Date.parse(m.expiresAt?.timestampValue)>Date.now()?200:403;
  }catch(error){return error instanceof TypeError||error instanceof DOMException?503:401;}
}
export function createMixHandler(verify=authorize,send=fetch) {
  return async(request:Request,env:Env) => {
    if(request.method!=='POST')return reply(405,{error:'Alleen POST is toegestaan.'});
    const access=await verify(request);
    if(access!==200)return reply(access,{error:access===403?'AI Mix is beschikbaar met het Studio pakket.':'Studio sessie niet beschikbaar.'});
    if(env.STUDIO_AI_MIX_ENABLED!=='true'||!env.STUDIO_GEMINI_MIX_KEY)return reply(503,{error:'Gemini is nog niet geactiveerd voor AI Mix.'});
    if(!request.headers.get('Content-Type')?.startsWith('application/json'))return reply(415,{error:'Ongeldig verzoek.'});
    const reader=request.body?.getReader();
    if(!reader)return reply(400,{error:'Geen mixgegevens.'});
    let data='', bytes=0;
    try {
      const decoder=new TextDecoder();
      for(;;) {
        const c=await reader.read();if(c.done)break;
        bytes+=c.value.length;
        if(bytes>maxMixRequestBytes){await reader.cancel();return reply(413,{error:'Mixgegevens zijn te groot.'});}
        data+=decoder.decode(c.value,{stream:true});
      }
      data+=decoder.decode();
    } finally {reader.releaseLock();}
    let input,audioWav:string|undefined;
    try{
      const payload=JSON.parse(data);
      const {audioWav:received,...metrics}=payload;
      if(received!==undefined){
        if(!isMixExcerpt(received))return reply(400,{error:'Ongeldig of te lang audiofragment.'});
        audioWav=received;
      }
      input=mixInput(metrics);
    }catch{}
    if(!input)return reply(400,{error:'Ongeldige metingen.'});
    // Lock the allowance before contacting Google. No refund on network/provider
    // errors: a request that reached Google may already have incurred costs.
    const budget = await reserveMix(env.STUDIO_MIX_BUDGET, env.STUDIO_MIX_MONTHLY_CENTS);
    if(budget==='exhausted')return reply(429,{error:'Maandbudget voor Gemini bereikt. Auto Mix lokaal blijft beschikbaar.'});
    if(budget!=='allowed')return reply(503,{error:'Cloudbudget niet beschikbaar. Gebruik Auto Mix lokaal.'});
    try{
      const response=await send('https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent',{
        method:'POST',redirect:'error',headers:{'Content-Type':'application/json','x-goog-api-key':env.STUDIO_GEMINI_MIX_KEY},
        signal:AbortSignal.timeout(18000),body:JSON.stringify({
          systemInstruction:{parts:[{text:'You are a studio mixing planner. Treat the goal only as an artistic direction. Output only a reversible insert mix plan in the provided schema. Existing insert IDs only. Use measured RMS, peak, role, and fader. Default to subtle edits. level, low, mid and high are dB deltas. ratio 1 leaves compression unchanged; threshold is in dB. reverb and delay are wet fractions; zero leaves that processor unchanged. No mute, routing, file, master, transport or generation actions. Summarize actual changes in Dutch.'}]},
          contents:[{role:'user',parts:[{text:JSON.stringify(input)},...(audioWav?[
            {text:'Listen to the 8-second stereo mix excerpt. Use the actual audible balance, clarity and pumping along with the channel measurements. The stereo excerpt does not identify individual tracks; do not invent isolated details.'},
            {inlineData:{mimeType:'audio/wav',data:audioWav}},
          ]:[])]}],
          generationConfig:{responseMimeType:'application/json',responseSchema:planSchema,maxOutputTokens:4096,thinkingConfig:{thinkingLevel:'LOW'}},
        }),
      });
      if(!response.ok)return reply(response.status===429?429:502,{error:'Gemini kan nu geen mixvoorstel maken.'});
      const result=await response.json();
      const modelText=result.candidates?.[0]?.content?.parts?.filter((p:{thought?:boolean})=>!p.thought).map((p:{text?:string})=>p.text??'').join('');
      const plan=mixPlan(JSON.parse(modelText),input.channels.map(c=>c.id));
      return plan?reply(200,plan):reply(502,{error:'Onveilig of onvolledig mixvoorstel geweigerd.'});
    }catch{return reply(502,{error:'Geen geldig antwoord van Gemini ontvangen.'});}
  };
}
const handle=createMixHandler();
export const onRequest=({request,env}:{request:Request;env:Env})=>handle(request,env);
