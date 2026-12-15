# Studio 285 keyboard workflow

## General
Ctrl+Z undoes; Ctrl+Y redoes. Cmd+Z, Cmd+Y and Cmd+Shift+Z work on macOS and Ctrl+Alt+Z also undoes one step. Production shares edit history across Playlist, Rack, Piano Roll, Mixer and tempo edits. A Stretch drag uses one entry. New/opened arrangements get their own clean history; the browser's normal text undo applies inside text fields.

Ctrl+O opens the project/session manager (saved arrangements or ZIP in Production, Studio sessions in Vocal Studio). Ctrl+S saves. Ctrl+N saves a new version, not a blank project. Ctrl+Shift+S brings up save options and the arrangement name. Ctrl+R exports WAV, Ctrl+Shift+R MP3, Ctrl+Shift+M MIDI in Production. The MIDI contains supported notes and patterns, tempo and meter, not waveform audio. The MP3 is encoded locally.

## Production windows and transport
F5 Playlist, F6 Rack, F7 Piano Roll, F8 Panel Picker, F9 Mixer, F10 MIDI input settings, F11 project information, F12 closes overlays and returns to a clean Playlist. Enter toggles the focused Playlist layout; Ctrl+Shift+H restores the default layout. Studio has one active pane, not floating FL Studio windows. Some operating systems and browsers reserve combinations such as Ctrl+L, Ctrl+number and function keys; shortcuts only work when the app receives those events.

Space starts/stops, Ctrl+Space starts/pauses, R opens the recorder or toggles an active Vocal recording, L switches Pattern/Song. Ctrl+M toggles the metronome, Ctrl+P toggles recording count-in, Ctrl+I arms recording until sound reaches the microphone and Ctrl+H stops audio immediately. Sound-triggered recording requires mic permission; use manual record and count-in for takes where the very first transient is critical. R or Escape cancels the 20-second wait. The MIDI settings can connect a supported Web MIDI input for live note preview; it does not record MIDI automatically.

## Playlist
Click the Playlist to give it keyboard focus. Ctrl+A/D selects/deselects; Ctrl+C/X/V copy/cut/paste to the playhead; Ctrl+B duplicates to the right; Shift+Up/Down moves the selection by one track; Ctrl+Shift+C clones linked patterns; Ctrl+Alt+R refreshes stretch playback. Ctrl+Alt+C combines unmuted audio clips on one track, before its mixer insert, and replaces the selection only after rendering and local storage succeed. It does not bounce patterns or select across multiple tracks. Ctrl+Z restores the source clips.

Stretch is in the Playlist toolbar, with Shift+M as the alternate. Drag the right edge; Alt+right click resets. Shift+S is separate and slides the contents of a trimmed audio clip with a known source window. Fit to tempo is in the audio clip menu/golfvorm button.

## Piano Roll, Rack and Mixer
Click or focus the pane first. In the Piano Roll: Shift+Q quantizes note starts, Ctrl+L applies legato, Ctrl+U chops, Alt+M mutes and Alt+Shift+M unmutes. Shift+Up/Down moves by semitone, Ctrl+Up/Down by octave and Shift+Left/Right by grid step. In Rack and Mixer, 1–0 mutes and Ctrl+1–0 solos, arrows navigate. Rack only: Alt+C clones, Alt+Delete removes, Ctrl+L routes to an unused insert. Mixer insert cloning/deletion isn't simulated.

## Test
Use a synthetic project; edit a note and a tempo, switch panes and undo twice, then redo twice. Drag an audio clip's right edge in Stretch and verify one undo. Test Ctrl+Alt+C on two WAVs on one track, then undo. Open a text field and verify key routing does not modify the project. Test WAV/MP3/MIDI independently and MIDI preview only on browsers that provide Web MIDI. Do not assume a browser-reserved key has reached the app.
