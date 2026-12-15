import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

const landing = 'https://studio285.jamaldrenthe.com';
const studio = 'https://studio.jamaldrenthe.com';
const project = 'jd-studio-285';
const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const cookie = '__Host-studio285=';
const flags = '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=';
const compact = '[A-Za-z0-9_-]+[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]+';

// A fragment by itself cannot switch accounts. The random nonce must match
// a short-lived HttpOnly cookie issued to this browser on the Studio host.
export function createHandoffHandler(key: JWTVerifyGetKey = keys, send: typeof fetch = fetch) {
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get('Origin');
    const headers = new Headers({ 'Cache-Control':'private, no-store', Vary:'Origin', 'Content-Type':'application/json' });
    const reply = (status: number, body: object = {}) => new Response(JSON.stringify(body), {status, headers});
    if (new URL(request.url).origin !== studio || (origin !== landing && origin !== studio)) return reply(403);
    if (origin === landing) {
      headers.set('Access-Control-Allow-Origin', landing);
      headers.set('Access-Control-Allow-Credentials', 'true');
      headers.set('Access-Control-Allow-Methods', 'POST');
      headers.set('Access-Control-Allow-Headers', 'Authorization, X-Studio-Remember');
      if (request.method === 'OPTIONS') return new Response(null, {status:204, headers});
    }
    if (request.method !== 'POST') return reply(405);
    if (origin === studio) {
      const nonce = request.headers.get('X-Studio-Handoff');
      const value = request.headers.get('Cookie')?.split(/;\s*/).find(v => v.startsWith(cookie))?.slice(cookie.length);
      const parts = /^([a-f0-9]{64}):([01]):([A-Za-z0-9_-]{1,128})$/.exec(value || '');
      if (!parts || parts[1] !== nonce) return reply(401);
      headers.set('Set-Cookie', cookie + flags + '0');
      return reply(200, {uid:parts[3], remember:parts[2] === '1'});
    }
    const header = request.headers.get('Authorization') || '';
    if (header.length > 8192 || !new RegExp('^Bearer ' + compact + '$').test(header)) return reply(401);
    let uid: string, username: string;
    try {
      const {payload:p} = await jwtVerify(header.slice(7), key, {
        issuer:'https://securetoken.google.com/' + project, audience:project, algorithms:['RS256'],
        requiredClaims:['sub','exp','iat','auth_time'], maxTokenAge:300,
      });
      const firebase = p.firebase as {sign_in_provider?:string; tenant?:string} | undefined;
      if (p.aud !== project || !p.sub || p.sub.length > 128 || typeof p.auth_time !== 'number' ||
          p.auth_time > p.iat! || p.auth_time < Date.now()/1000 - 300 ||
          firebase?.sign_in_provider !== 'password' || firebase.tenant ||
          typeof p.email !== 'string' || !/^[a-z0-9._-]{3,24}@users\.studio285\.app$/.test(p.email)) return reply(403);
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(p.sub)) return reply(403);
      uid = p.sub;
      username = p.email.split('@')[0];
    } catch { return reply(401); }

    try {
      const url = 'https://firestore.googleapis.com/v1/projects/' + project + '/databases/(default)/documents/usernames/' + username;
      const result = await send(url, {headers:{Authorization:header}, redirect:'error', signal:AbortSignal.timeout(10000)});
      if (!result.ok) return reply(result.status === 404 || result.status === 403 ? 403 : 503);
      const data = await result.json() as {fields?:{uid?:{stringValue?:string}}};
      if (data.fields?.uid?.stringValue !== uid) return reply(403);
      const code = Array.from(crypto.getRandomValues(new Uint8Array(32)), b=>b.toString(16).padStart(2,'0')).join('');
      const persist = request.headers.get('X-Studio-Remember') === '1' ? '1' : '0';
      headers.set('Set-Cookie', cookie + code + ':' + persist + ':' + uid + flags + '60');
      return reply(200, {code});
    } catch { return reply(503); }
  };
}
const handler = createHandoffHandler();
export const onRequest = ({request}: {request:Request}) => handler(request);
