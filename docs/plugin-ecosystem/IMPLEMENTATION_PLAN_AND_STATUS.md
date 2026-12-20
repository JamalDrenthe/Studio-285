# JD Studio 285 implementation plan and work log

Updated 20 December 2026 on feature/jd-plugin-ecosystem. ChatGPT owns implementation, verification, Git updates and follow up on failed checks. See [JDot scope](JDOT_HANDOVER.md) for conditional physical device checks only.

## Actuele stand

Het register beschrijft alle 62 planregels. Er zijn 51 extra invoegbare effecten, tien analysefuncties en één bestaande lokale mixfunctie met bediening in beide studios. Deze aantallen beschrijven bereik. Er zijn geen 62 onafhankelijk gevalideerde producten. De 35 nieuwe effecten na ef997c8 gebruiken dezelfde jd-suite-v1 processor. De zes oorspronkelijke apparaten blijven beschikbaar. De racklimiet blijft 16 inclusief klassieke zangslots. Er zijn maximaal twee gedeelde returns.

| Onderdeel | Aangetoond | Nog te toetsen of ontwikkelen |
| --- | --- | --- |
| Mixing, zang en creatief | Presets, twee kanalen, automatisering en gecompenseerde droge paden in gescheiden testgroepen. Vocal Align meet één verschuiving. | Luisterkwaliteit op echte zang, foutdetectie bij adem en plofklanken, uitlijning bij tempoverschil. |
| Mastering | Zeven bewerkingen en een lokale RMS regelaar. Symmetrische FIR impuls en sampleplafond getest. | Master AI is een lokale regelaar. Geen getraind masteringmodel. Gebruik PeakGuard voor de bestaande true peak route. |
| Analyse | Tien weergaven inclusief Sample Match en Mix Assistant. LUFS meet maximaal acht seconden. | Geen volledige programmameting of gecertificeerde meter. Reference vergelijkt spectra. |
| AI en herstel | Lokale faderreview, RNNoise voor spraak, harmonische en percussieve bestanden, lokale regelaars en benaderingen. | Geen bewezen afzonderlijke zang, bas en drums uit muziek. Geen gevalideerd model voor DeReverb, DeClip of AI EQ. |
| Legacy | Vier expliciet benaderde instellingen in één slot. | Numeriek vergeleken met de vier JD offline instellingen. Luistertest op echte opnames staat open. |
| Integratie | Toetsenbord, gesimuleerde MIDI CC, een actieve AudioContext, sidechain, opslag en WAV uitvoer getest. | MIDI koppelingen gelden tijdens de geopende bediening. Wijzigingen in routing en vertraging vereisen herstart van het afspelen. |

## Gebruik en hervatplek

Open in Vocal Studio een JD effect. Kies in Production de mixer, een insert en de Inspector, daarna JD Suite. Kies Insert of Master. Gebruik Analysis voor een bron of mixfragment en Offline repair & stems voor lokale bestanden. De worker schrijft twee WAV bestanden en verandert de oorspronkelijke opname niet.

1. Breid de eerste Whiptails meting in scripts/measure-stems.mjs en src/suite/repairKernels.ts uit met een onafhankelijke evaluatieset van zang, instrumenten en droge en ruimtelijke opnames. Automatische instrumentscheiding wacht op Suno. De huidige scheiding gebruikt mediaanfilters. RNNoise is gericht op spraak.
2. Herhaal scripts/legacy-parity.test.ts bij wijzigingen in src/suite/legacyInsert.ts. Controleer echte zang op foutpositieven en artefacten. Leg per effect criteria en luisterresultaten vast in dsp-registry.json.
3. Herhaal de volledige CI en profielmetingen bij iedere processorwijziging. Test de uitgebreide exportfixture ook op andere browsers. Alleen fysieke metingen staan in JDOT_HANDOVER.md. Geen productiepublicatie of wijziging van Firebase.

## Commitoverzicht vanaf ef997c8

| Commit | Wijziging |
| --- | --- |
| a9fbd89 | Zangherstel en vocoder |
| ca24de7 | Dertien creatieve effecten |
| 6a138b4 | Mastering en oplossing voor de typefout in run 215 |
| 3cf5455 | Production rack, MIDI en sidechain |
| 24378ff | Analyseworker en visuele weergaven |
| 367d970 | Lokale herstelprocessors en Legacy |
| 38d828b | Browserexport en vergelijking van beide routes |
| ad1c7e3 | LUFS met dubbele drempel |
| 626d961 | Referentiegestuurde uitlijning |
| 6d453c8 | Klassieke slots en vloeiende parameterwijzigingen |
| f02153c | Herstel van run 223 en live synchronisatie |
| 1fa10f9 | RNNoise en harmonische scheiding |
| 4f49941 | Lokale mixreview en rangschikking van samples |
| f5478bc | Automatisering, realtimecontrole en MIDI test |
| 8e25982 | Profielmetingen, grenzen en actualisering van het plan |
| 9c3205e | Gecompenseerde Legacy verwerking en vergelijking met de offline bron |
| d59ef54 | Instelbare RNNoise sterkte en synthetische spraakmeting |

## Work log

Na c7e4640. Chromium controleerde de werkelijke AudioWorklet tegen de directe processor bij vier samplefrequenties. Meetcode opgenomen in de browsertest. Kunstmatige reflecties op zang en synth toegevoegd aan measure-adaptive.mjs. De gitgeschiedenis bevat de broncode, geen opnames. Alleen fysieke metingen blijven bij JDot.

Na a4899b6. In beide editors tonen de 51 nieuwe inserts het effect op een vaste proef via dezelfde Processor. Envelope, Spectrum en Stereo met piekwaarschuwing en compensatie. De oorspronkelijke gespecialiseerde Vocal weergaven blijven behouden. 30 lokale tests geslaagd, inclusief vier groepen van maximaal 16. Los paneel in Chromium op 16 breedtes van 230 tot 3840 px bij 100 en 200 procent tekstgrootte zonder horizontale overloop. AudioContext actief op 44100 Hz met gerapporteerde basisvertraging 10 ms. Geen fysieke apparaten zichtbaar. Geen gemeten hardwarevertraging.

Na f6a8537. Automatische instrumentscheiding geparkeerd voor Suno op verzoek van Jamal. Geen API gekoppeld. DeClip herstelt korte vlakke pieken met beide flanken en 64 samples compensatie. Gescheiden galmdetectie voor laag en hoog, adaptieve EQ met twee banden en gekoppeld herstel na masteringpieken. Lokale DSP, geen getrainde modellen. 26 lokale tests geslaagd. Zie AUDIO_ENGINE_AUDIT.md voor zes metingen.

Na 00a70c4. Automatische correctie van een kleine vaste verschuiving in Subtract instrumental. Vijf lokale tests geslaagd, inclusief beide grenzen van 10 ms. Controle op vier mixen met vijf verschuivingen per mix. Zie AUDIO_ENGINE_AUDIT.md.

Na 0397aef. Offline repair & stems heeft in beide studios Stereo center en Subtract instrumental. Kies bij de tweede optie eerst de exact gelijklopende instrumentale versie en daarna de volledige mix. Vier lokale tests geslaagd. Zie AUDIO_ENGINE_AUDIT.md voor de vier gecontroleerde metingen op Whiptails. Geen modelherkenning. Dezelfde gedeelde audioketen en racklimiet blijven gelden.

Stemmeter en analyse. Bij 880 Hz gaf de oude meting 872,7 Hz aan. Na verwijdering van de gemiddelde waarde en interpolatie van de correlatiepiek tonen beide studios 880,0 Hz. Voor zes zuivere tonen van 55 tot 1500 Hz op 44,1, 48 en 96 kHz bleef de afwijking onder één cent. Beide editors tekenden alle tien analyseweergaven op een synthetisch signaal. De browser controleerde ook het referentiebestand en de vensterbreedte op 320 pixels bij 200 procent tekstgrootte. Lokaal 63 tests geslaagd. Runs 227 en 228 geslaagd.


Spraakherstel. Een reproduceerbare test op 6,6 seconden synthetische spraak toonde schade bij volledige onderdrukking op relatief schoon geluid. De nieuwe regelaar start op 25 procent. Zie AUDIO_ENGINE_AUDIT.md voor de vier ruisniveaus en alle meetwaarden. Chromium controleerde de regelaar en WAV export. Alle 62 gerichte tests geslaagd. Runs 225 en 226 geslaagd.


Legacy vervolg na 8e25982. Heavy & Wide corrigeert nu de frequentierespons. Alle vier gelabelde benaderingen bij volledige sterkte vergeleken met de bestaande JD offline keten op 44,1 en 48 kHz. De maximale absolute afwijking bleef onder 0,00001 op de stereotest. Lokaal 62 tests geslaagd. De vorige versies 6d453c8 en ca24de7 hadden typefouten die in f02153c en 6a138b4 zijn opgelost. Beide herstelruns zijn geslaagd.


QA op f5478bc. Alle 61 lokale tests geslaagd met Node 24, waaronder beide Chromium tests. Controle op parametergrenzen bij 24, 44,1, 48 en 96 kHz toegevoegd. De vier groepen bleven binnen de limiet. De profielmetingen en het ontdubbelde register staan in AUDIO_ENGINE_AUDIT.md. Run 224 is geslaagd na herstel van 223. Laatste CI resultaten zijn zichtbaar bij de branch op GitHub.


Production now reuses the automation curve editor. Added keyboard point creation and value changes for both editors. Chromium confirmed MIDI CC mapping with synthetic events, ignored a different CC, edited a lane by keyboard, and measured the output of a running AudioContext before and after a wet control update. Local 60 tests passed. No physical MIDI device involved.

Both studios now offer the local mix planner. Vocal fader review does not modify the project until applied. Sample Match supports ranked multi-file retrieval. Chromium checked a known sample against itself and displayed the Vocal mix proposal. Local 60 tests passed. Actions 221 and 222 succeeded.

Offline repair and stems. Added cancellable local RNNoise file processing and harmonic versus percussive separation in both studios. Model binary matched upstream package and includes the binary notice. Browser test verified speech WAV length and harmonic export availability. Node tests checked reset, length, noise reduction and sinusoid versus impulse separation. Local 60 tests passed, including Chromium. Actions 220 passed.

Fixed Actions 223 diagnostics for the control parameter binding and optional linked track. The Vocal graph now synchronizes changed eligible parameters when updating an existing session. Added processed mix capture in Vocal and a Chromium test feeding the compressor key from a different track and changing the wet level during suspended rendering. Local 58 tests passed. Focused TypeScript checks with strict null checks passed after the corrections.

Linked rack safety. Classic vocal processors retain their original positions and reserve slots within the Production cap. Saved projects validate the reservation. Additional automatable controls receive smoothed updates. Added browser route switching and regression coverage for mixed classic and suite slots. Local 58 tests passed. Actions 219 passed.

Vocal Align. Added a cancellable reference comparison in both studios with explicit application of the suggested offset. Negative shifts use delayed dry compensation. Test includes offsets in both directions, silence rejection and advance impulse placement. Local 57 checks passed including both Chromium export fixtures. Actions 217 and 218 succeeded.

Loudness follow up. Added gated stereo LUFS for the captured interval and calibration checks at 44.1, 48 and 96 kHz. Both analysis tests passed locally. Reviewed ITU, EBU, RBJ and DSP reference material and recorded links. Eight second capture is not full programme measurement.

Chromium verification on 367d970. All 35 additional inserts in four fixtures retained their rack data and produced identical 48 kHz WAV bytes across routing adapters. Separate application tests rendered the same half second synthetic clip through VocalAudio.renderMix and DawAudioEngine.exportArrangementWav. Both 48 kHz Vocal and 44.1 kHz Production stereo files showed the expected power reduction with Filter and Linear Phase EQ enabled. Verified adding and bypassing Chorus in Production, switching to DeClick via keyboard in Vocal and running the analysis worker. Dialog width checked at 320, 768 and 1440. This does not establish parity of the two full mixers. Actions 214 and 216 passed.

Added nine local signal processors including an approximate legacy selector. Added local AI Mix review entry in Production. Local 20 tests passed, including exact center plus sides reconstruction. Center extraction cannot distinguish a singer from other centered instruments. Learned separation, restoration and master model evaluation remain open.

Inspection. Eight analysis views plus pairwise Sample Match and rule based Mix Assistant share a cancellable FFT worker. Vocal reads the source or a mix, Production renders a mix excerpt. Captures limited to eight seconds. Loudness reports RMS only. References are measured overlays. No model or cloud service. Local 18 tests passed. Actions 217 passed typecheck and build.

Production mixer inspector now edits shared inserts and master with the 16 slot guard. Indexed signal taps use linked track IDs and feed compressor input 2. Bounded messages update automatable Production parameters; routing and presets apply at playback restart. MIDI learn lasts while its control is mounted. Local tests passed 17 including keyed compression. Actions 216 passed typecheck and build. Browser and physical controls pending.

Actions 215 reported TS2367 in the creative fixture. Removed the unreachable breath stimulus from nonvocal fixtures. Added seven mastering processors including reuse of mixingDSP for EQ and compression. Local 16 tests passed including linear phase symmetry, ceiling and dither checks. Master AI requires separate evaluation.

Creative group. Added 13 explicit processors and a separate rack fixture covering two presets per device, compensated dry timing, stereo response and bypass at three sample rates. Local run passed 14 tests and the DSP typecheck. Worklet, performance, musical quality and full export still require validation. Vocal commit a9fbd89 verified on GitHub, Actions 214 started.

Local verification with Node 24 and tsx passed 13 tests including the existing vocal suite. Standalone TypeScript check of dsp.ts passed.

Vocal repair fixture. Breath Control, DeClick, DePlosive, Vocoder, manual Vocal Align and Vocal Exciter now use the shared Processor. Added isolated spike, step, preset, bypass, compensated dry and stereo response tests. Automatic alignment and real voice acceptance remain open.

* 20 December 2026. Added JD Formant and JD Vocal Transformer with six presets and sample rate aware delay and tail compensation. Local Node 24 passed 44 of 44 tests in scripts/basic-dsp.test.ts, scripts/mixing-dsp.test.ts, scripts/vocal-dsp.test.ts and src/utils/sharedArrangement.test.ts with explicit local import extensions. Includes synthetic vowels, octave shifts, neutral reconstruction, tail bounds and sixteen insert linked WAV comparison. The rack test reaches the existing 16 slot cap. Split future test chains across tracks or fixtures. Chromium worklet test now covers sixteen devices. [Branch runs](https://github.com/JamalDrenthe/Studio-285/actions/workflows/studio.yml?query=branch%3Afeature%2Fjd-plugin-ecosystem) track this change. Direct Production editing, browser mixer export parity, real vocal evaluation and hardware listening remain open.
* a7dce87. [Previous run](https://github.com/JamalDrenthe/Studio-285/actions/runs/50564887076) passed 262 tests. Added JD Vocal Rider and JD Doubler, six presets, five millisecond selection fades, automation and tail accounting. Local Node 24 passed 39 of 39 tests in scripts/basic-dsp.test.ts, scripts/mixing-dsp.test.ts, scripts/vocal-dsp.test.ts and src/utils/sharedArrangement.test.ts with explicit local import extensions. Includes stereo level steps, delay impulses, decorrelation and fourteen insert linked WAV comparison. Chromium worklet test now covers fourteen devices. [Branch runs](https://github.com/JamalDrenthe/Studio-285/actions/workflows/studio.yml?query=branch%3Afeature%2Fjd-plugin-ecosystem) track this change. Direct Production editing, browser mixer export parity and listening on physical equipment remain open.
* 2ee0968. [Previous run](https://github.com/JamalDrenthe/Studio-285/actions/runs/50556432263) passed 256 tests. All ten proposed Mixing and Dynamics devices are now integrated on the feature branch. JD Multiband and JD Channel Strip add six presets. Local Node 24 passed 33 of 33 tests across scripts/basic-dsp.test.ts, scripts/mixing-dsp.test.ts and src/utils/sharedArrangement.test.ts with local import extensions. Verified neutral recombination, per band response, timing, filter tail, strip equivalence and twelve insert linked WAV output. Chromium regression now checks twelve devices. [Branch runs](https://github.com/JamalDrenthe/Studio-285/actions/workflows/studio.yml?query=branch%3Afeature%2Fjd-plugin-ecosystem) track this change. Direct Production editing, full browser mixer export parity and hardware listening remain open.
* b19edef. [Run 210](https://github.com/JamalDrenthe/Studio-285/actions/runs/50553163247) passed 251 tests. Added JD Transient and single band JD Dynamic EQ with six presets, linked stereo processing and automation. Local Node 24 passed 28 of 28 tests in scripts/basic-dsp.test.ts, scripts/mixing-dsp.test.ts and src/utils/sharedArrangement.test.ts with local import extensions. Includes stereo onset, sustained gain, out of band rejection, low sample rate stability and ten insert linked WAV comparison. Chromium regression now checks ten devices. See [branch runs](https://github.com/JamalDrenthe/Studio-285/actions/workflows/studio.yml?query=branch%3Afeature%2Fjd-plugin-ecosystem) for the corresponding checks. Full mixer export parity, direct Production editing and hardware listening remain open.
* cdfb6ae. [Run 209](https://github.com/JamalDrenthe/Studio-285/actions/runs/50550066238) passed 247 tests. Added JD Gate and JD Saturator with six presets and selected automation controls. Reused the Denoise gate detector and added oversampling to Saturator. Local Node 24 verification passed 24 of 24 tests across scripts/basic-dsp.test.ts, scripts/mixing-dsp.test.ts and src/utils/sharedArrangement.test.ts. Includes legacy detector comparison, alias measurement, 15 sample alignment and linked PCM comparison with eight inserts. Chromium render coverage now includes both devices. See [branch runs](https://github.com/JamalDrenthe/Studio-285/actions/workflows/studio.yml?query=branch%3Afeature%2Fjd-plugin-ecosystem) for the corresponding build and browser results. Full mixer export parity, hardware listening and direct Production editing remain open.

* a1f9c3c. [Run 208](https://github.com/JamalDrenthe/Studio-285/actions/runs/50548934431) passed 241 tests. Added JD Parametric EQ and JD Compressor to the shared processor and catalog. Three independent peaking bands, a linked peak detector, variable knee, six presets, range selection, wet mix and selected automation controls. Existing vocal and mixer processing stays unchanged. Source notes and registry updated. Local Node 24 tests passed 18 of 18, including six insert PCM comparison at three rates. Chromium regression now checks six inserts. Verify this revision in [Actions](https://github.com/JamalDrenthe/Studio-285/actions/workflows/studio.yml?query=branch%3Afeature%2Fjd-plugin-ecosystem). No separate Production editor, listening acceptance or release in this change.

* 1422711. [Run 207](https://github.com/JamalDrenthe/Studio-285/actions/runs/50547447603) passed 236 tests. Corrected ownership in four documents. Added a linked insert WAV regression to src/utils/sharedArrangement.test.ts. Node 24 with local TypeScript transformation and explicit import extensions passed 13 of 13 tests across scripts/basic-dsp.test.ts and src/utils/sharedArrangement.test.ts. At 44100, 48000 and 96000 Hz, the four inserts produced identical WAV bytes before and after serializing the Production snapshot. Each render differed from bypass. [Branch checks](https://github.com/JamalDrenthe/Studio-285/actions/workflows/studio.yml?query=branch%3Afeature%2Fjd-plugin-ecosystem) track the pushed revision.
* a1cc701 added source references and linked project restoration. [Run 206](https://github.com/JamalDrenthe/Studio-285/actions/runs/50545986609) passed 235 tests across six groups, including the built Chromium worklet render and linked rack restoration.
* 97dfd50 integrated the four processors, catalog entries, presets and browser rendering test. [Run 205](https://github.com/JamalDrenthe/Studio-285/actions/runs/50545710963) passed.
* 7de8464 fixed Tune X Escape handling. [Run 204](https://github.com/JamalDrenthe/Studio-285/actions/runs/50544929879) passed, including close, preset retention and Escape.
* 837af4c recorded 62 candidates. 809cf8f and a934b1d added the adapter and bypass tests.

## Proposed packages (62 additions)
A Mixing & Dynamics (10): Parametric EQ, Dynamic EQ, Compressor, Multiband, Gate, Transient, Saturator, Clipper, Stereo, Channel Strip.
B Vocal (10): Vocal Rider, Doubler, Formant, Vocal Transformer, Breath Control, DeClick, DePlosive, Vocoder, Vocal Align, Vocal Exciter.
C Creative (15): Chorus, Flanger, Phaser, Tremolo, Vibrato, Distortion, Bitcrusher, Filter, Ring Mod, Frequency Shifter, Granular, Shimmer, Resonator, LoFi, AutoPan.
D Mastering (8): Master EQ, Linear Phase EQ, Master Compressor, Maximizer, Multiband Stereo, Harmonic Exciter, Dither, Master AI.
E Analysis (8): Spectrum, Loudness, Oscilloscope, Vectorscope, Phase Meter, Reference, Tuner, Spectrogram.
F AI (10): AI Mix, Stem Separator, Audio Restore, DeReverb, DeClip, AI EQ, Voice Isolate, Smart Dynamics, Mix Assistant, Sample Match.
G Legacy Vocal Rack (1): SpitClear, Mackie High, Heavy & Wide, Kill the Mic Rumble; retain approximation labeling.

## Initial commits
- 8689ff4: docs/plugin-ecosystem/AUDIO_ENGINE_AUDIT.md
- 3260e8a: docs/plugin-ecosystem/PLUGIN_ARCHITECTURE.md
- 19ad02a: docs/plugin-ecosystem/JDOT_HANDOVER.md (interim)
- 0678d1e: src/suite/basicDSP.ts — pure clipping, mid/side, tremolo, pan and phase kernels.
- 0531978: scripts/basic-dsp.test.ts — numerical test definitions for those kernels.
