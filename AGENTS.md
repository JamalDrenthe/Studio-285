# Studio 285

For frontend changes, use the [JD Adaptive UI Engineering skill](https://github.com/JamalDrenthe/agent-skills-jd/tree/main/skills/adaptive-ui-engineering). Read the current skill and applicable references. Keep the visual identity, transport, selection, edits, recording and audio graph intact during layout changes. Prefer CSS reflow, stable component trees and pane-local scrolling for timelines, piano rolls and mixers. Do not mask overflow at the document level to pass a check.

Run `bun run lint`, `bun run build` and the existing test suite. Extend `scripts/verify-adaptive-studio.test.mjs` when you change shared layout or navigation. See [adaptive UI verification](docs/adaptive-ui.md) for the routes, test matrix and known limits.
