# JD Studio 285  ·  Vocal Tools en JD Suite

Lokale preview van 16 december 2026 op de branch [jd/vocal-tools-preview](https://github.com/JamalDrenthe/Studio-285/tree/jd/vocal-tools-preview). De versie van main die bij de integratie hoorde is 4bebc06. Het Cloudflare project studio-285 verzorgt studio.jamaldrenthe.com. Deze preview gebruikt geen publicatie of wijziging in accounts, rollen, Firebase of opslagregels.

## In twee minuten

Pak het archief helemaal uit. Open Luisteren.html om direct uit dezelfde bron te vergelijken. Start met een bescheiden volume, vooral bij de masterproeven. Met Node.js 24 start de studio op Windows via Studio 285.cmd. Op andere systemen voer je `node scripts/studio-local.mjs` uit in de uitgepakte map. Open [de lokale studio](http://127.0.0.1:5285/). Voor het afspelen van de voorbeelden heeft de losse luisterpagina geen Node nodig.

1. Klik in Vocal Studio bovenaan op de projectnaam, kies **Open .s285** en open **Voorbeelden/Suite/NightWindow.s285**. Dit is een eigen synthetische sessie van acht seconden op 120 BPM in 4/4. Open **Start.s285** voor de onbewerkte versie.
2. Luister op 3,5 seconden naar de stop van Beat 1. Op 4 seconden komt de slag terug terwijl de zang doorliep. De laatste zangfrase voedt vanaf seconde 7 de pingpong echo. De galm en herhalingen klinken ook na de laatste noot uit.
3. Stop het transport en selecteer de clip. Via **JD Suite** open je een nieuw apparaat. Gebruik de bestaande instantie in het rack om een eerder effect te wijzigen. De bovenbalk toont de bestemming. **A · Original** speelt de huidige sessie, **B · Preview** het voorstel. **Apply** maakt er een bewerking van die met één undo terug kan. Sluiten zonder toepassen laat de vorige mix staan.
4. Met **Mix WAV** of **Selection WAV** in de editor exporteer je de huidige versie B. **Include tail** voegt uitklank toe. Via het gewone menu exporteer je de toegepaste sessie. Ga naar **Production** en terug via **Vocal Studio**. Gekoppelde audioclips in de Playlist bieden ook Edit Pitch, Key & BPM, Echo Throw en Stop Before Drop via het contextmenu. De uitgebreide bewerking gebruikt het gekoppelde Vocal scherm.
5. Voor een eigen versie kies je de projectnaam en **Download session**. Open het opgeslagen bestand opnieuw. Gebruik een aparte naam om een eerdere versie te bewaren.

## Zang en MIDI

Open Voorbeelden/DrieNoten.s285 en selecteer Stem.wav. **Tune to Beat** opent de correctie. Probeer Natural Lead, vergelijk het origineel met de correctie en kies Apply to clip. **Edit Pitch** geeft toegang tot de verschillende editors. **Fix a Note** werkt op de selectie. In JD Melody stuur je de zang via **Send to Piano Roll** naar Production. Bewerk alleen de middelste noot, kies **Use as Vocal Guide** en vervolgens **Follow MIDI** en **Create Harmony**. In Voorbeelden/PianoRoll staat het uitgevoerde voorbeeld. De eerste en laatste toon bleven 224,00 en 335,50 Hz. De middelste ging van 256,70 naar 293,69 Hz. Bij Hard Tune was de mediane afwijking op de stabiele tonen 1,90 cent tegenover 31,19 cent droog. Het algoritme sloeg 67 van de 400 frames over.

Open Voorbeelden/Comp.s285 voor de vier virtuele takes. Onder Session tools kies je een originele take. Selecteer een woord in de gewenste baan en klik **Comp word**. Een overgang gebruikt maximaal 4 ms van de aangrenzende take. De vier bronnen blijven terug te halen. De afzonderlijke functie in de Wave Editor behoudt exacte grenzen zonder overlap. De stem, de virtuele microfoon en de beat zijn testmateriaal. De uitvoerige beschrijving van JD Pitch, JD Melody, JD Tune X, SoundTouch, Signalsmith, Tape, CREPE en de presets staat in VocalTools.md in het pakket en in [STUDIO-PITCH.md](STUDIO-PITCH.md) op de branch.

## Zes modules

**01  JD Key & BPM**

Kies Source → Beat 1.wav → Analyze. De proef geeft C majeur en ongeveer 120 BPM. Vergelijk Half Tempo, Double Tempo, Tap en Beat + Click. Pas de eerste puls aan met First beat ms. De click en de beat krijgen beide 20 procent ruimte voor de optelling. De analyse verandert het project niet. Gebruik apart Use as Project Key, Use as Project BPM, Set Sample BPM of Fit Clip to Project. Vergrendel pas na bevestiging. Tempoautomatisering blijft leidend. Live vraagt toestemming en luistert zonder luidsprekerverbinding tot Stop. Bij percussie kan de toon ontbreken. Een alternatief of sectie is een voorstel.

**02  JD Denoise**

Open Start en kies de lead. Gebruik de eerste seconde zonder zang. Klik op Learn Noise en luister met Noise Only naar de verwijderde component. Een hoorbare zangtoon in die vergelijking is reden om Reduction te verlagen of een ander fragment te kiezen. Controleer met B en kies Apply op het spoor. Een selectie kan een apart werkgebied krijgen. Live Clean past de schatting voortdurend aan. De gate heeft eigen drempel, hysterese, attack, hold, release en vloer. De ruwe microfoonopname blijft de bron. Noise Only maakt geen deel uit van export.

**03  JD Space**

Probeer Close Vocal en R&B Plate. De eerste reflectie komt bij de plate later. Verhoog Depth om de galm tijdens de zang te onderdrukken. Kies Insert voor een eigen mix of Shared return voor een gedeelde natte uitgang. De send is per spoor. Wijzigingen aan de return gelden voor alle aangesloten sporen. Het voorbeeld gebruikt twee sends van 8 procent naar één ruimte. Stop & Clear stopt de huidige beluistering. Een geïmporteerde impulsrespons moet je apart bewaren.

**04  JD Echo**

Selecteer een woord in de Wave Editor en kies Echo Throw. Probeer Last Word en pas de ticks of feedback aan. Alleen de voeding wordt begrensd. De herhalingen lopen door. In het voorbeeld heeft Last Word bereik 13440 tot 14880 en een vloeiende feedbacklijn van 12 naar 39 procent. Old School Slap is de andere instantie. Gebruik het menu van een geschikte regelaar of de knop Automate voor de lijn. De droogsignalen van de gedeelde retouren worden niet opnieuw meegemixt.

**05  JD TimeGrid**

Kies Beat 1 en Stop Before Drop. Controleer in dit voorbeeld de ticks 6720 tot 7680. TIME is de vertraging van de leeskop, VOLUME de amplitude. Nul vertraging geeft de oorspronkelijke positie. Probeer de twaalf patronen. Gebruik Record pads, kies de wisselmomenten en druk op Keep performance en Apply. Performed.s285 bevat een proef met drie wissels. Normal herstelt de oorspronkelijke tijdlijn. Bij een nieuwe start heeft de circulaire buffer nog geen voorgeschiedenis.

**06  JD PeakGuard**

Kies Master en Clean Master. De drempel start de reductie, de ceiling bewaakt de uitgang. Er is geen automatische compensatie. Klik na B op de grootste gemeten reductie om de tijd terug te vinden. Dit vervangt de bestaande masterbegrenzing. Met bypass ontbreekt de nieuwe beveiliging. Clean Master meet samplepieken. True Peak Delivery gebruikt een extra gereconstrueerde begrenzer met 0,35 dB reservemarge. De grafiek toont samplepieken. Controleer lossy bestanden afzonderlijk.

## Ketens en lokale opdrachten

Chain presets bevat Bedroom Vocal met Live Clean voor het spoor en echo op het gemarkeerde woord, R&B Hook, Drill Drop en Clean Master. De eerste twee schakelen de oude Room & Delay voeding in het voorstel uit. De oude waarden blijven bewaard. Translate Room & Delay vervangt beide oude sends expliciet. De bestaande De-esser en oude projecten blijven ondersteund. Een keten kan na toepassen per instantie worden aangepast.

Onder Studio menu → Session tools kies je eerst Target clip. Markeer de grenzen van een woord in seconden. Probeer in Local command bijvoorbeeld “Geef het laatste woord van deze selectie een gepunte achtste pingpong echo” of “Zet een tape stop op de beat in de laatste tel vóór maat 17”. Kies Preview action en bevestig alleen als spoor en bereik kloppen. De opdrachten zijn vaste lokale herkenningsregels. Ze herkennen geen gesproken woorden of vrije spoornamen.

## Implementatie en herstel

• De applicatie behoudt de bestaande sessies, clipbronnen, JD Legacy, MIDI, mixer en projecttoegang. Vóór de uitbreiding slaagden 149 tests op de Vocal Tools branch. De eerste wijziging betrof het rack en de gedeelde projectvelden. De nieuwe velden zijn optioneel en hebben versie 1. De functie validTrackPlugins controleert maximaal 16 plaatsen, type en unieke instantie per rack. Het voorbeeld bevat zes inserts met twee onafhankelijke Echo apparaten. Analyse zit parallel en telt niet mee.

• Voor een nieuw apparaat registreer je id, groep, waarden, bereiken, presets, validatie, latency en uitklank in src/suite/spec.ts. Gebruik uid voor bewerking en automatisering. Verbind de verwerking in dsp.ts en graph.ts, de instellingen in Editor.tsx en de wijzigingen in edit.ts. Voeg bijbehorende proeven toe in scripts/suite.test.ts. Beide studio's gebruiken dezelfde verwerking via hun eigen routing. sharedArrangement.ts draagt instellingen tussen beide over.

• De keten verwerkt bronbewerkingen en cliptempo vóór het spoor. De nieuwe inserts zijn in hun eigen volgorde geschakeld. Het droge spoor en de natte returns worden opgeteld vóór de laatste masterbeveiliging. Bewuste muzikale vertraging blijft aanwezig. Technische vertraging wordt per pad berekend en bij export verwijderd. Muzikale gebieden gebruiken de TempoMap met 960 ticks per kwart. De sessie bewaart afzonderlijke ruisprofielen met 513 banden, patronen en automatisering. Offline preview en WAV gebruiken dezelfde instellingen. De uitklank heeft een bovengrens van 30 seconden.

• Analyse en profielwerk lopen lokaal in Workers. AudioWorklet verzorgt de tijdkritische verwerking. Space gebruikt ConvolverNode met lokale of reproduceerbaar gegenereerde respons. Een vaste IR wordt via IndexedDB teruggevonden. De referentie reist met de sessie, het IR bestand zelf niet. Laad de oorspronkelijke IR opnieuw op een ander apparaat. Bij een ontbrekende bron herstel je eerst het originele bestand via Relink. Verwijder geen lokale browsergegevens voordat de sessie en de IR veilig zijn opgeslagen.

• Maak via Session tools → Save version een herstelpunt. Bewaar ook een download. Open bij een probleem eerst de laatst werkende versie. Een onbekende apparaatversie kan validatie stoppen. Bewaar het oorspronkelijke archief dan intact. Bij onvoldoende opslag of ontbrekende worklets kun je de laatste droge versie openen of lokaal opnieuw starten met alle assets uit dezelfde build. Laat bij geweigerde microfoontoegang een lokaal bestand analyseren. Een terugkeer naar de eerdere build vereist geen wijziging van productiegegevens. Oudere software kan nieuwe bewerkingen niet lezen.

## Metingen

Linux op een virtuele Intel Xeon Platinum 8573C, Node 24.24.0, Playwright Core 1.66.0 met headless Chromium 158.0.8127.0. Getest met mono en stereo op 44,1 en 48 kHz, desktop en een smal scherm van 390 bij 844 pixels. Alle testbronnen zijn kunstmatig. De externe verbindingen zijn tijdens de browserproef geblokkeerd. Er was een GET verzoek voor een extern lettertype. Er ging geen audio naar een server.

| Proef | Doel | Waarneming |
| :--- | :--- | :--- |
| Clicks van 80, 100, 120 en 140 BPM | Minder dan 1 BPM verschil | Na verfijning 80,00, 100,00, 120,00 en 140,02. Tweede methode 79,86, 99,73, 120,13 en 139,78. |
| Gecontroleerde MediaStream | Stabiele schatting en stoppen | 120 BPM na opeenvolgende vensters, terecht onvoldoende harmonische informatie bij alleen puls. |
| Learn Noise zonder gate | Minstens 6 dB ruiswinst en hoogstens 1 dB stemverandering | 8,31 en 8,34 dB winst. De aangehouden toon veranderde minder dan 0,01 dB. In het meegeleverde fragment was de ruiswinst 8,56 dB. |
| Space | Natte inzet op 45 ms | 45 ms. Geen uitgang bij twee sends op nul. |
| Echo | Maximaal 1 ms verschil | 95, 250, 375 en 500 ms, triool 166,67 ms bij 120 BPM. Kwart bij 90 BPM 666,67 ms. |
| TimeGrid | Zestiende en stop bij 120 BPM | 125 en 500 ms. Normal gelijk aan de bron. Getest in 3/4, 4/4 en bij tempowissel. |
| PeakGuard | Maximaal −1 dBFS | CompleteMix.wav en Production.wav bereikten −1,00045 dBFS bij afzonderlijke decodering. |
| True Peak | Maximaal −1 dBTP | Onafhankelijke libebur128 meting op twaalf combinaties van samplefrequentie, koppeling en lookahead. Hoogste float −1,343 dBTP. Hoogste PCM −1,343 dBTP. Aparte TruePeak.wav −1,318 dBTP. |
| MP3, opnieuw gedecodeerd | Verschil t.o.v. PCM vastleggen | FFmpeg ebur128 gaf bij TruePeak.wav −1,3 en bij TruePeak.mp3 −1,1 dBTP. De samplebegrensde CompleteMix.wav gaf −0,2 en de MP3 −0,6 dBTP. |
| Preview, export, herstel | Hoogstens één stap in 16 bits | De zes afzonderlijke vergelijkingen van B met WAV gaven nul verschil. De volledige mix voor en na heropenen had 562.244 stereoframes. In 183 van 1.124.488 kanaalwaarden was het verschil één stap. |
| Opdracht met geselecteerd woord | 0,5 s | 24.000 stereoframes op 48 kHz, zonder uitklank. |
| Productie en opslag | Geen verwisseling | Na Vocal Studio → Production → Vocal Studio bleven zes ID's, master en profielkoppeling intact. |

De ketenproef van 180 seconden combineerde Denoise, Space, twee Echo instanties, Tape Stop en PeakGuard. Bij 48 kHz leverde de browser 8.640.000 stereoframes in 36,86 seconden. Beide kanalen bleven eindig en hielden signaal tot in de laatste seconde. De berekende en verwijderde vertraging was 1264 samples. Bij omzetting van de korte bron naar 44,1 kHz leverde de browserdecoder 352.799 frames, één minder dan de rekenkundige duur. De DSP behield het gedecodeerde aantal.

| Onderdeel bij 48 kHz | Technische vertraging in samples | Gemiddelde rekentijd per 128 frames in ms |
| :--- | ---: | ---: |
| Learn Noise | 1024 | 0,127 |
| Live Clean | 1024 | 0,122 |
| Space | 0 | 0,143 |
| Echo | 0 | 0,061 |
| TimeGrid | 0 | 0,084 |
| PeakGuard met 5 ms vooruitkijken | 240 | 0,118 |
| Volledige keten | 1264 | 0,546 |

De tijd is het gemiddelde over een offline render inclusief het verwijderen van technische vertraging. De duur zegt niets over uitval of totale vertraging tussen microfoon en hoofdtelefoon. De adaptieve demping kost 21,33 ms op 48 kHz en 23,22 ms op 44,1 kHz. De gereconstrueerde limiter op 5 ms gebruikt 336 samples op 48 kHz. Het geheugen van het gezamenlijke Node proces is in de testlog vermeld. Afzonderlijke geheugenpieken per apparaat, fysieke microfoon, MIDI hardware en de volledige monitorvertraging zijn onbekend.

## Keuzes en licenties

De build bevat libsonare 2.0.0 en realtime-bpm-analyzer 6.3.1 onder Apache 2.0 en @audio/dynamics-limiter 0.3.1 onder MIT. Zie de tekst van Dmitry Iv in LICENSE-audiojs.txt. De lokale MP3 encoder @breezystack/lamejs 1.2.7 gebruikt LGPL 3.0. Zie dist/licenses, THIRD-PARTY.md, de NOTICE bestanden en de bijgeleverde licenties. Voor stemcorrectie wordt @audio/tune met MIT gebruikt. Signalsmith Stretch 1.3.2 heeft MIT, de gebruikte SoundTouchJS 2.1.1 componenten MPL 2.0. De Rubber Band kern en wrapper worden wegens de afzonderlijke distributievoorwaarden niet meegeleverd. Er is geen aankoop gedaan. De app bevat geen CREPE gewichten, externe opname of overgenomen TIME1 of TIME12 code.

De proef met @sapphi-red/web-noise-suppressor 0.4.2 gaf bij deze offline start alleen stilte voor Speex en RNNoise. Dat bewijst geen algemene beperking bij live gebruik. wasm-audio-ferrite 0.1.4 bood learn_noise en blokken van 256 samples, zonder bruikbare export van een geleerde curve in die API. JD gebruikt een eigen overlappende spectrale verwerking. De geteste @bjesuiter/audio-limiter 2.0.0 liet in de impulsproef een piek van 3 door. Die implementatie en de drie geteste ruisalternatieven zijn geen afhankelijkheden van deze build.

## Zelf controleren

Gebruik Node 24 en Bun met de bronbranch. Stel CHROMIUM_PATH in op Chromium en PLAYWRIGHT_CORE op het pakket playwright-core. Houd poort 5285 vrij. De meting van gereconstrueerde pieken vereist Python 3 en libebur128.so.1. Gebruik een aparte uitvoermap. De browserproef genereert het bronmateriaal.

```sh
bun install --frozen-lockfile
npm run lint
npm run build
npm run test
node --import tsx scripts/suite-review.mjs suite-review
node --import tsx scripts/suite-integration.mjs suite-review
node scripts/suite-chains.mjs suite-review Ketens
JD_LONG=1 node scripts/suite-lab.mjs suite-review
node --import tsx scripts/suite-truepeak.mjs suite-review
npm run studio
```

Voor de zangproeven gebruik je een kopie van Voorbeelden met DrieNoten.s285 en MixVoor.wav. Voer achtereenvolgens scripts/vocal-review.mjs, scripts/pitch-preview.mjs en scripts/vocal-midi-review.mjs uit met Node en die map als argument. De laatste proef schrijft een nieuw harmoniebestand.

## Grenzen van de preview

De tien modules hebben werkende functies. De volledige twee opdrachten zijn nog niet op alle punten afgetekend. Er is geen menselijke luisterkalibratie op echte rap of zang en geen verificatie van de nieuwe routes in Edge, Safari, iOS of op een echte opnameketen. Voor pitch blijft het inzingen via de bestaande monitoring lopen. De nauwkeurige correctie wordt na opname berekend. De formanten zijn per clip. Er is geen tweede CREPE detector in het menu.

De eerste puls van de click is een luisterinstelling. Het vastleggen van een volledige maatkaart en alle akkoordwissels, een naadloze wissel van eigen IR tijdens transport, volledige voorgeschiedenis na elke seek, extra zanggroepen, losse gedeelde retourbestanden, alle gevraagde automatisering, volledige patroonvariaties, uitgebreide samplebeheerfuncties, een algemene MCP koppeling en gelijke waargenomen luidheid bij A/B zijn nog open. Bij verschillende effecten en masterdynamiek is de som van geïsoleerde stems geen gegarandeerde reconstructie van de mix. Livecloudprojecten zijn niet overschreven voor een herstelproef.
