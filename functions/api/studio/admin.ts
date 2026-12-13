import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

const project = 'jd-studio-285';
const owner = 'info@jamaldrenthe.com';
const issuer = 'https://securetoken.google.com/' + project;
const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization', 'Content-Type': 'application/json' };

export function createAdminHandler(keys: JWTVerifyGetKey = googleKeys) {
  return async (request: Request): Promise<Response> => {
    const reply = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers });
    if (request.method !== 'GET') return reply(405, { error: 'method-not-allowed' });
    const authorization = request.headers.get('Authorization') ?? '';
    const match = /^Bearer ([A-Za-z0-9._-]{1,8192})$/.exec(authorization);
    if (!match) return reply(401, { error: 'sign-in-required' });
    try {
      const { payload } = await jwtVerify(match[1], keys, {
        issuer, audience: project, algorithms: ['RS256'],
        requiredClaims: ['iss', 'aud', 'sub', 'iat', 'exp', 'auth_time'],
      });
      const now = Math.floor(Date.now() / 1000);
      if (payload.aud !== project || !payload.sub || payload.sub.length > 128 ||
          typeof payload.iat !== 'number' || payload.iat > now ||
          typeof payload.auth_time !== 'number' || payload.auth_time <= 0 ||
          payload.auth_time > payload.iat) {
        return reply(401, { error: 'invalid-session' });
      }
      const firebase = payload.firebase as { sign_in_provider?: unknown } | undefined;
      if (payload.email !== owner || payload.email_verified !== true ||
          firebase?.sign_in_provider !== 'google.com') {
        return reply(403, { error: 'owner-only' });
      }
      return reply(200, {
        role: 'owner',
        project,
        identityProvider: 'Google',
        checkedAt: new Date().toISOString(),
      });
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
      if (code === 'ERR_JWKS_TIMEOUT' || code === 'ERR_JOSE_GENERIC' || error instanceof TypeError) {
        return reply(503, { error: 'verification-unavailable' });
      }
      return reply(401, { error: 'invalid-session' });
    }
  };
}

const checkAdmin = createAdminHandler();
export const onRequest = ({ request }: { request: Request }) => checkAdmin(request);
