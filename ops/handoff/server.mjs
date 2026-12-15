import { createServer } from 'node:http';
import { createRemoteJWKSet, jwtVerify } from 'jose';
const project = 'jd-studio-285';
const service = 'studio-handoff@jd-studio-285.iam.gserviceaccount.com';
const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const api = 'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=AIzaSyAYYWkMcdKWkXwig1dAqnU1UGqp3pNJK1M';
async function json(url, options) {
  const r = await fetch(url, {...options, redirect:'error', signal:AbortSignal.timeout(5000)});
  if (!r.ok) throw Error('Upstream unavailable');
  return r.json();
}

// Verify independently of Pages. No UID, email, roles, claims or audience from request bodies.
export async function exchange(token, key = keys, call = json) {
  let p;
  try {
    ({payload:p} = await jwtVerify(token,key,{
      algorithms:['RS256'], issuer:'https://securetoken.google.com/'+project, audience:project,
      requiredClaims:['sub','exp','iat','auth_time'], maxTokenAge:300,
    }));
  } catch { return null; }
  if (p.aud !== project || !p.sub || p.sub.length > 128 || p.firebase?.sign_in_provider !== 'password' ||
      p.firebase.tenant || typeof p.auth_time !== 'number' || p.auth_time > p.iat ||
      p.auth_time < Date.now()/1000 - 300 || typeof p.email !== 'string' ||
      !/^[a-z0-9._-]{3,24}@users\.studio285\.app$/.test(p.email)) return null;
  const name = p.email.split('@')[0];
  const headers = {'Content-Type':'application/json'};
  const {users} = await call(api,{method:'POST',headers,body:JSON.stringify({idToken:token})});
  const user = users?.[0];
  if (!user || user.localId !== p.sub || user.disabled || user.email !== p.email ||
      Number(user.validSince) > p.auth_time || user.providerUserInfo?.some(v=>v.providerId !== 'password')) return null;
  const mapping = await call('https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents/usernames/'+name,
    {headers:{Authorization:'Bearer '+token}});
  if (mapping.fields?.uid?.stringValue !== p.sub) return null;
  const {access_token} = await call('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
    {headers:{'Metadata-Flavor':'Google'}});
  const iat = Math.floor(Date.now()/1000);
  const payload = JSON.stringify({iss:service,sub:service,uid:p.sub,iat,exp:iat+60,
    aud:'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit'});
  const {signedJwt} = await call('https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+service+':signJwt',
    {method:'POST', headers:{...headers,Authorization:'Bearer '+access_token},body:JSON.stringify({payload})});
  return signedJwt;
}
if (import.meta.main) createServer(async (req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Content-Type','application/json');
  const bearer = req.headers.authorization || '';
  if (req.method !== 'POST' || req.url !== '/sign' || bearer.length > 8192 || !bearer.startsWith('Bearer ')) {
    res.writeHead(401).end('{}'); return;
  }
  try {
    const customToken = await exchange(bearer.slice(7));
    if (!customToken) res.writeHead(403).end('{}');
    else res.end(JSON.stringify({customToken}));
  } catch { res.writeHead(503).end('{}'); }
}).listen(Number(process.env.PORT || 8080),'0.0.0.0');
