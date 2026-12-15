/**
 * ==========================================================================
 * HEADROOM ZONDER BEREIK
 * ==========================================================================
 *
 * WAAROM DIT BESTAAT
 * Headroom staat op het beginscherm met een eigen icoon en opent zonder
 * adresbalk: het voelt als een app. Maar het ís een webpagina, en die moet
 * elke keer opnieuw worden opgehaald. Nagespeeld met de verbinding uit:
 *
 *   met verbinding      het hele scherm, de bewaarde offerte erbij
 *   zonder verbinding   ERR_INTERNET_DISCONNECTED — de foutpagina van de
 *                       browser, nul tekens van Headroom
 *
 * Je offertes stonden nog gewoon in de opslag, maar je kon er niet bij. In
 * een loods van staal, in een parkeerkelder of bij een klant op de oprit is
 * dat precies het moment dat je ze nodig hebt. En omdat het als een app
 * opent, is de eerste gedachte niet "geen bereik" maar "mijn offertes zijn
 * weg".
 *
 * WAT DIT BESTAND DOET
 * Het bewaart de bestanden van de app zodra je ze één keer met verbinding
 * hebt geopend: de pagina zelf, de opmaak, het script, de lettertypen en de
 * iconen. Is er daarna geen verbinding, dan komen ze uit die kopie.
 *
 * EERST HET NET, DAN DE KOPIE — EN NIET ANDERSOM
 * Met verbinding haalt hij de pagina altijd vers op. Dat is hier belangrijker
 * dan snelheid: een werkbak die een oude versie van zichzelf laat zien terwijl
 * er een nieuwe staat, is erger dan een halve seconde wachten. Wél met een
 * wekker van vier seconden erop. In een loods heb je zelden geen bereik maar
 * vaak slecht bereik, en dan blijft het ophalen anders hangen terwijl de
 * kopie klaarstaat.
 *
 * WAT HIJ MET RUST LAAT
 * Alleen de bestanden van Headroom. De RDW, Google en WhatsApp gaan er niet
 * doorheen: die horen gewoon te mislukken als er geen verbinding is, en daar
 * is de app al op gebouwd (het kentekenveld zegt zelf dat het niet lukte).
 * De gewone website ook niet: wie alleen de site bezoekt installeert dit
 * bestand niet eens, want het wordt alleen vanaf Headroom aangemeld.
 *
 * WAAROM HIER EN NIET IN public/
 * Zo komen de paden uit pad(). Op de voorbeeldsite staat alles in een submap,
 * en een handgeschreven bestand zou daar naar de verkeerde plek wijzen —
 * precies de reden die ook bij headroom-manifest.json.js staat.
 */
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pad } from '../lib/pad.js';
import { APP } from '../data/app.js';

export async function GET() {
  const PAGINA = pad(APP.pad);
  /* De mappen met bestanden die bij de app horen. _astro is waar Astro de
     opmaak en het script neerzet, met een eigen naam per versie. */
  const MAPPEN = [pad('/_astro/'), pad('/fonts/')];
  /**
   * De lettertypen staan niet in de pagina maar in de opmaak (@font-face),
   * dus die vinden we niet terug door de pagina te lezen. Hier opsommen dus,
   * en wél door de map uit te lezen: zet er iemand een vierde bestand bij,
   * dan gaat dat vanzelf mee in plaats van dat het stilletjes ontbreekt.
   */
  const LETTERS = readdirSync(fileURLToPath(new URL('../../public/fonts', import.meta.url)))
    .filter((naam) => naam.endsWith('.woff2'))
    .map((naam) => pad(`/fonts/${naam}`));

  const LOSSE = [
    PAGINA,
    pad('/headroom-manifest.json'),
    pad('/favicon.svg'),
    pad('/apple-touch-icon.png'),
    pad('/icon-192.png'),
    ...LETTERS,
  ];

  const sw = `/* Gemaakt door src/pages/headroom-sw.js.js — niet met de hand aanpassen. */
const KAST = ${JSON.stringify(APP.kopieNaam)};
const PAGINA = ${JSON.stringify(PAGINA)};
const MAPPEN = ${JSON.stringify(MAPPEN)};
const LOSSE = ${JSON.stringify(LOSSE)};
const WEKKER_MS = 4000;

/**
 * Bij het aanmelden meteen de bestanden ophalen die de app nodig heeft.
 *
 * Zonder dit stapje werkt de kopie pas vanaf de tweede keer dat je de app
 * opent: de eerste keer zijn de bestanden al opgehaald voordat dit hulpje
 * het stuur overneemt. De namen van het script en de opmaak veranderen per
 * versie, dus die halen we uit de pagina zelf.
 *
 * Lukt het niet, dan gaat het aanmelden gewoon door. Een hulpje dat zichzelf
 * niet installeert omdat één bestand hapert is erger dan een kopie die pas
 * de volgende keer compleet is.
 */
self.addEventListener('install', (gebeurtenis) => {
  self.skipWaiting();
  gebeurtenis.waitUntil((async () => {
    try {
      const kast = await caches.open(KAST);
      const blad = await fetch(PAGINA, { cache: 'reload' });
      if (!blad.ok) return;
      const html = await blad.clone().text();
      await kast.put(PAGINA, blad);
      /* Alles waar de pagina zelf naar verwijst binnen onze eigen mappen. */
      const adressen = new Set(LOSSE.filter((a) => a !== PAGINA));
      for (const treffer of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
        const adres = treffer[1];
        if (MAPPEN.some((map) => adres.startsWith(map))) adressen.add(adres);
      }
      await Promise.all([...adressen].map((adres) =>
        kast.add(adres).catch(() => { /* dit ene bestand dan niet */ })));
    } catch (geenNet) {
      /* Geen verbinding tijdens het aanmelden. Dan vult de kopie zich vanzelf
         zodra je de app met bereik opent. */
    }
  })());
});

self.addEventListener('activate', (gebeurtenis) => {
  gebeurtenis.waitUntil((async () => {
    /* Kopieën van een vorige opzet opruimen, zodat er niet eindeloos
       bestanden blijven staan die niemand meer opvraagt. */
    for (const naam of await caches.keys()) {
      if (naam.startsWith('headroom-') && naam !== KAST) await caches.delete(naam);
    }
    await self.clients.claim();
  })());
});

/** Hoort dit verzoek bij de app zelf? */
function vanDeApp(url) {
  if (url.origin !== self.location.origin) return false;
  if (LOSSE.includes(url.pathname)) return true;
  return MAPPEN.some((map) => url.pathname.startsWith(map));
}

/* Ophalen met een wekker erop: duurt het te lang, dan pakken we de kopie. */
function metWekker(verzoek) {
  return new Promise((klaar, mislukt) => {
    const tijd = setTimeout(() => mislukt(new Error('te traag')), WEKKER_MS);
    fetch(verzoek).then(
      (antwoord) => { clearTimeout(tijd); klaar(antwoord); },
      (fout) => { clearTimeout(tijd); mislukt(fout); }
    );
  });
}

self.addEventListener('fetch', (gebeurtenis) => {
  const verzoek = gebeurtenis.request;
  if (verzoek.method !== 'GET') return;
  const url = new URL(verzoek.url);
  if (!vanDeApp(url)) return;

  gebeurtenis.respondWith((async () => {
    try {
      const antwoord = await metWekker(verzoek);
      /* Alleen een geslaagd antwoord van onszelf bewaren. Een foutpagina of
         een half antwoord in de kast zetten is erger dan niets bewaren. */
      if (antwoord && antwoord.ok && antwoord.type === 'basic') {
        const kast = await caches.open(KAST);
        await kast.put(verzoek, antwoord.clone());
      }
      return antwoord;
    } catch (geenNet) {
      const kopie = await caches.match(verzoek, { ignoreSearch: true });
      if (kopie) return kopie;
      /* Een adres met ?tab=agenda erachter is dezelfde pagina. Komt er niets
         uit de kast, dan is de pagina zelf nog een redelijke laatste kans. */
      if (verzoek.mode === 'navigate') {
        const blad = await caches.match(PAGINA, { ignoreSearch: true });
        if (blad) return blad;
      }
      throw geenNet;
    }
  })());
});
`;

  /**
   * Geen extra kopregels. Een service worker mag standaard zijn eigen map
   * bedienen, en dit bestand staat precies in de map waar de app in staat —
   * op het eigen domein de wortel, op de voorbeeldsite de submap. Dat is
   * precies wat er nodig is voor /_astro en /fonts. Kopregels zouden hier
   * sowieso niets doen: de gebouwde site is een stapel bestanden zonder
   * server, dus die bepaalt de host en niet wij.
   */
  return new Response(sw, {
    headers: { 'content-type': 'text/javascript; charset=utf-8' },
  });
}
