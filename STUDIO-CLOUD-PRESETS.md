# Studio 285 Cloud Presets

The application works locally without sign-in. Cloud Presets is opt-in. The
Firebase SDK loads when the panel opens. Google sign-in gives each account
its own Firestore collection, `studioUsers/{uid}/mixPresets`.

Vocal Mix captures gain, pan, three EQ gains, compressor settings, and reverb
and delay send values from the selected mixer insert. Apply targets the
currently selected insert; it does not change routing, effect bypass state,
or project data. Master Output captures master gain only. It is not a
mastering processor. Save creates a new named version, and Refresh reads the
latest 25. No audio files, project snapshots, code or provider credentials
are stored by this feature.

Production uses the existing Firebase project `jd-studio-285`, the default
Firestore database in `eur3`, Google sign-in, and only the two Studio custom
domains. Do not enable a paid tier or file storage for this feature.
Deploy and review `firestore.rules` before using the client on a new project.
Rules only admit the authenticated Google user's own documents and reject
unrecognized fields, invalid parameter ranges and client-supplied timestamps.

With the Firestore emulator started using these rules on localhost, run
`FIRESTORE_EMULATOR_HOST=127.0.0.1:8088 node --test scripts/verify-cloud-presets-rules.mjs`.
The harness refuses non-local addresses and the demo project is not a cloud project.
