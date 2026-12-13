# Studio 285 account centre

Open Account in the top left. The existing Firebase Google sign-in is reused, including any session already established from Cloud Presets on the same origin. Guest editing and browser-local projects are unchanged.

The dashboard is a read-only owner status screen. Cloudflare Pages serves `GET /api/studio/admin` through a Pages Function; it verifies a signed Firebase ID token for `jd-studio-285` against Google's published keys. Only verified Google sign-in for `info@jamaldrenthe.com` passes. It does not expose a user directory, other accounts' data, audio, billing or write actions. No Firebase IAM or Firestore rules changes are required. No account membership is writable by the browser.

Deploy through the existing Git-connected Cloudflare Pages project (build: Vite, output: `dist`; the `functions` directory remains at repository root). Preview without a Pages Functions runtime is allowed to show account information, but cannot confirm admin access.

Regression tests: `node --import tsx --test src/utils/*.test.ts scripts/studio-admin.test.ts`; `npm run lint`; `npm run build`. After deployment, expect HTTP 401 on a signed-out dashboard API request. Then sign in with Google as the owner and confirm Account > Beheerdashboard. A different Google account must get HTTP 403 and no dashboard tab.
