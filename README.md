# JD Studio 285

[Bekijk de lokale preview, testprojecten, meetresultaten en herstelstappen voor JD Suite en Vocal Tools](STUDIO-SUITE.md).

[Open de studio](https://studio.jamaldrenthe.com/) · [Alternatief studioadres](https://285.jamaldrenthe.com/) · [Productsite](https://studio285.jamaldrenthe.com/)

JD Studio 285 is een browserstudio met Production en Vocal Studio. Arrangeer audio en MIDI, beheer tempo en automatisering en werk met Playlist, Channel Rack en Piano Roll. Vocal Studio biedt opname, monitoring, spoorbediening en ingebouwde effecten. De-esser, Glue & Limiter en Room & Delay zijn tegelijk per spoor bruikbaar. De master heeft eigen instellingen en stereometing. Projecten kunnen worden opgeslagen, opnieuw geopend en geëxporteerd naar WAV.

De ingebouwde effecten zijn geen VST bestanden. De productsite met prijzen en aanmelding staat in [JD-Studio-285](https://github.com/JamalDrenthe/JD-Studio-285). Een vermelding op de prijspagina betekent niet automatisch dat een pakketfunctie al operationeel is.

## JD Tune X (Live, Auto, Graph & Harmony)

Open **JD Tune X** vanuit *Plug-ins* (spoorinserts, ook op een leeg spoor), via het spoorrack (*Auto / Graph / Harmony*) of via clipeffecten. Zet **Monitor** aan met een hoofdtelefoon om live met lage vertraging in te zingen; de microfoonopname blijft droog (`public/worklets/jd-tune-live.js` verzorgt YIN-detectie, pitch-shifting en live 4-stemmige harmonieën in de monitorroute). Voor playback, Graph-bewerking en WAV-export gebruikt de Studio-route `src/vocal/pitch/process.ts` en `src/vocal/pitch/tuneX.ts` met één gecombineerde correctiepas per passage. De UI-modules staan in `src/vocal/pitch/tunex/` (`TuneXWindow.tsx`, `PitchMeter.tsx`, `TuneKeyboard.tsx`, `HarmonyView.tsx`, `Knob.tsx`).

