import {authorizeStudio} from '../../../server-support/studioGeminiAuth';
import {bodyJson,cipher,isGeminiKey,personalKey,personalModel,personalReply as reply,reservePersonal,seal,type GeminiEnv} from '../../../server-support/studioGeminiVault';

export function createCopilotHandler(verify=authorizeStudio,send=fetch){
  return async(request:Request,env:GeminiEnv)=>{
    const method=request.method;
    if(!['GET','PUT','DELETE','POST'].includes(method))return reply(405,{error:'Niet ondersteund.'});
    if(method!=='GET'&&request.headers.get('Origin')!==new URL(request.url).origin)return reply(403,{error:'Open de Co-Pilot vanuit Studio 285.'});
    const {status,uid}=await verify(request,method!=='DELETE');
    if(status!==200||!uid)return reply(status===200?401:status,{error:status===403?'Gemini is beschikbaar in Studio.':'Meld je aan bij Studio 285.'});
    const db=env.STUDIO_GEMINI_VAULT;
    if(!db)return reply(503,{error:'De sleutelkluis is niet beschikbaar.'});
    try{
      if(method==='DELETE'){
        const removed=await db.prepare('DELETE FROM studio_gemini_keys WHERE uid=?').bind(uid).run();
        return removed.success?reply(200,{configured:false}):reply(503,{error:'Verwijderen kon niet worden bevestigd.'});
      }
      if(env.STUDIO_PERSONAL_GEMINI!=='true')return reply(503,{error:'Persoonlijke Gemini toegang is nog niet actief.'});
      if(method==='GET'){
        const entry=await db.prepare('SELECT 1 AS present FROM studio_gemini_keys WHERE uid=?').bind(uid).first<{present:number}>();
        return reply(200,{configured:entry?.present===1});
      }
      if(method==='PUT'){
        const data=await bodyJson(request,512) as {key?:unknown;paid?:unknown}|null;
        if(!data||Object.keys(data).sort().join()!=='key,paid'||!isGeminiKey(data.key)||data.paid!==true)return reply(400,{error:'Vul een geldige Gemini sleutel in en bevestig dat Google facturering bij die sleutel actief is.'});
        const encryption=await cipher(env.STUDIO_GEMINI_VAULT_KEY);
        if(!encryption)return reply(503,{error:'De versleuteling is niet beschikbaar.'});
        const encrypted=await seal(encryption,uid,data.key);
        const saved=await db.prepare('INSERT INTO studio_gemini_keys(uid,sealed) VALUES(?,?) ON CONFLICT(uid) DO UPDATE SET sealed=excluded.sealed').bind(uid,encrypted).run();
        return saved.success?reply(200,{configured:true}):reply(503,{error:'Opslaan kon niet worden bevestigd.'});
      }
      const data=await bodyJson(request,24576) as {message?:unknown;recent?:unknown}|null;
      if(!data||Object.keys(data).some(k=>k!=='message'&&k!=='recent')||typeof data.message!=='string'||!data.message.trim()||data.message.length>480)return reply(400,{error:'Ongeldig chatbericht.'});
      const recent=data.recent??[];
      if(!Array.isArray(recent)||recent.length>3||recent.some(turn=>!turn||typeof turn!=='object'||
          Object.keys(turn).sort().join()!=='answer,question'||typeof turn.question!=='string'||turn.question.length>480||
          typeof turn.answer!=='string'||turn.answer.length>1200))return reply(400,{error:'Ongeldige chatgeschiedenis.'});
      const looksSecret=(v:string)=>/\b(?:AQ\.[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{35})/.test(v);
      if(looksSecret(data.message)||recent.some(turn=>looksSecret(turn.question)||looksSecret(turn.answer)))return reply(400,{error:'Plaats sleutels alleen in het beveiligde sleutelveld.'});
      const personal=await personalKey(env,uid);
      if(!personal)return reply(412,{error:'Voeg eerst je eigen Gemini sleutel toe.'});
      if(!await reservePersonal(db,uid))return reply(429,{error:'Wacht even. Per dag zijn 30 aanvragen beschikbaar.'});
      const res=await send('https://generativelanguage.googleapis.com/v1beta/models/'+personalModel+':generateContent',{
        method:'POST',redirect:'error',headers:{'Content-Type':'application/json','x-goog-api-key':personal},
        signal:AbortSignal.timeout(18000),
        body:JSON.stringify({
          systemInstruction:{parts:[{text:'Answer in the user language. Give concise practical advice on Studio 285, music production, mixing, and vocal recording. Do not claim you changed anything, saw the project, received audio, or used tools. Explain when unsure. This route only gives advice. For mix changes suggest Maak mixvoorstel, preview, accept and undo. Never output secrets.'}]},
          contents:[...recent.flatMap(turn=>[{role:'user',parts:[{text:turn.question}]},{role:'model',parts:[{text:turn.answer}]}]),{role:'user',parts:[{text:data.message.trim()}]}],
          generationConfig:{maxOutputTokens:768,thinkingConfig:{thinkingLevel:'LOW'}},
        }),
      });
      if(!res.ok)return reply(res.status===429?429:502,{error:'Google weigerde de aanvraag. Controleer je sleutel, toegang en facturering.'});
      const result=await res.json() as {candidates?:Array<{content?:{parts?:Array<{thought?:boolean;text?:string}>}}>};
      const response=result.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text??'').join('').trim();
      if(!response)return reply(502,{error:'Gemini gaf geen bruikbaar antwoord.'});
      return reply(200,{text:response.slice(0,4000)});
    }catch{return reply(503,{error:'De Co-Pilot kan deze aanvraag nu niet verwerken.'});}
  };
}
const handle=createCopilotHandler();
export const onRequest=({request,env}:{request:Request;env:GeminiEnv})=>handle(request,env);
