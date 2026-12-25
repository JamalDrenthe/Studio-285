# Shared Production / Vocal Studio mixer

The mixer in both workspace modes now uses the same `MixerView`, inspector, JD rack and bus routing implementation. The Master strip and all 20 numbered inserts persist as one mixer configuration when the arrangement is transferred between workspace modes. Vocal Studio keeps its own recording, take, clip and source-processing workflow; it does not run a duplicate JD insert rack per audio track.

- `Session.sharedMixer` holds the same mixer channel records and Master controls as the Production project snapshot. Vocal tracks and MIDI overlays have explicit mixer insert addresses. Two or more tracks may use the same insert; one rack processes the summed input. Rack order, UID, bypass, parameters, automation, sends and Master settings survive a round trip.
- The Production DSP graph is mounted by the Vocal recording/transport scheduler as well; levels, solo/mute, built-in effects, JD inserts, returns and Master use the same implementation for monitoring, playback and rendering. Vocal-specific take preparation, source trim/pan, classic source FX and input monitoring remain upstream. The classic source processing path is not a second shared mixer.
- The initial shared mixer migration keeps previous track rack settings and uses the existing linked Production snapshot when available. Legacy sessions are not rewritten until the shared mixer is opened or a linked Production project is transferred in. Invalid/duplicate rack settings fail rather than being silently dropped.
- The scoped Vocal mixer store only writes the current Vocal session. It does not edit an unrelated Production project while the mixer is open. The Production <-> Vocal transfer persists the appropriate current project.
- Studio Booth selected insert routing is canonical in shared mode. The former Vocal per-track JD controls project that insert into the track FX editor; its changes update the underlying shared rack. Classic Vocal-only source FX remain separately accessible.
- The shared console exposes source assignments. MIDI routing-only edits retain existing MIDI clip IDs and note data; if a previously shared playlist lane needs distinct destinations, it is split without recreating the clips. Production-native sequencer material is retained in the Production arrangement.
- Supported parameter changes are applied to the live mounted graph. Topology changes require transport stopped. Master Solo auditions the full otherwise-unmuted mix, overriding individual insert solos. Turning off the selected insert's Master route disconnects the dry path; configured returns remain independent.

## Verification

- Focused shared-arrangement, Vocal take and pitch tests cover canonical state and clip timing; shared nonlinear insert conversion now succeeds without duplicating DSP instances, instead of refusing the link.
- Actual Chromium numerical fixtures (not music or customer media) measured the source A insert attenuated by approximately **27.6 dB in Vocal and 27.5 dB in Production**, with the independent source B unchanged. Bypass restored dry output; shared insert/Master processed both signals. Mute, solo and dry routing gates were audibly effective in both actual WAV paths.
- Real Vocal realtime graph: target parameter change attenuated 3 kHz from -44.825 to -72.167 dBFS (27.34 dB), independent 1 kHz post-fader insert stayed -41.243 dBFS.
- Browser console and mode transfer: same 20 strip controls, route adjustment, Master JD Filter via Studio Booth, save/restore, direct Vocal -> Production -> Vocal switch, level edit in each mode, 320/390/768/1440 viewport boundaries.

## Boundaries

Source-specific legacy Vocal-only processing and the recorded takes remain part of the Vocal session rather than being reimplemented as additional shared insert effects; Production-native sequencer arrangement content is retained but its legacy patterns are not newly implemented in Vocal. Different render sample rates remain as before (Vocal 48 kHz, Production 44.1 kHz). Shared settings synchronize on switching studio modes, not collaborative simultaneous tabs/devices. Production-specific AI Mix and the separate 3D Wave popup remain unavailable from the scoped Vocal console until those host integrations are adapted; they are visibly disabled, not connected to an unrelated project. The shared Studio Booth, insert effects and actual audio processing work in both modes. Very large portable/cloud metadata continues to use the existing explicit manifest limits.

No Firebase rules, hosting, Hub pin, storage limits or user project files were changed by this patch.
