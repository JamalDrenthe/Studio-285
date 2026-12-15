# Importing a multitrack ZIP in Studio 285

Open a ZIP from Vocal Studio’s session menu or Production’s Project Manager. A ZIP can use stored or deflate compression. WAV stems are decoded to independent tracks at time zero. Recognizable file names sort by instrument family (vocals, drums, bass, keys and so on). The audio sources are not published or flattened.

Standard MIDI tracks use their source tempo map to preserve the timing in seconds, including tempo changes. They appear as editable patterns in Production’s Playlist and have their own channels in Channel Rack with a dedicated Piano Roll. Studio matches names and percussion pitches to private Spliced one shots when the signed-in owner’s catalog is available. You can replace an assignment or set its root note from Piano Roll. Unmatched notes stay editable; they do not silently substitute an unrelated sound.

Vocal Studio shows and plays the same MIDI layers. Click a pattern to edit it in Production. MIDI initially stays muted so it does not double the original WAVs; the WAV and MIDI layers can be muted or played independently. Switching workspaces carries the MIDI and private sample references with the linked project. Private backups preserve the MIDI; when the current WAVs already have a matching cloud backup, Back up MIDI only reuses those private WAV objects rather than uploading them again.

Current limits include 18 WAV tracks, 8,000 MIDI notes total, and the 90-bar Production timeline. Cloud samples require the owner’s signed-in account; the audio is not bundled into the site or exposed to guests.
