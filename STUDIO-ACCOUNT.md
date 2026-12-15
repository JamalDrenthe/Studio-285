# Studio 285 account centre

Open Account in the top left. The existing Firebase Google sign-in is reused, including any session already established from Cloud Presets on the same origin. Guest editing and browser-local projects are unchanged.

The dashboard is a read-only owner status screen. Cloudflare Pages serves `GET /api/studio/admin` through a Pages Function; it verifies a signed Firebase ID token for `jd-studio-285` against Google's published keys. Only verified Google sign-in for `info@jamaldrenthe.com` passes. It does not expose a user directory, other accounts' data, audio, billing or write actions. No account membership is writable by the browser.

Deploy through the existing Git-connected Cloudflare Pages project (build: Vite, output: `dist`; the `functions` directory remains at repository root). Preview without a Pages Functions runtime is allowed to show account information, but cannot confirm admin access.

Regression tests: `node --import tsx --test src/utils/*.test.ts scripts/studio-admin.test.ts`; `npm run lint`; `npm run build`. After deployment, expect HTTP 401 on a signed-out dashboard API request. Then sign in with Google as the owner and confirm Account > Beheerdashboard. A different Google account must get HTTP 403 and no dashboard tab.

## Username sessions

The Cloudflare production build of the landing site must copy firebase-auth.js. Studio accepts only the production landing origin for cross-origin requests. Its Pages Function verifies the password ID token. The Cloud Run signer verifies it independently, checks the current Firebase account and username mapping, and asks IAM to sign a 60 second custom token. The browser receives a random URL fragment paired with a host-only HttpOnly cookie. The client clears the fragment before rendering and redeems the matching pair on the Studio origin. A custom session has no owner privileges.

Use the existing project only. From an authenticated Google Cloud Shell checkout review the dedicated service account and Cloud Run target, then run `bash ops/deploy-handoff.sh` and `python3 ops/activate-studio.py`. The latter shows any changes to the deployed rules before publication. Keep the previous ruleset name for rollback. Neither command changes billing or the Google provider. The service requires active Cloud Run billing and source build permissions. No private service account key belongs in Pages.

Test via `node --import tsx --test scripts/handoff.test.mjs scripts/studio-admin.test.ts`. On production, check a new name, register it, verify the Account centre, sign out, check the same name again, then sign in again. Clean up the username and private profile in one write batch, followed by deletion of the test Auth account.
