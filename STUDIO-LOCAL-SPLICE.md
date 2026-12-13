# Private local Splice library

Open **Splice library** in Studio. Select an existing Splice Desktop folder or choose individual audio files you already hold a license for. The catalog retains relative paths and pack names, provides search and type filters, and previews one local audio file at a time. BPM and key are filename hints, not audio analysis. If the browser does not support a format, the original is still safe in your folder.

Samples are copied into IndexedDB in this browser profile on this exact Studio address. This is not cloud sync, encryption, or a permission boundary between people sharing one browser profile. The studio and 285 hostnames have separate libraries. Nothing is imported from a Splice account automatically, no files are uploaded, and no credits are spent. Keep the original files: clearing site data or browser storage eviction removes the local library. Explicit removal clears both the catalog and its audio copies, without deleting originals.

The list loads metadata without audio bytes. Import is incremental and commits no more than 32 files per transaction, normally up to 16 MiB per transaction (a larger individual sample is imported separately). Existing relative paths are skipped, not overwritten. Original pack paths distinguish equal file names in separate folders. If a browser quota is exhausted, completed chunks remain and the UI reports the number not imported. Playback reads and releases a single Blob URL on demand. No audio decoding work is needed to list or import the library.

## Testing

- `npm run lint && npm run build`
- `node --test scripts/verify-splice-library.test.mjs`
- After build, use a local Playwright Core install and Chromium: `PLAYWRIGHT_CORE=/path/to/playwright-core CHROMIUM_PATH=/path/to/chromium node --test scripts/verify-splice-persistence.test.mjs`. Tested at a 390 px viewport with 37 generated WAV fixtures across two import transactions. The test confirms metadata filters, exact saved bytes, browser decoding, reload persistence, duplicate handling, zero upload requests, separation between browser profiles, and removal without modifying originals.
