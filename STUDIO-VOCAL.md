# Studio 285 · Vocal Studio

## Een sessie opnemen

Pak de Windows-zip volledig uit. Met Node.js 24 op je computer kun je **Studio 285.cmd** openen zonder extra pakketten te installeren. Vanuit de broncode kun je na installatie van de pakketten dezelfde starter gebruiken of voer `npm run studio` uit na `npm run build`. Gebruik steeds dezelfde browser en hetzelfde adres, http://127.0.0.1:5285/. Houd het lokale servervenster open. De lokale build werkt zonder account. Firebase en de privébibliotheek vereisen een geconfigureerde omgeving.

1. Selecteer **Instrumental** en gebruik **Import** of sleep een audiobestand naar het spoor. Een bestaande Production-arrangementmix haal je op via de sessienaam en **Import Production playlist mix**.
2. Selecteer **Lead Vocal**, **Double**, **Ad-libs** of **Harmony**. Het geselecteerde spoor ontvangt de opname. Gebruik **Mic check** om acht seconden het ingangsniveau te controleren. Deze controle slaat geen take op. Na microfoontoestemming kun je een andere ingang kiezen.
3. Kies een preset. Zet eventueel **Count-in** aan voor vier tellen. **Monitor** stuurt de microfoon tijdens opname door Live FX. Gebruik een hoofdtelefoon tegen rondzingen. De Legacy-keten wordt pas op de opgenomen audio gerenderd.
4. Klik op de tijdlijn en druk op **R**. De microfoon wordt vóór de effecten als mono float PCM opgenomen. Druk op **Spatie** om te stoppen of terug te luisteren. Bij een nieuwe opname over een oude blijft de volledige vorige take gedempt beschikbaar in **Clip**. Alleen het overlappende deel wordt vervangen. Stel bij merkbare vertraging onder **Routing** de opnameverschuiving in. Positieve waarden zetten nieuwe takes eerder op de tijdlijn.
5. Sleep clips, splits met **S**, verwijder met **Delete**, herstel met **Ctrl Z** en herhaal met **Ctrl Y**. Via **Clip** wijzig je inpunt, lengte, fades en clipgain. Je kunt daar ook dupliceren of herstellen. **Dry WAV** bewaart het complete bronbestand van de take op de sessiesamplerate. **Relink** koppelt vervangende audio aan alle fragmenten van dezelfde bron.
6. **Auto level** meet bij nieuwe takes de actieve blokken en de piek. **Auto Mix** herberekent de clipgain, faders, compressiedrempels en lichte ducking van de muziek vanaf de lead. Richtwaarden zijn −18 dBFS RMS voor lead, −23 voor muziek en −26 voor extra stemmen. Dit is een startbalans. Je kunt die in één keer ongedaan maken.
7. **B · Mix** en **A · Dry** schakelen de insertketen aan en uit. Clipgain, fades, pan, volume, bussen en master blijven hoorbaar. **Routing** bevat volumeautomatisering, de bussen Vocals, Music en Master, en de effectreturns. **Mixer** toont of verbergt het rack voor Live FX, Legacy, Clip en Routing, inclusief Auto Mix. De faders en pan staan alleen op de sporen. **Master** opent los daarvan de ingebouwde plugin met uitgangsniveau vóór compressie, gluecompressor, pieklimiter en een meter voor de werkelijke linker en rechter samplepieken na de limiter (dBFS, geen true peak of LUFS). Openen of verbergen verandert het geluid niet; de bestaande parameters worden met het project opgeslagen en werken ook bij WAV-export. Een solo-export bevat de effecten en master van dat spoor. **Export WAV** rendert de volledige hoorbare mix met effectstaarten als stereo 48 kHz, 16-bit PCM.
8. De browser bewaart sessies en bronmateriaal lokaal in IndexedDB. Gebruik **Ctrl S** voor direct opslaan. Open de sessienaam voor nieuwe sessies, kopieën en presets. **Download session** bundelt het volledige bronmateriaal, ook gedempte en ingekorte takes, en alle instellingen in één ongecodeerd `.s285`-bestand. **Open .s285** importeert als kopie. Bewaar een eigen back-up voordat je browsergegevens wist of van domein wisselt. Bij **Save failed** blijft de opname in het geheugen. Download direct een sessiekopie, maak ruimte vrij en gebruik **Save** opnieuw voordat je afsluit.

## Een zin uit een andere take halen

1. Kies het spoor, open **Clip** en kies bij **Select take** de originele, gedempte opname. Open **Edit waveform**. Je kunt ook dubbelklikken op een clip of **Edit** in de playlist gebruiken.
2. Sleep over de golfvorm en kies **Zoom selection** voor detail. De liniaal geeft de projecttijd aan. **In (s)** en **Out (s)** zijn seconden vanaf het begin van de clip.
3. Met **Audition dry** en **Audition mix** beluister je de selectie apart, ook als de take gedempt is. De voorbeluistering gebruikt de fader, pan, bus en master. Spoorautomatisering en andere sporen blijven buiten deze voorbeluistering.
4. Klik op **Stop preview** en **Use this take**. Studio vervangt alleen die passage op het gekozen spoor. De overlappende takes blijven gedempt beschikbaar. **Ctrl Z** draait de wijziging terug.
5. Met **Separate** maak je van de selectie een losse clip. **Silence** dempt alleen de selectie. **Crop** behoudt de selectie op dezelfde plek en verwijdert de rest van die clip uit de tijdlijn. **Apply gain** telt de opgegeven dB bij de clipgain van de selectie op. Het bronbestand blijft intact.

Onder **Live FX** toont de EQ de filterrespons. Tijdens het afspelen zie je het spectrum na de kanaalfader. Sleep Body en Air omhoog of omlaag. Verschuif Presence ook horizontaal om een andere frequentie te kiezen. De moderne presets en A/B kun je tijdens afspelen of opnemen wisselen. Tijdens opname hoor je dit via Monitor. Stop eerst als je wilt overschakelen van of naar de offline Legacy-keten.

## JD Legacy Vocal

Selecteer **JD Legacy Vocal** en open **Legacy**. De aan-uitknop van elk slot bepaalt of het meedoet. Via de naam wijzig je parameters of kies je **This slot only**. Via de pijltjes wijzig je de volgorde. Sla de keten met de live-instellingen op via **Save preset**. Presets van Production blijven apart.

De broncatalogus en de MIT-licentie staan in `src/audio/presets` en `src/audio/vendor/legacy-cool-edit`. De volgorde is Center Wave, VocalComp 8:1, Tight and Close, Heavy & Wide, SpitClear, Mackie High Boost, Kill the Mic Rumble, High Hiss Reduction, Normalize 70% en Hard Limiting op −6,5 dB. De dynamicscurve loopt van −100 naar −92, van −24 naar −16 en van 0 naar −13 dB. Reverb gebruikt 700 ms, 10 ms attack, perception 0, dry 100%, wet 35% en HF-absorptie 1812 ms.

SpitClear gebruikt een instelbare schatting van de [twintig zichtbare banden](https://guiatutorial.blogspot.com/2012/02/como-melhora-voz-com-cool-edit-pro-21.html). De screenshot toont 20 halve octaafbanden, 1600 punten, 0 dB mastergain en een weergavebereik van 36 dB. De exacte gain per band blijft een schatting. De Hard Limiting screenshot bevestigt +6 dB inputboost, 7 ms lookahead, 100 ms release en gekoppelde kanalen. De JD piekgrens blijft −6,5 dB en is niet overgenomen uit het getoonde limietveld. Na de legacy-limiter corrigeert de adapter eventuele kleine piekoverschrijdingen. Voor exacte vergelijking zijn de oorspronkelijke instellingen en een droge en bewerkte versie van dezelfde opname nodig.

De keten draait per clip in een worker. De eerste verwerking van lange takes kan tijd kosten. De limiet per bron is 9 minuten en 50 seconden, de mix inclusief staarten maximaal 20 minuten. Ondersteund zijn maximaal 48 sporen en mono- of stereobestanden die de browser kan decoderen. Geheugen en lokale opslag kunnen op een apparaat eerder opraken.

## Beheer en controle

De app gebruikt de bestaande Firebase Google-login. V2-documenten staan onder `studioUsers/{uid}/vocalV2`. De eigenaar kan na de eigendomsbevestiging bronbestanden via de bestaande beveiligde R2-opnameroute bewaren. De app verdeelt lange WAV-bestanden in delen. Verwijder deze delen niet uit de privébibliotheek zolang je de online sessie nodig hebt. Een mislukte upload kan al opgeslagen delen achterlaten. Een back-up is bevestigd zodra het sessiedocument is opgeslagen.

Voor tests zijn Node 24, de projectafhankelijkheden en playwright-core nodig. Het bestaande bun.lock is de lockfile voor Pages. De CI-workflow staat in `.github/workflows/studio.yml`. Bij een aparte Playwright-installatie wijst PLAYWRIGHT_CORE naar de pakketmap en CHROMIUM_PATH naar Chrome of Edge. Voor Firefox en WebKit gebruik je BROWSER en de bijbehorende Playwright-browserbuild.

```sh
npm run lint
npm run build
npm test
firebase emulators:exec --project demo-studio285 --only firestore "node scripts/verify-cloud-presets-rules.mjs && node scripts/verify-vocal-cloud.mjs"
```

De cloudtest gebruikt een lokale identiteit, de echte Firestore-emulator en een gesimuleerde opslagroute. De R2-handlers worden ook afzonderlijk getest. Voor livegang zijn een geautoriseerde preview, verificatie van de privésync met het echte account, Safari/iOS, controle van de GitHub-workflow en vrijgave van productiewijzigingen nodig. Test na publicatie op beide domeinen de nieuwe versie, toegang voor gasten, eigenaarstoegang, opname, herladen en export. Bewaar de vorige Pages-deployment en de bestaande Firestore-regels. Bij een regressie kan Pages terug naar de vorige geslaagde productieversie. Behoud opgeslagen V2-documenten en audio bij herstel. Controleer na herstel opnieuw beide domeinen en de privé-endpoints.


### Spoorbediening

Gebruik **M** (mute), **S** (solo), de volumeschuif en de panknop direct links van de golfvorm. De faders delen hun waarden met Mixer. Dubbelklik op volume of pan om terug te gaan naar 0 dB of midden.

Met **R** op het spoor kies je de bestemming van de eerstvolgende opname; dit opent de microfoon nog niet. Gebruik daarna **Record** of de toets **R** om te starten. Eén spoor tegelijk kan gewapend zijn; zonder gewapend spoor neemt Studio op het geselecteerde spoor op. **I** schakelt de live microfoonmonitor aan of uit. Kies eerst je ingangsapparaat en draag een koptelefoon om rondzingen te voorkomen. Monitoring neemt op zichzelf niets op en stopt zodra je de opname of het transport stopt. Spoorvolume, pan, mute en solo worden opgeslagen; opnamebewapening en monitoring staan na heropenen uit.

### Studio 285 plug-ins

Via **Studio menu → Plug-ins** voeg je **De-esser**, **Glue & Limiter** en **Room & Delay** toe aan het geselecteerde audiospoor. Je kunt alle drie tegelijk gebruiken; een tweede keuze vervangt de eerste niet. Een effect kan eenmaal per spoor geplaatst worden. **Aan** en **Uit** schakelen alleen die plugin; sluiten van het rack laat de effecten aan. De-esser en Room & Delay delen de instellingen met Live FX. Het project bewaart de plaatsing, aan/uitstand en instellingen. Vocal Studio gebruikt deze bij afspelen en WAV-export.

De De-esser zit vóór de spoorcompressie, Glue & Limiter op het spoor na de bestaande compressor en vóór pan en fader, en Room & Delay werken als sends. De volgorde waarin je de kaarten toevoegt is niet de signaalvolgorde. **Master** bovenin opent nog steeds de aparte Glue & Limiter voor de volledige mix. De ingebouwde plugins zijn geen VST-bestanden.
