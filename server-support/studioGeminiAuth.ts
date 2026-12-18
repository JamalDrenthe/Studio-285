import { createRemoteJWKSet,jwtVerify } from 'jose';
const project='jd-studio-285';
const keys=createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
export async function authorizeStudio(request:Request, checkEntitlement=true):Promise<{status:number;uid?:string}> {
  const bearer=/^Bearer ([A-Za-z0-9._-]{1,8192})$/.exec(request.headers.get('Authorization')??'');
  if(!bearer)return {status:401};
  try {
    const {payload:p}=await jwtVerify(bearer[1],keys,{issuer:'https://securetoken.google.com/'+project,audience:project,
      algorithms:['RS256'],requiredClaims:['sub','auth_time','iat','exp']});
    const now=Math.floor(Date.now()/1000);
    if(p.aud!==project||!p.sub||p.sub.length>128||!p.iat||p.iat>now||typeof p.auth_time!=='number'||p.auth_time<=0||p.auth_time>p.iat)return {status:401};
    if(!checkEntitlement)return {status:200,uid:p.sub};
    const provider=(p.firebase as {sign_in_provider?:string}|undefined)?.sign_in_provider;
    if(provider==='google.com'&&p.email_verified===true&&p.email==='info@jamaldrenthe.com')return {status:200,uid:p.sub};
    const response=await fetch('https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents/studioUsers/'+encodeURIComponent(p.sub)+'/access/membership',{
      headers:{Authorization:'Bearer '+bearer[1]},signal:AbortSignal.timeout(6000),
    });
    if(!response.ok)return {status:[401,403,404].includes(response.status)?403:503};
    const m=(await response.json()).fields;
    return {uid:p.sub,status:m?.decision?.stringValue==='approved'&&m.subscription?.stringValue==='active'&&
      m.plan?.stringValue==='studio'&&Date.parse(m.expiresAt?.timestampValue)>Date.now()?200:403};
  }catch(error){return {status:error instanceof TypeError||error instanceof DOMException?503:401};}
}
