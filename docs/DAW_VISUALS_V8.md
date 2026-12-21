# JD Studio 285 • DAW and visuals v8

Base 11f737f. Visuals 160a5c3. Plan in JamalDrenthe/Studio-285-Visuals docs/jd-studio-285-daw-plan.md. Work on development only. Jamal owns physical checks.

## Routing

Production Room send, selectable pre or post fader, mute gate, both adapters and persisted track mapping. External compressor detector excludes self in Production. Edit in Playlist reuses the Suite lane by project, channel, uid and key, with local undo. Microphone settings in Vocal menu. Routing changes require playback restart. Chromium measured zero post send at zero fader, nonzero pre send and at least 10% less Music energy with Lead as key. Baseline adaptive viewport, linked rack and WAV tests passed. Further hardware, full project migration and all 23 v8 gates remain subject to verification.

## Visual modules

Imported from Visuals 160a5c3 without demo playback. Chromium exercised 189 scene and dimension combinations plus PCM comparison with and without the analysis tap. UI wiring and GPU validation pending.

## Studio integration

Lazy dialog in both workspaces. Scene controls are marked Visual or Rack. Direct scene links cover EQ, parts of Dynamic EQ and Compressor. Other inserts expose real parameters separately. Flow uses the project, Radial and Mesh are catalog views. Cymatics uses existing master, track and Vocal bus or input nodes. No microphone request. Added browser checks for silence, explicit design preview, Denoise lookup, insert, threshold edit, undo, removal and layout at 320, 768 and 1440. Chromium passed these in both modes. Build passed. Local fallback Canvas observed. Native GPU, performance and hardware remain unverified. No live release.

## Navigation

Added Simple and Pro menus in both studios, search across commands, compact menu, workspace layout actions and shortcuts. Reused the existing project, undo, export and panel actions. Local production build and four Chromium tests passed, including Ctrl K to Node Matrix and Escape in both shells, viewport sweep and linked WAV tests. These are first layout presets. Floating, moving and pinning panes, full localization and physical device checks remain open.

## Rack links and compressor measurement

Prior four Actions runs passed. Extended 44 scene mappings to 107 parameter links across a catalog with 51 distinct insert targets. Other knobs stay visual. Added MIDI learn and A/B capture, Playlist automation links and read only Vocal editor preview to protect the open draft. Compressor and Master Compressor report their minimum gain at 30 Hz through the existing worklet. The latest frame per device is retained. At 48 kHz Chromium saw reduction above 1 dB and identical WAV bytes with telemetry enabled or disabled. Five local checks passed. Mapping test checks schema, not listening equivalence.

## WebGL

Renamed reserved GLSL keyword centroid and corrected the double alpha application in the volume shader. Chromium with SwiftShader rendered nonempty WebGL2 pixels for 2D, 3D and 4D. Tested context loss with Canvas fallback and restored WebGL2, plus a downloaded PNG header and size check. This proves software rendering, not physical GPU performance.

## Vocal workflow

Guided track preset, Air and Space use a draft over existing Vocal controls. Preview isolates the clip, retains the master and attenuates the louder version to the lower RMS. Single Apply writes a named history entry. H shows the existing undo stack. Six local tests passed. Tested cancel with no history mutation, RMS difference below 0.000001, changed samples, unchanged source session, three synthetic takes and a three segment comp at 48 kHz including a Production round trip with the original Vocal document. Physical recording and cold cloud restore remain unverified.

## Track stacks

Track stacks in command search. Visual folders preserve the signal path. Summing groups share a gain stage per existing destination after the fader. Sends remain independent. Production groups inserts, including all tracks sharing one insert. Suite stores membership and gain, folding is UI only. Seven checks passed locally including collapse, expand, ungroup, invalid membership and a linked three track comparison measuring 12 dB attenuation within 0.2 dB in both WAV exports. Native unlinked insert migration, arbitrary MIDI routing and physical transport checks not certified.

## Stereo and graphics regression

The tap reads two 4096 sample windows, combining channel energies without destructive mono summation. Chromium test with a 440 Hz tone at amplitude 0.5 checked A4, frequency within 2 Hz, level within 0.25 dB of minus 9.03 dBFS, correlation below minus 0.99 and above 0.99, then silence. Added fold and visual bypass. Corrected reversed smoothstep edges and kept the WebGL capability probe separate from the renderer canvas. Three consecutive software WebGL tests passed including fallback, recovery and PNG.

## Panel layout

Added drag and position selectors, float, rail, pin and reset for Browser, Mixer Inspector and Vocal racks. Small windows fall back to docked placement. Production context menu supports right click or Shift F10 on a channel. Chromium viewport test passed including pin, narrow resize, rail expansion and keyboard strip actions. Entire Production console is still a workspace. Panel positions persist locally per panel.

## Automation regression

Lane address changes are now observable when already in Playlist. Each target has fresh undo state, including undo back to no lane. Chromium created two compressor ratio points from Booth, changed a value, folded using A and reopened the same stored points. At 90 and 150 BPM a ratio step at tick 480 produced identical 48 kHz WAV bytes across routing adapters with post step energy under two percent of the preceding window. Transport seek and loop boundaries still require separate evidence.

## Program analysis

Connected Studio analysis tools to the Booth with separate capture and design views. Full mix worker reads the 16 bit stereo WAV, reports duration, rate, sample peak, reconstructed peak and gated integrated loudness. Tests at 44.1 and 48 kHz cover silence, late signal after 9 seconds, 1 kHz and a quarter rate phase offset tone with intersample peaks. Both export paths decoded to stereo WAV and MP3 with under 100 ms duration difference and under 3 dB RMS difference on the fixture. No claims of independent metrology certification.

## Stack selection

WebKit timed out on a checkbox in run 50638740890. Switched to labelled full width toggle buttons with 44 px hit areas. The adaptive test now checks the pressed state before creating the group. Chromium passed locally. WebKit pending CI.

## Selected audio

Vocal waveform editor now offers a frequency range, band gain, optional zero crossing snap within 5 ms on channel one, preview, cancellation and apply. Uses the shared 1024 point FFT with 256 sample hop and sine windows in a worker. Frequencies refer to source audio. Frozen clips and take folders excluded. Preview uses the existing audition path. Chromium imported a one second WAV, previewed, applied minus 12 dB to the central half, checked outside samples and stored energy, undid and reloaded the original reference. Unit fixtures at 44100 and 48000 Hz isolated 1 kHz from 5 kHz. A slow runner in run 50639046882 sampled an incomplete live buffer. The stereo test now pauses offline rendering at exact audio times with unchanged level, pitch, correlation and silence checks.

## Native rack navigation

Command search includes all scene names and aliases for Cymatics and Denoise. Flow marks automation point counts and sidechains. Open in Studio routes insert or master addresses to the native editors by uid. Static compressor transfer uses StereoCompressor on a rising sweep with instantaneous attack, independent of the actual reduction meter. Chromium tested palette lookup, two compressors on the same track, selecting the second via Flow, changing threshold, observing the curve change and opening that exact uid in both editors. Master navigation and cross project restoration need more coverage. The Radial and Mesh layouts still describe the catalog.

## Remaining acceptance work

Keep this branch private to development. Reproduce the checks with bun run lint, bun run build and npm test plus the browser and emulator jobs in Actions. The focused tests are evidence for parts of ROUTE, AUTO, VOC, TAKE, EDIT, MASTER, MENU, FOLD, LAYOUT, UI, EXPORT, LINK, CYM and NODE. They do not prove all 23 acceptance cases. Next test native insert stack identity across a linked save and reload, reciprocal detector rejection and the seek and loop boundaries of automation. Then check four effect scopes, workspace persistence, instrument replacement, language and contrast, full stems and cancellation, opt in backup recovery and performance. Hardware verification remains with Jamal. No publication or changes to cloud services.

## Linked mixer follow up

Mapped Production insert keys to Vocal track ids for stack membership and unambiguous detector sources. Verified a serialized round trip of three native audio inserts with a compressor key and a stack. Shared inserts with multiple possible detector sources retain the original key pending explicit routing support. Excluded self and indirect detector loops from the two native editor selectors. Tested a three track dependency chain. This guards new selections, not legacy project loads. Fixed a layout race observed in run 50639593407 by restricting track switches to color transitions and sampling all four button positions in one frame. Chromium passed the header and simulated input routing test. Next focus on seek and loop automation, shared insert fanout and remaining acceptance checks above.

## Automation transport

GitHub run 50640766994 passed 321 test executions on 0dcc344. Production now tells existing worklet instances when the transport wraps or the tempo map changes. Each instance accounts for preceding rack delay. The test starts beyond tick 480, wraps at 100 and 500 ms and changes from 120 to 60 BPM. Eight windows of rendered PCM verify the ratio step, reset and new step position. Local build and 16 focused tests passed. This checks worklet scheduling with an offline audio clock, not a physical output device.

## Stem export

Production File menu and command search now offer selected mixer inserts as stereo PCM in a ZIP. Production uses 44100 Hz with the existing minimum four second effects tail. Vocal uses 48000 Hz and its explicit tail. Both export paths isolate sources with returns and master processing and use the same archive writer. Processed stems are not additive guarantees. The current offline pass may finish after cancellation, but no partial file is downloaded. Chromium decoded early and late stems, checked alignment and energy, cancellation at the second source and unchanged mixer and session state. Separate tests cover cancellation during the final render, unequal lengths and mobile selector access. All four targeted tests passed locally.

## Selected insert measurement

The Output scope in Booth reads the active worklet output by uid. Separate Design mode retains the Visuals artwork. The 2D view plots both channels, 3D projects L, R and time, and 4D adds 16 fading traces. Only the displayed instance has an analyser branch. Explicit stereo interpretation prevents a mono source from measuring 3 dB low. No tap data enters the output path. Chromium 158.0.8127.0 at 48 kHz measured a 440 Hz mono source at minus 9.03 dBFS RMS and the EQ plus compressor output at minus 15.03 within 0.25 dB. All six 30 frame samples had 50 ms median and 51 ms p95 draw intervals locally. Folding halted draws and silence cleared the scope. JS heap snapshots ranged from 10.9 to 16.3 MB during startup and animation. This is not a long duration leak test or proof of zero hardware dropouts. The fixture proves actual output for the tested chain. Individual design equations are still illustrations.

## Workspace switching

Added a direct workspace chooser in both shells. Browser, Inspector and Vocal rack layout keys are now separate per preset. Existing keys remain valid for the first preset. Selection of the preset is in memory. Positions and pins are stored locally. Production Mix and Master opens the existing mixer rack and Room controls where present. Added visible focus rings and 44 px mobile controls for the new selectors. Chromium verified a pinned floating panel, a switch to Mix and Master and back, restoration of the pin and fallback on narrow screens. This does not certify every legacy control or active recording during rotation.

## Timeline effect blocks

Added an insert editor for supported Mix parameters in both Booth hosts and the Production rack. A block stores a tagged four point linear Mix envelope, read per sample in the existing processor. Existing custom Mix automation and range edits are protected. The Production Playlist lists active blocks by instance with direct access to rack and automation. Chromium created and duplicated a block and converted one instance back to whole track. At 90 and 150 BPM two overlapping compressors left exterior samples identical and applied 12 dB attenuation together. Vocal and Production WAV measurements verified both dry windows and the overlapping window within 0.2 dB. Other individual effect families are not certified. Revised the mobile stack test to measure the target and use an actual touch tap, allowing more time after WebKit dialog changes. Run 50671044510 hit a WebKit timeout before this revision.

## Block operations

The Playlist block overview now allows dragging the body or edges with 60 tick snapping. Arrow keys move the block and Alt or Shift adjusts an edge. Open the actions menu by channel name, keyboard or context click. Split inside the plateau, copy or duplicate, reorder the processing chain, remove the insert or return to whole track. The copy operation checks the target rack and detector dependencies. A pointer gesture commits once. Chromium verified dragging, undo, right click copy and undo. Unit tests check clamping and distinct split identities. This overview uses an independent beat ruler. Anchoring an effect to a moving clip remains separate work.

## Clip anchors

Added Follow clip to the Production block menu and Vocal Booth. Stored clip ids and offsets in ticks preserve placement through linked project conversion. A move onto another mixer insert or deletion detaches the block at its last position. Cross insert copies are detached. Tests covered clamping at zero, editing and restoring offsets, independent copies, JSON reload, a Production move to bar 3 and a return move to second 1 in Vocal at 120 BPM. The block is still a track insert affecting all overlapping audio in that interval. Clip source edits remain separate. GitHub run 50671681929 passed 324 executions including Firefox, WebKit and the existing emulator tests.

## English controls

Migrated common buttons, instrument and clip controls, screen reader labels, catalog descriptions and settings messages to src/i18n/en.ts. The I18N-01 regression checks every built JavaScript chunk for the six specified legacy terms, including compound words such as Kwintencirkel. Local build and the scan passed. Saved presets are not rewritten. This covers the named list only. Other legacy sentences, especially recording feedback, account help and assistant messages, still need translation. The preceding clip anchor build passed 24 local checks.

## Matrix navigation

Reviewed desktop at 1366 by 850 and phone at 390 by 844 with software WebGL. The bottom of the radial graph used to extend below the laptop viewport. The fitted view now shows the full ring with labeled family hubs. Added zoom up to 500%, scroll and drag, selection centering, arrow keys and Enter or double click to return to the Booth. The browser test checks all 63 node elements and the same selection across Radial, Mesh and Booth in both studios. Flow remains the actual project route view. Local Chromium passed this extended scenario after 25 checks passed on the preceding build. Run 50672292753 passed 327 executions.

## Freeze and Bounce

The previous Freeze path copied active Tune X harmony after VocalAudio.prepare had already printed it. The new track bypasses Tune X and legacy processing, gives copied live inserts new ids and points matching automation anchors at the frozen clip. Originals stay intact. Unit checks cover the settings, ids and anchors. Chromium imported a one second WAV, froze it, reloaded, unfroze, bounced dry and bounced before the mixer. IndexedDB checks verified mute, asset identity and timing. This does not claim waveform parity for every bus or sidechain configuration.

## Browser selector correction

Run 50673148468 exposed eight browser tests and the synthetic cloud recovery scenario waiting for old Dutch control names. Updated the exact selectors for the current interface, retaining the actions, assertions and timeouts. All nine scripts passed node syntax checks. The earlier anchor run 50672857047 passed 329 executions. The Freeze build passed 27 focused local tests before restoring these additional GitHub fixtures for local verification.

## REC 01 · microphone recovery

Main 5a8dec7 passed 332 executions. A live domain check opened Studio Booth, switched from Vocal Studio to Production and opened Node Matrix and Flow. Follow up work starts here. The monitor previously did not feed the input analyser. Mic check had no connected downstream sink. Both now feed a silent sink and a visible footer meter. The existing VocalAudio instance is unlocked by the Production gesture before linked project sync. It uses the hardware context rate for realtime work, retains the offline export rate and checks the context again after permission. Chromium with a simulated suspend during getUserMedia showed a nonzero meter in monitoring, capture and Production mic check, stored the take, reloaded and released streams. Physical iPhone microphone, route interruptions and measured loopback offset remain unverified.

## REC 01 · sample rate correction

The new interrupted permission test passed at 44.1 kHz, but the wider local suite detected that this also changed Dry WAV from the established 48 kHz format. Restored the existing 48 kHz context setting while retaining recovery, silent metering and gesture handling. The unchanged Vocal session export assertion and the new capture test both passed together. This supersedes the hardware rate choice in the previous entry.

## TRACK 01 · Production Playlist

Click the track number or name, or use the header context menu. Search and preview JD instruments using the existing audition path. Replacement applies to all MIDI clips on the track. Deletion shows clip, note, automation, rack and send counts, leaves shared mixer channels intact and detaches clip anchors. Linked Vocal tracks are protected from deletion here. Playback and MIDI export now identify the legacy rhythm and piano rows by id rather than by their changing array positions. Chromium verified preview without state mutation, replacing two clips, cancel, delete and two exact undo steps including notes, tracks, names, colours, FX and sends. The dialog fit 320, 390, 768 and 1440 widths. This test did not cover creation inside a Music folder, drag replacement or round trips to Vocal Studio.

## CYM and NODE · Studio Desk

All 51 unique rack targets among the 63 designs now expose at least one directly linked desk control, with 119 links in total. Added DeClick, Vocoder, Vocal Align, Dither, Auto Master, Smart Dynamics and Legacy. Dither displays its real 16, 20 and 24 bit choices. Artwork conversions leave stored values unchanged. Design preview and visual controls remain separate from meters. Catalog targets without an insert do not claim DSP. Chromium added, edited, checked the matching rack parameter and removed each of the seven in both workspaces. Unit tests checked both boundaries of each mapped parameter.

## PERF 01 · output continuity

The test starts with no insert chain, then connects an EQ and compressor in the same context. A test worklet before the silent sink checks output frame continuity and nonzero finite peaks while the 440 Hz tone runs. Local Chromium observed 4288 audio blocks in six open and folded 2D, 3D and 4D runs at 48 kHz with zero missing frame indices or invalid blocks. Median drawing interval was 50 ms, p95 was 50 to 53 ms. JS heap snapshots ranged from 10.8 to 16.4 MB, not a long duration leak check. Bringing another tab forward produced zero hidden events in this headless run, so genuine background operation and physical underruns remain unverified.

## BACKUP 01 and I18N 01 · private audio

Account center labels now use the English dictionary. Guest and member views explain that automatic audio backup is off. Vocal Studio keeps cloud preset access and only offers the manual session backup to the existing owner identity. Server checks remain authoritative. Reset the consent checkbox when changing sessions, closing the session dialog or starting a backup. Added emulator assertions that checking the box does not itself upload anything and consent resets. No member quota or automatic upload is enabled. Plan section 11 requires owner decisions on eligibility and cost, isolated quota enforcement and privacy terms before activation.

## CI · Freeze and Output

Run 50705559386 exposed a null IndexedDB key during first save and a trace assertion based on one bright pixel. Wait for the session key before querying and require a multi pixel cyan stroke distinct from labels and grid even with antialiasing. Both targeted Chromium tests passed locally after the change. The preceding local subset passed 37 of 37.

## REC 01 · cable loopback and grid zero

In Vocal Studio open Studio menu, Settings, Measure latency with playback and monitoring stopped. Confirmation is required before two pulses. No direct monitoring or speaker routing for the return. The shared vocal capture worklet reads the selected input. Two normalized correlations must agree within 1 ms and fit the 250 ms range. Changing the selected input resets Rec shift. The menu distinguishes on, off and unknown for each browser speech filter. At grid zero the clip now skips the compensated samples while retaining the complete original recording.

Unit fixtures at 44100 and 48000 Hz rejected silence, excess delay and inconsistent returns. At a 390 px viewport in Chromium the cancel path opened no stream. A synthetic 37 ms delay at 48000 Hz was measured as 37 ms. The raw stored impulse with its new clip offset was within 1 ms of 100 ms. This checks alignment in project data. Physical iPhone input, cable delay, hardware changes and audible timing still need independent measurement.

## TRACK 01 · Music folder

A Production Channel Rack with folder stacks offers each member insert as an explicit destination. The selector names the insert, warns that processing and sends are shared and defaults to automatic assignment. No extra mixer channel is created. Chromium selected the Music folder at an existing compressed insert, checked the selector at 320, 390, 768 and 1250 px, added a ChiptuneSynth, replaced it with Electrik Keys, deleted the track and restored all three snapshots by undo. The separate two clip test retains the original note and mix settings. Cross studio persistence is a separate LINK check.

## Tune X · immediate Escape

The local 39 test run exposed an intermittent Escape failure. The browser could see the preset before the native dialog acquired focus. Open the dialog in a layout effect, and explicitly assert native open state and keyboard focus after reopening. The focused test passed three consecutive runs covering desktop, 320 px portrait and 667 px landscape, including the expanded editor.

## LINK 01 · MIDI and Production integration

The Vocal MIDI path previously bypassed all stack gains. Preserve the source key for a grouped Production insert and route the aligned output through the existing StackRouter. Folding also hides the linked MIDI row. Group metadata alone must not trigger MIDI reconstruction. A Chromium fixture opened a linked session, added pitch 67 to pitch 60 through the Piano Roll store, saved and read it from IndexedDB and rendered it in Vocal Studio. The active signal peaked above 0.001 and the muted Drums group below 0.000001. The saved Production group remained unmuted and both notes and the clip id survived reopening the linked project. Multiple audio tracks sharing a detector remain a separate case.

Run 50706825588 isolated a remaining Production toolbar assertion waiting for the old Dutch account label. Updated that exact selector and verified desktop and mobile locally. The previous missing key and scope failures did not recur on that run. Recheck all GitHub jobs for the current PR head before release.

## LINK 01 and ROUTE 02 · shared detector sources

On the merged PR 42 baseline, two audio rows feeding the same native Production insert lost their compressor key in Vocal. The dry and keyed 48 kHz renders both had a sum of squares of 1.2000 over 12,000 samples. The same fault survived switching back. Shared tracks now retain their common mixer address while keeping distinct clip and track IDs. The existing pre-insert tap sums audio and MIDI inputs, gates muted inputs independently and stays separate from the audible path. The source selector, stack membership, folding and indirect cycle checks use that same address. A frozen copy has its own identity.

The shared detector Chromium test saved to IndexedDB and reopened the session. Either full input, two half inputs, a MIDI tap and the returned Production route each measured 0.006986. Opposite inputs and a muted source each gave 1.2000. With no music the output was exactly zero. TypeScript and 11 targeted checks passed including linked MIDI, WAV exports and separating the rows again. This verifies shared detector inputs. A nonlinear rack applied independently on two Vocal tracks can still differ from the same rack on one summed Production bus.

## REC 01 · cancelling a delayed microphone request and recovering a partial take

Stop and Escape now cancel microphone startup, including Mic check. A stream granted after cancellation is released immediately. Mic check distinguishes an interrupted or disconnected input. A stalled recording processor used to leave Stop waiting indefinitely. The engine requests the final flush first. If it receives no acknowledgement within two seconds, it keeps only the complete audio blocks received before Stop. It marks the result as partial and never adds the waiting interval as silence. The unacknowledged final buffer can be missing.

A 390 by 844 Chromium test held the permission response until after cancellation and dropped the next recording processor's stop request. It read back 49,152 frames with a nonzero peak at 48 kHz from the stored take after reload and recorded a subsequent normal take. The previous trial exposed two extra seconds of silence. The corrected test limits the recorded duration relative to the stop position. The microphone and interruption are simulated. No physical iPhone result is claimed.
