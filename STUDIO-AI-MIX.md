# Studio 285 AI Mix

In Production open Mixer and choose **AI MIX CO PILOT**, or open **Co-Pilot chat** from the Studio menu. The button prepares a balanced mix; in chat you can also ask to mix with a specific goal or open Mixer, Playlist, Channel Rack, Piano Roll, or Vocal Studio. The same planner handles both mix entry points.

Open a project with loaded, audible audio clips. The browser measures pre-fader RMS and peak for sampled sections of those clips. The request sends numeric measurements, insert IDs, broad roles and your mix instruction; it sends no filenames, raw audio, or vocals. MIDI-only inserts and unloaded clips are not analyzed. The proposal targets track faders, EQ, compressor, reverb and delay that already exist in Production, not arbitrary new plugins or the master chain. It does not change any original media or generate music. Vocal Studio's existing deterministic Auto Mix is unchanged.

**B · Beluister voorstel** routes playback through temporary mixer settings without changing project state. Play/pause from the panel; toggle back to A, reject, or close to return to the original. **Accepteren** applies the whole proposal to the editable mixer. **Ongedaan maken** reverses it as a single operation while the accepted mixer is still current, to avoid overwriting manual changes. Save the project normally to keep the result. Unaccepted settings are never saved.

The API requires the verified Studio admin or an approved, non-expired Studio membership. Pro keeps access to its existing presets; loading the UI is not an entitlement to make model calls. The backend is disabled unless `STUDIO_AI_MIX_ENABLED=true` and the server secret `STUDIO_GEMINI_MIX_KEY` is set. Use a project with a separately approved cost limit before enabling it. No browser key or production provisioning is needed for the mocked tests. Historical Lyria music generation is unavailable in this implementation. The Suno bridge only accepts the discovered Sounds creation tool for samples and loops.

## Verification

Run the standard lint and build, the two mix unit/API tests, and `scripts/verify-ai-mix-browser.test.mjs` with Playwright installed. The browser test uses a local tone and a mocked Gemini response. It checks the button and chat, audition without project mutation, reject, accept, undo, and chat navigation. It does not call paid services. Before production, run a separately authorized real request with a Studio member and validate the audible result on an actual multitrack project.
