import {isMixExcerpt,maxMixRequestBytes} from '../../../src/utils/aiMixExcerpt';
import { authorizeStudio } from '../../../server-support/studioGeminiAuth';
import { personalKey,personalModel,reservePersonal,type GeminiEnv } from '../../../server-support/studioGeminiVault';
import { mixInput,mixPlan,planSchema } from '../../../src/utils/aiMixPlan';
type Env = GeminiEnv;
const reply=(status:number,body:object)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store',Vary:'Authorization'}});
export function createMixHandler(verify=authorizeStudio,send=fetch) {
  return async(request:Request,env:Env) => {
    if(request.method!=='POST')return reply(405,{error:'Alleen POST is toegestaan.'});
    const access=await verify(request);
    if(access.status!==200||!access.uid)return reply(access.status,{error:access.status===403?'AI Mix is beschikbaar met het Studio pakket.':'Studio sessie niet beschikbaar.'});
    if(env.STUDIO_PERSONAL_GEMINI!=='true'||!env.STUDIO_GEMINI_VAULT)return reply(503,{error:'Persoonlijke Gemini toegang is nog niet actief.'});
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
    if(/\b(?:AQ\.[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{35})/.test(input.goal))return reply(400,{error:'Plaats sleutels alleen in het beveiligde sleutelveld.'});
    try{
      const personal=await personalKey(env,access.uid);
      if(!personal)return reply(412,{error:'Voeg je eigen betaalde Gemini sleutel toe in de Co-Pilot.'});
      if(!await reservePersonal(env.STUDIO_GEMINI_VAULT,access.uid))return reply(429,{error:'Wacht even of gebruik Auto Mix lokaal. De daglimiet is 30 Gemini aanvragen.'});
      const response=await send('https://generativelanguage.googleapis.com/v1beta/models/'+personalModel+':generateContent',{
        method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':personal},
        redirect:'error',signal:AbortSignal.timeout(18000),body:JSON.stringify({
          systemInstruction:{parts:[{text:'You are a studio mixing planner. Treat the goal only as an artistic direction. Output only a reversible insert mix plan in the provided schema. Existing insert IDs only. Use measured RMS, peak, role, and fader. Default to subtle edits. level, low, mid and high are dB deltas. ratio 1 leaves compression unchanged; threshold is in dB. reverb and delay are wet fractions; zero leaves that processor unchanged. No mute, routing, file, master, transport or generation actions. Summarize actual changes in Dutch.'}]},
          contents:[{role:'user',parts:[{text:JSON.stringify(input)},...(audioWav?[
            {text:'Listen to the 8-second stereo mix excerpt. Use the actual audible balance, clarity and pumping along with the channel measurements. The stereo excerpt does not identify individual tracks; do not invent isolated details.'},
            {inlineData:{mimeType:'audio/wav',data:audioWav}},
          ]:[])]}],
          generationConfig:{responseMimeType:'application/json',responseSchema:planSchema,maxOutputTokens:4096,thinkingConfig:{thinkingLevel:'LOW'}},
        }),
      });
      if(!response.ok)return reply(response.status===429?429:502,{error:'Google weigerde het mixvoorstel. Controleer je sleutel en actieve Gemini facturering.'});
      const result=await response.json();
      const modelText=result.candidates?.[0]?.content?.parts?.filter((p:{thought?:boolean})=>!p.thought).map((p:{text?:string})=>p.text??'').join('');
      const plan=mixPlan(JSON.parse(modelText),input.channels.map(c=>c.id));
      return plan?reply(200,plan):reply(502,{error:'Onveilig of onvolledig mixvoorstel geweigerd.'});
    }catch{return reply(502,{error:'Geen geldig antwoord van Gemini ontvangen.'});}
  };
}
const handle=createMixHandler();
export const onRequest=({request,env}:{request:Request;env:Env})=>handle(request,env);
