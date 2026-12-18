# Studio 285 AI Mix

In Production open Mixer and choose **AI MIX CO PILOT**, or open **Co-Pilot chat** from the Studio menu. The AI button prepares a contextual mix; the separate **Auto Mix lokaal** button makes a deterministic level balance without sending any data, even when Gemini is off. in chat you can also ask to mix with a specific goal or open Mixer, Playlist, Channel Rack, Piano Roll, or Vocal Studio. The same planner handles both mix entry points.

Open a project with loaded, audible audio clips. The browser measures pre-fader RMS and peak for sampled sections of those clips. The request sends numeric measurements, insert IDs, broad roles and your mix instruction; it sends no filenames, raw audio, or vocals by default. In the Co-Pilot, explicitly opt in to an eight-second stereo excerpt and choose its starting bar. The browser renders the current arrangement (including its existing mixer); only that bounded PCM WAV excerpt and the ordinary metrics are sent. There is no mic, screen access or continuous streaming. MIDI-only inserts and unloaded clips are not analyzed. The proposal targets track faders, EQ, compressor, reverb and delay that already exist in Production, not arbitrary new plugins or the master chain. It does not change any original media or generate music. Vocal Studio's existing deterministic Auto Mix is unchanged.

**B · Beluister voorstel** routes playback through temporary mixer settings without changing project state. Play/pause from the panel; toggle back to A, reject, or close to return to the original. **Accepteren** applies the whole proposal to the editable mixer. **Ongedaan maken** reverses it as a single operation while the accepted mixer is still current, to avoid overwriting manual changes. Save the project normally to keep the result. Unaccepted settings are never saved.

The API requires the verified Studio admin or an approved, non-expired Studio membership. Pro keeps access to its existing presets; loading the UI is not an entitlement to make model calls. The backend is disabled unless `STUDIO_AI_MIX_ENABLED=true` and the server secret `STUDIO_GEMINI_MIX_KEY` is set. Use a separate Paid Services Gemini project with a separately approved cost limit for an app provided to users in the EEA. Keep the existing Firebase project and billing unchanged. The Cloudflare production variable must be of type Secret; never put the key in Git, a VITE variable, or browser code. No browser key or production provisioning is needed for the mocked tests. Historical Lyria music generation is unavailable in this implementation. The Suno bridge only accepts the discovered Sounds creation tool for samples and loops.

## Verification

Run the standard lint and build, the two mix unit/API tests, and `scripts/verify-ai-mix-browser.test.mjs` with Playwright installed. The browser test uses a local tone and a mocked Gemini response. It checks the button and chat, audition without project mutation, reject, accept, undo, and chat navigation. It does not call paid services. Before production, run a separately authorized real request with a Studio member and validate the audible result on an actual multitrack project.

## Monthly cloud spending

Use the dedicated Google AI Studio project, the Gemini Developer API and the pinned
`gemini-4-hydrogen` model. Set up a dedicated Pages D1 binding named `STUDIO_MIX_BUDGET`
and apply `cloudflare/studio-mix-budget/0001_usage.sql` before activation. Do not bind the
production ledger to GitHub previews. Set `STUDIO_MIX_MONTHLY_CENTS=500`; values above
500, a broken database and missing configuration all fail closed. No Firebase changes are needed.

The shared ledger atomically reserves €0.10 per validated request. At €5, the app accepts
at most 40 requests per Amsterdam calendar month, holding back €1 for price, tax and
exchange rate differences. It counts attempts without refunds, including ambiguous
provider failures. This is intentionally more conservative than reported token usage.
The paid request is bounded to 20 channels, 240 characters for the goal, an optional
eight-second WAV and 4,096 output tokens, with no paid tools, cache configuration or
automatic retries. Keep this key dedicated to the endpoint and configure a separate
Google spend cap as backup if available. The app ledger does not cap other uses of the
Google project or the amount of an initial prepaid top-up. Verify billing and the live
binding before switching `STUDIO_AI_MIX_ENABLED` on.
