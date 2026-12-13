# Studio private media

## Splice library
In Splice Desktop, use Library → Sounds → Sync All for the already licensed library, then choose the synced folder in Studio's Splice library. Studio indexes and previews only the files chosen locally in the current page; no audio is uploaded, no credit is spent, and the folder is not kept after reloading. Sorting uses pack paths and natural file names; type, BPM and key are optional filename hints. This is not a live Splice account integration and does not add sounds to the arrangement.

## Recordings
The transport microphone button records an explicit take, without monitoring or sending audio anywhere. Download stays available without an account. Closing the recorder stops capture; local takes are not retained after reloading. Captures are limited to five minutes and 16 MiB. The browser does not capture the mixer output.

Cloud storage stays disabled until the project owner approves Blaze billing, the default bucket is provisioned in the appropriate region, and the exact Storage rules and limited CORS configuration are deployed. Do not select open rules, introduce an alternate bucket, or modify billing without permission. The Firebase administrator uses info@jamaldrenthe.com.

* Bucket: `jd-studio-285.firebasestorage.app`.
* Configure CORS for `https://285.jamaldrenthe.com` and `https://studio.jamaldrenthe.com` for direct SDK reads. Do not add a wildcard origin.
* Deploy only Storage rules; Firestore preset rules are unchanged.
* Set `VITE_STUDIO_RECORDINGS_BUCKET=jd-studio-285.firebasestorage.app` in the Cloudflare production build only after provisioning. Without that field the build has only local recording.
* Before release, test synthetic capture through upload, authenticated byte-for-byte retrieval and delete on both domains. Prove a second Google user and a guest cannot list, read or delete another account's objects. Confirm that there is no public file link in Studio and access is denied after deletion. Do not record user audio in tests.
* Vite and unit tests do not establish that the production bucket or rules work.
