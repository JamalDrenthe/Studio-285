# Studio 285 AI Mix

In Production open Mixer and choose **AI MIX CO PILOT**. The conversation is a nonmodal **Co-Pilot chat** dock in the bottom right corner of Production and Vocal Studio. The same conversation stays open when changing views. The AI button prepares a contextual mix; the separate **Auto Mix lokaal** button makes a deterministic level balance without sending any data, even when Gemini is off. in chat you can also ask to mix with a specific goal or open Mixer, Playlist, Channel Rack, Piano Roll, or Vocal Studio. The same planner handles both mix entry points.

Open a project with loaded, audible audio clips. The browser measures pre-fader RMS and peak for sampled sections of those clips. The request sends numeric measurements, insert IDs, broad roles and your mix instruction; it sends no filenames, raw audio, or vocals by default. In the Co-Pilot, explicitly opt in to an eight-second stereo excerpt and choose its starting bar. The browser renders the current arrangement (including its existing mixer); only that bounded PCM WAV excerpt and the ordinary metrics are sent. There is no mic, screen access or continuous streaming. MIDI-only inserts and unloaded clips are not analyzed. The proposal targets track faders, EQ, compressor, reverb and delay that already exist in Production, not arbitrary new plugins or the master chain. It does not change any original media or generate music. Vocal Studio's existing deterministic Auto Mix is unchanged.

**B · Beluister voorstel** routes playback through temporary mixer settings without changing project state. Play/pause from the panel; toggle back to A, reject, or close to return to the original. **Accepteren** applies the whole proposal to the editable mixer. **Ongedaan maken** reverses it as a single operation while the accepted mixer is still current, to avoid overwriting manual changes. Save the project normally to keep the result. Unaccepted settings are never saved.

## Personal Gemini access

In **Co-Pilot chat → Gemini instellingen → Eigen Gemini sleutel**, enter a key from a billing-enabled
Google AI Studio project. Studio uses Gemini 4 Neon, which is not available on
the free tier. Model charges go to the Google project behind the personal key;
there is no Studio-wide key or automatic fallback. The account field never
shows a stored key. Replace or remove it at any time. Removal stops future
Studio requests; revoke the key in Google if it should also stop working elsewhere.
Chat sends the current message and up to three recent chat exchanges in this panel. It does not send audio or your project.
A mix proposal sends measurements and only includes audio if you explicitly
enable the short excerpt on the Mix panel. No key is required for Auto Mix lokaal
or built-in navigation. No music is generated. Suno is limited to samples and loops.

Existing Studio entitlement is required for cloud calls. The backend verifies
Firebase identity and derives the record ID from the authenticated UID. Only the
server reads the separate Cloudflare vault, and stores each credential with a
fresh AES-256-GCM IV and the UID as authenticated context. The app does not return
the secret, include it in project storage, or log request bodies. Google receives
the key only as a request header to the fixed Gemini endpoint. The in-app cap is
30 cloud calls per UTC day and one per 20-second bucket across chat and mix. It
does not replace the user's Google spend cap.

Deploy the SQL migration in `cloudflare/studio-gemini-vault/0001_vault.sql` and
bind the database as `STUDIO_GEMINI_VAULT` on production Pages only. Set a
cryptographically random, base64-encoded 32-byte Pages Secret as
`STUDIO_GEMINI_VAULT_KEY`; keep it stable. Rotating it without migration makes the
previous ciphertext unreadable, so users would need to re-enter their keys.
Set `STUDIO_PERSONAL_GEMINI=true` only after verifying the schema and secret.
Preview must not access the production vault. No Firebase changes are needed.
Only store encrypted records and request counts; the chat history is browser
memory and clears when the Firebase account changes or the page is reloaded. A removed row may still exist as ciphertext in
database backups until those backups expire.

## Verification

Run the standard lint and build, the two mix unit/API tests, and `scripts/verify-ai-mix-browser.test.mjs` with Playwright installed. The browser test uses a local tone and a mocked Gemini response. It checks the button and chat, audition without project mutation, reject, accept, undo, and chat navigation. It does not call paid services. Before production, run a separately authorized real request with a Studio member and validate the audible result on an actual multitrack project.
