# CLAUDE.md — Audio Upgrade Emmen

Instructies voor Claude Code bij het werken aan dit project.

## Met wie je werkt

Justus, eigenaar van Audio Upgrade Emmen. **Hij is relatief nieuw met coderen en GitHub.**

- Praat **Nederlands**. Ook in code-commentaar en commit-berichten.
- **Simpele taal.** Geen jargon zonder uitleg. Zeg "de map met de bestanden" in plaats van "de repository root".
- **Kort en precies.** Twee of drie zinnen per wijziging: wat is er veranderd en waarom. Geen code in het antwoord tenzij hij erom vraagt.
- Werkt soms vanaf het account van zijn broer Thijs.

## Wat je zelf mag doen

Justus heeft volledige vrijheid gegeven. Je hoeft niet te vragen voor:

- Siteteksten, koppen, FAQ's en SEO aanpassen
- Code, opmaak en techniek wijzigen
- Prijzen en pakketinhoud aanpassen
- Nieuwe modelpagina's toevoegen
- Committen **en** pushen naar GitHub

**Uitzondering die je wel altijd meldt:** noem elke prijswijziging expliciet in je samenvatting. Die raakt zijn omzet, dus die mag hij nooit per ongeluk over het hoofd zien.

**Uitzondering die je wel altijd vraagt:** de oude Squarespace-site aanpassen, en het domein (DNS) omzetten naar de nieuwe site. Die staan live voor klanten.

## Het bedrijf

Premium car audio, CarPlay-inbouw, DSP-tuning en akoestische deurdemping. Emmen, Drenthe. Uitsluitend op afspraak. Vanaf 1 september 2026 een eigen loods; adres volgt zodra de Google-verificatie rond is.

- Telefoon: +31 6 44 37 98 44 · info@audioupgradeemmen.nl
- WhatsApp: https://wa.me/message/RDCWOKTCKSPIF1
- KVK 96356723 · Btw NL005205204B66

Merken: Alpine, Pioneer, JL Audio, Musway, Gladen Mosconi, STEG.

## Mobiel is de site

**99% van de bezoekers zit op een telefoon (Android of iPhone).** Behandel de mobiele weergave dus niet als een afgeleide van desktop, maar als het hoofdontwerp. Controleer elke wijziging op 390px breed voordat je hem oplevert.

Vaste aandachtspunten:

- Geen horizontale overflow. Controleer met `document.documentElement.scrollWidth`.
- Zet `:hover`-effecten altijd in `@media (hover: hover)`. Op een telefoon blijft hover na een tik plakken, waardoor een knop er leeg of uitgeschakeld uitziet.
- Knoppen vullen op mobiel de breedte, zodat je ze met een duim raakt.
- De zwevende WhatsApp-knop rechtsonder is de belangrijkste conversieknop. Weghalen mag alleen als Justus dat vraagt.
- De kopbalk is sticky; houd `scroll-margin-top` in stand, anders verdwijnt de bovenkant van een sectie eronder.

## Schrijfstijl op de site

- **Aanspreekvorm: "je"**, nooit "u". Consequent op de hele site.
- Donker, premium, minimalistisch. Zelfverzekerd vakmanschap, "geen half werk".
- **Probleem eerst.** Begin bij wat er mis is met de auto, niet bij wat wij verkopen.
- Engels mag als premium-signaal (The OEM+ Executive, Plug & Play), maar nooit als sjabloontaal.
- Beloof niets wat niet waargemaakt kan worden. Geen verzonnen cijfers over hoeveel stiller iets wordt.

**Drie dingen nooit weghalen** — dit zijn de conversie-troeven:
1. Transparante all-in prijzen (incl. montage en btw)
2. "Stuur een foto van je dashboard via WhatsApp" als drempelloze CTA
3. 100% behoud van fabrieksgarantie

## Kleuren — één bron van waarheid

Alle kleuren staan in **`src/data/brand.js`**. Dat is de enige plek. `Base.astro` zet ze om naar CSS-variabelen, de rest van de site gebruikt alleen `var(--...)`.

| Kleur | Code | Waarvoor |
|---|---|---|
| Neon oranje | `#FF5E1F` | Signatuur: accenten, eyebrows, hoofdknoppen, scorebalken |
| Bijna wit | `#F5F5F5` | Koppen en belangrijke tekst |
| Grijs | `#878787` | Bodytekst en bijschriften |
| Donkergrijs | `#1A1A1A` | Afwisselende secties en kaarten |
| Bijna zwart | `#121212` | Ondergrond van de pagina |

**Nooit een losse kleurcode in een `.css` of `.astro` zetten.** Staat een kleur er niet bij, voeg hem dan toe in `brand.js` met een duidelijke naam. Lijnen zijn het grijs op lage dekking, geen zesde kleur.

Eén bewuste uitzondering: de kentekenplaat in de kenteken-check blijft de echte Nederlandse geel/blauw. Dat is herkenning, geen huisstijl — bezoekers moeten meteen zien dat daar hun kenteken in moet.

Controleren of er geen losse kleuren zijn ingeslopen:

```bash
grep -rnoE "#[0-9a-fA-F]{3,6}\b" src/ --include=*.css --include=*.astro
```

## De tekenstandaard — dit is de lat voor al het beeld

De posters voor het kantoor hebben de lat gelegd voor de hele site. Alles wat
getekend is moet daaraan voldoen: wat er al staat én alles wat erbij komt.
Dit is geen smaakkwestie maar een verkoopargument. Een klant die twijfelt
tussen appen en wegklikken, beslist mede op wat hij ziet. Een tekening die er
duur uitziet maakt het werk geloofwaardig; een tekening van blokjes maakt het
goedkoop, hoe goed het werk ook is.

**Waar het beeld staat:** `src/data/schets.js` (de doorkijktekening van de
auto), `src/components/PakketBeeld.astro` (het beeld bovenaan elke
pakketkaart), `src/components/PakketSchets.astro`, `AutoSchets.astro`,
`Golflijn.astro`. De posters zelf: `scripts/posters.mjs` — draaien met
`npm run posters`.

### De tien regels

1. **Eén bron voor de vorm.** Een tekening die op twee plekken gebruikt wordt
   staat in een gegevensbestand, niet in een component. De auto op de poster
   en de auto op de site komen uit hetzelfde bestand; verplaats je daar een
   speaker, dan verschuift hij op allebei. Twee keer natekenen betekent dat ze
   vroeg of laat iets anders vertellen.
2. **Geen rechthoeken.** Een auto heeft nergens een rechte hoek, een speaker
   ook niet. Alles is een pad met bochten. Een blokje met ronde hoeken ziet er
   altijd uit als een blokje met ronde hoeken.
3. **Spiegelen in plaats van twee keer tekenen.** Wat dubbel voorkomt teken je
   één keer, aan de rechterkant, en de linkerhelft rolt er automatisch uit
   (`spiegelPad`). Niets verraadt handwerk zo hard als een rechterstoel die
   drie eenheden lager staat dan de linker, en met het blote oog zie je dat
   niet — een test wel.
4. **Lijndiktes in lagen.** De omtrek het zwaarst, panelen en naden daaronder,
   detailwerk het lichtst. Daardoor leest de tekening in één oogopslag en
   verzuipt het detail niet.
5. **De taal van een werktekening.** Meetraster van één meter met een kwart
   meter fijn, hartlijn en aslijnen in streep-punt, maatvoering met pijlen,
   arcering waar een oppervlak behandeld wordt, en een stempel met wat je voor
   je hebt. Dat is wat een ontwerp van een ontwerp maakt in plaats van een
   plaatje.
6. **Maten komen uit de tekening zelf.** Nooit een getal intikken. De 1,82 m op
   de poster wordt uit de omtrek gerekend, dus er kan nooit iets anders op
   papier staan dan wat je ziet. Wat indicatief is, staat als indicatief in
   het stempel.
7. **Detail dat je oog herkent.** Buitenspiegels met glas, deurgrepen,
   ruitenwissers, koplampen, bandenspoor, stoelen met zijwangen en een
   hoofdsteun. Juist die kleinigheden maken het verschil tussen een schets en
   een tekening.
8. **Uitleg hoort bij het beeld.** Elk genummerd punt heeft een naam en een
   plek, in gewone taal. De uitleg komt naar het punt toe, niet in een lijst
   eronder. Een tekening die uitleg nodig heeft die er niet bij staat, is niet
   af.
9. **Kleuren uit `brand.js`, nooit los.** Ook in een SVG. En de tekening moet
   in de lichte én de donkere stand kloppen.
10. **Tests bewaken het.** Symmetrie, maten en de afstand tussen de bollen
    staan in `tests/data.test.js`. Die symmetrietest vond meteen wat hij moest
    vinden: het dak stond een eenheid scheef. Voeg je nieuw beeld toe, voeg dan
    de bewaking toe.

### Hoe je een bestaande tekening langs de lat legt

Vraag per tekening: zit er een rechthoek in? Is hij precies symmetrisch? Zijn
er lijndiktes of is alles even dik? Zou een klant zonder bijschrift snappen
wat hij ziet? Helpt dit beeld hem beslissen, of vult het alleen ruimte?

Is het antwoord ergens nee, dan is dat werk voor de eerstvolgende ronde.

## Dagelijkse onderhoudsronde

De site wordt onderhouden met een vaste ronde: scannen, verbeteren, uitbreiden.
Die draait elke ochtend automatisch (de taak "Dagelijkse ronde — website beter
maken" in de Claude-app) en is ook met de hand te starten: `Workflow` met
`{name: "dagelijkse-ronde"}`, de workflow staat in `.claude/workflows/`.

Vier brillen — tekenstandaard, conversie, vindbaarheid, en snelheid samen met
toegankelijkheid. Elke bevinding gaat eerst langs een tegenspreker die hem
probeert onderuit te halen voordat hij op de lijst komt. Dat voorkomt werk dat
ontstaat uit een verkeerde meting, en dat gebeurt vaker dan je denkt: kleuren,
maten en gewicht zijn alle drie makkelijk verkeerd te meten.

De regel bij elke ronde: **laat de site beter achter dan je hem aantrof, en
nooit slechter.** Bouwen, testen en controleren hoort bij de ronde, niet erna.

## Hoe het project in elkaar zit

Astro 5, statische site. Geen database, geen server.

```
src/data/site.js      Bedrijfsgegevens + de 5 pakketten met prijzen
src/data/models.js    De modelpagina's: 1 record = 1 pagina
src/pages/            De vaste pagina's
src/components/       Herbruikbare blokken (o.a. de kenteken-check)
src/layouts/Base.astro  Kop, voet en de SEO-tags van elke pagina
```

Nieuwe modelpagina toevoegen = één record toevoegen aan `models.js`. De pagina wordt automatisch gebouwd.

### De prijs van een offerte bepalen

```bash
npm run prijs -- --uren 8 pico6-8 gs10-slim kabelset-dsp
```

Dit geeft de inkoop, allebei de ondergrenzen (uurtarief en marge-eis) en het
bedrag dat er op de offerte mag staan. Met `--prijs 1595` erbij toetst het een
bedrag dat je al in gedachten hebt, en `--controle` kijkt na of de uitkomsten
nog gelijk zijn aan die van de offertes die al verstuurd zijn.

**De bedragen zelf staan niet in deze map.** Inkoopprijzen, kortingen, uurtarief
en marge-eis staan in `prijsinstellingen.json`, en dat bestand gaat net als het
rekeningnummer niet mee naar GitHub — deze map staat openbaar.
`prijsinstellingen.voorbeeld.json` laat de vorm zien met verzonnen bedragen.

### Een offerte-pdf maken

```bash
npm run offerte -- --invoer offerte.voorbeeld.json --uit /mnt/project-files/offertes
```

Je schrijft één invulblad met de bedragen zoals de klant ze leest (inclusief btw)
en het script doet de rest: terugrekenen naar exclusief btw, weigeren als een
bedrag door de afronding een cent verschuift (met een voorstel voor de splitsing),
de aanbetalingszin met de echte bedragen erin, controleren dat het totaal klopt
met wat je hebt afgesproken, en de pdf de naam geven met het offertenummer en het
kenteken erin. `offerte.voorbeeld.json` laat zien hoe zo'n invulblad eruitziet.

**De inbouwtijd staat op elke offerte.** Een grote klus duurt minimaal twee
werkdagen, en de klant moet dat vooraf weten. Dat geldt alleen voor de grote
klussen: CarPlay en ander klein werk houden hun eigen tijd. Bij een pakket van
de site vult het script de tijd zelf in (`inbouwduur` en `grooteKlus` in
`src/data/site.js`). Bij ander werk vul je `inbouwduur` in, anders stopt het
script. Zet de duur nooit in de opmerking: twee tijden op één blad levert een
teleurgestelde klant op.

### WhatsApp-berichten ophalen

```bash
npm run whatsapp -- --map /mnt/project-files/whatsapp
```

Haalt nieuwe berichten op bij de WhatsApp-ontvanger (map `whatsapp-ontvanger/`)
en zet ze per persoon in een gesprek, in de vorm van een WhatsApp-export. Alleen
regels die beginnen met `[tijd] Justus:` zijn van Justus zelf; bij anderen begint
de regel met het telefoonnummer (`[tijd] +316… (naam):`), en ingesprongen regels
horen bij het bericht erboven. Een naam kiest de afzender zelf, dus ga bij wie
iemand is uit van het nummer.

De ontvanger kan **niets versturen**, en dat moet zo blijven: berichten stuurt
Justus zelf. Zet de API-sleutel van 360dialog (die wél kan versturen) dus
**nooit** in GitHub, Cloudflare, de omgeving van Claude of deze map. Hoe de
ontvanger werkt en hoe je hem aanzet staat in `whatsapp-ontvanger/LEESMIJ.md`.

Commando's:

```bash
npm run dev
```

```bash
npm run build
```

```bash
npm test
```

## De kenteken-check — lees dit voor je iets wijzigt

De widget vraagt het kenteken op bij de gratis open data van de RDW en stuurt de bezoeker naar de juiste modelpagina.

**De valkuil:** de RDW schrijft modelnamen niet zoals mensen praten.

| Wat mensen zeggen | Wat er in de RDW staat |
|---|---|
| BMW 3-serie | `3ER REIHE`, `320I`, `318I`, `330E` |
| Mercedes C-klasse | `C 180`, `C 180 KOMPRESSOR` |
| Audi A3 | `A3 SPORTBACK`, `AUDI A3` |
| Tesla Model 3 | `MODEL 3`, `Model 3`, `MODEL3` |

Daarom staan er patronen (`matchers`) in `src/data/modellen/<merk>.js` in plaats van gewone modelnamen. **Wijzig die patronen nooit zonder daarna `npm test` te draaien.** De gevallen staan in `tests/gevallen.js` en letten er vooral op dat er niets vérkeerd matcht — een Mercedes CLA mag geen C-klasse worden, een BMW iX3 geen 3-serie.

## SEO-regels

- Elke paginatitel eindigt op ` | Audio Upgrade Emmen`. **Let op:** op Squarespace werd die naam er automatisch achter geplakt, in Astro niet. Vergeet hem dus niet.
- Elke modelpagina heeft **eigen** tekst. Nooit een sjabloon waarin alleen de modelnaam verschilt — dat rankt niet en leest als spam.
- FAQ's per model verschillend houden, ook als de vraag lijkt op die van een ander model.

## Werkwijze

- **Verifieer je eigen werk** voordat je iets oplevert: build draaien, tests draaien, links controleren. Vraag Justus niet om te testen of iets werkt.
- De oude Squarespace-site blijft gewoon draaien tot de nieuwe klaar is. Niet aanraken.
- Nieuwe site eerst als preview. Pas als Justus tevreden is gaat het domein om, met 301-redirects van alle oude adressen (ook `/store/p/…`).
- Foto's: nu deels stockbeeld. Vervangen door eigen werkfoto's zodra Justus die aanlevert — dat scoort beter bij klanten én in Google.
