# Studio 285 adaptive interface

Source: [JD Adaptive UI Engineering, revision a960583](https://github.com/JamalDrenthe/agent-skills-jd/tree/a96058325ff9c14520c356b0f21bcc1b572a3410/skills/adaptive-ui-engineering). Audited against Studio 285 revision `2e025a2`.

## Layout decisions

* P0: playback, recording, stop, project access and navigation stay in the top controls. P1: editors, mixer, clip tools and WAV export remain directly accessible. P2: cloud presets, library, pitch and services remain available in the Production footer; telemetry is one keyboard accessible disclosure. Chat retains its explicit accessible name when the launcher becomes icon only. P3: shorter views reduce ornamental space before shrinking the editing surface.
* Production uses the dynamic viewport and safe area insets. The arrangement tools wrap within their own pane, and short landscape layouts can scroll the shell vertically. Vocal Studio keeps its tracks visible below the transport, wraps tools against the actual pane width, and no longer reserves a fixed 690 px height on compact screens.
* Wide editors remain intentional two-dimensional regions: the timeline, piano roll and mixer may scroll locally. Their tracks, editing controls and state must not disappear as the chrome reflows. No resizing logic changes the audio engine, selected workspace, project data, permissions or routing. The chat continues to respond to the visual viewport without forcing zoom or duplicating the launcher.
* Before this change, the Production footer exceeded its own width by 258 px at a 320 px viewport; the Playlist Slide and Stretch All controls extended past the pane. At 844 × 390, the Production toolbar consumed 276 px of height. These cases are covered by the browser check.

## Verification

Run the following with the project's CI browser setup or an installed Playwright browser. `CHROMIUM_PATH` is optional and points to an existing local Chromium executable when supplied.

```sh
bun install --frozen-lockfile
bun run lint
bun run build
npm test
ADAPTIVE_SCREENSHOTS=/tmp/jd-adaptive-proof node --test scripts/verify-adaptive-studio.test.mjs
```

The regression test covers `/` and `/?production` at 32 widths from 320 to 3840 CSS px plus four portrait/landscape cases. It checks control bounds, shell overflow, menu and chat focus return, touch actions, Studio status, a real dialog, resize with an unsent chat draft, Vocal volume and BPM, and Production workspace and edit mode. Screenshots are optional artifacts. The existing Vocal workflow also checks the same timeline node during playback across a breakpoint and checks that resizing during a simulated microphone take does not restart the live audio sources.

This is layout and workflow regression coverage, not WCAG conformance or a production performance audit. Verify physical iOS/Android keyboards and safe areas, OS screen readers, browser zoom and real microphone/audio interface behavior on devices before claiming device-level coverage. Firebase, billing, and production deployment are outside this change.
