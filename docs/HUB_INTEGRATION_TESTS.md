# Studio 285 Member Hub: cross-repository acceptance evidence

Date: 23 December 2026. Development only, no production account or data changed.

Sources under test:
- Studio-285-Hub draft PR 1, 34c2dbab7e74c0b24fea44caf3149becde8b09b3.
- Studio-285 draft PR 44, a4318908750a6991ff84d3e9d8cbf5c8d15e65fa.
- JD-Studio-285 draft PR 17, 2b1ba0abc8d6f0c172ec0171869f6696c9f60065.

## End-to-end isolated browser test
The actual landing registration and login forms, actual transfer browser module, DAW, and separate Hub bundle were exercised on two loopback origins with one demo-studio285 Auth and Firestore emulator and current canonical rules. Test-only copies replace hosts/config with loopback; the production build and rules remain unchanged. The Auth emulator issues unsigned tokens; for the isolated transport test the local server verifies each account through the emulator lookup and signs a temporary test JWT for the actual nonce handler. The production signed-JWT verifier is additionally tested independently with a generated RSA key. No test hooks are shipped in production bundles.

Results:
1. PASS: Registration through actual landing form and transfer. Auth UID, username mapping, and profile created atomically, followed by automatic Hub login. All seven supplied fields matched the canonical document.
2. PASS: Requested Pro package is distinct from an approved effective Pro subscription; simulated emulator-only approval is reflected live as 4 GB included sample storage. No actual payment.
3. PASS: Hub profile modification reaches the same canonical Firestore document; fixture preset visible.
4. PASS: Landing username/password login with non-persistent auth session. Profile update retained.
5. PASS: Vocal Studio in separate tab observes exact same Firebase UID and reads canonical saved preset.
6. PASS: Production in separate tab observes exact same Firebase UID and reads canonical saved preset.
7. PASS: Reload retains current session and sign-out returns to login screen.

The prior independent two-user browser test also verified notes isolation, bidirectional chat, individual split consent, private rights record isolation, project isolation, and profile edits. Four rules groups passed, including atomic add-on approvals. The combined production build passed TypeScript lint and verified actual `/hub/` JS/CSS content types and both DAW account toolbar links (desktop/mobile layout previously checked). Four signed JWT handoff tests passed: origin/method, cookie/nonce, wrong provider/project/timing/signature, owner admin restriction.

## Still required
- Actual Google popup provider and cookie/session behavior on production domains after coordinated publication; real owner verification under info@jamaldrenthe.com.
- Real project/audio recall, cloud backup enforcement and quotas; metadata alone does not establish storage functionality.
- CI, review, coordinated rule deployment and explicit release approval; no live claim before verification.

## Member backup development checkpoint
The existing owner audio API remains unchanged for owner use. Approved members use a different R2 UID-hash prefix, only after an active membership and explicit backup add-on are read using their own verified Firebase bearer. Existing Cloudflare `STUDIO_MIX_BUDGET` D1 binding provides a separate atomic storage reservation table, global and per-member caps, release after verified deletion and fail-closed handling of uncertain writes. No Gemini key vault access. Browser UI displays actual quota only when the backend confirms it. Session upload preflights sizes, metadata, chunk count and quota; partial known uploads are rolled back before metadata is written. Signed JWT, private R2 regression, and real SQLite concurrent quota tests: 15/15 passed.

No migration, feature flags or new paid resources applied. The production Pages app has existing R2 and D1 bindings; account-level R2 Standard object payload was 7,414,124,626 bytes at 22:33 Amsterdam. The free 10 GB allowance is shared account-wide, so approval of a full 5 GB or larger bundle would require a commercially authorized capacity budget. A positive integer `STUDIO_MEMBER_BACKUP_MAX_BYTES` and explicit `STUDIO_MEMBER_BACKUPS_ENABLED=true`, after migration and cost review, are required before member upload works. This is separate from additional sample/storage bundle entitlement and does not implement invoicing.

22:47: browser test used isolated real Auth emulator Google provider credential, successfully applied for a canonical profile/username with identical UID and verified email, no paid access; real external Google popup not contacted. Five Hub rule groups and all six existing workspace tests passed. Previous CI V2 cloud regression was failing because its old fixture returned an empty WAV response to the new GET collection preflight; corrected fixture implements actual API JSON listing and deletion semantics. Isolated original full Vocal cloud regression now passes (actual audio roundtrip, sample import, preset recall). Final production CI still required.

## Coordinated DAW integration, 23:14 Amsterdam
- Actual isolated project backup/recall restored all 48,000 PCM frames with maximum absolute error 0. Hub project link and explicit DAW restore passed; the member production cap is not activated.
- Landing account browser regressions: 2/2; existing Music Drive, artist network, owner checks and VoiceNote/regression suites: 12/12.
- Exact GitHub Firefox 162 / Playwright 1.66 failure reproduced locally twice: 4D control and Design preview were selected, but the visible stage remained stale at `silent`. The visibility calculation now observes the modal scrollport, rechecks actual geometry on scroll/resize/visibility invalidation, and does not animate a hidden or off-screen stage. The original strict real 4D frame browser test passed in the same Firefox version after patch. Chromium can use WebGL; Firefox without WebGL exercises the Canvas fallback.
- Local git merge of exact Hub DAW and mixer branch heads had no conflicts. Combined TypeScript and DAW production bundle pass. Combined actual audio test passes live transport, stopped audition, master, bypass, shared insert, export and live changes; affected signal attenuation 27.55 dB and independent source unchanged. External Google production popup, actual production R2 activation/budget, CI and release approval remain outstanding.
