# Studio 285 memberships

Through **Account → Beheerdashboard** in either Production or Vocal Studio, the verified owner can review the existing registration profiles. Lists show up to 20 at a time; the search and status filter apply to loaded rows. A new profile without a review record is pending. Approval and paid entitlement are separate. After checking payment externally, the owner can manually set a package and an inclusive expiration date. Access expires at the following midnight in Amsterdam. The last 15 changes per user are shown in the history. No notification, payment, invoice, or charge is triggered by saving.

The server status endpoint and Firestore rules both require verified Google access as `info@jamaldrenthe.com`. Application review, billing end date, and immutable history are separate from editable registration data. Updates and audit events are committed atomically. Ordinary users can get their own membership only. Legacy private project and preset reads and deletions remain available to their owners. Creating new cloud session snapshots requires an approved, active membership; creating new cloud presets also requires Pro or Studio. The owner bypasses these new write gates, as intended. Guest editing and browser-local projects are unchanged.

## Before deploying

The two repos target the same existing Firebase project. Deploy only the identical version of `firestore.rules`, after validating it with the emulator and deciding which existing users should retain cloud writes. Do not populate active dates from the requested plan alone. No Firebase project, billing change, or provider credential is needed for review. Run the normal Cloudflare Pages preview, not production, for approval.

The plan matrix describes desired packages, not implementation of all entitlements. Per-user R2 quotas and licensing/catalogue for included samples, multi-device collaboration with conflict handling, sample fingerprinting, Untag consumption, and Studio-tier Co-Pilot, Suno, chatbot and ZIP entitlement still need separate implementation/verification. Never enable the owner's private sample bucket for subscribers. Do not present an untested external integration as available.

## Manual acceptance

1. Register a synthetic user, verify its own pending status, and verify there is no dashboard for that user.
2. As the owner, find the row, select Goedgekeurd and save without a subscription. If approved without an active subscription the row still has no subscription.
3. Set Pro and a future inclusive date. Reload and verify the row and its history, then verify the signed-in test user can create a cloud preset.
4. Switch to Starter and verify cloud session creation still works but cloud preset creation does not. Suspend and verify new paid cloud writes fail. Existing data remains readable and removable by its legitimate owner.
5. Check list navigation, search, date and keyboard interactions at mobile and desktop widths. Verify before and after the Amsterdam midnight expiration in the emulator. Delete synthetic fixtures afterwards.

For the isolated rules check, install `firebase-tools`, `@firebase/rules-unit-testing` and the repo-compatible `firebase` in a tooling directory. From the DAW repo run:
`STUDIO_RULES_TOOLS=/absolute/tooling/path /absolute/tooling/path/node_modules/.bin/firebase emulators:exec --project demo-studio-memberships --only firestore 'node scripts/check-membership-rules.mjs'`.
