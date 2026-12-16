# JD Studio 285 • Vocal Tools

De basismeting hieronder hoort bij de eerste zangpreview. Volg [de gecombineerde preview](STUDIO-SUITE.md) voor de huidige startinstructies, takebanen en aanvullende controles.

Basis 16 december 2026. Cloudflare Pages studio-285 koppelt studio.jamaldrenthe.com aan JamalDrenthe/Studio-285 main f1e5896d49348468d8693961f0ff7d8cd536f852. Build 5eda9ed8 was bij aanvang de productiebuild. Publicatie blijft uit.

## Inventarisatie en toetsing

| Onderdeel | Bestaand | Wijziging en controle |
| :--- | :--- | :--- |
| App, Production, Studio, Controls, WaveEditor en regions | Twee werkruimten, sneltoetsen, selectie, comp via Use this take | Edit Pitch vanuit clip of selectie. Controleer focus, selectie en undo. |
| VocalAudio en werklets | Droge opname, monitor, pluginrack, Legacy per clip, sends en master | Bewerk een kopie vóór de bestaande keten. Vergelijk dry, preview en WAV op dezelfde take. |
| Model, storage en cloud | IndexedDB, sessiearchief, Firebase en R2, limiet van 4 MiB op lokaal manifest | Optionele versies, validatie, heropenen met nieuwe bronidentiteit. Geen wijziging in accounts of rechten. |
| Shared arrangement en DawAudioEngine | Uitwisseling van lokale assets, tempo en fades, onafhankelijke mix | Deel brongebonden edits en controleer afspelen en export in beide richtingen. |
| TempoMap, clipTimeStretch en MIDI | WSOLA, Slice, Resample, overlays, PPQN en bestaande Piano Roll | Meet 4 maten en drie noten, volg uitsluitend de gewijzigde noot. |
| Productie | Patronen, swing, humanize, tempoautomatisering, mixer, privésamples, AI opdrachten | Toets opname, takes en secties eerst, daarna mix en lokale opdrachten. |

De eerste proef gebruikt een eigen harmonische stem, drie losse syllaben en een stereobeat. Geen gebruikersopnamen. De browserproef draait op een geïsoleerd lokaal adres.


## Lokale preview

De controle van de productieomgeving tijdens het werk liet daarna ook 009648b op main zien. Die wijziging voegde alleen README.md toe. Deze preview gebruikt de bij aanvang gecontroleerde applicatiecode. De werkbranch is jd/vocal-tools-preview. Er is geen publicatie of wijziging aan een Cloudflare project, Firebase project, autorisatieregel of account uitgevoerd.

Pak Studio285Preview.zip helemaal uit. Gebruik Node.js 24. Op Windows opent Studio 285.cmd de browser. Op macOS of Linux voer je in de uitgepakte map `node scripts/studio-local.mjs` uit en open je http://127.0.0.1:5285/. Houd het venster open. Stop de server met Ctrl+C. Er is geen installatie van npm pakketten nodig voor de meegeleverde build.

Gebruik een apart browserprofiel als je al een lokale Studio op dit adres gebruikt. Lokale sessies zijn gebonden aan de browser en het adres. De starter biedt alleen de gebouwde app. Account, cloudsynchronisatie, privébibliotheek en serveracties kunnen de bestaande online infrastructuur vereisen. De luisterproeven lopen met alle externe aanvragen geblokkeerd. Geef alleen toegang tot een microfoon of MIDI apparaat als je zelf wilt opnemen.

## Waar je begint

Open in Vocal Studio de projectnaam bovenaan. Kies **Open .s285** en open **Voorbeelden/DrieNoten.s285**. De sessie bevat vier seconden synthetisch materiaal. De zang heeft drie noten met een ademaanzet en vibrato. De beat staat op een eigen spoor. De testsessie gebruikt de standaardwaarde 96 BPM van de studio. De losse proef met vier maten op 100 BPM staat in de map FX.

1. **Tune to Beat**. Selecteer Stem.wav op Lead Vocal. Klik op Tune to Beat. Controleer Beat.wav als bron en C major als voorstel. Probeer de andere voorstellen of kies grondtoon en toonladder. Lock key beschermt de gekozen schaal. Luister bij voorkeur met Solo en wissel tussen A · Original en B · Preview. Natural Lead begint bij 55 procent en 70 ms. De noten bewegen naar het midden en een deel van de afwijking blijft hoorbaar. Meet het resultaat met Measure output. De lichte lijn volgt de opname, de oranje streepjes tonen het doel en de paarse stippen de opnieuw gemeten stem vóór verdere effecten. Kies Apply to clip. Gebruik Undo en Redo bovenin, Save en daarna Studio menu → Export WAV. NaturalLead.s285 bevat de opgeslagen correctie.
2. **JD Pitch en JD Real-TimeFX**. Gebruik Edit Pitch of selecteer een woord in Edit en kies Fix a Note. De editor kiest de dichtstbijzijnde noot in de selectie. Start B voor de lus. Sleep omhoog of omlaag, houd Alt vast voor centen en gebruik Shift voor meerdere noten. Lock note beschermt het doel. Selecteer voor klank en tempo JD Real-TimeFX. Vergelijk Signalsmith en SoundTouch vanuit stilstand. Pitch +12 maakt een octaaf. Bij Tempo 120 procent wordt de passage korter. Tape maakt hem ook hoger. Zet de bron op 100 BPM en het project op 120 voor Fit to Project. Fit to Bars gebruikt de tempokaart. De keuze Track past de instelling toe op de bestaande clips van het spoor. Voor de mixcontrole kies je In Mix.
3. **JD Melody**. Open Edit Pitch → JD Melody. Send to Piano Roll voegt de gemeten melodie als gedempt spoor toe. Kies Production en bewerk in de Piano Roll alleen de middelste noot van C4 naar D4. Use as Vocal Guide maakt een extra gedempte kopie. Keer terug naar Vocal Studio, open de zang in JD Melody en kies de bedoelde gids. Een andere route is Import MIDI of MIDI inputs → Record MIDI guide → Finish MIDI take. De eerste toets wordt uitgelijnd met de eerste gezongen noot. Save guide bewaart een geïmporteerde of ingespeelde gids apart. Kies Follow MIDI en zet Center op 100 voor het volledige interval. Bij drie overeenkomsten hoort alleen de middelste noot op een andere hoogte te staan. Kies MIDI in Harmony en klik direct op Create Harmony om de lead te behouden. Open Harmonie.s285 om de afzonderlijke tweede stem te beluisteren. Gebruik mute of de fader om te vergelijken.
4. **JD Tune X**. Open Edit Pitch → JD Tune X. AUTO volgt de gekozen schaal. MIDI gebruikt de koppelingen uit JD Melody. GRAPH laat punten plaatsen, verslepen als een getekende lijn en door aantikken verwijderen. Gebruik Flatten note voor een horizontaal doel, Smooth voor een vloeiendere lijn en Undo voor herstel. Een vrije lijn stelt een absolute toonhoogte voor. De verwerking trekt de gemeten toonhoogte af. Vergelijk de losse voorbeelden in Audio. De aanvullende presets staan los van JD Legacy. Wide Doubles maakt vanuit JD Melody twee sporen met tegengestelde afwijkingen van 7,5 cent en pan.
5. **Session tools**. Maak met Save version eerst een benoemd herstelpunt. Kies een sectienaam, beginmaat en lengte. Add marker slaat die keuze op. Zet Passes op vier, controleer het opnamespoor en gebruik Record Hook × 4. De laatste volledige take speelt. Kies een andere take bij Target clip, dan Select clip → Edit → Use this take voor een woord. Freeze clip bewaart de bron gedempt en Unfreeze herstelt die. Bounce dry kopieert het oorspronkelijke bronbereik. Bounce before mixer verwerkt de clip vóór de spoormixer. Export stems levert uitgelijnde WAV bestanden met een instelbare staart. In de privébibliotheek kun je favorieten, tags, bron BPM, type en toonsoort bijhouden in de browser. De duur volgt bij het afspelen. Kies Loop en een bruikbare bron BPM om op projecttempo te luisteren.

Bij **JDot · Local** bepaalt Target clip altijd welk fragment je gebruikt. De sectie erboven bepaalt het bereik van een opdracht over het refrein. Controleer beide zelf. Kies een van de vier voorbeelden voor toonsoort, natuurlijke correctie, een terts of een genummerde MIDI gids. Preview action berekent de mix en toont bereik en doel. Pas de wijziging toe met Apply action. Eén projectundo draait de actie terug. Deze route gebruikt lokale opdrachten met vaste patronen. Er is geen verbinding met een extern taalmodel.

## Luisterbestanden

Luisterproef.wav wisselt elke vier seconden. Eerst hoor je de ruwe stem, vanaf seconde 4 Natural Lead in AUTO, vanaf seconde 8 Hard Tune en vanaf seconde 12 Follow MIDI. Bij de laatste passage blijft de eerste en laatste noot gelijk aan de droge versie. De voorbeelden zijn synthetisch. De mixbestanden gebruiken de daadwerkelijke export van Vocal Studio, inclusief effectstaart. MixNa gebruikt JD Pitch met Natural Lead. De losse presets in Audio gebruiken de AUTO modus van JD Tune X.

| Map of bestand | Inhoud |
| :--- | :--- |
| Voorbeelden/MixVoor.wav, MixUndo.wav en MixNa.wav | Onaangepaste studio, herstel na undo en heropende preview |
| Voorbeelden/Harmonie.wav en Harmonie.s285 | Lead en een tweede stem met het gewijzigde MIDI doel |
| Voorbeelden/VocalGuide.mid | Drie noten uit de zang |
| Voorbeelden/Stems.zip | Afzonderlijke Lead Vocal en Instrumental, beide 7 seconden |
| Voorbeelden/Audio | Startpresets, aparte grafiek en MIDI renders, monosom en meetbestanden |
| Voorbeelden/FX | Identieke bronproeven voor de engines en FX.json |
| Voorbeelden/*.png | Bestaande studio, raster, mobiel venster, FX, Melody, Tune X, MIDI, sessies en takes |

## Wat is gemeten

De afzonderlijke controle van stabiele noten gebruikt het spectrum van de WAV bestanden, onafhankelijk van pYIN. Per noot is het interval 240 tot 580 ms vanaf het begin van de synthetische lettergreep genomen. Een Hann venster en geïnterpoleerde spectrumpiek meten de grondtoon. De 10 cent eis is op dit kleine voorbeeld gehaald bij volledige correctie. De uitkomst zegt niets over het foutpercentage op echte zangers.

| Bewerking | Eerste noot in Hz | Middelste noot in Hz | Laatste noot in Hz | Mediaan absolute afwijking |
| :--- | ---: | ---: | ---: | ---: |
| Droog | 224,00 | 256,70 | 335,50 | 31,19 cent |
| Natural Lead AUTO | 222,10 | 258,83 | 332,91 | 17,13 cent |
| Hard Tune AUTO | 219,69 | 261,34 | 329,93 | 1,90 cent |
| Follow MIDI | 224,00 | 293,69 | 335,50 | 0,14 cent op het gewijzigde doel D4 |

De analyse sloeg 67 van de 400 frames over als niet stemhebbend. Bij heranalyse van Natural Lead AUTO werd de middelste noot in twee segmenten verdeeld. De droge stem en Hard Tune gaven elk drie segmenten. Het polyfone fragment gaf vijf schijnbare noten. Gebruik deze editor voor een afzonderlijke stem. De stiltemeting leverde geen noten en 100 uitgesloten frames op. De eerste en laatste lettergreep van Follow MIDI bleven bij controle van de losse bestanden exact gelijk aan de bron. De Wide Doubles proef gaf RMS 0,168 links, 0,170 rechts en 0,119 voor het gemiddelde van beide kanalen.

De laatste JD Pitch browserproef vergeleek alle 699.000 kanaalwaarden van de stereo preview met het WAV bestand na opslaan en herladen. Twaalf waarden verschilden één stap in 16 bits. Na undo weken vijftien waarden één stap af van de oorspronkelijke export. Alle drie de bestanden zijn 349.500 stereo frames lang bij 48 kHz. De toets accepteert hoogstens één stap. Dit is geen bewijs van bitidentieke uitvoer bij alle apparaten en effecten.

De proef van drie minuten bevatte 8.640.000 frames per kanaal bij 48 kHz, 135 noten, 3.015 uitgesloten analyseframes op 18.000 en geen lengteverlies. Eén run onder Node 24.24.0 op Linux met een Intel Xeon Platinum 8573C duurde 5,22 s voor de analyse en 9,80 s voor de verwerking. Het maximale resident geheugen van het volledige meetproces was 542.160 KiB. Er is geen hardwaremeting van stroomverbruik of uitval.

## Verwerking, vertraging en licenties

| Onderdeel | In deze build | Meting en grens |
| :--- | :--- | :--- |
| libsonare 2.0.0 | Apache 2.0, pYIN en extractNotes op mono of som van twee kanalen. WASM op aanvraag. detectKey met maximaal 60 s bronmateriaal | 44,1 en 48 kHz getest. Geen monitor |
| @audio/tune 0.7.0 met snap 2.0.4, midi 1.0.2 en curve 0.4.0 | MIT, gedeelde bewerkingscurve en offline verwerking. Humanize, Flex, begrenzing en nootbescherming zijn JD logica | De latencyOf functie geeft 17.964 samples bij 44,1 kHz en 19.426 bij 48 kHz. Dat is 407,35 en 404,71 ms berekende buffering |
| SoundTouchJS AudioWorklet 2.1.1 | MPL 2.0, gebufferde clip, toonhoogte en duur. Geen formantknop | Afzonderlijk aanzetsignaal per instelling, 104,35 tot 132,17 ms op de beproefde instellingen |
| Signalsmith Stretch 1.3.2 | MIT, officiële Web Audio implementatie met formantbehoud en verschuiving | De API gaf 120 ms aan. Getest op synthetische grondtonen van 110 en 440 Hz, met formantverschuiving 0 en +4 |
| Tape | Web Audio playbackRate, gekoppelde snelheid en toonhoogte | 220 Hz gaat bij 120 procent naar 264 Hz |
| Rubber Band | Losse adapter buiten de build. Geen kern, wrapper of binaire module meegeleverd | De kern biedt GPL of een commerciële optie. De onderzochte Daninet wrapper heeft eigen GPL voorwaarden. Beide vragen afzonderlijke distributiecontrole |
| fflate 0.8.2 | MIT, ZIP voor stems | Vooraf controle op de omvang van het archief |

In 52 offline renders zijn mono en stereo bij 44,1 en 48 kHz gecontroleerd. De stereobeat en drums zijn in stereo getest. De lus van 9,6 seconden werd 352.800 of 384.000 frames, precies 8 seconden. Bij een octaaf omhoog gaven tellingen van nuldoorgangen circa 440 Hz bij SoundTouch en 441 tot 442 Hz bij Signalsmith. De loop met behoud van toonhoogte gaf circa 220 tot 221 Hz. De FX metingen namen 91 tot 1.278 ms voor Signalsmith, 238 tot 841 ms voor SoundTouch en 14 tot 16 ms voor Tape per proef. Dit zijn rekentijden voor hele clips. De metingen zeggen niets over de volledige route van microfoon naar hoofdtelefoon.

De bron blijft afzonderlijk bewaard. De volgorde is de gedeelde JD tooncorrectie, eventuele clip FX, de bestaande clipbewerking en de overige spoorketen, sends en master. Een tweede vrije tijdrek is geblokkeerd bij een reeds gestretchte Production clip. De verwerking vindt plaats vóór afspelen. Een wissel stopt de preview en start na de nieuwe berekening. Er is geen nieuwe pitchcorrectie op de microfoon aangeboden. De bestaande monitor en Live FX blijven beschikbaar. Voor export gebruikt de pitchbewerking dezelfde broninstellingen. Elke stem krijgt de eigen bijdrage aan returns en master via een geïsoleerde render. Dynamiek, sidechain en niet lineaire effecten maken dat de som kan verschillen van de volledige mix. Er is geen los gemeenschappelijk returnbestand.

De gedeelde bewerking heeft versie 1, motor JD1, bronlengte, samplefrequentie, meting per 10 ms, grenzen in bronsamples, doelen, schaal, curvepunten en instellingen. Handmatige vergrendeling beschermt de noot. Binnen een getekende lijn krijgt die lijn voorrang op een vrij handmatig doel, daarna volgen MIDI en automatische correctie. Transpositie wordt aanvullend berekend. Stemherkenning en pitchrender draaien in Workers. Voor een MIDI koppeling gebruikt de interface eigen overlaplogica met de projectklok. De WASM functies voor MIDI en nootbewerking zijn afzonderlijk aangeroepen in de test. De onderliggende bron van het klavier blijft een gedempte MIDI kopie zodra je Save guide kiest. Latere wijzigingen aan een gids vragen opnieuw Follow MIDI.

## Herstel en beperkingen

Maak voor grote wijzigingen een lokale versie via Session tools → Save version en een bestand via Download session. Open een herstelpunt via de sessielijst of kies Open .s285. Het archief bevat de originele audiobron. Gebruik Relink alleen voor dezelfde opname. Een gelijke lengte bewijst niet dat het dezelfde audio is. Bij ontbrekende WASM kun je de onbewerkte sessie openen of de pitchbewerking uitschakelen. Bij een mislukte export wordt geen andere pitchengine gekozen. De huidige live build is buiten deze werkbranch gebleven. Voor een technische rollback kan de branch worden verlaten zonder productiedata te migreren.

| Gebied | Uitgevoerde controle | Wat openstaat |
| :--- | :--- | :--- |
| Opname en arrangement | Vier gesimuleerde passes van 2,50 s, één actieve take. Comp via woordselectie en grafische takebanen met maximaal 4 ms overlap, maatsoort 3/8, kopiëren van sectie met MIDI en volume | Punchcompensatie na herhaald seeken met een echte interface, secties met gestretchte Production clips |
| Pitch en timing | Toetsen voor A/B, undo, opslaan, heropenen, trim, akkoordwaarschuwing, vergrendeling, MIDI, tempoverloop en afzonderlijke harmonie | Eén actief automatisch bereik per clip. Een nieuwe automatische selectie vervangt het eerdere bereik. Timing verschuift binnen de noot en kan randen afkappen. Geen vrije woordvervorming of formanten per noot. Dezelfde noot kan bij een tweede analyse anders worden gesplitst |
| Productie en mixer | Bestaande patronen, rack, meerdere inserts, sends, ducking, sidechain en master getest. Ghost notes, gids, projecttoonsoort en clipfreeze toegevoegd | Volledige patroonvariaties, microtiming en choke groups, extra zangbussen, automatisering van alle nieuwe regelaars, CPU meting na freeze en gebruikscontrole over alle projecten |
| Besturing | Lokale commandovoorbeelden via expliciete clipkeuze. Virtueel MIDI toetsenbord getest met drie noten en een eigen backing track | Geen algemene MCP bediening, geen automatische herkenning van spoornamen, geen live doorkoppeling van een fysiek MIDI klavier naar de zang |
| Luisteren en apparaten | Headless Chromium 158.0.8127.0 onder Linux, vensters van 1440 pixels en 390 × 844. Synthetische adem, vibrato, lage en zachte tonen, snelle herhalingen, stilte en akkoord. Bestaande tests voor gegevensscheiding en herstel | Geen menselijke luisterkalibratie met natuurlijke zang of rap, geen echte geluidskaart, Edge, Chrome distributie, Safari op Mac of iOS. Geen schrijfacties in live cloudprojecten |

De vergelijking met GreanTeaDawy gebruikte de bestaande functies van Studio als uitgangspunt. De eerste uitbreiding betreft takes, markers en bronbeheer. De volgende groep betreft MIDI, uitgelijnde stems en bounce. Het lokaal kiezen, beluisteren en toepassen van een bewerking is de derde groep. Dit is een gedeeltelijke implementatie van de gevraagde vijf fasen.

## Bronnen en reproductie

Controleer dist/NOTICE-VocalTools.txt, dist/THIRD-PARTY.md en de bijbehorende licentie en NOTICE bestanden. De technische referenties zijn [libsonare](https://github.com/libraz/libsonare), [nootbewerking](https://libsonare.libraz.net/docs/note-editing), [SoundTouchJS](https://github.com/cutterbl/SoundTouchJS), [Signalsmith](https://github.com/Signalsmith-Audio/signalsmith-stretch/blob/main/web/release/README.md), [Rubber Band kern](https://breakfastquay.com/rubberband/license.html), [WASM wrapper](https://github.com/Daninet/rubberband-wasm), [audio.js](https://audio.js.org/package/tune/), [autotone](https://github.com/alexcrist/autotone) en [GreanTeaDawy](https://github.com/vidux/GreanTeaDawy).

Voor ontwikkelaars met de bronbranch, Node 24 en Bun. Stel PLAYWRIGHT_CORE in op het geïnstalleerde playwright-core pakket en CHROMIUM_PATH op de browser. Voor de drie browserproeven moeten DrieNoten.s285 en MixVoor.wav uit de preview in de map Voorbeelden staan. Sluit een bestaande lokale starter op poort 5285. De laatste onafhankelijke toets gebruikt Python met NumPy.

```sh
bun install --frozen-lockfile
npm run lint
npm run build
npm test
node scripts/pitch-preview.mjs Voorbeelden
node scripts/vocal-review.mjs Voorbeelden
node scripts/vocal-harmony.mjs Voorbeelden
node --import tsx scripts/pitch-lab.mjs Voorbeelden/Audio
node scripts/pitch-fx-lab.mjs Voorbeelden/FX
python3 scripts/verify-vocal-spectrum.py Voorbeelden
```

## Resultaten per bouwstap

| Vaste kopie | lint | build | Tests geslaagd |
| :--- | :--- | :--- | ---: |
| Ongewijzigde studio | OK | OK | 139 van 139 |
| Tooncorrectie en sessie | OK | OK | 139 van 139 |
| Clip FX | OK | OK | 139 van 139 |
| Melodie en harmonie | OK | OK | 139 van 139 |
| Tune X en audiotests | OK | OK | 145 van 145 |
| Sessies en samplelabels | OK | OK | 148 van 148 |
| Uitgeleverde build met meting en MIDI opname | OK | OK | 149 van 149 |

Een eerdere controle op een wijzigende werkmap gaf twee fouten tijdens het verversen van de ontwikkelserver. De herhaalde tests op vaste kopieën slaagden. Vite waarschuwt voor grote bundels en modules die zowel statisch als dynamisch worden ingeladen. De sonare WASM van 7.755.937 bytes blijft een apart bestand. De gewone tests zijn aangevuld met drie losse browserproeven, de onafhankelijke spectrummeting en 52 FX renders. De volledige matrix met alle apparaten en menselijk luistermateriaal is niet per bouwstap uitgevoerd.
