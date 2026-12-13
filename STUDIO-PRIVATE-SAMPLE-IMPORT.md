# Studio 285: owner-only cloud sample library

The existing recording library is a separate feature. Leave its authorization, size and format limits unchanged.

The dry-run planner in scripts/plan-private-sample-import.mjs is intentionally offline. It reads a pack root, checks file signatures and sizes, hashes the contents, keeps relative names and pack grouping, and writes a new private local manifest. The same source name and bytes generate a repeatable ID. Different packs can contain similarly named files. The archive is not staged, printed, committed or uploaded. No access token is read by this tool. Source files are never modified.

Cloud implementation checklist:
1. Separate sample namespace from recordings. Resolve the namespace exclusively from the verified owner session. Reject guests and other accounts for list, get, upload and removal. Do not expose R2 object URLs.
2. Use sequential bounded uploads with resume and server-verified metadata and bytes. Preserve pack names and ordering. Enforce the budget across the namespace, counting prior and in-flight work, not just individual objects. Never fallback to recording endpoints, skip silently, or put raw samples in GitHub or public assets.
3. Keep original WAV and AIFF bytes. Validate signatures separately from extensions. The recording limits are not removed. Sample playback can decode supported formats in the browser independently of original object storage.
4. Use synthetic round-trip fixtures first, including oversized-for-recordings WAV, AIFF, refresh, retries, cross-account rejection, exact bytes and deletion. Can stop before writes. Do not upload existing files as part of tests.
5. Rollout in batches with a private catalogue. Compare counts and checksums from source and R2, and fetch representative samples into Studio on another device. Retain the local files and stop rather than broadening access or exceeding a usage allowance.

## Preview and verification
The sample worker is guarded by STUDIO_SAMPLE_PACKS_ENABLED=true; do not enable it outside an owner test. The browser's Samplepacks panel requires the real Studio Google owner and is hidden when the route is disabled. Choose a manifest created from the pack root, then the same original folder. Resending a validated catalog or object is idempotent. Playback/download is private and the original format is kept; browser decoding varies. A different catalog is intentionally rejected rather than overwriting the first one. This preview does not provide catalog replacement or per-object deletion controls.

Run: node --import tsx --test scripts/plan-private-sample-import.test.mjs scripts/verify-private-r2-audio.test.mjs scripts/verify-private-sample-packs.test.mjs
