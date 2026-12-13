# Studio 285 private audio

Firebase Auth remains the identity source; private recording bytes go to Cloudflare R2 Standard. Original Splice samples are not eligible for upload. A local microphone take or a license-cleared import stays local until the owner explicitly saves it online and confirms the source. Initial access is limited to the verified Google account at info@jamaldrenthe.com.

Pages plant: bind the private bucket to STUDIO_AUDIO and set STUDIO_AUDIO_ENABLED=true in the chosen environment. Leave R2 managed URLs and custom domains disabled. Do not copy the setting to broader environments before an owner browser round trip; unsetting the flag stops access without deleting audio. The project auth/sign-in and existing mix-preset Firebase sync are unchanged. No object URLs, cross-origin audio, service-account keys, browser R2 credentials, or public sharing. Firebase identity token claims are verified at the edge; list, fetch and delete operate on a namespace derived only from the verified UID.

Per object: 16 MiB, WAV / WebM / Ogg / M4A, basic container signature, generated name, no-store responses. Record is max five minutes, and may be downloaded without cloud access. Online delete requires confirmation and only reports success after R2 confirms absence. The owner must use audio they are allowed to store; the app cannot determine copyright from file bytes. Keep the bucket private and measure R2 storage/operations before opening to other users.

Local checks: node --import tsx --test scripts/verify-private-r2-audio.test.mjs, npm run lint and npm run build. Firebase access is deliberately not changed and previews may need an authorized domain before the Google sign-in popup can complete.
