# Lumen – projeksjonsmapping for konserter

Lumen projiserer innhold presist på fysiske objekter som kors, vegger og vinduer. Mappingen kan finjusteres fra mobilen mens du står ved objektet. Alt kjører lokalt og fungerer uten internett.

## Kom i gang

```bash
npm install
npm start          # starter desktop-appen (Electron)
```

Kontrollvinduet åpnes på skjermen din. Er en prosjektor koblet til, åpnes utgangen automatisk i fullskjerm på den. Du kan også velge skjerm under **Utgang** øverst.

Bygg installerbar app (dmg/exe/AppImage): `npm i -D electron-builder && npm run dist`.

Uten Electron (f.eks. for testing): `npm run headless`. Åpne deretter `http://127.0.0.1:7400/control` og `…/output` i Chrome.

## Arbeidsflyt på konsert

1. **Lag flater:** Firkant (perspektiv-warp med fire hjørner), Polygon (fri form) eller Mesh (rutenett for buede flater).
2. **Treff objektet:** Velg **Rutenett**, **Hvit** eller **Kontur** øverst. Det vises på prosjektoren. Dra hjørnene til de treffer objektet. Et rødt trådkors på prosjektoren viser hvilket punkt som er valgt.
3. **Finjuster fra mobilen:** Trykk **Mobil**, skann QR-koden og skriv inn PIN-koden. Velg flate og punkt, og flytt med touchpad-feltet eller pilene (Fin/Middels/Grov). Forstørrelsesglasset zoomer inn på punktet.
4. **Masker:** Legg til Kors, Sirkel, Rektangel eller Fri form. Velg «Vis kun innenfor» (f.eks. bare korset) eller «Skjul innenfor» (f.eks. vindusrammer). Myk kant gir feathering. Maskene følger warpen.
5. **Innhold:** Velg en generator (Røyk, Flytende blekk, Partikler, Bølger, Nordlys, Støygradient, Lysstråler, Puls) med palett og sliders. Du kan også dra inn bilder og video (jpg, png, mp4, mov), rett på en flate eller i Media-panelet.
6. **Cues:** Sett opp innholdet og trykk **Lagre cue**. Under konserten trykker du **GO** (eller mellomrom) for myk krysstoning til neste cue. Hver cue har sin egen overgangstid.
7. **BLACKOUT** er alltid tilgjengelig: øverst til høyre, på mobilen og med ⌘/Ctrl+B.

## Julekonsert-mal

Under **Prosjekt** ligger «Mal – Julekonsert». Den har tre flater (Bakvegg, Alterkors med korsmaske, Vindu som mesh) og sju cues:
Før konserten · Advent · O helga natt · Stille natt · Deilig er jorden · Glade jul · Etterspill.
Åpne malen, flytt hjørnene så de passer kirkerommet ditt, og lagre den under et nytt navn med **Lagre som**.
Juledelen av generator-listen har Snøfall, Betlehemsstjerne, Stearinlys, Julelys og Glassmaleri. Det finnes også seks julepaletter
(Julerød, Grantre, Vinternatt, Stearinlys, Advent og Julefarger).

## Lag med AI

Velg en flate med Generator som innhold. Skriv hva du vil se i boksen **✦ Lag med AI**, for eksempel «rolig snøfall foran en stor, varm stjerne», og trykk **Lag ny generator** (eller Ctrl+Enter).
Claude skriver da en ny shader. Det tar vanligvis 20–60 sekunder. Lumen tester shaderen før den tas i bruk, og hvis den har feil, ber Lumen Claude rette den automatisk.
Med en AI-generator valgt kan du skrive en endring, for eksempel «tregere og mer blått», og trykke **Juster**.
AI-generatorene lagres i prosjektet og trenger ikke internett når de først er laget.

Dette krever en API-nøkkel fra console.anthropic.com. Prisen er noen øre per generator.
Lim nøkkelen inn i AI-boksen første gang. Den lagres bare lokalt i `settings.json` og sendes aldri til mobilen.
Du kan også la være å lime inn nøkkelen: sett heller miljøvariabelen `ANTHROPIC_API_KEY`, eller logg inn med `ant auth login` før du starter Lumen.

## Hurtigtaster (kontrollvindu)

| Tast | Funksjon |
|---|---|
| Piltaster | Flytt valgt punkt 1 px (⇧ = 10 px, ⌥/Alt = 0,1 px) |
| ⌘/Ctrl + piltaster | Flytt hele flaten |
| Tab / ⇧Tab | Neste/forrige punkt |
| ⇧ + dra | Finjustering (10× saktere), uten snapping |
| ⌥/Alt + dra | Dra uten snapping |
| Dobbeltklikk på kant | Nytt punkt (polygon/maske) |
| Høyreklikk / Delete på punkt | Slett punkt (polygon/maske) |
| F / ⇧F eller 0 | Zoom på punkt / tilpass visning |
| Mellomrom | GO (neste cue) |
| ⌘/Ctrl+Z, ⇧⌘Z | Angre / gjør om |
| ⌘/Ctrl+D | Dupliser flate |
| ⌘/Ctrl+B | Blackout |
| Esc | Avslutt maskeredigering |

## Lagring og sikkerhet

- Alt autolagres fortløpende med atomisk skriving og en reservekopi. Etter et krasj gjenopprettes siste økt automatisk.
- Prosjekter lagres under **Prosjekt → Lagre som**. Det åpne prosjektet oppdateres automatisk.
- Data ligger i appens brukermappe (`…/Lumen/data`): `autosave.json`, `projects/`, `media/` og `settings.json` (PIN og valgt skjerm).
- Mobilen må oppgi PIN. Etter fem feil forsøk låses den i 30 sekunder. Kontroll, utgang, media og opplasting er bare tilgjengelig fra maskinen selv (127.0.0.1).
- Utgangen lastes automatisk inn på nytt hvis den krasjer eller henger. Skjermsparer og dvale blokkeres mens Lumen kjører.

## Arkitektur

```
electron/main.js     Vinduer: kontroll + fullskjerm-utgang på valgt skjerm, krasjgjenoppretting
server/core.js       Kjerne: autoritativ tilstand, angre/gjør om, autolagring, HTTP + WebSocket, PIN, QR
shared/model.js      Datamodell og reducer (deles av server og klienter)
shared/geometry.js   Homografi, Catmull-Rom-mesh, triangulering, mapping og invers mapping
web/common/          WebGL2-renderer (brukes av både utgang og forhåndsvisning), GLSL-generatorer
web/control/         Kontrollvinduet
web/output/          Prosjektorutgangen (kun bilde, ingen UI) + lydanalyse
web/mobile/          Mobil fjernkontroll (ren nettside, ingen installasjon)
```

- **Quad** bruker perspektivkorrekt homografi (homogene klippkoordinater, så teksturen ikke «knekker» på diagonalen).
- **Mesh** interpoleres bikubisk (Catmull-Rom) gjennom kontrollpunktene.
- **Masker** er polygoner i flatens uv-rom, rendret til en alfatekstur.
- Generatorene rendres til egne teksturer med adaptiv oppløsning: utgangen senker kvaliteten automatisk hvis bildefrekvensen faller under 60 fps. Forhåndsvisningen begrenses til 30 fps når en utgang er åpen.

## Tekst på flaten
Velg en flate og trykk **Tekst** under Innhold, f.eks. for «VIPS: 123 456». Enter gir ny linje,
og teksten tilpasses flaten automatisk. Velg skrift (moderne/klassisk), tykkelse, justering, størrelse,
glød, farge og eventuelt bakgrunn. Uten bakgrunn kan tekstflaten ligge oppå en annen flate med
generator eller video – legg den øverst i listen over flater. Teksten lagres i cues som alt annet innhold.

## Video

Lumen sjekker alle videoer du legger inn. Videoer som er tunge å spille av, gjøres automatisk om til lett H.264 i projektorens oppløsning (vanligvis 1920×1080). Det gjelder:
- 4K-video
- HEVC/H.265 (vanlig fra iPhone)
- ProRes
- 10-bit-video
- svært høy bitrate
- mer enn 60 bilder i sekundet

Fremdriften vises på mediekortet. Videoen kan brukes mens den optimaliseres, og byttes ut av seg selv når den er ferdig.
Videoer som allerede ligger i prosjektet, sjekkes også når du starter Lumen.

Tips for jevnest mulig avspilling:
- Lukk andre tunge programmer under forestillingen.
- På bærbar PC: koble til strøm og velg strømmodus «Beste ytelse».
- Hvis maskinen har to skjermkort: gi Lumen det kraftige skjermkortet i Windows-innstillingene (System → Skjerm → Grafikk).

## Beta, tilbakemelding og oppdateringer

- **Versjon og beta:** Versjonsnummeret og «BETA» står øverst til venstre. Klikk der for å se detaljer og om det finnes en oppdatering.
- **Tilbakemelding:** Med knappen «Tilbakemelding» velger du Feil, Ønske eller Ros/annet og skriver fritt. Lumen lager en ferdig utfylt e-post, med teknisk info om du vil. Har du ikke e-postprogram, trykker du «Kopier tekst» og limer inn i Gmail eller Outlook. En kopi lagres også i `tilbakemeldinger/` i datamappen.
- **Automatiske oppdateringer:** Installert Lumen ser etter ny versjon ved oppstart og hver fjerde time. Den nye versjonen lastes ned i bakgrunnen og installeres når du lukker Lumen. Lumen starter aldri på nytt av seg selv. Vil du oppdatere med en gang, klikker du versjonsnummeret og så «Oppdater nå».

### Slik lager du en ny versjon
1. Øk `version` i `package.json`, for eksempel fra 0.4.0 til 0.4.1.
2. Commit og push til `main`.
3. GitHub Actions ser at versjonen er ny. Den bygger Windows-installasjonsprogrammet og publiserer det under Releases med taggen `v0.4.1`. Alle som har Lumen installert, får oppdateringen av seg selv.

## Mac
Last ned riktig fil fra [siste versjon](https://github.com/andresentrygve-lgtm/lumen/releases/latest):
**Lumen-x.y.z-mac-arm64.dmg** for Mac med Apple-chip (M1 og nyere), **…-mac-x64.dmg** for Intel-Mac.
Åpne filen og dra Lumen til Programmer.

Appen er ikke signert med en Apple-utviklerkonto. Første gang sier macOS at utvikleren ikke kan bekreftes:
gå til Systeminnstillinger → Personvern og sikkerhet og trykk «Åpne likevel». Står det at appen er «skadet»,
kjør `xattr -cr /Applications/Lumen.app` i Terminal. Mac-versjonen oppdaterer seg ikke selv; den sier fra
når en ny versjon er ute og lenker til nedlastingen. Mikrofontilgang spørres om første gang du bruker lyd.

## Merknader

- **Video:** H.264 i .mp4 eller .mov fungerer overalt. ProRes og HEVC i .mov støttes ikke av Chromium; eksporter til H.264.
- **Lyd:** Lydreaktivitet analyseres i utgangsvinduet. Slå på under **Lyd** og velg inngang. Hver flate har en «Lydreaktiv»-slider.
- Mobil og maskin må være på samme nettverk. Konsertlokalets eget Wi-Fi eller en enkel ruter uten internett holder.
