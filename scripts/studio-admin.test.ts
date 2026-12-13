import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT } from 'jose';
import { createAdminHandler, onRequest } from '../functions/api/studio/admin';

const { publicKey, privateKey } = await generateKeyPair('RS256');
const { privateKey: otherKey } = await generateKeyPair('RS256');
const handle = createAdminHandler(async () => publicKey);
const endpoint = 'https://285.jamaldrenthe.com/api/studio/admin';
const now = Math.floor(Date.now() / 1000);
const build = (overrides = {}, key = privateKey) => new SignJWT({
  sub: 'synthetic-owner-uid', email: 'info@jamaldrenthe.com', email_verified: true,
  firebase: { sign_in_provider: 'google.com' }, iss: 'https://securetoken.google.com/jd-studio-285',
  aud: 'jd-studio-285', iat: now - 2, auth_time: now - 5, exp: now + 60, ...overrides,
}).setProtectedHeader({ alg: 'RS256', kid: 'fixture' }).sign(key);
const req = (token?: string) => new Request(endpoint, { headers: token ? { Authorization: 'Bearer ' + token } : {} });

test('real Pages route rejects guests without fetching keys', async () => {
  assert.equal((await onRequest({request: req()})).status,401);
});
test('accepts only signed verified Google owner for this project and never caches profile response',async () => {
  const result = await handle(req(await build()));
  assert.equal(result.status,200);
  assert.equal(result.headers.get('cache-control'),'private, no-store');
  assert.equal(result.headers.get('vary'),'Authorization');
  const body = await result.json();
  assert.equal(body.role,'owner');
  assert.equal(body.project,'jd-studio-285');
  assert.deepEqual(Object.keys(body).sort(),['checkedAt','identityProvider','project','role']);
});
for (const [title, claims] of [
  ['another user', { email: 'other@example.invalid' }],
  ['unverified email', { email_verified: false }],
  ['non-Google sign-in', { firebase: { sign_in_provider:'password' } }],
  ['missing provider', { firebase: undefined }],
] as const) {
  test('denies ' + title, async () => assert.equal((await handle(req(await build(claims)))).status,403));
}
for (const [title, claims] of [
  ['different project audience', { aud: 'wrong-project' }],
  ['ambiguous project audience', { aud: ['jd-studio-285','wrong-project'] }],
  ['different issuer', { iss: 'https://example.invalid' }],
  ['expired session', { exp: now - 1 }],
  ['future token', {iat: now + 100}],
  ['future authentication', {auth_time: now + 100}],
  ['missing subject', {sub: undefined}],
] as const) {
  test('rejects ' + title, async () => assert.equal((await handle(req(await build(claims)))).status,401));
}
test('rejects invalid signature and malformed token',async () => {
  assert.equal((await handle(req(await build({}, otherKey)))).status,401);
  assert.equal((await handle(req('bad-token'))).status,401);
});
test('allows no writes',async () => {
  assert.equal((await handle(new Request(endpoint,{method:'POST'}))).status,405);
});
