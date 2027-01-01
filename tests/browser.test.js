/**
 * De site in een echte browser, precies zoals een bezoeker hem krijgt.
 *
 * De RDW wordt hier NAGEBOOTST. Dat is met opzet: een test die het internet
 * op moet, faalt vroeg of laat door iets waar wij niets aan kunnen doen. Nu
 * kunnen we bovendien dingen afdwingen die in het echt zeldzaam zijn — een
 * server die plat ligt, een kenteken dat niet bestaat, of een merknaam met
 * kwaadaardige code erin.
 *
 * Draaien:  npm run test:browser   (bouwt zelf, geen server nodig)
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { join, extname, relative } from 'node:path';
import { chromium } from 'playwright';
import { APP } from '../src/data/app.js';
import { ARTIKEL_PRIJSAFSPRAAK } from '../src/data/juridisch.js';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));

/**
 * Een piepklein servertje voor de gebouwde site.
 *
 * Waarom niet gewoon file:// gebruiken: de site verwijst naar /_astro/... en
 * /upgrades met een schuine streep vooraan. Onder file:// wijst dat naar de
 * wortel van de harde schijf, dus dan laadt het opmaakbestand niet en werkt
 * geen enkele doorverwijzing. Bovendien weigert de browser modules te laden
 * vanaf een bestandspad. Over http klopt alles wél.
 */
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
};

let server;
let basis = '';

function startServer() {
  return new Promise((klaar) => {
    server = createServer((verzoek, antwoord) => {
      let pad = decodeURIComponent(new URL(verzoek.url, 'http://x').pathname);
      if (pad.endsWith('/')) pad += 'index.html';
      let bestand = join(DIST, pad);
      // De site wordt gebouwd als losse bestanden: /upgrades -> upgrades.html.
      // Let op de mapcontrole: /audio-upgrade bestaat óók als MAP (met de
      // modelpagina's erin). Zonder die controle probeert de server die map
      // te lezen, blijft het verzoek hangen en loopt elke test in een limiet.
      if (!extname(bestand) && (!existsSync(bestand) || statSync(bestand).isDirectory())) {
        bestand += '.html';
      }
      if (!existsSync(bestand) || statSync(bestand).isDirectory()) {
        antwoord.writeHead(404).end('niet gevonden');
        return;
      }
      antwoord.writeHead(200, { 'content-type': TYPES[extname(bestand)] || 'application/octet-stream' });
      antwoord.end(readFileSync(bestand));
    });
    server.listen(0, '127.0.0.1', () => {
      basis = `http://127.0.0.1:${server.address().port}`;
      klaar();
    });
  });
}

const paginaUrl = (pad) => `${basis}/${pad}`;

/**
 * Een datum een aantal dagen vanaf vandaag, als YYYY-MM-DD.
 *
 * Bewust niet via toISOString(): dat geeft de datum in Greenwich, en die loopt
 * hier tussen middernacht en twee uur 's nachts een dag achter. Een test die
 * "morgen" invulde kreeg dan vandaag, en viel om — maar alleen als je hem 's
 * nachts draaide. Dat is het soort test dat je een ochtend kost.
 */
const overDagen = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const twee = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${twee(d.getMonth() + 1)}-${twee(d.getDate())}`;
};

const RDW_VOERTUIG = 'https://opendata.rdw.nl/resource/m9d7-ebf2.json*';
const RDW_BRANDSTOF = 'https://opendata.rdw.nl/resource/8ys7-d773.json*';

const SAAB = [{
  kenteken: '92DJHG',
  voertuigsoort: 'Personenauto',
  merk: 'SAAB',
  handelsbenaming: 'SAAB 9-3',
  inrichting: 'hatchback',
  eerste_kleur: 'BLAUW',
  datum_eerste_toelating: '19990906',
  aantal_zitplaatsen: '5',
  aantal_deuren: '4',
}];

const ONBEKEND_MERK = [{
  ...SAAB[0],
  merk: 'PROTON',
  handelsbenaming: 'SAVVY',
}];

let browser;
before(async () => {
  if (!existsSync(DIST)) return;
  await startServer();
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  server?.close();
});

/**
 * Opent een pagina met een nagebootste RDW.
 * `voertuig` en `brandstof` mogen ook een status zijn: { status: 500 }.
 */
/**
 * EEN VASTE DAG VOOR TESTS DIE OVER DE KALENDER GAAN.
 *
 * Een paar tests leggen een jaartal vast: de leeftijd van een auto van 1999,
 * en het offertenummer dat de app zelf maakt. Die gingen op 1 januari 2027
 * allemaal tegelijk om: "27 jaar oud" werd 28, en 2026-001 werd 2027-001.
 *
 * Dat is geen fout in de app — die rekent goed — maar in de test, die de
 * uitkomst aan de echte kalender ophing. Een test die één keer per jaar omvalt
 * is geen bewaking: hij gaat juist af op het moment dat niemand kijkt.
 *
 * Daarom krijgen die tests een vaste dag. Dan blijft de verwachting kloppen en
 * controleren ze nog steeds echt of de app goed rekent, alleen op een dag die
 * wij kiezen in plaats van de dag van vandaag.
 */
const VASTE_DAG = new Date('2026-11-15T10:00:00');

async function open(pad, { voertuig = SAAB, brandstof = [{ brandstof_omschrijving: 'Benzine' }], klok = null } = {}) {
  const pagina = await browser.newPage();
  if (klok) await pagina.clock.install({ time: klok });
  const antwoord = (data) => (route) =>
    data && data.status
      ? route.fulfill({ status: data.status, body: 'stuk' })
      : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });

  await pagina.route(RDW_VOERTUIG, antwoord(voertuig));
  await pagina.route(RDW_BRANDSTOF, antwoord(brandstof));
  await pagina.goto(paginaUrl(pad));
  return pagina;
}

const alsGebouwd = { skip: existsSync(DIST) ? false : 'nog niet gebouwd — draai npm run build' };

/**
 * WACHTEN TOT EEN DOORSTUUR ECHT GELAND IS.
 *
 * Drie adressen sturen door: /werkbak en /deck naar /headroom met een
 * meta-refresh, en /headroom zet zelf het tabblad in het adres (dat is
 * `history.replaceState`, dus dat springt niet).
 *
 * Eerder wachtte deze test tot het adres twee keer hetzelfde was, met 90 ms
 * ertussen. Dat is niet genoeg: een meta-refresh begint meteen, maar het adres
 * verandert pas als de doelpagina binnen is. Duurt dat langer dan die 90 ms —
 * en op een drukke bouwmachine duurt het langer — dan ziet de lus twee keer
 * het oude adres, stopt hij, en valt het venster daarna alsnog onder je handen
 * weg: "Execution context was destroyed". Dat is op 28 december één keer
 * gebeurd, bij een test die er verder niets mee te maken had.
 *
 * Dus kijken we nu of er een meta-refresh in de pagina staat, en zo ja, waar
 * hij heen wijst, en wachten we tot we daar zijn. Geen gok meer over hoe lang
 * iets mag duren.
 */
async function landVoorbijDoorstuur(pagina) {
  const doel = await pagina
    .evaluate(() => {
      const m = document.querySelector('meta[http-equiv="refresh" i]');
      const t = (m?.getAttribute('content') || '').match(/url=(.+)$/i)?.[1]?.trim();
      return t ? new URL(t, location.href).href : null;
    })
    /* Sprong hij al tijdens het kijken, dan zijn we er al. */
    .catch(() => null);
  if (doel) {
    await pagina.waitForURL((u) => u.href.startsWith(doel.split('#')[0]), { timeout: 15000 });
  }
  await pagina.waitForLoadState('domcontentloaded');
  /* Wachten tot de letters er zijn: zolang de terugvalletter nog in gebruik
     is, meet je een andere breedte dan de bezoeker uiteindelijk ziet. */
  await metVensterGeduld(pagina, () => pagina.evaluate(() => document.fonts.ready));
}

/**
 * Nog één keer proberen als het venster onder je handen wegviel.
 *
 * Het vangnet onder het wachten hierboven: welke sprong dan ook, de meting is
 * daarna gewoon opnieuw te doen op de pagina waar je bent beland. Alleen deze
 * ene fout wordt opgevangen — een echte fout in de app moet gewoon omvallen.
 */
async function metVensterGeduld(pagina, doen) {
  try {
    return await doen();
  } catch (fout) {
    if (!/Execution context was destroyed|Target closed|frame was detached/i.test(String(fout))) throw fout;
    await pagina.waitForLoadState('domcontentloaded');
    return doen();
  }
}


describe('de kenteken-check op de homepage', alsGebouwd, () => {
  test('een bekend model stuurt door naar zijn eigen pagina', async () => {
    const p = await open('');
    await p.fill('#kenteken-input', '92DJHG');
    await p.click('#kenteken-form button[type=submit]');
    await p.waitForFunction(() => location.href.includes('/audio-upgrade/'), null, { timeout: 5000 });
    assert.match(p.url(), /saab-9-3/);
    await p.close();
  });

  test('een onbekend model stuurt door naar de upgradepagina in plaats van doodlopend', async () => {
    const p = await open('', { voertuig: ONBEKEND_MERK });
    await p.fill('#kenteken-input', '92DJHG');
    await p.click('#kenteken-form button[type=submit]');
    await p.waitForFunction(() => location.href.includes('/upgrades'), null, { timeout: 5000 });
    await p.close();
  });

  test('het kenteken wordt onthouden voor de volgende pagina', async () => {
    const p = await open('');
    await p.fill('#kenteken-input', '92-dj-hg');
    await p.click('#kenteken-form button[type=submit]');
    await p.waitForFunction(() => sessionStorage.getItem('aue-auto'), null, { timeout: 5000 });
    const bewaard = JSON.parse(await p.evaluate(() => sessionStorage.getItem('aue-auto')));
    assert.equal(bewaard.kenteken, '92DJHG', 'streepjes horen eraf te gaan');
    assert.equal(bewaard.slug, 'saab-9-3');
    await p.close();
  });

  test('een te kort kenteken geeft een nette melding en gaat nergens heen', async () => {
    const p = await open('');
    await p.fill('#kenteken-input', '12AB');
    await p.click('#kenteken-form button[type=submit]');
    await p.waitForFunction(() => document.getElementById('kenteken-result').textContent.trim(), null, { timeout: 3000 });
    const melding = await p.textContent('#kenteken-result');
    assert.match(melding, /geldig kenteken/i);
    assert.doesNotMatch(p.url(), /audio-upgrade|upgrades/, 'er is toch doorgestuurd');
    await p.close();
  });

  test('een onbekend kenteken geeft een melding met een uitweg', async () => {
    const p = await open('', { voertuig: [] });
    await p.fill('#kenteken-input', '99XX99');
    await p.click('#kenteken-form button[type=submit]');
    await p.waitForFunction(() => /niet gevonden/i.test(document.getElementById('kenteken-result').textContent), null, { timeout: 5000 });
    assert.ok(await p.$('#kenteken-result a[href*="wa.me"]'), 'geen WhatsApp-uitweg geboden');
    await p.close();
  });

  test('een RDW die plat ligt breekt de pagina niet', async () => {
    const p = await open('', { voertuig: { status: 503 } });
    const fouten = [];
    p.on('pageerror', (e) => fouten.push(e.message));
    await p.fill('#kenteken-input', '92DJHG');
    await p.click('#kenteken-form button[type=submit]');
    await p.waitForFunction(() => /niet bereikbaar|niet gevonden/i.test(document.getElementById('kenteken-result').textContent), null, { timeout: 5000 });
    assert.deepEqual(fouten, [], 'de pagina gooide een fout');
    await p.close();
  });

  test('RDW-tekst wordt nooit als code uitgevoerd', async () => {
    // Wij bepalen niet wat er in de RDW staat. Zou daar ooit iets met een
    // scripttag in staan, dan mag dat nooit in onze pagina belanden.
    const gemeen = [{ ...SAAB[0], merk: 'X<img src=x onerror="window.GEHACKT=1">', handelsbenaming: 'Y' }];
    const p = await open('', { voertuig: gemeen });
    await p.fill('#kenteken-input', '92DJHG');
    await p.click('#kenteken-form button[type=submit]');
    await p.waitForTimeout(600);
    assert.equal(await p.evaluate(() => window.GEHACKT), undefined);
    await p.close();
  });
});

describe('de upgradepagina', alsGebouwd, () => {
  test('toont de auto, het kenteken met streepjes en de inzichten', async () => {
    const p = await open('upgrades', { klok: VASTE_DAG });
    await p.fill('#upgrade-kenteken', '92DJHG');
    await p.click('#upgrade-form button[type=submit]');
    await p.waitForSelector('#auto-blok:not([hidden])', { timeout: 5000 });

    assert.equal(await p.textContent('#upgrade-titel'), 'Upgrades voor jouw Saab 9-3');
    assert.equal(await p.textContent('#plaat-tekst'), '92-DJ-HG');
    assert.equal(await p.textContent('#plaat-details'), 'blauw · hatchback · benzine · 1999');

    const koppen = await p.$$eval('#auto-inzichten li strong', (n) => n.map((x) => x.textContent));
    assert.deepEqual(koppen, ['Benzine', '27 jaar oud', 'Hatchback']);
    await p.close();
  });

  test('de kop van een inzicht staat op een eigen regel', async () => {
    // Deze elementen maakt het script aan, dus Astro's scoped CSS pakt er
    // niet op zonder :global(). Ging al twee keer mis: dan lees je
    // "20 jaar oudDe schuimrand rond een speakerconus...".
    const p = await open('upgrades');
    await p.fill('#upgrade-kenteken', '92DJHG');
    await p.click('#upgrade-form button[type=submit]');
    await p.waitForSelector('#auto-blok:not([hidden])', { timeout: 5000 });

    const kop = await p.$('#auto-inzichten li strong');
    assert.equal(await kop.evaluate((e) => getComputedStyle(e).display), 'block');

    // Extra zekerheid: de kop en de tekst mogen elkaar niet raken.
    const raakt = await p.$eval('#auto-inzichten li', (li) => {
      const k = li.querySelector('strong').getBoundingClientRect();
      const t = li.querySelector('span').getBoundingClientRect();
      return t.top < k.bottom;
    });
    assert.equal(raakt, false, 'kop en tekst staan op dezelfde regel');
    await p.close();
  });

  test('een elektrische auto krijgt een ander verhaal', async () => {
    const p = await open('upgrades', {
      voertuig: [{ ...SAAB[0], merk: 'TESLA', handelsbenaming: 'MODEL 3', datum_eerste_toelating: '20220101' }],
      brandstof: [{ brandstof_omschrijving: 'Elektriciteit' }],
    });
    await p.fill('#upgrade-kenteken', '92DJHG');
    await p.click('#upgrade-form button[type=submit]');
    await p.waitForSelector('#auto-blok:not([hidden])', { timeout: 5000 });
    const koppen = await p.$$eval('#auto-inzichten li strong', (n) => n.map((x) => x.textContent));
    assert.equal(koppen[0], 'Volledig elektrisch');
    await p.close();
  });

  test('werkt ook voor een auto zonder eigen modelpagina', async () => {
    const p = await open('upgrades', { voertuig: ONBEKEND_MERK });
    await p.fill('#upgrade-kenteken', '92DJHG');
    await p.click('#upgrade-form button[type=submit]');
    await p.waitForSelector('#auto-blok:not([hidden])', { timeout: 5000 });
    assert.match(await p.textContent('#upgrade-titel'), /Proton Savvy/);
    await p.close();
  });

  test('zonder brandstofgegevens valt alleen dat punt weg', async () => {
    const p = await open('upgrades', { klok: VASTE_DAG, brandstof: { status: 500 } });
    await p.fill('#upgrade-kenteken', '92DJHG');
    await p.click('#upgrade-form button[type=submit]');
    await p.waitForSelector('#auto-blok:not([hidden])', { timeout: 5000 });
    const koppen = await p.$$eval('#auto-inzichten li strong', (n) => n.map((x) => x.textContent));
    assert.deepEqual(koppen, ['27 jaar oud', 'Hatchback']);
    assert.equal(await p.textContent('#plaat-details'), 'blauw · hatchback · 1999');
    await p.close();
  });
});

/**
 * De vier pakketten naast elkaar.
 *
 * Dit is de rij waar de bezoeker zijn keuze maakt, en dat werkt alleen als
 * de vier kaarten regel voor regel op één lijn liggen: alle prijzen op
 * dezelfde hoogte, alle balkjes, alle knoppen. Anders vergelijk je vier
 * bedragen die op vier verschillende plekken staan.
 *
 * Dat wordt geregeld door `subgrid` in global.css, en dat is precies het
 * soort constructie dat je stilletjes kwijtraakt: er komt een regel bij in
 * de kaart, het aantal rijen klopt niet meer, en de uitlijning schuift een
 * beetje. Je ziet het niet in de code en op een klein scherm ook niet.
 * Daarom meten we het hier op de pagina zelf.
 */
describe('de pakketten naast elkaar', alsGebouwd, () => {
  /* De kaarten komen bij het scrollen omhoog in beeld, en niet alle vier
     tegelijk: er zit 70 ms tussen. Wie tijdens die animatie meet, ziet
     verschillen die er een halve seconde later niet meer zijn — dat kostte
     ons een test die soms wel en soms niet omviel. Dus eerst afwachten.
     We kijken naar de doorzichtigheid en niet naar de verschuiving, want
     een kaart waar de muis toevallig op staat blijft verschoven. */
  const uitgeanimeerd = (p) =>
    p.waitForFunction(() =>
      [...document.querySelectorAll('.grid.vier > .card')]
        .every((kaart) => getComputedStyle(kaart).opacity === '1'));

  /* De bovenkant van een onderdeel in elke kaart, afgerond op hele pixels. */
  const hoogtes = (p, kies) =>
    p.$$eval(`.grid.vier > .card ${kies}`, (els) =>
      els.map((el) => Math.round(el.getBoundingClientRect().top)));

  test('prijzen, balkjes, doorlooptijd en knoppen liggen op één lijn', async () => {
    const p = await open('upgrades');
    await p.setViewportSize({ width: 1280, height: 900 });

    for (const onderdeel of ['.price', '.scores', '.duur', '.btn']) {
      const rij = await hoogtes(p, onderdeel);
      assert.equal(rij.length, 4, `${onderdeel}: ${rij.length} kaarten in plaats van 4`);
      const verschil = Math.max(...rij) - Math.min(...rij);
      assert.ok(verschil <= 1, `${onderdeel} staat ${verschil}px uit elkaar: ${rij.join(', ')}`);
    }
    await p.close();
  });

  test('de knoppen zijn even hoog en even breed', async () => {
    const p = await open('upgrades');
    await p.setViewportSize({ width: 1280, height: 900 });
    const maten = await p.$$eval('.grid.vier > .card .btn', (els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { h: Math.round(r.height), b: Math.round(r.width) };
      }));
    const hoog = new Set(maten.map((m) => m.h));
    const breed = new Set(maten.map((m) => m.b));
    assert.equal(hoog.size, 1, `knophoogtes lopen uiteen: ${[...hoog].join(', ')}`);
    assert.equal(breed.size, 1, `knopbreedtes lopen uiteen: ${[...breed].join(', ')}`);
    await p.close();
  });

  /* De vlag hoort een vlag te zijn. In een raster betekent align-self iets
     anders dan in een flex-kolom, en daardoor liep hij ooit over de volle
     breedte van de kaart — dan leest hij als een balk en niet als een label. */
  test('het label is een vlaggetje en geen balk over de hele kaart', async () => {
    const p = await open('upgrades');
    await p.setViewportSize({ width: 1280, height: 900 });
    const { label, kaart } = await p.$eval('.grid.vier > .card-populair', (el) => ({
      label: el.querySelector('.badge').getBoundingClientRect().width,
      kaart: el.getBoundingClientRect().width,
    }));
    assert.ok(label < kaart * 0.8, `het label is ${Math.round(label)}px van ${Math.round(kaart)}px breed`);
    await p.close();
  });

  /* Eén uitklapper openen trok de andere drie mee omhoog in hoogte, met een
     leeg gat van honderden pixels tot gevolg. Ze bewegen nu samen. */
  test('één uitklapper openen klapt de hele rij open', async () => {
    const p = await open('upgrades');
    await p.setViewportSize({ width: 1280, height: 900 });
    assert.equal(await p.locator('.grid.vier details[open]').count(), 0);

    await p.locator('.grid.vier > .card summary').nth(1).click();
    await p.waitForFunction(() => document.querySelectorAll('.grid.vier details[open]').length === 4);

    await p.locator('.grid.vier > .card summary').nth(1).click();
    await p.waitForFunction(() => document.querySelectorAll('.grid.vier details[open]').length === 0);
    await p.close();
  });

  test('ook opengeklapt staan de knoppen nog op één lijn', async () => {
    const p = await open('upgrades');
    await p.setViewportSize({ width: 1280, height: 900 });
    await p.locator('.grid.vier > .card summary').first().click();
    await p.waitForFunction(() => document.querySelectorAll('.grid.vier details[open]').length === 4);
    await uitgeanimeerd(p);

    const rij = await hoogtes(p, '.btn');
    assert.ok(Math.max(...rij) - Math.min(...rij) <= 1, `knoppen staan uit elkaar: ${rij.join(', ')}`);
    await p.close();
  });

  /* Op een telefoon staan de kaarten onder elkaar. De lege plekken die de
     rijen openhouden mogen daar niet als gaten opduiken. */
  test('op een telefoon staan er geen lege plekken in de kaart', async () => {
    const p = await open('upgrades');
    await p.setViewportSize({ width: 390, height: 844 });
    const zichtbaar = await p.$$eval('.grid.vier > .card .plek', (els) =>
      els.filter((el) => el.getBoundingClientRect().height > 0).length);
    assert.equal(zichtbaar, 0, `${zichtbaar} lege plekken nemen ruimte in op een telefoon`);
    await p.close();
  });
});

describe('de modelpagina', alsGebouwd, () => {
  test('toont het kenteken van de bezoeker als bevestiging', async () => {
    const p = await open('');
    await p.fill('#kenteken-input', '92DJHG');
    await p.click('#kenteken-form button[type=submit]');
    await p.waitForFunction(() => sessionStorage.getItem('aue-auto'), null, { timeout: 5000 });
    await p.goto(paginaUrl('audio-upgrade/saab-9-3'));
    await p.waitForSelector('#jouw-auto:not([hidden])', { timeout: 3000 });
    assert.equal(await p.textContent('#jouw-plaat'), '92-DJ-HG');
    await p.close();
  });

  /**
   * "Het blok blijft verborgen" kun je niet afwachten — er gebeurt juist
   * niets. Daarom wacht dit op het vlaggetje dat het script achterlaat als
   * het klaar is met beslissen. Stond hier eerst een vaste wachttijd van 400
   * milliseconden, en die viel om zodra de laptop het druk had.
   */
  const wachtTotBeslist = (p) =>
    p.waitForFunction(
      () => document.getElementById('jouw-auto')?.dataset.klaar === 'ja',
      null,
      { timeout: 5000 }
    );

  test('zet het kenteken van de bezoeker in de WhatsApp-knoppen', async () => {
    /**
     * Dit is het hele punt van de kenteken-check voor Justus: hij krijgt geen
     * "ik heb een Saab" maar "ik heb een Saab 9-3 uit 1999 (92-DJ-HG)", en
     * weet meteen om welke auto het gaat. De server kan dat niet meesturen —
     * die weet het kenteken niet — dus dit gebeurt in de browser, en alleen
     * hier valt te zien of het echt werkt.
     */
    const p = await open('');
    await p.fill('#kenteken-input', '92DJHG');
    await p.click('#kenteken-form button[type=submit]');
    await p.waitForFunction(() => sessionStorage.getItem('aue-auto'), null, { timeout: 5000 });
    await p.goto(paginaUrl('audio-upgrade/saab-9-3'));
    await p.waitForSelector('#jouw-auto:not([hidden])', { timeout: 3000 });

    const teksten = await p.$$eval('a.wa-link', (links) =>
      links.map((a) => new URL(a.href).searchParams.get('text'))
    );
    assert.ok(teksten.length > 0, 'geen enkele WhatsApp-knop op de modelpagina');
    for (const t of teksten) {
      assert.match(t, /92-DJ-HG/, `kenteken ontbreekt in: ${t}`);
      assert.match(t, /Saab 9-3/, `auto ontbreekt in: ${t}`);
    }
    await p.close();
  });

  test('toont niets bij iemand die daar rechtstreeks binnenkomt', async () => {
    const p = await open('audio-upgrade/saab-9-3');
    await wachtTotBeslist(p);
    assert.equal(await p.getAttribute('#jouw-auto', 'hidden'), '');
    await p.close();
  });

  test('toont het blok niet op de pagina van een ándere auto', async () => {
    const p = await open('');
    await p.fill('#kenteken-input', '92DJHG');
    await p.click('#kenteken-form button[type=submit]');
    await p.waitForFunction(() => sessionStorage.getItem('aue-auto'), null, { timeout: 5000 });
    await p.goto(paginaUrl('audio-upgrade/volkswagen-golf'));
    await wachtTotBeslist(p);
    assert.equal(await p.getAttribute('#jouw-auto', 'hidden'), '');
    await p.close();
  });

  test('overleeft rommel in de opslag', async () => {
    const p = await open('audio-upgrade/saab-9-3');
    const fouten = [];
    p.on('pageerror', (e) => fouten.push(e.message));
    await p.evaluate(() => sessionStorage.setItem('aue-auto', 'dit is geen json'));
    await p.reload();
    await wachtTotBeslist(p);
    assert.deepEqual(fouten, []);
    await p.close();
  });
});

describe('de modelzoeker', alsGebouwd, () => {
  /** Zet een zoekopdracht en geef terug wat er overblijft. */
  async function zoek(p, vraag) {
    await p.fill('#kiezer-invoer', vraag);
    await p.waitForTimeout(120);
    return {
      merken: await p.$$eval('#kiezer-lijst .merk:not([hidden])', (n) => n.map((x) => x.dataset.merk)),
      modellen: await p.$$eval('#kiezer-lijst li[data-model]:not([hidden])', (n) => n.map((x) => x.dataset.model)),
      telling: (await p.textContent('#kiezer-telling')).trim(),
    };
  }

  test('zoeken op model laat alleen dat model zien', async () => {
    const p = await open('audio-upgrade');
    const uit = await zoek(p, 'golf');
    assert.deepEqual(uit.merken, ['Volkswagen']);
    assert.deepEqual(uit.modellen, ['Golf']);
    assert.equal(uit.telling, '1 model gevonden');
    await p.close();
  });

  test('zoeken op merk laat alle modellen van dat merk zien', async () => {
    const p = await open('audio-upgrade');
    const uit = await zoek(p, 'saab');
    assert.deepEqual(uit.merken, ['Saab']);
    assert.ok(uit.modellen.length >= 1);
    await p.close();
  });

  test('accenten hoef je niet te typen', async () => {
    // Niemand typt Š. "skoda" moet Škoda vinden.
    const p = await open('audio-upgrade');
    assert.deepEqual((await zoek(p, 'skoda')).merken, ['Škoda']);
    assert.deepEqual((await zoek(p, 'citroen')).merken, ['Citroën']);
    await p.close();
  });

  test('geen treffer geeft een nette melding', async () => {
    const p = await open('audio-upgrade');
    const uit = await zoek(p, 'zeppelin');
    assert.deepEqual(uit.merken, []);
    assert.equal(await p.isVisible('#kiezer-leeg'), true);
    await p.close();
  });

  test('leegmaken zet alles terug en klapt alles dicht', async () => {
    const p = await open('audio-upgrade');
    await zoek(p, 'golf');
    const uit = await zoek(p, '');
    assert.ok(uit.merken.length >= 25, `maar ${uit.merken.length} merken terug`);
    assert.equal(uit.modellen.length, 150);
    const open_ = await p.$$eval('#kiezer-lijst .merk[open]', (n) => n.length);
    assert.equal(open_, 0);
    await p.close();
  });

  test('een merk aantikken klapt zijn modellen uit', async () => {
    // Geen hover: op een telefoon bestaat dat niet. Eén tik moet genoeg zijn.
    const p = await open('audio-upgrade');
    await p.click('#kiezer-lijst .merk:first-of-type summary');
    assert.equal(await p.$eval('#kiezer-lijst .merk:first-of-type', (e) => e.open), true);
    await p.close();
  });

  test('elke modellink wijst naar een bestaande pagina', async () => {
    const p = await open('audio-upgrade');
    const links = await p.$$eval('#kiezer-lijst a', (n) => n.map((a) => a.getAttribute('href')));
    assert.ok(links.length > 150);
    for (const href of links) {
      assert.match(href, /^\/(audio-upgrade|merk)\/[a-z0-9-]+$/, `raar adres: ${href}`);
    }
    await p.close();
  });

  test('werkt ook zonder JavaScript', async () => {
    // Dan is er geen zoekveld, maar de merken klappen nog gewoon uit.
    const context = await browser.newContext({ javaScriptEnabled: false });
    const p = await context.newPage();
    await p.goto(paginaUrl('audio-upgrade'));
    assert.equal(await p.isVisible('#kiezer-zoek'), false, 'zoekveld hoort verborgen te zijn');
    assert.ok(await p.$$eval('#kiezer-lijst .merk', (n) => n.length > 20));
    await context.close();
  });
});

describe('de contactpagina', alsGebouwd, () => {
  test('de drie knoppen staan op exact dezelfde hoogte', async () => {
    // Ze staan naast elkaar, dus een knop die een regel hoger hangt omdat
    // zijn tekst korter is, valt meteen op.
    const p = await open('contact');
    await p.setViewportSize({ width: 1280, height: 900 });
    await p.evaluate(() => document.fonts.ready);

    /**
     * Meten binnen de kaart, niet op het scherm.
     *
     * De kaarten komen bij het scrollen omhoog geschoven in beeld, met 70
     * milliseconden verschil per kaart (zie [data-reveal] in global.css).
     * Meet je de knoppen ten opzichte van het scherm, dan sta je middenin die
     * beweging drie verschillende waarden te vergelijken en valt de test
     * willekeurig om. Het gaat er niet om waar de knop op het scherm staat,
     * maar of hij in elke kaart even ver van de bovenkant zit — en dat is
     * hetzelfde antwoord, of de kaart nu al op zijn plek staat of niet.
     */
    const afstanden = await p.$$eval('.contact-kaart', (kaarten) =>
      kaarten.map((kaart) => {
        const knop = kaart.querySelector('.btn');
        return Math.round(
          knop.getBoundingClientRect().top - kaart.getBoundingClientRect().top
        );
      })
    );
    assert.equal(afstanden.length, 3);
    assert.equal(
      new Set(afstanden).size,
      1,
      `knoppen staan op ${afstanden.join(', ')} vanaf de bovenkant van hun kaart`
    );
    await p.close();
  });
});

/**
 * De herkomstmarkering: ?bron=google zet "(via google)" achter het
 * voorgetypte WhatsApp-bericht, zodat Justus in zijn eigen WhatsApp ziet welk
 * gesprek uit een advertentie komt. Geen cookie, geen tag, geen toestemming.
 *
 * De laatste twee gevallen zijn het belangrijkst: wat er uit de adresbalk komt
 * mag nooit zomaar in het bericht van een bezoeker belanden. Anders stuurt
 * iemand een link rond waarmee er onzin in andermans WhatsApp verschijnt.
 */
describe('herkomst uit de adresbalk', alsGebouwd, () => {
  const eersteBericht = (p) =>
    p.$$eval('a[href*="wa.me"]', (as) => new URL(as[0].href).searchParams.get('text'));

  test('zonder bron blijft het bericht ongewijzigd', async () => {
    const p = await open('upgrades');
    assert.doesNotMatch(await eersteBericht(p), /\(via /);
    await p.close();
  });

  test('met een bron komt die achter het bericht te staan', async () => {
    const p = await browser.newPage();
    await p.goto(`${paginaUrl('upgrades')}?bron=google`);
    await p.waitForFunction(() =>
      document.querySelector('a[href*="wa.me"]')?.href.includes('via')
    , null, { timeout: 5000 });
    assert.match(await eersteBericht(p), /\(via google\)$/);
    await p.close();
  });

  for (const [wat, waarde] of [
    ['een script', '<script>alert(1)</script>'],
    ['een lange lap tekst', 'a'.repeat(40)],
    ['een spatie met tekst', 'bel nu 0900'],
  ]) {
    test(`${wat} in de adresbalk wordt genegeerd`, async () => {
      const p = await browser.newPage();
      await p.goto(`${paginaUrl('upgrades')}?bron=${encodeURIComponent(waarde)}`);
      await p.waitForTimeout(400);
      assert.doesNotMatch(await eersteBericht(p), /\(via /);
      await p.close();
    });
  }
});

describe('licht en donker', alsGebouwd, () => {
  test('volgt standaard de instelling van het apparaat', async () => {
    for (const stand of ['light', 'dark']) {
      const pagina = await browser.newPage({ colorScheme: stand });
      await pagina.goto(paginaUrl(''));
      const bg = await pagina.evaluate(() => getComputedStyle(document.body).backgroundColor);
      assert.equal(bg, stand === 'light' ? 'rgb(245, 245, 245)' : 'rgb(18, 18, 18)', `stand ${stand}`);
      await pagina.close();
    }
  });

  test('de knop wint van de instelling van het apparaat, in beide richtingen', async () => {
    for (const stand of ['light', 'dark']) {
      const pagina = await browser.newPage({ colorScheme: stand });
      await pagina.goto(paginaUrl(''));
      await pagina.click('#thema-knop');
      const bg = await pagina.evaluate(() => getComputedStyle(document.body).backgroundColor);
      assert.equal(bg, stand === 'light' ? 'rgb(18, 18, 18)' : 'rgb(245, 245, 245)', `stand ${stand}`);
      await pagina.close();
    }
  });

  test('de keuze blijft staan op de volgende pagina', async () => {
    const pagina = await browser.newPage({ colorScheme: 'dark' });
    await pagina.goto(paginaUrl(''));
    await pagina.click('#thema-knop');
    await pagina.goto(paginaUrl('upgrades'));
    const bg = await pagina.evaluate(() => getComputedStyle(document.body).backgroundColor);
    assert.equal(bg, 'rgb(245, 245, 245)');
    await pagina.close();
  });
});

describe('op een telefoon', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  /**
   * ELKE pagina, niet een handvol.
   *
   * Hier stonden vier paden: de homepage, /upgrades, één modelpagina en
   * /contact. Daardoor glipte er een overloop door op /algemene-voorwaarden,
   * waar één Nederlandse samenstelling van 37 letters de pagina op 320 pixels
   * 29 pixels oprekte. Nu wordt de lijst uit de gebouwde map gelezen, dus een
   * nieuwe pagina staat er automatisch bij.
   */
  const allePaginas = () => [
    ...readdirSync(DIST)
      .filter((bestand) => bestand.endsWith('.html'))
      .map((bestand) => bestand.replace(/\.html$/, '').replace(/^index$/, '')),
    /* Een greep uit de modelpagina's: die komen uit één sjabloon, dus een
       overloop zou op alle honderdvijftig zitten. Wel merken met lange namen. */
    'audio-upgrade/saab-9-3',
    'audio-upgrade/land-rover-discovery',
    'audio-upgrade/mercedes-c-klasse',
  ].filter((pad, i, lijst) => lijst.indexOf(pad) === i);

  test('niets loopt over de zijkant heen — ook niet op 320 pixels', async () => {
    for (const breedte of [320, 390]) {
      const pagina = await browser.newPage({ ...telefoon, viewport: { width: breedte, height: 844 } });
      for (const pad of allePaginas()) {
        await pagina.goto(paginaUrl(pad));
        await landVoorbijDoorstuur(pagina);
        const overloop = await metVensterGeduld(pagina, () => pagina.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        ));
        assert.ok(overloop <= 1, `${pad} op ${breedte}px loopt ${overloop}px over`);
      }
      await pagina.close();
    }
  });

  test('elke pagina laadt zonder fouten in de console', async () => {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    // De melding van de browser is "Failed to load resource" zonder te zeggen
    // wát er misging. Daarom hier het adres erbij: anders zoek je je scheel.
    pagina.on('response', (r) => {
      if (r.status() >= 400) fouten.push(`${r.status()} op ${r.url()}`);
    });
    pagina.on('requestfailed', (r) => {
      fouten.push(`mislukt: ${r.url()} (${r.failure()?.errorText})`);
    });
    pagina.on('console', (m) => {
      // De kale "Failed to load resource" laten we weg: het adres staat al
      // in de regel die de response-melding hierboven toevoegt.
      if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) {
        fouten.push(m.text());
      }
    });
    for (const pad of ['', 'upgrades', 'werkwijze', 'contact', 'merk/saab']) {
      await pagina.goto(paginaUrl(pad));
      await pagina.waitForTimeout(200);
    }
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  /* De menubalk en de voettekst staan in kleine letters — dat hoort bij de
     opmaak. Het vlak waar je op kunt tikken hoeft niet even klein te zijn.
     Vandaar dat we hier niet het kadertje van de link meten maar prikken
     waar hij echt op reageert: het onzichtbare vlakje eromheen telt mee,
     en een schakelaar die er half overheen ligt telt juist niet mee. */
  test('de kleine links in kop en voet zijn te raken met een duim', async () => {
    const pagina = await browser.newPage(telefoon);
    await pagina.goto(paginaUrl(''));
    await pagina.evaluate(() => document.fonts.ready);

    const teKlein = await pagina.evaluate(() => {
      const raakhoogte = (el) => {
        // elementFromPoint kijkt alleen in het beeld dat nu op het scherm
        // staat. Wat eronder hangt moet dus eerst in beeld komen.
        // 'instant', want de site scrollt zacht: zonder dit meten we de
        // plek waar de link nog stond in plaats van waar hij nu is.
        el.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const midden = r.top + r.height / 2;
        const raakt = (y) => {
          const doel = document.elementFromPoint(x, y);
          return doel === el || el.contains(doel)
            || (doel && doel.closest && doel.closest('a, button, summary') === el);
        };
        let boven = midden;
        let onder = midden;
        while (boven > midden - 60 && raakt(boven - 1)) boven -= 1;
        while (onder < midden + 60 && raakt(onder + 1)) onder += 1;
        return Math.round(onder - boven);
      };
      const uit = [];
      const kiezers = [
        '.logo', 'nav.main a', '.taalkiezer a', '.thema-knop',
        'footer.site .wrap a',
      ];
      for (const kiezer of kiezers) {
        for (const el of document.querySelectorAll(kiezer)) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const hoog = raakhoogte(el);
          if (hoog < 30 || r.width < 24) {
            uit.push(`${kiezer} "${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 20)}" ${Math.round(r.width)} bij ${hoog}`);
          }
        }
      }
      return uit;
    });

    assert.deepEqual(teKlein, [], `te klein om te raken: ${teKlein.join(' | ')}`);
    await pagina.close();
  });

  test('de belangrijkste knoppen zijn groot genoeg voor een duim', async () => {
    const pagina = await browser.newPage(telefoon);
    await pagina.goto(paginaUrl(''));
    const teKlein = await pagina.$$eval('.btn, .thema-knop, button', (knoppen) =>
      knoppen
        .map((k) => ({ tekst: (k.textContent || k.getAttribute('aria-label') || '').trim().slice(0, 30), h: k.getBoundingClientRect().height }))
        .filter((k) => k.h > 0 && k.h < 32)
    );
    assert.deepEqual(teKlein, []);
    await pagina.close();
  });
});

/**
 * DE WERKBAK — de offerte-app van Justus zelf.
 *
 * Dit is de enige pagina van dit project waar de gebruiker geen bezoeker is
 * maar Justus, met olie aan zijn handen, op zijn telefoon, naast de auto.
 * Het hele nut van deze app is dat een offerte in een paar tikken klaar is;
 * gaat er onderweg iets stuk, dan pakt hij Word er weer bij en zijn we terug
 * bij af. Daarom loopt deze test de hele route af: kenteken, klant,
 * onderdelen, pdf.
 */
describe('Headroom', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  /** Headroom opent met een nagebootste RDW, net als de rest hierboven. */
  async function openWerkbak({ klok = null } = {}) {
    const pagina = await browser.newPage(telefoon);
    /* Zie VASTE_DAG bovenaan: voor tests die een jaartal vastleggen. */
    if (klok) await pagina.clock.install({ time: klok });
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('console', (m) => {
      if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) {
        fouten.push(m.text());
      }
    });
    await pagina.route(RDW_VOERTUIG, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(SAAB),
      })
    );
    await pagina.goto(paginaUrl('headroom'));
    await pagina.evaluate(() => document.fonts.ready);
    return { pagina, fouten };
  }

  /** Zet één onderdeel in de catalogus, zoals Justus dat één keer doet. */
  async function vulCatalogus(
    pagina,
    { inkoop = '240,00', marge = '60', uren = '3', naam = 'Premium 2-weg composet voor' } = {},
  ) {
    await pagina.click('[data-tab="catalogus"]');
    await pagina.fill('#wb-o-naam', naam);
    await pagina.selectOption('#wb-o-soort', 'speakers-voor');
    await pagina.fill('#wb-o-inkoop', inkoop);
    await pagina.fill('#wb-o-marge', marge);
    await pagina.fill('#wb-o-uren', uren);
    await pagina.click('#wb-o-bewaar');
    await pagina.click('[data-tab="offerte"]');
  }

  /** Wat er op dit moment in de opslag van de app staat. */
  const opslagVan = (pagina) =>
    pagina.evaluate(() => JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}'));

  test('het kenteken haalt de auto op bij de RDW', async () => {
    const { pagina, fouten } = await openWerkbak();
    await pagina.fill('#wb-kenteken', '92DJHG');
    await pagina.click('#wb-kenteken-form button[type=submit]');
    await pagina.waitForFunction(() =>
      document.querySelector('#wb-auto-melding').textContent.includes('Gevonden')
    );
    // De RDW schrijft alles in hoofdletters; op een offerte hoort dat niet.
    assert.equal(await pagina.inputValue('#wb-merk'), 'Saab');
    assert.equal(await pagina.inputValue('#wb-bouwjaar'), '1999');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een onbekend kenteken laat je het met de hand invullen', async () => {
    // Doodlopende weg voorkomen: een oldtimer of een import staat soms niet
    // in de open gegevens van de RDW, en dan moet de offerte gewoon door.
    const pagina = await browser.newPage(telefoon);
    await pagina.route(RDW_VOERTUIG, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
    );
    await pagina.goto(paginaUrl('headroom'));
    await pagina.fill('#wb-kenteken', '99ZZ99');
    await pagina.click('#wb-kenteken-form button[type=submit]');
    await pagina.waitForFunction(() =>
      document.querySelector('#wb-auto-melding').textContent.includes('hand')
    );
    assert.equal(await pagina.isVisible('#wb-merk'), true, 'de velden blijven verborgen');
    await pagina.close();
  });

  test('een pakket van de site komt er voor de juiste prijs op', async () => {
    const { pagina } = await openWerkbak();
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    // De site belooft € 695,00 inclusief btw voor het CarPlay-pakket. Rekent
    // de app daar btw overheen, dan staat er ineens € 840 op de offerte.
    assert.equal(await pagina.textContent('#wb-totaal'), '€ 695,00');
    await pagina.close();
  });

  test('een eigen onderdeel rekent inkoop, marge en montage bij elkaar op', async () => {
    const { pagina, fouten } = await openWerkbak();
    await vulCatalogus(pagina);
    await pagina.click('#wb-onderdelen .wb-toevoeg >> nth=0');
    // 240 + 60% = 384, plus 3 uur à 75 = 225. Samen 609 excl, 736,89 incl.
    assert.equal(await pagina.textContent('#wb-totaal'), '€ 736,89');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('de schakelaar zakelijk haalt de btw uit de bedragen', async () => {
    const { pagina } = await openWerkbak();
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    await pagina.click('[data-klant="zakelijk"]');
    assert.equal(await pagina.textContent('#wb-totaal'), '€ 574,38');
    // En het bedrijfsnaamveld hoort er dan bij te staan.
    assert.equal(await pagina.isVisible('#wb-bedrijf'), true);
    await pagina.close();
  });

  test('het marge-overzicht waarschuwt als er geen inkoopprijs staat', async () => {
    // Zonder die waarschuwing lijkt een pakket volledig winst en gaat Justus
    // varen op een percentage dat niet klopt.
    const { pagina } = await openWerkbak();
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    assert.match(await pagina.textContent('#wb-marge'), /nog geen inkoopprijs/);
    await pagina.close();
  });

  test('de catalogus blijft staan als je de app opnieuw opent', async () => {
    // Anders zou hij zijn hele prijslijst elke ochtend opnieuw moeten typen.
    const { pagina } = await openWerkbak();
    await vulCatalogus(pagina);
    await pagina.reload();
    await pagina.waitForSelector('#wb-onderdelen .wb-toevoeg');
    const knoppen = await pagina.$$('#wb-onderdelen .wb-toevoeg');
    assert.equal(knoppen.length, 1);
    await pagina.close();
  });

  /**
   * WEGGOOIEN GAAT NIET PER ONGELUK.
   *
   * "Weghalen" staat op een telefoon naast "Aanpassen", en wat eraf gaat komt
   * niet terug. Nagespeeld op 390 pixels: één tik en het onderdeel stond niet
   * meer in de opslag — zonder vraag, en opgeslagen voordat je het zag. De
   * inkoopprijs, het artikelnummer en de toebehoren moet je dan weer bij je
   * leverancier opzoeken; bij een vastgelegd model moet de auto er weer voor
   * open.
   *
   * Er wordt nu gevraagd, net als bij een luistersessie. Deze twee tests
   * letten op beide antwoorden: nee moet het laten staan.
   */
  test('een onderdeel weggooien vraagt eerst, en nee laat het staan', async () => {
    const { pagina } = await openWerkbak();
    await vulCatalogus(pagina, { naam: 'Gladen RS 165 composet', inkoop: '289,00' });
    await pagina.click('[data-tab="catalogus"]');

    const vragen = [];
    pagina.on('dialog', async (venster) => {
      vragen.push(venster.message());
      /* De eerste keer nee, de tweede keer ja. */
      if (vragen.length === 1) await venster.dismiss();
      else await venster.accept();
    });

    await pagina.click('#wb-catalogus .wb-weg >> nth=0');
    await pagina.waitForTimeout(150);
    assert.equal(vragen.length, 1, 'er werd niets gevraagd');
    assert.match(vragen[0], /Gladen RS 165 composet/, 'de vraag noemt het onderdeel niet');
    assert.match(vragen[0], /289,00/, 'de vraag noemt de inkoopprijs niet');
    assert.deepEqual(
      (await opslagVan(pagina)).catalogus.map((c) => c.omschrijving),
      ['Gladen RS 165 composet'],
      'nee zeggen gooide het alsnog weg'
    );

    /* En met ja gaat hij er wél af. */
    await pagina.click('#wb-catalogus .wb-weg >> nth=0');
    await pagina.waitForTimeout(150);
    assert.deepEqual((await opslagVan(pagina)).catalogus, [], 'ja zeggen hield het alsnog');
    await pagina.close();
  });

  test('een vastgelegd model weggooien vraagt eerst, en nee laat het staan', async () => {
    const pagina = await browser.newPage(telefoon);
    await pagina.addInitScript(() => {
      localStorage.setItem('aue-werkbak-v1', JSON.stringify({
        instellingen: {}, catalogus: [], offertes: [], sessies: [], rapporten: [],
        dossiers: [{
          sleutel: 'bmw-3-serie', naam: 'BMW 3er (E90)', vanJaar: '2005', totJaar: '2011',
          voorMaat: '165 mm', bron: 'Zelf nagemeten, 3 maart 2026',
        }],
      }));
    });
    await pagina.goto(paginaUrl('headroom?tab=autos'));
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForSelector('#wb-a-lijst .wb-weg');

    const vragen = [];
    pagina.on('dialog', async (venster) => {
      vragen.push(venster.message());
      await venster.dismiss();
    });
    await pagina.click('#wb-a-lijst .wb-weg >> nth=0');
    await pagina.waitForTimeout(150);
    assert.equal(vragen.length, 1, 'er werd niets gevraagd');
    assert.match(vragen[0], /BMW/, 'de vraag noemt de auto niet');
    assert.equal(
      (await opslagVan(pagina)).dossiers.length, 1,
      'nee zeggen gooide het model alsnog weg'
    );
    await pagina.close();
  });

  test('de knop levert een pdf op met de naam van de offerte erin', async () => {
    const { pagina, fouten } = await openWerkbak();
    await pagina.fill('#wb-kenteken', '92DJHG');
    await pagina.click('#wb-kenteken-form button[type=submit]');
    await pagina.waitForFunction(() =>
      document.querySelector('#wb-auto-melding').textContent.includes('Gevonden')
    );
    await pagina.fill('#wb-naam', 'Mark de Vries');
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');

    const wachten = pagina.waitForEvent('download');
    await pagina.click('#wb-pdf');
    const bestand = await wachten;
    assert.match(bestand.suggestedFilename(), /^offerte-\d{4}-\d{3}-92DJHG\.pdf$/);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  /* Verzamelt de bestanden die naar beneden komen. waitForEvent('download')
     pakt alleen de eerste, en juist het tweede bestand is hier het punt.

     Niet een vaste tijd afwachten en dan tellen: op een trage machine is het
     tweede bestand er dan nog niet en faalt de test op de machine in plaats
     van op de code. Daarom wachten we tot `verwacht` bestanden binnen zijn,
     en daarna nog kort of er onverwacht een extra achteraan komt. Dat laatste
     moet een tijdje blijven, anders zegt de test "precies één bestand" zonder
     ernaar gekeken te hebben. */
  async function downloads(pagina, doen, verwacht, ms = 20000) {
    const namen = [];
    let binnen;
    const genoeg = new Promise((los) => { binnen = los; });
    pagina.on('download', (d) => {
      namen.push(d.suggestedFilename());
      if (namen.length >= verwacht) binnen();
    });
    await doen();
    await Promise.race([genoeg, pagina.waitForTimeout(ms)]);
    await pagina.waitForTimeout(750);
    return namen;
  }

  test('bij een consument op afstand gaat het modelformulier mee', async () => {
    /* De wet wil dat het formulier bij de offerte zit, niet dat je de
       bedenktijd alleen noemt. Zie herroeping.js. */
    const { pagina, fouten } = await openWerkbak();
    await pagina.fill('#wb-naam', 'Mark de Vries');
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    assert.equal(await pagina.isChecked('#wb-op-afstand'), true, 'op afstand staat niet aan');

    const namen = await downloads(pagina, () => pagina.click('#wb-pdf'), 2);
    assert.equal(namen.length, 2, `er kwamen ${namen.length} bestanden: ${namen.join(', ')}`);
    assert.match(namen[0], /^offerte-/);
    assert.match(namen[1], /^modelformulier-herroeping-\d{4}-\d{3}\.pdf$/);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('zonder herroepingsrecht blijft het bij de offerte alleen', async () => {
    /* Twee gevallen waarin het recht niet bestaat: een zakelijke klant, en
       een afspraak die in de werkplaats is gemaakt. Het formulier dan toch
       meesturen is een recht weggeven dat de wet niet vraagt. */
    for (const zetKlaar of [
      async (pagina) => pagina.click('[data-klant="zakelijk"]'),
      async (pagina) => pagina.uncheck('#wb-op-afstand'),
    ]) {
      const { pagina } = await openWerkbak();
      await pagina.fill('#wb-naam', 'Mark de Vries');
      await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
      await zetKlaar(pagina);

      const namen = await downloads(pagina, () => pagina.click('#wb-pdf'), 1);
      assert.deepEqual(namen.map((n) => n.replace(/\d{4}-\d{3}/, 'nr')), ['offerte-nr.pdf']);
      await pagina.close();
    }
  });

  test('een lege offerte levert geen pdf op maar een melding', async () => {
    const { pagina } = await openWerkbak();
    let gemeld = '';
    pagina.on('dialog', (venster) => {
      gemeld = venster.message();
      venster.dismiss();
    });
    await pagina.click('#wb-pdf');
    await pagina.waitForTimeout(200);
    assert.match(gemeld, /eerst iets/);
    await pagina.close();
  });

  test('niets loopt over de zijkant heen, ook niet op 320 pixels', async () => {
    for (const breedte of [320, 390]) {
      const pagina = await browser.newPage({ ...telefoon, viewport: { width: breedte, height: 844 } });
      await pagina.goto(paginaUrl('headroom'));
      await pagina.evaluate(() => document.fonts.ready);
      // Ook mét regels erop: dan staan de langste teksten pas op het scherm.
      await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
      await pagina.click('#wb-eigen-regel');
      const overloop = await pagina.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      assert.equal(overloop, 0, `bij ${breedte} pixels steekt er iets uit`);
      await pagina.close();
    }
  });

  /**
   * EEN INGELEZEN PRIJSLIJST IS ZO VIERHONDERD ARTIKELEN.
   *
   * Alles tegelijk laten zien maakte de offertepagina veertigduizend pixels
   * lang — zo'n vijftig schermen scrollen voordat je bij de rest van het
   * formulier was, en het tabblad Onderdelen was bijna honderdduizend.
   * Nagemeten voordat ik eraan begon.
   */
  async function metGroteCatalogus(pagina, aantal = 485) {
    await pagina.evaluate((n) => {
      const soorten = ['speakers-voor', 'speakers-achter', 'versterker', 'dsp', 'demping', 'carplay'];
      const catalogus = Array.from({ length: n }, (_, i) => ({
        omschrijving: `Gladen Mosconi artikel ${i + 1}`,
        soort: soorten[i % soorten.length],
        merk: 'Gladen', artikelnummer: `ART${i}`, leverancier: 'Gladen',
        inkoopCent: 12000 + i, margePct: 60, uren: 2, toebehoren: [],
      }));
      catalogus.push({
        omschrijving: 'Pico 6to8 DSP-versterker', soort: 'dsp', merk: 'Gladen',
        artikelnummer: 'PICO68', leverancier: 'Gladen',
        inkoopCent: 45000, margePct: 60, uren: 4, toebehoren: [],
      });
      const st = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      st.catalogus = catalogus;
      st.instellingen = st.instellingen || {};
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(st));
    }, aantal);
    await pagina.reload();
  }

  test('na een storing bij de RDW staat de vorige auto niet meer op je scherm', async () => {
    /**
     * Hier ging het mis. Bij een storing werd alleen de auto ín de offerte
     * vervangen; de velden op het scherm bleven de vórige auto tonen en het
     * scherm werd niet opnieuw getekend. Je zag dan auto A staan terwijl er
     * auto B in zat — en na een herstart kwam A gewoon weer terug.
     */
    const { pagina, fouten } = await openWerkbak();

    // Eerst een auto die wél gevonden wordt.
    await pagina.fill('#wb-kenteken', '92DJHG');
    await pagina.press('#wb-kenteken', 'Enter');
    await pagina.waitForFunction(() => document.querySelector('#wb-merk').value !== '');
    assert.equal(await pagina.inputValue('#wb-merk'), 'Saab');

    // Dan een tweede kenteken waarbij de RDW eruit ligt.
    await pagina.unroute(RDW_VOERTUIG);
    await pagina.route(RDW_VOERTUIG, (route) => route.abort('failed'));
    await pagina.fill('#wb-kenteken', 'YY11YY');
    await pagina.press('#wb-kenteken', 'Enter');
    await pagina.waitForFunction(() =>
      document.querySelector('#wb-auto-melding').textContent.includes('niet bereikbaar'));

    assert.equal(await pagina.inputValue('#wb-merk'), '', 'de vorige auto staat er nog');
    assert.equal(await pagina.inputValue('#wb-model'), '');

    const bewaard = await pagina.evaluate(() =>
      JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}').concept?.auto || null);
    assert.equal(bewaard?.kenteken, 'YY11YY', 'het oude kenteken staat nog weggeschreven');

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een auto zonder model bij de RDW zegt dat er iets ontbreekt', async () => {
    // Zonder deze controle stond er "Gevonden: Volkswagen  (2016)." met een
    // gat erin, en werd niet gezegd dat het model mist — terwijl het
    // autodossier daarop hangt.
    const { pagina, fouten } = await openWerkbak();
    await pagina.unroute(RDW_VOERTUIG);
    await pagina.route(RDW_VOERTUIG, (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([{
        kenteken: 'ZZ22ZZ', merk: 'VOLKSWAGEN',
        datum_eerste_toelating: '20160417', eerste_kleur: 'GRIJS',
      }]),
    }));
    await pagina.fill('#wb-kenteken', 'ZZ22ZZ');
    await pagina.press('#wb-kenteken', 'Enter');
    await pagina.waitForFunction(() =>
      document.querySelector('#wb-auto-melding').textContent.includes('Gevonden'));

    const melding = await pagina.textContent('#wb-auto-melding');
    assert.match(melding, /Gevonden: Volkswagen \(2016\)/, 'er zit een gat in de melding');
    assert.match(melding, /model staat niet bij de RDW/);

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een zelf vastgelegd model komt terug op de werkbon', async () => {
    /**
     * De hele belofte van het tabblad Auto's: wat je één keer nameet staat de
     * volgende keer al op je werkbon. Dat werkte alleen als je het model
     * vastlegde vanáf een offerte; tikte je het zelf in op het tabblad Auto's,
     * dan kwam het onder een andere noemer te staan en vond de app het nooit
     * meer terug.
     */
    const { pagina, fouten } = await openWerkbak();

    await pagina.click('[data-tab="autos"]');
    await pagina.fill('#wb-a-naam', 'Volkswagen Golf VII');
    await pagina.fill('#wb-a-van', '2013');
    await pagina.fill('#wb-a-tot', '2020');
    for (const [veld, waarde] of [
      ['speakerVoor', '165 mm'],
      ['ringVoor', 'Gladen GA-VW165'],
      ['stekker', 'Quadlock 12-polig'],
      ['let', 'Deurfolie altijd terugplakken'],
    ]) {
      await pagina.fill(`[data-dossier="${veld}"]`, waarde);
    }
    await pagina.click('#wb-a-bewaar');

    // Dezelfde auto op een offerte moet dit dossier vinden.
    await pagina.click('[data-tab="offerte"]');
    await pagina.click('#wb-auto-handmatig');
    await pagina.fill('#wb-merk', 'Volkswagen');
    await pagina.fill('#wb-model', 'Golf VII');
    await pagina.fill('#wb-bouwjaar', '2016');
    await pagina.locator('#wb-bouwjaar').blur();
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');

    assert.match(await pagina.textContent('#wb-dossier-melding'), /Vastgelegd/);

    const [download] = await Promise.all([
      pagina.waitForEvent('download'),
      pagina.click('#wb-werkbon'),
    ]);
    const bon = readFileSync(await download.path(), 'latin1');
    for (const waarde of ['165 mm', 'Gladen GA-VW165', 'Quadlock', 'Deurfolie altijd terugplakken']) {
      assert.ok(bon.includes(waarde), `"${waarde}" staat niet op de werkbon`);
    }

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een dossier van vóór deze versie blijft vindbaar', async () => {
    // Anders is Justus zijn eigen metingen kwijt zonder dat iemand het merkt.
    const { pagina, fouten } = await openWerkbak();
    await pagina.evaluate(() => {
      const st = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      st.dossiers = [{
        sleutel: 'volkswagen-polo-vi', naam: 'Volkswagen Polo VI',
        vanJaar: '', totJaar: '', speakerVoor: '165 mm onder de oude noemer',
      }];
      st.instellingen = st.instellingen || {};
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(st));
    });
    await pagina.reload();

    await pagina.click('#wb-auto-handmatig');
    await pagina.fill('#wb-merk', 'Volkswagen');
    await pagina.fill('#wb-model', 'Polo VI');
    await pagina.locator('#wb-model').blur();
    assert.match(await pagina.textContent('#wb-dossier-melding'), /Vastgelegd/);

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een grote prijslijst maakt de offertepagina niet onbruikbaar', async () => {
    const { pagina, fouten } = await openWerkbak();
    await metGroteCatalogus(pagina);

    const knoppen = await pagina.locator('#wb-onderdelen .wb-toevoeg').count();
    assert.ok(knoppen <= 12, `er staan er ${knoppen}; dat is een muur om langs te scrollen`);
    assert.match(await pagina.textContent('#wb-onderdelen-meer'), /Nog 474 onderdelen meer/);

    const hoogte = await pagina.evaluate(() => document.documentElement.scrollHeight);
    assert.ok(hoogte < 8000, `de pagina is ${hoogte} pixels lang`);

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('zoeken vindt een onderdeel op naam en op artikelnummer', async () => {
    const { pagina, fouten } = await openWerkbak();
    await metGroteCatalogus(pagina);

    for (const term of ['pico', 'PICO68', '6to8']) {
      await pagina.fill('#wb-onderdeel-zoek', term);
      assert.equal(await pagina.locator('#wb-onderdelen .wb-toevoeg').count(), 1, `"${term}" vindt niet één`);
      assert.match(await pagina.textContent('#wb-onderdelen'), /Pico 6to8/);
    }

    await pagina.fill('#wb-onderdeel-zoek', 'bestaatnietzomaar');
    assert.match(await pagina.textContent('#wb-onderdelen'), /Niets gevonden/);

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een gevonden onderdeel kun je gewoon op de offerte zetten', async () => {
    const { pagina, fouten } = await openWerkbak();
    await metGroteCatalogus(pagina);
    await pagina.fill('#wb-onderdeel-zoek', 'pico');
    await pagina.click('#wb-onderdelen .wb-toevoeg >> nth=0');
    /* De omschrijving op een offerteregel staat in een invoerveld — je kunt
       hem per klant bijschaven — dus die lees je uit de waarde, niet uit de
       tekst van het blok. */
    assert.equal(
      await pagina.inputValue('#wb-regels .wb-regel-naam'),
      'Pico 6to8 DSP-versterker'
    );
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('aanpassen pakt het gezochte onderdeel en niet de eerste van de lijst', async () => {
    /**
     * Hier zat het risico. De lijst wordt nu gefilterd getekend, maar
     * aanpassen en weghalen wijzen naar de plek in de HELE lijst. Zou dat
     * meeschuiven met het filter, dan pas je na zoeken het verkeerde
     * onderdeel aan — of gooi je het verkeerde weg.
     */
    const { pagina, fouten } = await openWerkbak();
    await metGroteCatalogus(pagina);
    await pagina.click('[data-tab="catalogus"]');
    await pagina.fill('#wb-cat-zoek', 'pico');
    await pagina.click('#wb-catalogus .wb-bewerk >> nth=0');
    assert.equal(await pagina.inputValue('#wb-o-naam'), 'Pico 6to8 DSP-versterker');
    assert.equal(await pagina.inputValue('#wb-o-artikelnummer'), 'PICO68');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('weghalen na zoeken gooit ook het gezochte onderdeel weg', async () => {
    const { pagina, fouten } = await openWerkbak();
    await metGroteCatalogus(pagina);
    await pagina.click('[data-tab="catalogus"]');
    await pagina.fill('#wb-cat-zoek', 'pico');
    /* Weghalen vraagt sinds kort eerst; hier zeggen we ja, want het gaat erom
       dat hij hét gezochte onderdeel pakt en niet de eerste van de lijst. */
    pagina.once('dialog', (venster) => venster.accept());
    await pagina.click('#wb-catalogus .wb-weg >> nth=0');
    await pagina.waitForTimeout(150);

    const over = await pagina.evaluate(() =>
      JSON.parse(localStorage.getItem('aue-werkbak-v1')).catalogus);
    assert.equal(over.length, 485);
    assert.ok(!over.some((o) => o.artikelnummer === 'PICO68'), 'het verkeerde onderdeel is weg');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('bij een korte lijst staat er geen zoekveld in de weg', async () => {
    const { pagina, fouten } = await openWerkbak();
    await metGroteCatalogus(pagina, 3);
    assert.equal(await pagina.isHidden('#wb-onderdeel-zoekveld'), true);
    // En alles staat er gewoon, want vier past prima.
    assert.equal(await pagina.locator('#wb-onderdelen .wb-toevoeg').count(), 4);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('het rapport telt op wat er is doorgegaan en wat nog moet komen', async () => {
    const { pagina, fouten } = await openWerkbak();
    const dezeMaand = (d) => {
      const v = new Date();
      return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${d}`;
    };

    /* Drie klussen, elk een andere status: betaald, gefactureerd, verstuurd.
       De status tikt door van concept naar betaald in vier tikken. */
    for (const [naam, tikken, dag] of [['Mark', 4, '05'], ['Sanne', 3, '12'], ['Tim', 1, '20']]) {
      await pagina.click('#wb-nieuw');
      await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
      await pagina.fill('#wb-naam', naam);
      await pagina.fill('#wb-inbouwdatum', dezeMaand(dag));
      await pagina.click('#wb-bewaar');
      for (let i = 0; i < tikken; i++) await pagina.click('#wb-bewaard .wb-status >> nth=0');
    }

    await pagina.click('[data-tab="rapport"]');

    // Twee klussen zijn doorgegaan (betaald en gefactureerd), de derde niet.
    const omzet = await pagina.textContent('#wb-r-omzet');
    assert.match(omzet, /2 klussen/);
    assert.match(omzet, /€ 1\.390,00/, 'de omzet inclusief btw klopt niet');

    /* Het belangrijkste blok: wat er nog moet binnenkomen. Een gefactureerde
       klus die nog niet betaald is hoort er bovenaan te staan. */
    const open = await pagina.textContent('#wb-r-openstaand');
    assert.match(open, /Gefactureerd, nog niet betaald/);
    assert.match(open, /Offertes waar nog niets op binnen is/);

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('het rapport blijft leeg zonder klussen, zonder rare getallen', async () => {
    const { pagina, fouten } = await openWerkbak();
    await pagina.click('[data-tab="rapport"]');
    const tekst = await pagina.textContent('[data-paneel="rapport"]');
    assert.match(tekst, /Nog geen klus die is doorgegaan/);
    assert.doesNotMatch(tekst, /NaN/);
    assert.equal((await pagina.textContent('#wb-r-openstaand')).trim(), '');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('het rapport komt eruit als pdf', async () => {
    const { pagina, fouten } = await openWerkbak();
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    await pagina.fill('#wb-naam', 'Mark de Vries');
    await pagina.click('#wb-bewaar');
    await pagina.click('[data-tab="rapport"]');

    const [download] = await Promise.all([
      pagina.waitForEvent('download'),
      pagina.click('#wb-r-pdf'),
    ]);
    assert.match(download.suggestedFilename(), /^rapport-.*\.pdf$/);
    const pdf = readFileSync(await download.path(), 'latin1');
    // Hier staan inkoop en marge op; dat stuk gaat nooit naar een klant.
    assert.match(pdf, /Alleen voor jezelf/);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('je Google-agenda verschijnt zodra je het adres invult', async () => {
    const { pagina, fouten } = await openWerkbak();
    await pagina.click('[data-tab="agenda"]');

    // Zonder adres geen leeg venstertje van Google op je scherm.
    assert.equal(await pagina.locator('#wb-google-venster iframe').count(), 0);
    assert.match(await pagina.textContent('#wb-google-venster'), /Instellingen/);

    await pagina.click('[data-tab="instellingen"]');
    await pagina.fill('#wb-i-googleagenda', 'justus@audioupgradeemmen.nl');
    await pagina.locator('#wb-i-googleagenda').blur();
    await pagina.click('[data-tab="agenda"]');

    const src = await pagina.getAttribute('#wb-google-venster iframe', 'src');
    assert.match(src, /^https:\/\/calendar\.google\.com\/calendar\/embed/);
    assert.match(src, /ctz=Europe%2FAmsterdam/);

    // En iets dat geen agenda-adres is komt er niet in.
    await pagina.click('[data-tab="instellingen"]');
    await pagina.fill('#wb-i-googleagenda', 'zomaar wat');
    await pagina.locator('#wb-i-googleagenda').blur();
    await pagina.click('[data-tab="agenda"]');
    assert.equal(await pagina.locator('#wb-google-venster iframe').count(), 0);
    assert.match(await pagina.textContent('#wb-google-venster'), /herken ik niet/i);

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een klus gaat met twee tikken in Google Agenda', async () => {
    const { pagina, fouten } = await openWerkbak();
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    await pagina.fill('#wb-naam', 'Mark de Vries');
    /* Een datum in de toekomst, uitgerekend vanaf vandaag. Hier stond
       '2026-10-07' met de hand ingetikt, en die dag kwam een keer. Toen hij
       voorbij was hoefde er niets meer besteld te worden, dus ging er nog maar
       één venster open en viel deze test om — zonder dat er iets veranderd was
       aan de code. */
    await pagina.fill('#wb-inbouwdatum', overDagen(30));
    await pagina.click('#wb-bewaar');
    await pagina.click('[data-tab="agenda"]');

    /* Twee afspraken, dus twee vensters: de inbouw en de dag dat er besteld
       moet zijn. Google kent geen link die er twee tegelijk aanmaakt. */
    const geopend = [];
    /* Google zelf niet echt aanroepen: we testen onze link, niet hun server. */
    await pagina.context().route('**://calendar.google.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
    pagina.context().on('page', async (pg) => {
      /* Een net geopend venster staat eerst nog op about:blank; pas na het
         laden weet je welk adres erin staat. */
      await pg.waitForLoadState('domcontentloaded').catch(() => {});
      geopend.push(pg.url());
    });
    await pagina.click('.wb-google');
    await pagina.waitForTimeout(1200);

    assert.equal(geopend.length, 2, 'er horen twee afspraken open te gaan');
    assert.ok(geopend.every((u) => u.startsWith('https://calendar.google.com/calendar/render')));
    /* Uitlezen via searchParams en niet met decodeURIComponent: in een
       webadres is een spatie een plusteken, en dat draait decodeURIComponent
       niet terug. */
    const titels = geopend.map((u) => new URL(u).searchParams.get('text'));
    assert.ok(titels.some((t) => t.startsWith('Inbouw Mark de Vries')), titels.join(' | '));
    assert.ok(titels.some((t) => t.startsWith('Onderdelen bestellen')), titels.join(' | '));

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een luistersessie plannen en versturen', async () => {
    const { pagina, fouten } = await openWerkbak();
    await pagina.click('[data-tab="agenda"]');
    await pagina.fill('#wb-ls-voornaam', 'Mark de Vries');
    await pagina.fill('#wb-ls-kenteken', 'XX99XX');
    await pagina.fill('#wb-ls-datum', '2026-10-07');
    await pagina.fill('#wb-ls-tijd', '14:00');

    // Het bericht stelt zichzelf op terwijl je typt.
    const bericht = await pagina.inputValue('#wb-ls-bericht');
    assert.match(bericht, /^Hoi Mark,/, 'alleen de voornaam hoort erin');
    assert.match(bericht, /woensdag 7 oktober 2026/);
    assert.match(bericht, /14:00/);
    assert.match(bericht, /XX-99-XX/);
    assert.match(bericht, /Charles Darwinstraat 35/);
    assert.match(bericht, /hek/);
    assert.match(bericht, /44 37 98 44/);

    // Zonder datum wil hij niet versturen: dat is een half bericht.
    await pagina.fill('#wb-ls-datum', '');
    await pagina.click('#wb-ls-whatsapp');
    assert.match(await pagina.textContent('#wb-ls-melding'), /datum/i);

    await pagina.fill('#wb-ls-datum', '2026-10-07');
    await pagina.click('#wb-ls-bewaar');
    assert.match(await pagina.textContent('#wb-agenda-lijst'), /Luistersessie — Mark de Vries/);
    assert.match(await pagina.textContent('#wb-agenda-lijst'), /XX-99-XX/);

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een luistersessie van morgen komt bovenaan bij Nu doen', async () => {
    // Een luistersessie duurt zo kort dat je hem vergeet. Juist daarom moet
    // hij de dag ervoor bovenaan staan.
    const { pagina, fouten } = await openWerkbak();
    await pagina.click('[data-tab="agenda"]');
    await pagina.fill('#wb-ls-voornaam', 'Mark');
    await pagina.fill('#wb-ls-datum', overDagen(1));
    await pagina.fill('#wb-ls-tijd', '14:00');
    await pagina.click('#wb-ls-bewaar');

    const nu = await pagina.textContent('#wb-agenda-nu');
    assert.match(nu, /Luistersessie met Mark/);
    assert.match(nu, /morgen om 14:00/);
    assert.match(nu, /hek/i, 'de instructie over het hek ontbreekt');
    assert.equal(await pagina.textContent('#wb-agenda-bel'), '1');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een sessie ver weg zeurt nog niet', async () => {
    const { pagina, fouten } = await openWerkbak();
    await pagina.click('[data-tab="agenda"]');
    await pagina.fill('#wb-ls-voornaam', 'Sanne');
    await pagina.fill('#wb-ls-datum', overDagen(9));
    await pagina.click('#wb-ls-bewaar');
    assert.equal(await pagina.isVisible('#wb-agenda-bel'), false);
    assert.equal((await pagina.textContent('#wb-agenda-nu')).trim(), '');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een bewaarde sessie kun je in je eigen agenda zetten', async () => {
    const { pagina, fouten } = await openWerkbak();
    await pagina.click('[data-tab="agenda"]');
    await pagina.fill('#wb-ls-voornaam', 'Mark');
    await pagina.fill('#wb-ls-datum', '2026-10-07');
    await pagina.fill('#wb-ls-tijd', '14:00');
    await pagina.click('#wb-ls-bewaar');

    const [download] = await Promise.all([
      pagina.waitForEvent('download'),
      pagina.click('.wb-ls-ics2'),
    ]);
    const tekst = readFileSync(await download.path(), 'utf8');
    assert.match(tekst, /DTSTART:20261007T140000/);
    // De wekker een dag van tevoren: dat is waar het om gaat.
    assert.match(tekst, /TRIGGER:-P1D/);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een luistersessie levert een agendabestand voor de klant', async () => {
    const { pagina, fouten } = await openWerkbak();
    await pagina.click('[data-tab="agenda"]');
    await pagina.fill('#wb-ls-voornaam', 'Mark');
    await pagina.fill('#wb-ls-datum', '2026-10-07');
    await pagina.fill('#wb-ls-tijd', '14:00');
    const [download] = await Promise.all([
      pagina.waitForEvent('download'),
      pagina.click('#wb-ls-ics'),
    ]);
    assert.match(download.suggestedFilename(), /^luistersessie-2026-10-07/);
    const tekst = readFileSync(await download.path(), 'utf8').replace(/\r\n /g, '');
    assert.match(tekst, /DTSTART:20261007T140000/);
    assert.match(tekst, /LOCATION:Charles Darwinstraat 35/);
    assert.match(tekst, /hek/);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een bewaarde luistersessie kun je weghalen', async () => {
    const { pagina, fouten } = await openWerkbak();
    pagina.on('dialog', (d) => d.accept());
    await pagina.click('[data-tab="agenda"]');
    await pagina.fill('#wb-ls-voornaam', 'Mark');
    await pagina.fill('#wb-ls-datum', '2026-10-07');
    await pagina.click('#wb-ls-bewaar');
    assert.equal(await pagina.locator('.wb-ls-weg').count(), 1);
    await pagina.click('.wb-ls-weg');
    assert.equal(await pagina.locator('.wb-ls-weg').count(), 0);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een klus met een datum komt in de agenda te staan', async () => {
    const { pagina, fouten } = await openWerkbak();

    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    await pagina.fill('#wb-naam', 'Mark de Vries');
    await pagina.fill('#wb-inbouwdatum', overDagen(30));
    await pagina.click('#wb-bewaar');
    await pagina.click('[data-tab="agenda"]');

    // Zolang er niet is aanbetaald mag er nergens "bestellen" staan. Bestel je
    // op eigen kosten voor een klant die niet aanbetaalt, dan lig jij ermee.
    assert.match(await pagina.textContent('.wb-bestel'), /wacht op aanbetaling/);
    assert.equal(await pagina.isVisible('#wb-agenda-bel'), false, 'hij belt zonder reden');

    // Status doortikken naar aanbetaald: concept » verstuurd » aanbetaald.
    await pagina.click('[data-tab="offerte"]');
    await pagina.click('#wb-bewaard .wb-status >> nth=0');
    await pagina.click('#wb-bewaard .wb-status >> nth=0');
    await pagina.click('[data-tab="agenda"]');

    // Het geld is binnen, maar de besteldag is nog ver weg: dan zeurt hij niet.
    assert.match(await pagina.textContent('.wb-bestel'), /nog even tijd/);
    assert.equal(await pagina.isVisible('#wb-agenda-bel'), false);

    // De klus naar voren halen: nu is de besteldag wél gepasseerd.
    await pagina.click('[data-tab="offerte"]');
    await pagina.fill('#wb-inbouwdatum', overDagen(10));
    await pagina.click('[data-tab="agenda"]');
    assert.match(await pagina.textContent('.wb-bestel'), /nu bestellen/);
    assert.equal(await pagina.textContent('#wb-agenda-bel'), '1');
    assert.match(await pagina.textContent('#wb-agenda-nu'), /Bestellen voor Mark de Vries/);

    // De twee voorbereidingslijstjes staan eronder.
    assert.equal(await pagina.locator('.wb-voorbereiding').count(), 2);
    assert.ok(await pagina.locator('.wb-voorbereiding .wb-vink').count() >= 8);

    // Afvinken dat er besteld is haalt hem van de lijst met dringende dingen.
    await pagina.check('.wb-besteld input');
    assert.equal(await pagina.isVisible('#wb-agenda-bel'), false);
    assert.match(await pagina.textContent('.wb-bestel'), /geregeld/);

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een afgevinkte voorbereidingsstap blijft staan', async () => {
    const { pagina, fouten } = await openWerkbak();
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    await pagina.fill('#wb-naam', 'Mark de Vries');
    await pagina.fill('#wb-inbouwdatum', overDagen(20));
    await pagina.click('#wb-bewaar');
    await pagina.click('[data-tab="agenda"]');
    await pagina.locator('.wb-voorbereiding .wb-vink input').first().check();

    // Herladen: in de werkplaats gaat de telefoon uit en weer aan.
    await pagina.reload();
    await pagina.click('[data-tab="agenda"]');
    assert.equal(
      await pagina.locator('.wb-voorbereiding .wb-vink input').first().isChecked(),
      true,
      'het vinkje is weg na het herladen'
    );
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('de agenda levert een bestand dat je telefoon snapt', async () => {
    const { pagina, fouten } = await openWerkbak();
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    await pagina.fill('#wb-naam', 'Mark de Vries');
    await pagina.fill('#wb-kenteken', 'XX99XX');
    await pagina.fill('#wb-inbouwdatum', overDagen(20));
    await pagina.click('#wb-bewaar');
    await pagina.click('[data-tab="agenda"]');

    const [download] = await Promise.all([
      pagina.waitForEvent('download'),
      pagina.click('.wb-ics'),
    ]);
    assert.match(download.suggestedFilename(), /^inbouw-.*\.ics$/);
    const tekst = readFileSync(await download.path(), 'utf8');
    assert.match(tekst, /BEGIN:VCALENDAR/);
    // De twee wekkers waar het Justus om te doen is.
    assert.match(tekst, /TRIGGER:-P7D/);
    assert.match(tekst, /TRIGGER:-P1D/);
    // En de tweede afspraak: de dag dat er besteld moet zijn.
    assert.equal(tekst.match(/BEGIN:VEVENT/g).length, 2);

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('wat je aan het invullen was overleeft een afgesloten tabblad', async () => {
    /**
     * Android sluit een tabblad op de achtergrond af zodra hij geheugen nodig
     * heeft. Ga je even naar WhatsApp of naar de camera — de hele dag door —
     * dan kwam je terug op een leeg scherm met je werk eraf.
     */
    const { pagina, fouten } = await openWerkbak();
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    await pagina.fill('#wb-naam', 'Mark de Vries');
    await pagina.fill('#wb-kenteken', 'XX99XX');
    await pagina.fill('#wb-opmerking', 'inbouw in overleg');
    await pagina.fill('#wb-inbouwdatum', '2026-10-07');
    await pagina.locator('#wb-naam').blur();

    // Zonder op Bewaren te drukken: het tabblad gaat naar de achtergrond.
    await pagina.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await pagina.reload();

    assert.equal(await pagina.inputValue('#wb-naam'), 'Mark de Vries');
    assert.equal(await pagina.inputValue('#wb-kenteken'), 'XX99XX');
    assert.equal(await pagina.inputValue('#wb-opmerking'), 'inbouw in overleg');
    assert.equal(await pagina.inputValue('#wb-inbouwdatum'), '2026-10-07');
    assert.equal(await pagina.locator('#wb-regels .wb-regel').count(), 1);
    assert.equal(await pagina.textContent('#wb-totaal'), '€ 695,00');

    // En hij is er niet stiekem ook in je lijst bij gezet.
    const staat = await pagina.evaluate(() =>
      JSON.parse(localStorage.getItem('aue-werkbak-v1')));
    assert.equal(staat.offertes.length, 0, 'een niet-bewaarde offerte hoort niet in de lijst');

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een lege offerte laat niets achter', async () => {
    // Anders sta je bij het openen naar een leeg formulier te kijken dat
    // zogenaamd hersteld is.
    const { pagina, fouten } = await openWerkbak();
    await pagina.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    const staat = await pagina.evaluate(() =>
      JSON.parse(localStorage.getItem('aue-werkbak-v1') || 'null'));
    assert.ok(!staat?.concept, 'er staat een leeg concept opgeslagen');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een nieuwe beginnen vraagt eerst als er werk in staat', async () => {
    // Deze knop staat vlak onder Bewaren; met een vette duim zit je ernaast.
    const { pagina, fouten } = await openWerkbak();
    const gevraagd = [];
    pagina.on('dialog', (d) => { gevraagd.push(d.message()); d.dismiss(); });

    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    await pagina.fill('#wb-naam', 'Mark de Vries');
    await pagina.click('#wb-nieuw');

    assert.match(gevraagd.join(' '), /nog niet in je lijst/i);
    // Afgewezen, dus alles staat er nog.
    assert.equal(await pagina.inputValue('#wb-naam'), 'Mark de Vries');
    assert.equal(await pagina.locator('#wb-regels .wb-regel').count(), 1);

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('is de offerte bewaard, dan vraagt hij niets', async () => {
    const { pagina, fouten } = await openWerkbak();
    const gevraagd = [];
    pagina.on('dialog', (d) => { gevraagd.push(d.message()); d.accept(); });

    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    await pagina.fill('#wb-naam', 'Mark de Vries');
    await pagina.click('#wb-bewaar');
    await pagina.click('#wb-nieuw');

    assert.deepEqual(gevraagd, [], 'er valt niets te verliezen, dus niets te vragen');
    assert.equal(await pagina.inputValue('#wb-naam'), '');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('twee offertes achter elkaar overschrijven elkaar niet', async () => {
    /**
     * Dit ging mis en het kostte werk.
     *
     * Het offertenummer kwam van de teller uit Instellingen, en die schoof pas
     * op als je de offerte had verstuurd. Maakte Justus er twee achter elkaar
     * zonder er een te versturen — op een autoshow, of gewoon op een drukke
     * dag — dan droegen ze allebei nummer 2026-001. Bewaren ging op nummer,
     * dus de tweede ging boven op de eerste. Die klant was weg, zonder melding.
     */
    const { pagina, fouten } = await openWerkbak({ klok: VASTE_DAG });
    const bewaard = () => pagina.evaluate(() =>
      JSON.parse(localStorage.getItem('aue-werkbak-v1')).offertes
        .map((o) => `${o.nummer} ${o.klant?.naam || ''}`)
    );

    for (const naam of ['Mark de Vries', 'Sanne Bakker', 'Tim Jansen']) {
      await pagina.click('#wb-nieuw');
      await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
      await pagina.fill('#wb-naam', naam);
      await pagina.click('#wb-bewaar');
    }

    assert.deepEqual(await bewaard(), [
      '2026-003 Tim Jansen',
      '2026-002 Sanne Bakker',
      '2026-001 Mark de Vries',
    ]);

    // De teller wijst naar het eerste vrije nummer, niet verder.
    await pagina.click('[data-tab="instellingen"]');
    assert.equal(await pagina.inputValue('#wb-i-volgnummer'), '4');

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('dezelfde offerte nog eens bewaren verandert niets', async () => {
    // Anders staat hij dubbel in je lijst, of springt je nummerreeks vooruit
    // met nummers die nooit bij een offerte hebben gehoord.
    const { pagina, fouten } = await openWerkbak({ klok: VASTE_DAG });
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    await pagina.fill('#wb-naam', 'Mark de Vries');
    await pagina.click('#wb-bewaar');
    await pagina.click('#wb-bewaar');
    await pagina.click('#wb-bewaar');

    const staat = await pagina.evaluate(() =>
      JSON.parse(localStorage.getItem('aue-werkbak-v1')));
    assert.equal(staat.offertes.length, 1);
    assert.equal(staat.offertes[0].nummer, '2026-001');
    assert.equal(staat.instellingen.volgnummer, 2);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een bewaarde offerte openen en wijzigen houdt hetzelfde nummer', async () => {
    const { pagina, fouten } = await openWerkbak({ klok: VASTE_DAG });
    for (const naam of ['Mark', 'Sanne']) {
      await pagina.click('#wb-nieuw');
      await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
      await pagina.fill('#wb-naam', naam);
      await pagina.click('#wb-bewaar');
    }
    // De onderste in de lijst is de oudste: Mark, met 2026-001.
    await pagina.click('#wb-bewaard .wb-open-offerte >> nth=1');
    await pagina.fill('#wb-naam', 'Mark de Vries');
    await pagina.click('#wb-bewaar');

    const staat = await pagina.evaluate(() =>
      JSON.parse(localStorage.getItem('aue-werkbak-v1')));
    assert.equal(staat.offertes.length, 2, 'er is er een bij gekomen of verdwenen');
    const mark = staat.offertes.find((o) => o.klant.naam === 'Mark de Vries');
    assert.equal(mark.nummer, '2026-001', 'het nummer is veranderd bij het wijzigen');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('je kunt rechtstreeks in een tabblad binnenkomen', async () => {
    // Dit is wat een snelkoppeling op het beginscherm doet: meteen de agenda,
    // zonder eerst langs de offerte.
    const pagina = await browser.newPage(telefoon);
    await pagina.goto(`${paginaUrl('headroom')}?tab=agenda`);
    assert.equal(await pagina.isVisible('[data-paneel="agenda"]'), true);
    assert.equal(await pagina.isHidden('[data-paneel="offerte"]'), true);
    await pagina.close();
  });

  test('een onbekend tabblad valt terug op de offerte', async () => {
    // Liever de offerte dan een leeg scherm als er ooit een oud adres rondzwerft.
    const pagina = await browser.newPage(telefoon);
    await pagina.goto(`${paginaUrl('headroom')}?tab=bestaatniet`);
    assert.equal(await pagina.isVisible('[data-paneel="offerte"]'), true);
    await pagina.close();
  });

  test('de terugknop van je telefoon gaat een tabblad terug', async () => {
    // Zonder dit sluit de terugknop de app af, en dat is precies wat je niet
    // wilt als je even in Onderdelen hebt gekeken.
    const pagina = await browser.newPage(telefoon);
    await pagina.goto(`${paginaUrl('headroom')}?tab=agenda`);
    await pagina.click('[data-tab="autos"]');
    assert.match(pagina.url(), /\?tab=autos$/);
    await pagina.goBack();
    assert.match(pagina.url(), /\?tab=agenda$/);
    assert.equal(await pagina.isVisible('[data-paneel="agenda"]'), true);
    await pagina.close();
  });

  test('bij Instellingen staat een link naar elk tabblad', async () => {
    // Die links zet Justus op zijn beginscherm. Chrome kan alleen een echte
    // link op het startscherm zetten, geen knop met javascript eronder.
    const pagina = await browser.newPage(telefoon);
    await pagina.goto(paginaUrl('headroom'));
    await pagina.click('[data-tab="instellingen"]');
    const links = await pagina.$$eval('#wb-tabkoppelingen a', (as) =>
      as.map((a) => ({ href: a.getAttribute('href'), h: a.getBoundingClientRect().height }))
    );
    assert.ok(links.length >= 4, 'er staan geen koppelingen');
    for (const l of links) {
      assert.match(l.href, /^\?tab=[a-z]+$/, `raar adres: ${l.href}`);
      assert.ok(l.h >= 38, `te klein voor een duim: ${l.h}`);
    }
    await pagina.close();
  });

  test('de afspraken staan standaard goed en onthouden zich', async () => {
    const { pagina, fouten } = await openWerkbak();

    // Standaard: op afstand afgesproken en de voorwaarden gaan mee. Dat is
    // wat er gebeurt als een offerte via WhatsApp de deur uit gaat.
    assert.equal(await pagina.isChecked('#wb-op-afstand'), true);
    assert.equal(await pagina.isChecked('#wb-bijlage'), true);
    assert.equal(await pagina.isChecked('#wb-start-direct'), false);
    assert.equal(await pagina.isChecked('#wb-alleen-werk'), false);

    // Alleen werk, zoals alleen inmeten en afstellen: dat vinkje zet je zelf.
    await pagina.check('#wb-alleen-werk');

    // Zet je 'op afstand' uit, dan verdwijnt 'direct beginnen': zonder
    // bedenktijd valt er niets binnen die bedenktijd te beginnen.
    await pagina.check('#wb-start-direct');
    await pagina.uncheck('#wb-op-afstand');
    assert.equal(await pagina.isHidden('#wb-start-veld'), true);
    assert.equal(await pagina.isChecked('#wb-start-direct'), false);

    // Bewaren en terughalen: de vinkjes moeten staan zoals je ze liet staan.
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    await pagina.fill('#wb-naam', 'Mark de Vries');
    await pagina.click('#wb-bewaar');
    await pagina.click('#wb-nieuw');
    assert.equal(await pagina.isChecked('#wb-op-afstand'), true, 'een nieuwe offerte begint schoon');
    assert.equal(await pagina.isChecked('#wb-alleen-werk'), false, 'een nieuwe offerte begint schoon');
    await pagina.click('#wb-bewaard .wb-open-offerte >> nth=0');
    assert.equal(await pagina.isChecked('#wb-op-afstand'), false);
    assert.equal(await pagina.isChecked('#wb-alleen-werk'), true);

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('alles waar je op tikt is groot genoeg voor een duim', async () => {
    const pagina = await browser.newPage(telefoon);
    await pagina.goto(paginaUrl('headroom'));
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    const teKlein = await pagina.$$eval('button, input, select, textarea', (elementen) =>
      elementen
        .map((e) => {
          /* Zit het veld in een label, dan is dat hele label het tikvlak: je
             raakt een vinkje van 22 pixels net zo goed door naast de tekst te
             tikken. Meet dus waar je echt op kunt tikken. */
          const vlak = e.closest('label') || e;
          return {
            wat: (e.textContent || e.getAttribute('aria-label') || e.id || '').trim().slice(0, 30),
            h: vlak.getBoundingClientRect().height,
          };
        })
        .filter((e) => e.h > 0 && e.h < 38)
    );
    assert.deepEqual(teKlein, []);
    await pagina.close();
  });

  /* ================= HET MEETRAPPORT ================= */
  /**
   * Het enige papier met meetwaarden dat de klant meekrijgt. Twee dingen
   * moeten hier kloppen: het rapport mag niet zonder voormeting de deur uit,
   * en er mag geen instelling per kanaal op staan.
   */
  async function vulMeetrapport(pagina, { voormeting = true } = {}) {
    await pagina.click('[data-tab="meting"]');
    await pagina.fill('#mr-klant', 'Sanne de Vries');
    await pagina.fill('#mr-kenteken', '92DJHG');
    await pagina.fill('#mr-auto', 'Saab 9-3');
    /* Een schermafbeelding erin zetten zoals de browser hem aanlevert: een
       piepklein doorzichtig plaatje is genoeg om te testen dat hij aankomt. */
    const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    if (voormeting) {
      await pagina.setInputFiles('[data-beeld="voorBeeld"]', {
        name: 'voor.png', mimeType: 'image/png', buffer: Buffer.from(PIXEL, 'base64'),
      });
    }
    await pagina.setInputFiles('[data-beeld="naBeeld"]', {
      name: 'na.png', mimeType: 'image/png', buffer: Buffer.from(PIXEL, 'base64'),
    });
  }

  test('zonder voormeting kun je het rapport niet afdrukken', async () => {
    const { pagina, fouten } = await openWerkbak();
    await vulMeetrapport(pagina, { voormeting: false });
    await pagina.waitForFunction(() => document.querySelector('#mr-print').disabled === true);

    const melding = await pagina.textContent('#mr-ontbreekt');
    assert.match(melding, /voormeting/i);
    // En het moet uitleggen dat je het niet later goed kunt maken.
    assert.match(melding, /niet alsnog/i);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('met allebei de metingen komt het rapport op papier te staan', async () => {
    const { pagina, fouten } = await openWerkbak();
    await vulMeetrapport(pagina);
    await pagina.waitForFunction(() => document.querySelector('#mr-print').disabled === false);

    /* Het printvenster van de browser blokkeert een test, dus we vangen het af
       en kijken alleen of het rapport klaarstaat in het afdrukblok. */
    await pagina.evaluate(() => { window.print = () => { window.__gedrukt = true; }; });
    await pagina.click('#mr-print');
    await pagina.waitForFunction(() => window.__gedrukt === true);

    const blad = await pagina.innerHTML('#wb-print');
    assert.ok(blad.includes('Sanne de Vries'), 'de klant hoort erop');
    assert.ok(blad.includes('Saab 9-3'));
    assert.ok(blad.includes('mr-plaat'), 'het kenteken als plaat');
    assert.ok(blad.includes('data:image/png'), 'de twee schermafbeeldingen');
    assert.ok(!blad.includes('€'), 'een meetrapport gaat niet over geld');

    // Het rapportnummer wordt bij het afdrukken vergeven: jj-nnn.
    assert.match(await pagina.inputValue('#mr-nummer'), /^\d{2}-\d{3}$/);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('het rapport staat niet op het scherm, alleen op papier', async () => {
    /**
     * Zonder dit staat er onder de app een tweede, witte versie van het
     * rapport — en dat is precies het soort ding dat je pas ziet als de klant
     * over je schouder meekijkt.
     */
    const { pagina } = await openWerkbak();
    await vulMeetrapport(pagina);
    await pagina.evaluate(() => { window.print = () => {}; });
    await pagina.click('#mr-print');
    assert.equal(await pagina.isVisible('#wb-print'), false);
    await pagina.close();
  });

  test('het tabblad Meting loopt niet over de zijkant heen', async () => {
    for (const breedte of [320, 390]) {
      const pagina = await browser.newPage({ ...telefoon, viewport: { width: breedte, height: 844 } });
      await pagina.goto(paginaUrl('headroom?tab=meting'));
      await pagina.evaluate(() => document.fonts.ready);
      // Mét een regel in de systeemtabel: dan staan de meeste velden er.
      await pagina.click('#mr-systeem-erbij');
      const overloop = await pagina.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      assert.equal(overloop, 0, `bij ${breedte} pixels steekt er iets uit`);
      await pagina.close();
    }
  });

  test('het accurapport vraagt om de meting van vóór het werk', async () => {
    const { pagina, fouten } = await openWerkbak();
    await pagina.click('[data-tab="meting"]');
    await pagina.click('[data-meting="accu"]');
    await pagina.fill('#mr-klant', 'Sanne de Vries');
    await pagina.fill('#mr-kenteken', '92DJHG');
    await pagina.waitForFunction(() =>
      document.querySelector('#mr-ontbreekt').textContent.toLowerCase().includes('voor het werk')
    );
    assert.equal(await pagina.isDisabled('#mr-print'), true);

    // Alles invullen; dan mag het wel.
    for (const [veld, waarde] of [
      ['rustVoor', '12,1'], ['rustNa', '12,7'],
      ['belastVoor', '11,4'], ['belastNa', '12,3'],
      ['laadVoor', '14,1'], ['laadNa', '14,4'],
    ]) {
      await pagina.fill(`[data-accu="${veld}"]`, waarde);
    }
    await pagina.waitForFunction(() => document.querySelector('#mr-print').disabled === false);

    await pagina.evaluate(() => { window.print = () => { window.__gedrukt = true; }; });
    await pagina.click('#mr-print');
    await pagina.waitForFunction(() => window.__gedrukt === true);
    const blad = await pagina.innerHTML('#wb-print');
    assert.ok(blad.includes('12,1 V'), 'de rustspanning voor het werk');
    assert.ok(blad.includes('14,4 V'), 'de laadspanning erna');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('wat je intikt blijft staan als de app opnieuw geladen wordt', async () => {
    const { pagina } = await openWerkbak();
    await pagina.click('[data-tab="meting"]');
    await pagina.fill('#mr-klant', 'Sanne de Vries');
    await pagina.fill('#mr-meetpositie', 'Oorhoogte bijrijder');
    await pagina.click('#mr-systeem-erbij');
    await pagina.fill('[data-sys="merktype"][data-rij="0"]', 'Gladen RS 165');

    await pagina.reload();
    await pagina.click('[data-tab="meting"]');
    assert.equal(await pagina.inputValue('#mr-klant'), 'Sanne de Vries');
    assert.equal(await pagina.inputValue('#mr-meetpositie'), 'Oorhoogte bijrijder');
    assert.equal(await pagina.inputValue('[data-sys="merktype"][data-rij="0"]'), 'Gladen RS 165');
    await pagina.close();
  });

  test('de schermafbeeldingen gaan NIET de opslag in', async () => {
    /**
     * Een schermafbeelding van een meetprogramma is zo een paar honderd
     * kilobyte. De opslag van een browser houdt bij een megabyte of vijf op.
     * Zouden ze meegaan, dan duwen twee rapporten de catalogus, de offertes en
     * de autodossiers eruit — en díé kun je niet terughalen.
     */
    const { pagina } = await openWerkbak();
    await vulMeetrapport(pagina);
    const opslag = await pagina.evaluate(() => localStorage.getItem('aue-werkbak-v1') || '');
    assert.ok(!opslag.includes('data:image'), 'er staat een plaatje in de opslag');
    assert.ok(opslag.includes('Sanne de Vries'), 'de tekst hoort er wel in te staan');
    await pagina.close();
  });

  /* ================= FACTUURNUMMERS ================= */
  /**
   * EEN FACTUURNUMMER MAG MAAR ÉÉN KEER BESTAAN.
   *
   * Twee klanten met hetzelfde factuurnummer en verschillende bedragen is een
   * probleem voor de boekhouding. De teller alleen is daar niet genoeg voor:
   * die kan teruglopen door een teruggezette reservekopie of door een typefout
   * in Instellingen.
   */
  async function metPrijslijst() {
    const { pagina, fouten } = await openWerkbak();
    pagina.on('dialog', (d) => d.accept());
    await pagina.click('[data-tab="instellingen"]');
    await pagina.fill('#wb-i-uurtarief', '75,00');
    await pagina.fill('#wb-i-iban', 'NL00BANK0123456789');
    await vulCatalogus(pagina);
    return { pagina, fouten };
  }

  /** Eén klus van begin tot factuur. Levert de gebruikte factuurnummers op. */
  async function factureer(pagina, naam, soorten) {
    await pagina.click('[data-tab="offerte"]');
    await pagina.click('#wb-nieuw');
    await pagina.waitForFunction(() => document.querySelector('#wb-naam').value === '');
    await pagina.fill('#wb-naam', naam);
    await pagina.fill('#wb-adres', 'Hoofdstraat 1, 7811 AA Emmen');
    await pagina.click('#wb-onderdelen .wb-toevoeg >> nth=0');
    const uit = [];
    for (const soort of soorten) {
      await pagina.click(`[data-factuur="${soort}"]`);
      const wacht = pagina.waitForEvent('download');
      await pagina.click('#wb-factuur');
      const bestand = await wacht;
      uit.push(bestand.suggestedFilename().replace('factuur-', '').replace('.pdf', ''));
    }
    return uit;
  }

  test('ELKE FACTUUR WORDT ONTHOUDEN, OOK DE EINDFACTUUR', async () => {
    /* Hier bleef alleen de aanbetaling staan. Van drie verstuurde facturen kon
       de app er één terugvinden; belde een klant over de eindfactuur, dan kon
       je hem nergens opzoeken. */
    const { pagina, fouten } = await metPrijslijst();
    const [aanbetaling, eind] = await factureer(pagina, 'Jan Bakker', ['aanbetaling', 'eind']);
    assert.notEqual(aanbetaling, eind);

    const bewaard = await pagina.evaluate(() => {
      const o = JSON.parse(localStorage.getItem('aue-werkbak-v1')).offertes[0];
      return (o.facturen || []).map((f) => `${f.nummer}|${f.soort}`);
    });
    assert.deepEqual(bewaard, [`${aanbetaling}|aanbetaling`, `${eind}|eind`]);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een factuurnummer is terug te vinden in je offertes', async () => {
    const { pagina } = await metPrijslijst();
    const [nummer] = await factureer(pagina, 'Sanne de Vries', ['volledig']);
    await pagina.fill('#wb-zoek', nummer);
    await pagina.waitForFunction(
      (n) => document.querySelector('#wb-bewaard').textContent.includes(n), nummer
    );
    const lijst = await pagina.textContent('#wb-bewaard');
    assert.match(lijst, /Sanne de Vries/);
    await pagina.close();
  });

  test('EEN TERUGGEZETTE TELLER GEEFT GEEN DUBBEL NUMMER', async () => {
    /**
     * Nagespeeld: drie facturen versturen, dan de teller in Instellingen met de
     * hand terugzetten naar 1. De volgende factuur kreeg dan opnieuw het
     * nummer van de eerste.
     */
    const { pagina, fouten } = await metPrijslijst();
    const gehad = [];
    for (const naam of ['Jan Bakker', 'Sanne de Vries', 'Piet Jansen']) {
      gehad.push(...await factureer(pagina, naam, ['volledig']));
    }

    await pagina.click('[data-tab="instellingen"]');
    await pagina.fill('#wb-i-factuurnummer', '1');
    /* Uit het veld klikken, want de instelling wordt pas weggeschreven als je
       hem verlaat. */
    await pagina.click('#wb-i-uurtarief');
    await pagina.waitForFunction(
      () => Number(JSON.parse(localStorage.getItem('aue-werkbak-v1') || 'null')
        ?.instellingen?.factuurVolgnummer) === 1
    );

    const [naTerugzetten] = await factureer(pagina, 'Kees de Boer', ['volledig']);
    assert.ok(!gehad.includes(naTerugzetten), `${naTerugzetten} was al vergeven aan iemand anders`);

    const alle = await pagina.evaluate(() => JSON.parse(localStorage.getItem('aue-werkbak-v1'))
      .offertes.flatMap((o) => (o.facturen || []).map((f) => f.nummer)));
    assert.equal(new Set(alle).size, alle.length, `dubbel nummer: ${alle.join(', ')}`);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een oudere reservekopie waarschuwt dat de teller terugloopt', async () => {
    /* Dit is het enige geval dat de app niet kan tegenhouden: een factuur die
       in de kopie niet voorkomt, kent hij niet. Dan moet hij het wel zéggen. */
    const { pagina } = await metPrijslijst();
    await factureer(pagina, 'Jan Bakker', ['volledig']);
    const kopie = await pagina.evaluate(() => JSON.stringify({
      soort: 'reservekopie', ...JSON.parse(localStorage.getItem('aue-werkbak-v1')),
    }));
    await factureer(pagina, 'Sanne de Vries', ['volledig']);

    const gezegd = [];
    pagina.removeAllListeners('dialog');
    pagina.on('dialog', (d) => { gezegd.push(d.message()); d.accept(); });
    await pagina.click('[data-tab="instellingen"]');
    await pagina.setInputFiles('#wb-import', {
      name: 'headroom.json', mimeType: 'application/json', buffer: Buffer.from(kopie),
    });
    await pagina.waitForFunction(() => document.querySelector('#wb-naam').value !== 'Sanne de Vries');

    const alles = gezegd.join('\n');
    assert.match(alles, /factuurteller gaat van 3 terug naar 2/);
    assert.match(alles, /opnieuw vergeven/);
    await pagina.close();
  });

  /* ================= HET MEETRAPPORT OP PAPIER ================= */
  test('EEN STAANDE SCHERMAFBEELDING PAST OP ÉÉN VEL', async () => {
    /**
     * WAT ER MISGING
     * De twee grafieken verdeelden de overgebleven ruimte met `flex: 1`, en
     * het blad had een mínimumhoogte. Daardoor hing de hoogte van het blad af
     * van de vorm van de schermafbeelding. Bij een staande afbeelding werd
     * blad 2 geen 1115 maar 2483 pixels, en bij een heel smalle 5877 — de
     * printer maakte er zes of negen vellen van, terwijl er onderaan nog
     * "2 / 3" stond. Je hield dan een rapport in je hand met een nummering die
     * nergens op sloeg, en dat geef je aan een klant mee.
     *
     * Nu heeft het blad een vaste hoogte en de plek per grafiek ook, dus wat
     * voor plaatje je er ook in zet: één blad is één vel.
     */
    const pagina = await browser.newPage({ viewport: { width: 794, height: 1123 } });
    pagina.on('dialog', (d) => d.accept());
    await pagina.goto(paginaUrl('headroom?tab=meting'));
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.evaluate(() => { window.print = () => {}; });

    /** Een plaatje van een gegeven vorm, als svg. */
    const plaatje = (breed, hoog) => Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${breed} ${hoog}">`
      + `<rect width="${breed}" height="${hoog}" fill="#223344"/></svg>`
    );

    await pagina.fill('#mr-klant', 'Jan de Vries');
    await pagina.fill('#mr-kenteken', '92DJHG');
    await pagina.fill('#mr-auto', 'Saab 9-3');

    for (const [breed, hoog] of [[800, 300], [600, 600], [600, 900], [400, 1600], [2000, 200]]) {
      for (const veld of ['voorBeeld', 'naBeeld']) {
        await pagina.setInputFiles(`[data-beeld="${veld}"]`, {
          name: 'meting.svg', mimeType: 'image/svg+xml', buffer: plaatje(breed, hoog),
        });
      }
      await pagina.waitForFunction(() => document.querySelector('#mr-print').disabled === false);
      await pagina.click('#mr-print');

      await pagina.emulateMedia({ media: 'print' });
      await pagina.evaluate(() => document.fonts.ready);
      const maten = await pagina.evaluate(() => {
        const meet = document.createElement('div');
        meet.style.height = '297mm';
        document.body.appendChild(meet);
        const vel = meet.getBoundingClientRect().height;
        meet.remove();
        return {
          vel,
          bladen: [...document.querySelectorAll('.mr-blad')]
            .map((b) => Math.round(b.getBoundingClientRect().height)),
        };
      });
      await pagina.emulateMedia({ media: 'screen' });

      assert.equal(maten.bladen.length, 3, 'het geluidsrapport hoort drie bladen te zijn');
      maten.bladen.forEach((hoogte, i) => {
        assert.ok(
          hoogte <= maten.vel,
          `bij een plaatje van ${breed}x${hoog} is blad ${i + 1} ${hoogte} pixels, `
          + `en een vel is er maar ${Math.round(maten.vel)}`
        );
      });
    }
    await pagina.close();
  });

  test('de voetregel telt evenveel bladen als er zijn', async () => {
    /* Staat er "1 / 3" op en komen er vier vellen uit, dan klopt er niets van
       — en dat merk je pas als het rapport al bij de klant ligt. */
    const { pagina, fouten } = await openWerkbak();
    pagina.on('dialog', (d) => d.accept());
    await pagina.click('[data-tab="meting"]');
    await pagina.evaluate(() => { window.print = () => {}; });
    const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    await pagina.fill('#mr-klant', 'Jan de Vries');
    await pagina.fill('#mr-kenteken', '92DJHG');
    for (const veld of ['voorBeeld', 'naBeeld']) {
      await pagina.setInputFiles(`[data-beeld="${veld}"]`, {
        name: `${veld}.png`, mimeType: 'image/png', buffer: Buffer.from(PIXEL, 'base64'),
      });
    }
    await pagina.waitForFunction(() => document.querySelector('#mr-print').disabled === false);
    await pagina.click('#mr-print');

    const voeten = await pagina.evaluate(() => [...document.querySelectorAll('.mr-voet')]
      .map((v) => v.textContent.replace(/\s+/g, ' ').trim().split(' ').slice(-3).join(' ')));
    assert.deepEqual(voeten, ['1 / 3', '2 / 3', '3 / 3']);

    /* En met de fasebladen erbij worden het er vier, ook in de voetregel. */
    await pagina.setInputFiles('[data-beeld="faseVoor"]', {
      name: 'fase.png', mimeType: 'image/png', buffer: Buffer.from(PIXEL, 'base64'),
    });
    await pagina.click('#mr-print');
    const meerVoeten = await pagina.evaluate(() => [...document.querySelectorAll('.mr-voet')]
      .map((v) => v.textContent.replace(/\s+/g, ' ').trim().split(' ').slice(-3).join(' ')));
    assert.deepEqual(meerVoeten, ['1 / 4', '2 / 4', '3 / 4', '4 / 4']);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  /* ================= EEN PRIJSLIJST INLEZEN ================= */
  /**
   * DE STILSTE MANIER OM GELD TE VERLIEZEN.
   *
   * Wat je zelf intikt gaat langs de controle die "240,00" netjes naar centen
   * omrekent. Een ingelezen bestand ging daar niet langs: wat erin stond werd
   * overgenomen zoals het er stond. Een bedrag als "240,00" is dan geen getal,
   * de rekensom leest er nul in, en dat onderdeel kwam voor € 272,25 op de
   * offerte in plaats van € 736,89 — zonder dat er ergens iets stond.
   */
  async function leesLijst(pagina, catalogus) {
    const meldingen = [];
    pagina.on('dialog', (d) => { meldingen.push(d.message()); d.accept(); });
    await pagina.click('[data-tab="instellingen"]');
    await pagina.setInputFiles('#wb-import', {
      name: 'prijslijst.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ catalogus })),
    });
    /* Wachten tot de lijst er echt staat. Let op het verschil tussen "nog niet
       opgeslagen" en "opgeslagen maar nog leeg": zolang de app nog niets heeft
       weggeschreven geeft localStorage null, en dan is JSON.parse(null) ook
       null. Las je daar meteen .catalogus uit, dan brak deze controle af met
       een foutmelding in plaats van nog een keer te kijken — en waitForFunction
       stopt bij een foutmelding meteen. Op een snelle machine stond de lijst er
       al bij de eerste blik en viel dat nooit op; op een drukke machine viel de
       test om. */
    await pagina.waitForFunction(
      () => (JSON.parse(localStorage.getItem('aue-werkbak-v1') || 'null')?.catalogus || []).length > 0
    );
    return meldingen.join('\n');
  }

  test('EEN BEDRAG IN EUROS WORDT OMGEREKEND, NIET GENEGEERD', async () => {
    const { pagina, fouten } = await openWerkbak();
    const melding = await leesLijst(pagina, [{
      omschrijving: 'Gladen RS 165 composet', merk: 'Gladen',
      artikelnummer: 'GL-RS-165', leverancier: 'Gladen NL',
      soort: 'speakers-voor', inkoopCent: '240,00', margePct: 60, uren: 3, toebehoren: [],
    }]);

    const inkoop = await pagina.evaluate(
      () => JSON.parse(localStorage.getItem('aue-werkbak-v1')).catalogus[0].inkoopCent
    );
    assert.equal(inkoop, 24000, '240,00 euro hoort 24000 cent te zijn');
    assert.match(melding, /in euro's in plaats van in centen/i, 'dit hoort gemeld te worden');

    /* En dan klopt de prijs op de offerte ook: 240 × 1,6 + 3 uur × 75 = 609
       excl, dus € 736,89 inclusief btw. */
    await pagina.click('[data-tab="offerte"]');
    await pagina.evaluate(() => {
      document.querySelectorAll('#wb-voorkeuren .wb-chip').forEach((c) => {
        if (!c.classList.contains('aan')) c.click();
      });
    });
    await pagina.click('#wb-onderdelen .wb-toevoeg >> nth=0');
    assert.equal(await pagina.textContent('#wb-totaal'), '€ 736,89');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een onderdeel zonder leesbare inkoopprijs wordt gemeld', async () => {
    /* Nul neerzetten mag, maar dan moet je het wel weten: zo'n onderdeel is
       te goedkoop op een offerte. */
    const { pagina, fouten } = await openWerkbak();
    const melding = await leesLijst(pagina, [
      { omschrijving: 'Met prijs', artikelnummer: 'A1', leverancier: 'X', soort: 'kabels', inkoopCent: 12000, uren: 1 },
      { omschrijving: 'Zonder prijs', artikelnummer: 'A2', leverancier: 'X', soort: 'overig', uren: 1 },
    ]);
    assert.match(melding, /LET OP/);
    assert.match(melding, /Zonder prijs/, 'er hoort bij te staan welk onderdeel het is');
    assert.match(melding, /€ 0,00/);
    /* Netjes enkelvoud bij één onderdeel. */
    assert.match(melding, /Die staat nu op/);
    assert.ok(!melding.includes('Die staan nu op'));
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een kaal getal blijft staan zoals het er staat', async () => {
    /**
     * "12000" kan 12.000 cent zijn of 12.000 euro, en dat is niet uit te maken.
     * Het veld heet inkoopCent, dus dat is de eerlijkste lezing — en er wordt
     * niets over gemeld, want er is niets veranderd.
     */
    const { pagina } = await openWerkbak();
    const melding = await leesLijst(pagina, [
      { omschrijving: 'Kabelset', artikelnummer: 'K1', leverancier: 'X', soort: 'kabels', inkoopCent: '12000', uren: 1 },
    ]);
    const inkoop = await pagina.evaluate(
      () => JSON.parse(localStorage.getItem('aue-werkbak-v1')).catalogus[0].inkoopCent
    );
    assert.equal(inkoop, 12000);
    assert.ok(!melding.includes('omgerekend'), 'hier valt niets om te rekenen');
    assert.ok(!melding.includes('LET OP'), 'en er is niets mis');
    await pagina.close();
  });

  test('uren met een komma worden gelezen', async () => {
    const { pagina } = await openWerkbak();
    await leesLijst(pagina, [
      { omschrijving: 'Afstellen', artikelnummer: 'U1', leverancier: 'X', soort: 'dsp', inkoopCent: 0, uren: '1,5' },
    ]);
    const uren = await pagina.evaluate(
      () => JSON.parse(localStorage.getItem('aue-werkbak-v1')).catalogus[0].uren
    );
    assert.equal(uren, 1.5, 'anderhalf uur hoort 1,5 te zijn en niet 0');
    await pagina.close();
  });

  test('wat er verplicht bij hoort gaat langs dezelfde controle', async () => {
    /* Toebehoren tellen mee in de inkoop, dus een fout bedrag daar kost
       evenveel marge als een fout bedrag op het onderdeel zelf. */
    const { pagina } = await openWerkbak();
    const melding = await leesLijst(pagina, [{
      omschrijving: 'Speakers met ringen', artikelnummer: 'S1', leverancier: 'X',
      soort: 'speakers-voor', inkoopCent: 24000, uren: 3,
      toebehoren: [{ omschrijving: 'Adapterringen', artikelnummer: 'R1', inkoopCent: '25,00', aantal: 2 }],
    }]);
    const ring = await pagina.evaluate(
      () => JSON.parse(localStorage.getItem('aue-werkbak-v1')).catalogus[0].toebehoren[0].inkoopCent
    );
    assert.equal(ring, 2500);
    assert.match(melding, /omgerekend/);
    await pagina.close();
  });

  /* ================= ALS OPSLAAN NIET LUKT ================= */
  /**
   * DE STILSTE MANIER OM ALLES KWIJT TE RAKEN.
   *
   * Is de opslag van de browser vol, of staat hij in privémodus, dan mislukt
   * het wegschrijven. Het scherm werkt wél gewoon bij: je onderdeel staat in
   * je lijst, je autodossier staat er, je uurtarief is aangepast. Sluit je de
   * app, dan is het allemaal weg.
   *
   * De waarschuwing stond in een regeltje bij het kentekenveld, en dat veld
   * staat op het tabblad Offerte. Op Onderdelen, Auto's en Instellingen zag je
   * dus niets. Nagespeeld: vier dingen ingevoerd, nul waarschuwingen, na het
   * opnieuw openen alles leeg.
   */
  async function metVolleOpslag() {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    /* Vanaf het eerste moment: wegschrijven lukt niet. `window.__mag` zet het
       later weer aan, zodat we ook kunnen zien dat de balk dan verdwijnt. */
    await pagina.addInitScript(() => {
      const echt = Storage.prototype.setItem;
      window.__mag = false;
      Storage.prototype.setItem = function (sleutel, waarde) {
        if (sleutel === 'aue-werkbak-v1' && !window.__mag) {
          const fout = new Error('vol');
          fout.name = 'QuotaExceededError';
          throw fout;
        }
        return echt.call(this, sleutel, waarde);
      };
    });
    await pagina.goto(paginaUrl('headroom'));
    await pagina.evaluate(() => document.fonts.ready);
    return { pagina, fouten };
  }

  /** Staat de balk er, en staat hij ook echt in beeld? */
  const alarmTeZien = (pagina) => pagina.evaluate(() => {
    const balk = document.querySelector('#wb-alarm');
    if (!balk || !balk.offsetParent) return false;
    const vak = balk.getBoundingClientRect();
    return vak.top < 200 && vak.bottom > 0;
  });

  test('ALS OPSLAAN NIET LUKT STAAT DAT OP ELK TABBLAD', async () => {
    const { pagina, fouten } = await metVolleOpslag();
    assert.equal(await alarmTeZien(pagina), false, 'bij het openen hoort er niets te staan');

    await vulCatalogus(pagina);
    await pagina.click('[data-tab="catalogus"]');
    assert.equal(await alarmTeZien(pagina), true, 'op Onderdelen hoort de balk te staan');

    const tekst = await pagina.textContent('#wb-alarm');
    assert.match(tekst, /opslaan lukt niet/i);
    assert.match(tekst, /vol/i, 'een volle opslag is de waarschijnlijkste oorzaak');
    assert.match(tekst, /reservekopie/i, 'er hoort te staan wat je nu moet doen');

    /* En op elk ander tabblad ook. Dat was het hele probleem. */
    for (const tab of ['autos', 'instellingen', 'meting', 'agenda', 'rapport', 'offerte']) {
      await pagina.click(`[data-tab="${tab}"]`);
      assert.equal(await alarmTeZien(pagina), true, `op ${tab} staat de balk niet`);
    }

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('de balk verdwijnt zodra opslaan weer lukt', async () => {
    const { pagina } = await metVolleOpslag();
    await vulCatalogus(pagina);
    await pagina.click('[data-tab="catalogus"]');
    assert.equal(await alarmTeZien(pagina), true);

    await pagina.evaluate(() => { window.__mag = true; });
    await pagina.fill('#wb-o-naam', 'Subwoofer onder de stoel');
    await pagina.selectOption('#wb-o-soort', 'subwoofer');
    await pagina.fill('#wb-o-inkoop', '390,00');
    await pagina.click('#wb-o-bewaar');
    await pagina.waitForFunction(() => {
      const balk = document.querySelector('#wb-alarm');
      return !balk || !balk.offsetParent;
    });

    /* Wat eerder niet weggeschreven kon worden zat nog in het geheugen en
       gaat nu alsnog mee. Er is dus niets kwijt als je ruimte maakt terwijl
       de app openstaat. */
    const bewaard = await pagina.evaluate(
      () => JSON.parse(localStorage.getItem('aue-werkbak-v1')).catalogus.length
    );
    assert.equal(bewaard, 2, 'allebei de onderdelen horen er nu in te staan');
    await pagina.close();
  });

  /**
   * ONLEESBARE OPSLAG — HET GEVAARLIJKSTE PAD IN DE APP.
   *
   * Een leesfout gaf eerst gewoon een lege app terug, zonder één woord uitleg.
   * Je ziet dan een leeg scherm, je typt één ding, en dat wordt weggeschreven
   * over de gegevens die niet gelezen konden worden. Nagespeeld met een opslag
   * die achteraan was afgeknipt: twee offertes erin, na alleen het uurtarief
   * wijzigen waren ze allebei weg.
   *
   * De tegenhanger is net zo belangrijk: een gezonde opslag mag hier niets van
   * merken. Een valse waarschuwing bij het opstarten is zijn eigen probleem.
   */
  const MET_OFFERTES = JSON.stringify({
    instellingen: { uurtariefCent: 7500 },
    offertes: [
      { id: 'o1', nummer: '25-001', kenteken: 'XX-123-Y', klant: { naam: 'Jansen' } },
      { id: 'o2', nummer: '25-002', kenteken: 'ZZ-999-A', klant: { naam: 'De Vries' } },
    ],
  });

  /** De app openen met een bepaalde inhoud in de opslag. */
  async function metOpslag(inhoud) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    await pagina.goto(paginaUrl('headroom'));
    await pagina.evaluate(([i]) => localStorage.setItem('aue-werkbak-v1', i), [inhoud]);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    return { pagina, fouten };
  }

  for (const [wat, inhoud] of [
    ['achteraan afgeknipt', MET_OFFERTES.slice(0, Math.floor(MET_OFFERTES.length * 0.8))],
    ['geen json', '{dit is geen json'],
    ['los stukje tekst', '""'],
    ['een lijst in plaats van een bak', '[1,2,3]'],
  ]) {
    test(`onleesbare opslag (${wat}) wordt opzijgezet en niet overschreven`, async () => {
      const { pagina, fouten } = await metOpslag(inhoud);

      assert.equal(await alarmTeZien(pagina), true, 'hier hoort de balk te staan');
      assert.match(
        await pagina.textContent('#wb-alarm-kop'),
        /niet te lezen/i,
        'de kop moet zeggen wat er mis is, niet dat opslaan niet lukt',
      );

      /* Eén onschuldige handeling. Die schreef de oude gegevens eerst weg. */
      await pagina.click('[data-tab="instellingen"]');
      await pagina.fill('#wb-i-uurtarief', '80');
      await pagina.click('[data-tab="offerte"]');

      const opzij = await pagina.evaluate(
        () => localStorage.getItem('aue-werkbak-v1-onleesbaar')
      );
      assert.equal(opzij, inhoud, 'de ruwe tekst hoort onaangeroerd apart te staan');

      /* En de balk blijft staan: dit lost zichzelf niet op doordat het
         opslaan daarna weer lukt. */
      assert.equal(await alarmTeZien(pagina), true, 'de melding hoort te blijven staan');
      assert.deepEqual(fouten, []);
      await pagina.close();
    });
  }

  /**
   * TWEE TABBLADEN TEGELIJK — HET STILSTE VERLIES.
   *
   * Elke keer opslaan schrijft de hele bak weg. Staat Headroom twee keer open,
   * dan heeft elk tabblad zijn eigen momentopname in het geheugen, en schrijft
   * wie het laatst opslaat zijn oude versie over het werk van de ander. De
   * snelkoppelingen op het beginscherm openen per tabblad een eigen venster,
   * dus dit gebeurt zomaar.
   *
   * Nagespeeld: in het ene tabblad een onderdeel neergezet, in het andere een
   * ander onderdeel, en na elke keer opslaan was het onderdeel van de ander
   * weg. Geen melding, niets te herstellen.
   */
  async function tweeTabbladen() {
    const context = await browser.newContext({ ...telefoon, acceptDownloads: true });
    const open = async () => {
      const p = await context.newPage();
      await p.goto(paginaUrl('headroom'));
      await p.evaluate(() => document.fonts.ready);
      return p;
    };
    return { context, a: await open(), b: await open() };
  }

  const onderdelenInOpslag = (pagina) => pagina.evaluate(
    () => (JSON.parse(localStorage.getItem('aue-werkbak-v1') || 'null')?.catalogus || [])
      .map((o) => o.omschrijving)
  );

  test('een leeg of onleesbaar instelveld wordt nooit nul', async () => {
    /**
     * WAAROM DEZE TEST BESTAAT
     * De velden lazen hun waarde met `Number(v) || 0`. Dat leest "60%" niet
     * als 60 maar als NaN, en maakt er dan 0 van. Hetzelfde bij een veld dat
     * je leegmaakt om iets nieuws te typen: zodra je eruit klikt staat er 0.
     *
     * Wat dat kost: uurtarief 0 maakt alle montage gratis, marge 0 verkoopt
     * elk onderdeel voor de inkoopprijs, en btw 0 levert facturen zonder btw
     * op — 21% te weinig gefactureerd én een verkeerde aangifte. Alle drie
     * zonder dat er iets op het scherm veranderde behalve dat ene getal.
     *
     * Een 0 die je zélf typt moet wel blijven staan: 0% btw bestaat, en een
     * klus zonder aanbetaling ook.
     */
    const { pagina, fouten } = await openWerkbak();
    await pagina.click('[data-tab="instellingen"]');

    const zet = async (kies, waarde) => {
      await pagina.fill(kies, waarde);
      await pagina.locator(kies).blur();
      await pagina.waitForFunction(
        () => JSON.parse(localStorage.getItem('aue-werkbak-v1') || 'null')?.instellingen != null
      );
      return pagina.evaluate(
        () => JSON.parse(localStorage.getItem('aue-werkbak-v1') || 'null')?.instellingen || {}
      );
    };

    /* Leeggemaakt: de standaardwaarde blijft staan, en die hoort ook in het
       veld te verschijnen zodat je ziet wat er gebeurde. */
    for (const [kies, sleutel, standaard] of [
      ['#wb-i-uurtarief', 'uurtariefCent', 7500],
      ['#wb-i-marge', 'margePct', 60],
      ['#wb-i-btw', 'btwPct', 21],
      ['#wb-i-aanbetaling', 'aanbetalingPct', 30],
    ]) {
      const leeg = await zet(kies, '');
      assert.equal(leeg[sleutel], standaard, `${kies} leeg hoort ${standaard} te blijven`);
      const rommel = await zet(kies, 'abc');
      assert.equal(rommel[sleutel], standaard, `${kies} met onzin hoort ${standaard} te blijven`);
      assert.notEqual(await pagina.inputValue(kies), '', `${kies} hoort weer gevuld te staan`);
    }

    /* Zo typen mensen een percentage echt. */
    assert.equal((await zet('#wb-i-marge', '45%')).margePct, 45);
    assert.equal((await zet('#wb-i-btw', '9%')).btwPct, 9);
    assert.equal((await zet('#wb-i-uurtarief', '€ 95,00')).uurtariefCent, 9500);

    /* En een nul die je zelf neerzet blijft een nul. */
    assert.equal((await zet('#wb-i-btw', '0')).btwPct, 0);
    assert.equal((await zet('#wb-i-aanbetaling', '0')).aanbetalingPct, 0);

    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('het tweede tabblad overschrijft het eerste niet meer', async () => {
    const { context, a, b } = await tweeTabbladen();

    await vulCatalogus(a, { naam: 'Gladen Mosconi 165 voorin' });
    await a.waitForFunction(
      () => (JSON.parse(localStorage.getItem('aue-werkbak-v1') || 'null')?.catalogus || []).length > 0
    );

    /* De browser tikt het andere tabblad aan zodra er één opslaat, dus daar
       hoort de melding te staan voordat je er iets probeert te bewaren. */
    await b.waitForSelector('#wb-alarm:not([hidden])');
    assert.match(await b.textContent('#wb-alarm-kop'), /nog ergens open/i);

    /* En nu doet hij in het tweede tabblad alsnog iets. */
    await vulCatalogus(b, { naam: 'Musway D8V3 versterker' });
    const over = await onderdelenInOpslag(b);
    assert.deepEqual(over, ['Gladen Mosconi 165 voorin'], 'het werk van het eerste tabblad hoort te blijven staan');
    assert.equal(await b.locator('#wb-alarm').isVisible(), true, 'de melding hoort te blijven staan');

    /* Wat in dit tabblad staat is niet kwijt: de reservekopie komt uit het
       geheugen, dus die bevat juist wat er niet weggeschreven kon worden. */
    const wacht = b.waitForEvent('download');
    await b.click('#wb-alarm-kopie');
    const bestand = await wacht;
    const stroom = await bestand.createReadStream();
    let tekst = '';
    for await (const stuk of stroom) tekst += stuk;
    const kopie = JSON.parse(tekst);
    assert.ok(
      (kopie.catalogus || []).some((o) => /Musway/.test(o.omschrijving || '')),
      'de reservekopie hoort het werk van dit tabblad te bevatten',
    );
    await context.close();
  });

  test('één tabblad merkt hier niets van', async () => {
    /* De tegenhanger: een valse melding bij normaal gebruik zou erger zijn
       dan het probleem. Drie keer opslaan, en na vernieuwen nog een keer. */
    const { pagina, fouten } = await openWerkbak();
    await vulCatalogus(pagina, { naam: 'Eerste onderdeel' });
    await vulCatalogus(pagina, { naam: 'Tweede onderdeel' });
    assert.equal(await pagina.locator('#wb-alarm').isVisible(), false, 'hier hoort niets te staan');

    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await vulCatalogus(pagina, { naam: 'Derde na vernieuwen' });
    const over = await onderdelenInOpslag(pagina);
    assert.equal(over.length, 3, 'alle drie de onderdelen horen bewaard te zijn');
    assert.equal(await pagina.locator('#wb-alarm').isVisible(), false, 'ook na vernieuwen niets');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('de knop biedt de onleesbare gegevens aan zoals ze waren', async () => {
    const stuk = MET_OFFERTES.slice(0, 120);
    const { pagina } = await metOpslag(stuk);
    const wacht = pagina.waitForEvent('download');
    await pagina.click('#wb-alarm-kopie');
    const bestand = await wacht;
    assert.match(bestand.suggestedFilename(), /^headroom-onleesbaar-\d{4}-\d{2}-\d{2}\.json$/);

    const stroom = await bestand.createReadStream();
    let tekst = '';
    for await (const stuk2 of stroom) tekst += stuk2;
    assert.equal(tekst, stuk, 'er mag niets aan de tekst veranderd zijn');
    await pagina.close();
  });

  for (const [wat, inhoud] of [
    ['een gewone opslag met offertes', MET_OFFERTES],
    ['een vrijwel lege maar geldige opslag', '{}'],
    ['een opslag met alleen instellingen', '{"instellingen":{"uurtariefCent":8500}}'],
  ]) {
    test(`${wat} geeft geen valse waarschuwing`, async () => {
      const { pagina, fouten } = await metOpslag(inhoud);
      assert.equal(await alarmTeZien(pagina), false, 'hier hoort niets te staan');
      const opzij = await pagina.evaluate(
        () => localStorage.getItem('aue-werkbak-v1-onleesbaar')
      );
      assert.equal(opzij, null, 'er hoort niets opzijgezet te zijn');
      assert.deepEqual(fouten, []);
      await pagina.close();
    });
  }

  test('een tweede leesfout verdringt de eerste redding niet', async () => {
    /* De eerste redding staat het dichtst bij het origineel. Open je de app
       daarna nog eens, dan mag die niet door een nieuwere poging worden
       overschreven. */
    const eerste = MET_OFFERTES.slice(0, 150);
    const { pagina } = await metOpslag(eerste);
    await pagina.evaluate(() => localStorage.setItem('aue-werkbak-v1', '{kapot opnieuw'));
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    const opzij = await pagina.evaluate(
      () => localStorage.getItem('aue-werkbak-v1-onleesbaar')
    );
    assert.equal(opzij, eerste, 'de eerste redding hoort te blijven staan');
    await pagina.close();
  });

  test('de knop in de balk maakt een reservekopie', async () => {
    /* Dit is het enige wat op dat moment nog helpt: het bestand wordt uit het
       geheugen opgebouwd, dus dat lukt ook als de opslag vol is. */
    const { pagina } = await metVolleOpslag();
    await vulCatalogus(pagina);
    const wacht = pagina.waitForEvent('download');
    await pagina.click('#wb-alarm-kopie');
    const bestand = await wacht;
    assert.match(bestand.suggestedFilename(), /^headroom-\d{4}-\d{2}-\d{2}\.json$/);
    await pagina.close();
  });

  test('de balk past op een telefoon van 320 pixels', async () => {
    const pagina = await browser.newPage({ ...telefoon, viewport: { width: 320, height: 844 } });
    await pagina.addInitScript(() => {
      const echt = Storage.prototype.setItem;
      Storage.prototype.setItem = function (sleutel, waarde) {
        if (sleutel === 'aue-werkbak-v1') {
          const fout = new Error('vol');
          fout.name = 'QuotaExceededError';
          throw fout;
        }
        return echt.call(this, sleutel, waarde);
      };
    });
    await pagina.goto(paginaUrl('headroom?tab=catalogus'));
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.fill('#wb-o-naam', 'Speakers voor');
    await pagina.fill('#wb-o-inkoop', '240,00');
    await pagina.click('#wb-o-bewaar');
    await pagina.waitForSelector('#wb-alarm:not([hidden])');

    const overloop = await pagina.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    assert.equal(overloop, 0, 'de balk steekt uit');
    const knop = await pagina.evaluate(
      () => Math.round(document.querySelector('#wb-alarm-kopie').getBoundingClientRect().height)
    );
    assert.ok(knop >= 38, `de knop is maar ${knop} pixels hoog`);
    await pagina.close();
  });

  /* ================= DE RESERVEKOPIE ================= */
  /**
   * EEN RESERVEKOPIE MOET ALLES TERUGBRENGEN WAT ERIN ZIT.
   *
   * Het venster zegt met zoveel woorden "alles wat nu in Headroom staat wordt
   * vervangen". Deed het dat niet helemaal, dan verlies je iets terwijl je net
   * dacht dat je iets terugzette — en dat merk je pas dagen later.
   */
  test('een reservekopie brengt ook je lopende offerte en je meetrapport terug', async () => {
    const { pagina: a } = await openWerkbak();
    await vulCatalogus(a);
    await a.fill('#wb-naam', 'Jan Bakker');
    await a.click('#wb-onderdelen .wb-toevoeg >> nth=0');
    await a.click('[data-tab="meting"]');
    await a.fill('#mr-klant', 'Jan Bakker');
    await a.fill('#mr-kenteken', '11AB22');
    await a.waitForFunction(() =>
      (JSON.parse(localStorage.getItem('aue-werkbak-v1') || 'null')?.meting || {}).kenteken === '11AB22'
    );
    const kopie = await a.evaluate(() => JSON.stringify({
      soort: 'reservekopie', ...JSON.parse(localStorage.getItem('aue-werkbak-v1')),
    }));
    await a.close();

    /* Een andere telefoon, waar hij net met een andere klant bezig is. */
    const { pagina: b, fouten } = await openWerkbak();
    await b.fill('#wb-naam', 'Sanne de Vries');
    await b.click('[data-tab="meting"]');
    await b.fill('#mr-klant', 'Sanne de Vries');
    b.on('dialog', (d) => d.accept());
    await b.click('[data-tab="instellingen"]');
    await b.setInputFiles('#wb-import', {
      name: 'headroom-2026-09-25.json',
      mimeType: 'application/json',
      buffer: Buffer.from(kopie),
    });

    await b.waitForFunction(() => document.querySelector('#wb-naam').value === 'Jan Bakker');
    assert.equal(await b.inputValue('#mr-klant'), 'Jan Bakker', 'het meetrapport hoort terug te komen');
    assert.equal(await b.inputValue('#mr-kenteken'), '11AB22');

    /* En het moet blijven staan als je de app opnieuw opent: anders schrijft
       wat er op het scherm stond er alsnog overheen. */
    await b.reload();
    await b.click('[data-tab="meting"]');
    assert.equal(await b.inputValue('#wb-naam'), 'Jan Bakker');
    assert.equal(await b.inputValue('#mr-klant'), 'Jan Bakker');
    assert.deepEqual(fouten, []);
    await b.close();
  });

  /* ================= HET RAPPORTNUMMER ================= */
  test('twee klanten krijgen nooit hetzelfde rapportnummer', async () => {
    /**
     * Typ je de volgende klant over het vorige rapport heen zonder eerst
     * opnieuw te beginnen, dan kregen ze allebei 26-001. Twee rapporten met
     * hetzelfde nummer kun je later niet meer uit elkaar halen.
     */
    const { pagina, fouten } = await openWerkbak();
    pagina.on('dialog', (d) => d.accept());
    await pagina.click('[data-tab="meting"]');
    await pagina.evaluate(() => { window.print = () => {}; });

    const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const afdrukken = async (klant, plaat) => {
      await pagina.fill('#mr-klant', klant);
      await pagina.fill('#mr-kenteken', plaat);
      for (const veld of ['voorBeeld', 'naBeeld']) {
        await pagina.setInputFiles(`[data-beeld="${veld}"]`, {
          name: `${veld}.png`, mimeType: 'image/png', buffer: Buffer.from(PIXEL, 'base64'),
        });
      }
      await pagina.waitForFunction(() => document.querySelector('#mr-print').disabled === false);
      await pagina.click('#mr-print');
      return pagina.inputValue('#mr-nummer');
    };

    const eerste = await afdrukken('Jan Bakker', '11AB22');
    assert.match(eerste, /^\d{2}-\d{3}$/);

    /* Nog een keer hetzelfde rapport afdrukken houdt het nummer. */
    await pagina.click('#mr-print');
    assert.equal(await pagina.inputValue('#mr-nummer'), eerste);

    /* Een andere auto krijgt een eigen nummer. */
    const tweede = await afdrukken('Sanne de Vries', '92DJHG');
    assert.notEqual(tweede, eerste);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('opnieuw beginnen maakt het rapport helemaal leeg', async () => {
    const { pagina, fouten } = await openWerkbak();
    pagina.on('dialog', (d) => d.accept());
    await pagina.click('[data-tab="meting"]');
    await pagina.fill('#mr-klant', 'Jan Bakker');
    await pagina.fill('#mr-kenteken', '11AB22');
    await pagina.click('#mr-systeem-erbij');

    await pagina.click('#mr-nieuw');
    await pagina.waitForFunction(() => document.querySelector('#mr-klant').value === '');
    assert.equal(await pagina.inputValue('#mr-kenteken'), '');
    assert.equal(await pagina.inputValue('#mr-nummer'), '', 'het nummer hoort ook leeg te zijn');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('overnemen uit de offerte scheelt overtypen', async () => {
    const { pagina, fouten } = await openWerkbak();
    await vulCatalogus(pagina);
    await pagina.fill('#wb-naam', 'Sanne de Vries');
    await pagina.fill('#wb-kenteken', '92DJHG');
    await pagina.click('#wb-kenteken-form button[type=submit]');
    await pagina.waitForFunction(() =>
      document.querySelector('#wb-auto-melding').textContent.includes('Gevonden')
    );
    await pagina.click('#wb-onderdelen .wb-toevoeg >> nth=0');

    await pagina.click('[data-tab="meting"]');
    await pagina.click('#mr-uit-offerte');
    assert.equal(await pagina.inputValue('#mr-klant'), 'Sanne de Vries');
    assert.equal(await pagina.inputValue('#mr-kenteken'), '92DJHG');
    // De RDW zet het merk ook in de handelsbenaming; dat mag er niet twee keer in.
    assert.equal(await pagina.inputValue('#mr-auto'), 'Saab 9-3');
    // De regels van de offerte worden de systeemtabel.
    assert.equal(
      await pagina.inputValue('[data-sys="merktype"][data-rij="0"]'),
      'Premium 2-weg composet voor'
    );
    assert.deepEqual(fouten, []);
    await pagina.close();
  });
});

/**
 * DE WERKBON EN HET AUTODOSSIER.
 *
 * Hier draait het om wat er in de werkplaats gebeurt: klopt elk kabeltje, en
 * staat er op de bon wat er over deze auto is vastgelegd. Twee dingen mogen
 * hier nooit misgaan — een prijs op de werkbon, en een verzonnen speakermaat.
 */
describe('de werkbon en het autodossier', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  const GOLF = [{
    kenteken: 'XX99XX',
    voertuigsoort: 'Personenauto',
    merk: 'VOLKSWAGEN',
    handelsbenaming: 'GOLF VII 1.4 TSI',
    eerste_kleur: 'ZWART',
    datum_eerste_toelating: '20180417',
  }];

  async function openWerkbak(voertuig = GOLF) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    await pagina.route(RDW_VOERTUIG, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(voertuig) })
    );
    await pagina.goto(paginaUrl('headroom'));
    await pagina.evaluate(() => document.fonts.ready);
    return { pagina, fouten };
  }

  /** Een composet met de ringen en kabels die erbij horen. */
  async function vulOnderdeelMetKabels(pagina) {
    await pagina.click('[data-tab="catalogus"]');
    await pagina.fill('#wb-o-naam', 'Premium 2-weg composet voor');
    await pagina.selectOption('#wb-o-soort', 'speakers-voor');
    await pagina.fill('#wb-o-artikelnummer', 'GL-165-2W');
    await pagina.fill('#wb-o-leverancier', 'Gladen');
    await pagina.fill('#wb-o-inkoop', '240,00');
    await pagina.fill('#wb-o-marge', '60');
    await pagina.fill('#wb-o-uren', '3');
    await pagina.click('#wb-o-toebehoren-erbij');
    const rij = pagina.locator('.wb-toebehoren').last();
    await rij.locator('.wb-t-naam').fill('Adapterringen VW 165 mm');
    await rij.locator('.wb-t-artikel').fill('ACV-271120-05');
    await rij.locator('.wb-t-leverancier').fill('ACV');
    await rij.locator('.wb-t-aantal').fill('2');
    await rij.locator('.wb-t-inkoop').fill('14,50');
    await rij.locator('.wb-t-inkoop').blur();
    await pagina.click('#wb-o-bewaar');
    await pagina.click('[data-tab="offerte"]');
  }

  test('de kabels tellen mee in de prijs die de klant betaalt', async () => {
    const { pagina, fouten } = await openWerkbak();
    await vulOnderdeelMetKabels(pagina);
    await pagina.click('#wb-onderdelen .wb-toevoeg >> nth=0');
    // 240 + 2x 14,50 = 269 inkoop, +60% = 430,40, plus 3 uur à 75 = 225.
    // Samen 655,40 excl, 793,03 incl. Zonder de ringen zou het 736,89 zijn:
    // die 56 euro liep je elke klus mis.
    assert.equal(await pagina.textContent('#wb-totaal'), '€ 793,03');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('de app zegt het als er over deze auto nog niets vastligt', async () => {
    const { pagina } = await openWerkbak();
    await pagina.fill('#wb-kenteken', 'XX99XX');
    await pagina.click('#wb-kenteken-form button[type=submit]');
    await pagina.waitForFunction(() =>
      document.querySelector('#wb-auto-melding').textContent.includes('Gevonden')
    );
    assert.match(await pagina.textContent('#wb-dossier-melding'), /nog niets vastgelegd/);
    await pagina.close();
  });

  test('de RDW-naam wordt netjes geschreven, met de Romeinse cijfers heel', async () => {
    // "GOLF VII 1.4 TSI" mag geen "Golf Vii 1.4 Tsi" worden: dat staat zo op
    // de offerte van de klant.
    const { pagina } = await openWerkbak();
    await pagina.fill('#wb-kenteken', 'XX99XX');
    await pagina.click('#wb-kenteken-form button[type=submit]');
    await pagina.waitForFunction(() =>
      document.querySelector('#wb-auto-melding').textContent.includes('Gevonden')
    );
    assert.equal(await pagina.inputValue('#wb-model'), 'Golf VII 1.4 TSI');
    await pagina.close();
  });

  test('een model vastleggen doe je vanaf de offerte, en het blijft staan', async () => {
    const { pagina, fouten } = await openWerkbak();
    await pagina.fill('#wb-kenteken', 'XX99XX');
    await pagina.click('#wb-kenteken-form button[type=submit]');
    await pagina.waitForFunction(() =>
      document.querySelector('#wb-auto-melding').textContent.includes('Gevonden')
    );
    await pagina.click('#wb-dossier-melding .wb-link');
    await pagina.waitForTimeout(150);

    // Het dossier hoort op de modelnaam te staan, niet op de uitvoering: de
    // speakermaat van een 1.4 TSI is dezelfde als die van een 2.0 TDI.
    assert.equal(await pagina.inputValue('#wb-a-naam'), 'Volkswagen Golf');
    // En de bouwjaren blijven leeg: 2018 is deze auto, niet de generatie.
    assert.equal(await pagina.inputValue('#wb-a-van'), '');

    await pagina.fill('[data-dossier="speakerVoor"]', '165 mm (6,5")');
    await pagina.fill('[data-dossier="radio"]', 'Composition Media');
    await pagina.fill('[data-dossier="stekker"]', 'Quadlock');
    await pagina.click('#wb-a-bewaar');
    await pagina.click('[data-tab="offerte"]');
    await pagina.waitForTimeout(150);
    assert.match(await pagina.textContent('#wb-dossier-melding'), /Vastgelegd: Volkswagen Golf/);

    // Na opnieuw openen staat het er nog.
    await pagina.reload();
    await pagina.waitForSelector('#wb-a-lijst', { state: 'attached' });
    await pagina.click('[data-tab="autos"]');
    assert.match(await pagina.textContent('#wb-a-lijst'), /Volkswagen Golf/);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('de werkbon komt eruit met de auto in de bestandsnaam', async () => {
    const { pagina, fouten } = await openWerkbak();
    await vulOnderdeelMetKabels(pagina);
    await pagina.fill('#wb-kenteken', 'XX99XX');
    await pagina.click('#wb-kenteken-form button[type=submit]');
    await pagina.waitForFunction(() =>
      document.querySelector('#wb-auto-melding').textContent.includes('Gevonden')
    );
    await pagina.click('#wb-onderdelen .wb-toevoeg >> nth=0');

    const wachten = pagina.waitForEvent('download');
    await pagina.click('#wb-werkbon');
    const bestand = await wachten;
    assert.match(bestand.suggestedFilename(), /^werkbon-\d{4}-\d{3}-XX99XX\.pdf$/);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een lege offerte levert geen werkbon op', async () => {
    const { pagina } = await openWerkbak();
    let gemeld = '';
    pagina.on('dialog', (venster) => { gemeld = venster.message(); venster.dismiss(); });
    await pagina.click('#wb-werkbon');
    await pagina.waitForTimeout(200);
    assert.match(gemeld, /eerst iets/);
    await pagina.close();
  });

  test('het tabblad Auto\'s past ook op een smal scherm', async () => {
    for (const breedte of [320, 390]) {
      const pagina = await browser.newPage({ ...telefoon, viewport: { width: breedte, height: 844 } });
      await pagina.goto(paginaUrl('headroom'));
      await pagina.evaluate(() => document.fonts.ready);
      for (const tab of ['autos', 'catalogus']) {
        await pagina.click(`[data-tab="${tab}"]`);
        if (tab === 'catalogus') await pagina.click('#wb-o-toebehoren-erbij');
        const overloop = await pagina.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        assert.equal(overloop, 0, `${tab} bij ${breedte} pixels: er steekt iets uit`);
      }
      await pagina.close();
    }
  });
});

/**
 * EEN PRIJSLIJST INLEZEN.
 *
 * Zo komen de leveranciersprijzen in Headroom: als bestand dat Justus zelf
 * inleest. Twee dingen mogen daarbij nooit gebeuren — zijn instellingen en
 * zijn eigen werk wissen, en alles dubbel in de lijst zetten.
 */
/**
 * EEN BESCHADIGDE RESERVEKOPIE MAG NIETS WISSEN.
 *
 * Nagespeeld met een reservekopie waarin één regel van de onderdelenlijst
 * stuk was. Wat Justus toen achter elkaar te zien kreeg:
 *
 *   "Teruggezet: 1 onderdeel, 0 offertes, 0 auto's."
 *   "Dit bestand kon ik niet lezen. Komt het uit Headroom?"
 *
 * Die tweede melding is onwaar, en dat is het gevaarlijke eraan. Het bestand
 * wás gelezen, alles wás vervangen en al weggeschreven, en de offerte en de
 * auto die erin stonden waren weg. Wie leest dat de app het bestand niet kon
 * lezen, denkt dat er niets gebeurd is en gaat niet op zoek naar zijn werk.
 *
 * Deze tests kijken naar het enige wat telt: staat zijn werk er na afloop nog?
 */
/**
 * HET MEETRAPPORT BLIJFT OP HET VEL.
 *
 * De plek voor elke grafiek was een vaste rekensom met 92 mm voor de kop, de
 * titel, de uitleg en de voetregel. Dat klopt zolang de uitleg kort is.
 * Nagemeten op een blad van 1115 pixels: bij 509 tekens toelichting liep er
 * 10 pixels van het vel af, bij een toelichting van een alinea of zes 109
 * pixels. Dat is ruim een kwart pagina — de onderste grafiek en de voetregel
 * stonden dus niet meer op het vel waar "2 / 3" onder hoort te staan, en dat
 * rapport gaat mee naar de klant.
 *
 * Deze tests kruisen de vorm van de schermafbeelding met de lengte van de
 * toelichting, want die twee vochten met elkaar: het plaatje mocht het blad
 * niet hoger maken, en de tekst ook niet.
 */
describe('het meetrapport past op het papier', alsGebouwd, () => {
  const telefoon = { viewport: { width: 1100, height: 1400 } };

  /* Schermafbeeldingen in drie vormen. Staand was het geval waar het eerder
     op misging: een hoog plaatje maakte het blad hoger dan een vel. */
  const plaat = (b, h) => 'data:image/svg+xml;base64,' + Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${b}" height="${h}">`
    + `<rect width="${b}" height="${h}" fill="#222"/></svg>`
  ).toString('base64');
  const VORMEN = { liggend: plaat(1280, 480), vierkant: plaat(800, 800), staand: plaat(600, 1400) };

  const ZIN = 'De linkervoordeur geeft een resonantie rond 90 Hz en de kofferklep rammelt mee. ';
  const TEKSTEN = {
    geen: '',
    'kort': ZIN.trim(),
    'een alinea': ZIN.repeat(5).trim(),
    'een halve pagina': ZIN.repeat(15).trim(),
    'een hele pagina': ZIN.repeat(30).trim(),
  };

  const RAPPORT = {
    soort: 'geluid', nummer: '26-001', datum: '2026-11-04', klant: 'Mark de Vries',
    kenteken: 'XX99XX', auto: 'Volkswagen Golf', bouwjaar: '2018',
    meetpositie: 'Oorhoogte bestuurder, deuren dicht', systeem: [], kort: [],
    faseVoor: '', faseNa: '', faseToelichting: '', accu: { type: '', metingen: {} },
    accuToelichting: '', nazorg: {},
  };

  /* Het rapport wordt pas getekend als je op afdrukken tikt, dus die knop
     moeten we indrukken — met window.print eruit, anders blijft hij hangen. */
  async function drukAf(meting) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.goto(`${paginaUrl('headroom')}?tab=meting`);
    await pagina.evaluate((m) => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      s.meting = m;
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    }, meting);
    await pagina.reload();
    await pagina.evaluate(() => { window.print = () => {}; });
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.click('#mr-print');
    await pagina.emulateMedia({ media: 'print' });
    const uit = await pagina.evaluate(() => {
      const bladen = [...document.querySelectorAll('.mr-blad')];
      return bladen.map((b, i) => {
        const r = b.getBoundingClientRect();
        let diep = r.top;
        let wie = '';
        for (const el of b.querySelectorAll('*')) {
          const k = el.getBoundingClientRect();
          if (k.height === 0 || k.width === 0) continue;
          if (k.bottom > diep) { diep = k.bottom; wie = el.tagName.toLowerCase(); }
        }
        return { blad: i + 1, hoogte: Math.round(r.height), eraf: Math.round(diep - r.bottom), diepste: wie };
      });
    });
    await pagina.close();
    return { bladen: uit, fouten };
  }

  for (const [vorm, bron] of Object.entries(VORMEN)) {
    for (const [hoeveel, tekst] of Object.entries(TEKSTEN)) {
      test(`${vorm} beeld met ${hoeveel} toelichting blijft op het vel`, async () => {
        const { bladen, fouten } = await drukAf({
          ...RAPPORT, voorBeeld: bron, naBeeld: bron, responsToelichting: tekst,
        });
        assert.ok(bladen.length >= 2, 'er is geen rapport getekend');
        for (const b of bladen) {
          assert.ok(b.eraf <= 1,
            `blad ${b.blad} loopt ${b.eraf}px van het vel (tot in de ${b.diepste})`);
        }
        /* Alle bladen even hoog: anders rekent de printer er een extra vel
           bij terwijl er "2 / 3" onderaan staat. */
        const hoogtes = [...new Set(bladen.map((b) => b.hoogte))];
        assert.equal(hoogtes.length, 1, `de bladen zijn niet even hoog: ${hoogtes.join(', ')}`);
        assert.deepEqual(fouten, []);
      });
    }
  }

  test('de grafiek krimpt mee in plaats van het vel te laten groeien', async () => {
    // Zonder deze test zou een onzichtbare grafiek ook groen staan.
    const pagina = await browser.newPage(telefoon);
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.goto(`${paginaUrl('headroom')}?tab=meting`);
    const hoogteBij = async (tekst) => {
      await pagina.evaluate((m) => {
        const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
        s.meting = m;
        localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
      }, { ...RAPPORT, voorBeeld: VORMEN.liggend, naBeeld: VORMEN.liggend, responsToelichting: tekst });
      await pagina.reload();
      await pagina.evaluate(() => { window.print = () => {}; });
      await pagina.evaluate(() => document.fonts.ready);
      await pagina.click('#mr-print');
      await pagina.emulateMedia({ media: 'print' });
      const hoog = await pagina.evaluate(() =>
        Math.round(document.querySelector('.mr-beeld img').getBoundingClientRect().height));
      /* Terug naar de schermweergave: in de printweergave is de app zelf
         verborgen, en dan is de knop bij de volgende meting niet te vinden. */
      await pagina.emulateMedia({ media: 'screen' });
      return hoog;
    };
    const kort = await hoogteBij(TEKSTEN.kort);
    const lang = await hoogteBij(TEKSTEN['een halve pagina']);
    assert.ok(kort > 200, `bij een korte uitleg is de grafiek maar ${kort}px hoog`);
    assert.ok(lang < kort, `de grafiek krimpt niet mee: ${kort}px bij kort, ${lang}px bij lang`);
    assert.ok(lang > 40, `de grafiek is met ${lang}px niet meer te lezen`);
    await pagina.close();
  });
});

/**
 * ALS HET NIET PAST, ZEGT HIJ HET VOORDAT JE AFDRUKT.
 *
 * Op het blad met de grafieken krimpen die mee met je tekst. Op het
 * samenvattingsblad en het accublad staat alleen tekst, en die kan nergens
 * heen: een blad is 295 mm en groeit niet mee.
 *
 * Nagemeten: bij ongeveer 640 tekens per kort punt valt er al iets buiten het
 * samenvattingsblad, bij 960 tekens per punt ruim een derde pagina, en op het
 * accublad past de toelichting tot zo'n 1600 tekens. Daar valt niets aan te
 * rekken zonder de tekst te verbergen, en een rapport waarvan de onderkant
 * ontbreekt is erger dan een rapport dat je eerst inkort. Dus meet de app het
 * echte blad op en zegt hij wat er niet past, met het blad erbij en hoeveel
 * millimeter het scheelt.
 */
/**
 * DE LEGENDA VAN HET BEDRADINGSPLAN BLIJFT BIJ HET SCHEMA.
 *
 * De regel die uitlegt wat grijs, oranje en gestippeld betekenen stond als
 * laatste element van het blad, na de let-op-lijst. Die lijst groeit met elk
 * onderdeel waarvan het vermogen of de impedantie nog niet bekend is. Bij een
 * plan met zeven regels werd hij zo lang dat de legenda op het volgende vel
 * belandde: de uitleg van het schema lag dan op een ander papier dan het
 * schema zelf. Nagemeten door het plan echt naar A4 te renderen.
 *
 * CLAUDE.md zegt het ook met zoveel woorden: uitleg hoort bij het beeld.
 */
describe('het bedradingsplan houdt de legenda bij het schema', alsGebouwd, () => {
  const papier = { viewport: { width: 794, height: 1123 } };

  const regel = (id, omschrijving, soort) => ({
    id, omschrijving, soort, aantal: 1, inkoopCent: 24000, margePct: 60, uren: 2, toebehoren: [],
  });

  /* Zeven onderdelen: zo wordt de let-op-lijst lang genoeg om de legenda
     vroeger van het blad te duwen. */
  const VOL = [
    regel('r1', 'Gladen Mosconi Pro 165.2 composet voor', 'speakers-voor'),
    regel('r2', 'Gladen Mosconi Pro 165 coaxiaal achter', 'speakers-achter'),
    regel('r3', 'JL Audio 13W7AE subwoofer in eigen kist', 'subwoofer'),
    regel('r4', 'Musway D8 versterker met DSP', 'versterker'),
    regel('r5', 'Alpine iLX-F905D met CarPlay', 'carplay'),
    regel('r6', 'STEG Masterstroke MSK 4-kanaals eindtrap', 'versterker'),
    regel('r7', 'Gladen RS 08 kofferbaksubwoofer', 'subwoofer'),
  ];

  async function drukPlanAf(regels) {
    const pagina = await browser.newPage(papier);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.goto(`${paginaUrl('headroom')}?tab=offerte`);
    await pagina.evaluate((r) => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      s.concept = {
        nummer: '2026-050', datum: '2026-11-06', klant: { naam: 'Mark de Vries' },
        auto: { kenteken: 'XX99XX', merk: 'Volkswagen', model: 'Golf', bouwjaar: '2018' },
        regels: r,
      };
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    }, regels);
    await pagina.goto(`${paginaUrl('headroom')}?tab=bedrading`);
    await pagina.evaluate(() => { window.print = () => {}; });
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.click('#bd-print');
    await pagina.emulateMedia({ media: 'print' });
    const uit = await pagina.evaluate(() => {
      const schemas = document.querySelector('#wb-print .bd-blad-schemas');
      const legenda = document.querySelector('#wb-print .bd-legenda');
      if (!schemas || !legenda) return { schemas: !!schemas, legenda: !!legenda };
      const s = schemas.getBoundingClientRect();
      const l = legenda.getBoundingClientRect();
      return {
        schemas: true,
        legenda: true,
        erin: schemas.contains(legenda),
        nietAfbreken: getComputedStyle(schemas).breakInside,
        /* Staat hij onder allebei de kolommen, of naast een ervan? */
        onderBeide: [...schemas.children]
          .filter((k) => k !== legenda)
          .every((k) => l.top >= k.getBoundingClientRect().bottom - 1),
        afstandTotOnderkant: Math.round(s.bottom - l.bottom),
      };
    });
    await pagina.close();
    return { ...uit, fouten };
  }

  test('de legenda staat in hetzelfde blok als de twee schema\'s', async () => {
    const uit = await drukPlanAf(VOL);
    assert.ok(uit.schemas, 'er is geen schemablok getekend');
    assert.ok(uit.legenda, 'de legenda staat niet op het plan');
    assert.ok(uit.erin,
      'de legenda staat buiten het schemablok en kan dus op een ander vel belanden');
    assert.equal(uit.nietAfbreken, 'avoid',
      'het schemablok mag afbreken, dus beeld en uitleg kunnen alsnog uit elkaar vallen');
    assert.deepEqual(uit.fouten, []);
  });

  test('de legenda staat onder allebei de schema\'s, niet naast een ervan', async () => {
    /* Hij hoort bij het stroomschema en bij het audioschema. Staat hij naast
       een van de twee, dan lijkt hij maar bij dat ene te horen.
       Over de breedte doen we geen uitspraak: de site houdt alinea's op 65
       tekens (`p { max-width: 65ch }` in global.css), en die leesbreedte
       hoort hier net zo goed te gelden. */
    const uit = await drukPlanAf(VOL);
    assert.ok(uit.onderBeide, 'de legenda staat naast een schema in plaats van eronder');
  });

  test('ook bij een plan met één onderdeel staat hij er', async () => {
    const uit = await drukPlanAf([regel('r1', 'Composet voor', 'speakers-voor')]);
    assert.ok(uit.legenda, 'bij een klein plan ontbreekt de legenda');
    assert.ok(uit.erin);
    assert.deepEqual(uit.fouten, []);
  });
});

/**
 * DE AGENDA ZEGT HET ALS ER TE VEEL OP EEN DAG STAAT.
 *
 * De app plande twee klussen op dezelfde dag zonder er iets van te zeggen.
 * Sinds een klus meerdere dagen kan beslaan gebeurt dat makkelijker: een klus
 * van twee werkdagen die op vrijdag begint loopt tot zaterdag, en op die
 * zaterdag stond al iets anders.
 *
 * De rekensom zelf staat in headroom.test.js. Deze tests kijken of Justus het
 * ook echt ziet staan op het tabblad Agenda, op zijn telefoon.
 */
/**
 * DE BALK ONDERAAN ZEGT WAAR ZIJN BEDRAG OVER GAAT.
 *
 * Die balk blijft op elk tabblad staan. Er stond alleen "Totaal", en op het
 * tabblad Rapport leverde dat een scherm op dat zichzelf tegensprak: boven
 * "Omzet incl. btw € 5.203,00", onderaan in het grootste geldlettertype van
 * de pagina "Totaal € 0,00". Dat laatste is de offerte waar je aan werkt.
 * Nagespeeld met twee betaalde klussen en geen offerte in bewerking.
 */
/**
 * EEN OFFERTE ZONDER LEESBARE DATUM MAG HET BEWAREN NIET BREKEN.
 *
 * bewaarConcept() en bewaarOfferte() riepen allebei
 * `offerte.datum.toISOString()` aan zonder iets eromheen. Is die datum er niet
 * of is hij onleesbaar, dan gooit dat "Invalid time value" en stopt het
 * bewaren halverwege.
 *
 * Nagespeeld met een concept zonder datum in de opslag, zoals dat uit een
 * oudere reservekopie kan komen: je typt een naam, je ziet hem op het scherm
 * staan, en in de opslag verandert niets — die bleef op 299 tekens. Je werk is
 * weg zodra je de app sluit, en het enige teken is een foutmelding die je op
 * een telefoon nooit te zien krijgt.
 */
/**
 * AANPASSEN BLIJFT BIJ HET ONDERDEEL DAT JE OPEN HEBT.
 *
 * "Aanpassen" onthield het rangnummer van de regel in de lijst. Haal je
 * daarna een ánder onderdeel weg, dan schuift de lijst op en wijst dat nummer
 * naar de verkeerde regel.
 *
 * Nagespeeld met drie onderdelen: tik "Aanpassen" bij de derde, haal de
 * eerste weg, verander de naam, tik "Bewaar". De derde stond er daarna nog
 * precies zoals hij was en de aangepaste versie kwam er als vierde bij. Haal
 * je er twee weg, dan ontstond er een gat in de lijst dat als `null` in de
 * opslag belandde — en daar liep de app op stuk.
 */
/**
 * DE STATUSKNOP IS MET EEN DUIM TE RAKEN.
 *
 * Bij een bewaarde offerte staat de stand in een pilletje, en daarop tikken
 * zet hem een stap verder: concept, verstuurd, aanbetaald, gefactureerd,
 * betaald. Dat is met opzet zo gemaakt, om het met olie aan je handen te
 * kunnen doen zonder een menu open te klappen.
 *
 * Nagemeten op 390 pixels was dat pilletje 20 pixels hoog — ongeveer drie en
 * een halve millimeter. De knop "Openen" ernaast in dezelfde rij is 40 pixels.
 * De knop die juist voor vette vingers bedoeld was, was dus de kleinste van de
 * twee, en hij bepaalt wel of een klus als betaald meetelt in de omzetcijfers
 * op het tabblad Rapport.
 *
 * Op het tabblad Klanten is hetzelfde pilletje géén knop maar een label. Dat
 * blijft klein: daar valt niets te raken.
 */
describe('de statusknop bij een bewaarde offerte', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  const BAK = {
    instellingen: { iban: 'NL00BANK0123456789' },
    offertes: [{
      id: 'o1', nummer: '2026-001', status: 'concept', datum: '2026-11-01T00:00:00.000Z',
      klant: { naam: 'Jan Jansen', telefoon: '0612345678' },
      auto: { kenteken: 'XX99XX', merk: 'BMW', model: '320i' },
      regels: [{ id: 'r1', omschrijving: 'Composet voor', aantal: 1, vastExclCent: 50000 }],
    }],
  };

  async function metOffertes(tab) {
    const pagina = await browser.newPage(telefoon);
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.goto(`${paginaUrl('headroom')}?tab=${tab}`);
    await pagina.evaluate((b) => {
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(b));
    }, BAK);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(350);
    return pagina;
  }

  test('hij is net zo groot als de knop ernaast', async () => {
    const pagina = await metOffertes('offerte');
    const uit = await pagina.evaluate(() => {
      const chip = document.querySelector('#wb-opgeslagen button.wb-status')
        || document.querySelector('button.wb-status');
      const open = chip?.parentElement?.querySelector('.wb-open-offerte');
      const h = (el) => (el ? Math.round(el.getBoundingClientRect().height) : 0);
      return { chip: h(chip), open: h(open), tekst: chip?.textContent?.trim() || '',
        breed: document.documentElement.scrollWidth };
    });
    assert.equal(uit.tekst, 'concept', 'de statusknop staat er niet');
    assert.ok(uit.chip >= 40,
      `de statusknop is ${uit.chip} pixels hoog; met een duim raak je dat niet`);
    assert.ok(uit.chip >= uit.open,
      `de statusknop (${uit.chip}px) is kleiner dan "Openen" ernaast (${uit.open}px)`);
    assert.equal(uit.breed, 390, `de pagina is ${uit.breed} pixels breed geworden`);
    await pagina.close();
  });

  test('en hij doet nog steeds wat hij deed', async () => {
    const pagina = await metOffertes('offerte');
    const stand = () => pagina.evaluate(() => {
      const bak = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      return {
        opslag: bak.offertes?.[0]?.status,
        scherm: document.querySelector('button.wb-status')?.textContent?.trim(),
      };
    });
    assert.deepEqual(await stand(), { opslag: 'concept', scherm: 'concept' });
    await pagina.locator('button.wb-status').first().click();
    await pagina.waitForTimeout(250);
    assert.deepEqual(await stand(), { opslag: 'verstuurd', scherm: 'verstuurd' },
      'tikken op de status zet hem niet meer een stap verder');
    await pagina.locator('button.wb-status').first().click();
    await pagina.waitForTimeout(250);
    assert.deepEqual(await stand(), { opslag: 'aanbetaald', scherm: 'aanbetaald' });
    await pagina.close();
  });

  test('op Klanten blijft hetzelfde pilletje een klein label', async () => {
    /* Daar is het geen knop. Werd dat ook groot, dan werd die lijst twee keer
       zo lang zonder dat er iets te tikken valt. */
    const pagina = await metOffertes('klanten');
    await pagina.evaluate(() => document.querySelector('#kl-lijst [data-klant]')?.click());
    await pagina.waitForTimeout(250);
    await pagina.evaluate(() => document.querySelector('[data-kltab="offertes"]')?.click());
    await pagina.waitForTimeout(250);
    const uit = await pagina.evaluate(() => {
      const label = document.querySelector('#kl-inhoud span.wb-status');
      return {
        gevonden: !!label,
        h: label ? Math.round(label.getBoundingClientRect().height) : 0,
        breed: document.documentElement.scrollWidth,
      };
    });
    assert.ok(uit.gevonden, 'het statuslabel staat niet op het tabblad Klanten');
    assert.ok(uit.h < 30, `het label is ${uit.h} pixels hoog geworden; het hoort klein te blijven`);
    assert.equal(uit.breed, 390);
    await pagina.close();
  });
});

describe('een onderdeel aanpassen terwijl de lijst verschuift', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  const ONDERDEEL = (naam) => ({
    omschrijving: naam, toelichting: '', soort: 'speakers-voor', merk: 'Gladen',
    artikelnummer: naam, leverancier: 'Caraudio', inkoopCent: 20000,
    uren: 2, toebehoren: [],
  });

  /* Het laatste onderdeel openen, dan `hoeveelWeg` andere weghalen, dan de
     naam veranderen en bewaren. */
  async function speel(hoeveelWeg) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.goto(`${paginaUrl('headroom')}?tab=catalogus`);
    await pagina.evaluate((lijst) => {
      localStorage.setItem('aue-werkbak-v1', JSON.stringify({ catalogus: lijst }));
    }, [ONDERDEEL('Eerste'), ONDERDEEL('Tweede'), ONDERDEEL('Derde')]);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);

    const rijen = pagina.locator('#wb-catalogus .wb-regel');
    await rijen.last().locator('.wb-bewerk').click();
    for (let k = 0; k < hoeveelWeg; k++) {
      await pagina.locator('#wb-catalogus .wb-regel').first().locator('.wb-weg').click();
      await pagina.waitForTimeout(120);
    }
    await pagina.fill('#wb-o-naam', 'Derde aangepast');
    await pagina.click('#wb-o-bewaar');
    await pagina.waitForTimeout(250);

    const uit = await pagina.evaluate(() => {
      let lijst = [];
      try { lijst = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}').catalogus || []; }
      catch (e) { lijst = ['onleesbaar']; }
      return lijst.map((o) => (o === null ? '(NULL)' : o?.omschrijving ?? '(leeg)'));
    });

    /* En werkt de app nog als je hem opnieuw opent? */
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(250);
    const na = await pagina.evaluate(() =>
      document.querySelectorAll('#wb-catalogus .wb-regel').length);
    await pagina.close();
    return { inOpslag: uit, rijenNaOpenen: na, fouten };
  }

  test('één ander onderdeel weghalen verandert nog steeds de juiste regel', async () => {
    const uit = await speel(1);
    assert.deepEqual(uit.inOpslag, ['Tweede', 'Derde aangepast'],
      `in de opslag staat ${JSON.stringify(uit.inOpslag)}`);
    assert.deepEqual(uit.fouten, []);
  });

  test('twee weghalen laat geen gat achter dat de app omlegt', async () => {
    const uit = await speel(2);
    assert.ok(!uit.inOpslag.includes('(NULL)'),
      `er staat een gat in de opslag: ${JSON.stringify(uit.inOpslag)}`);
    assert.deepEqual(uit.inOpslag, ['Derde aangepast'],
      `in de opslag staat ${JSON.stringify(uit.inOpslag)}`);
    assert.equal(uit.rijenNaOpenen, 1, 'na opnieuw openen staat de lijst er niet goed');
    assert.deepEqual(uit.fouten, []);
  });

  test('haal je weg wat je open hebt, dan sluit het formulier', async () => {
    const pagina = await browser.newPage(telefoon);
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.goto(`${paginaUrl('headroom')}?tab=catalogus`);
    await pagina.evaluate((lijst) => {
      localStorage.setItem('aue-werkbak-v1', JSON.stringify({ catalogus: lijst }));
    }, [ONDERDEEL('Eerste'), ONDERDEEL('Tweede')]);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    const rijen = pagina.locator('#wb-catalogus .wb-regel');
    await rijen.first().locator('.wb-bewerk').click();
    await pagina.waitForTimeout(150);
    assert.equal(await pagina.locator('#wb-onderdeel-kop').textContent(), 'Onderdeel aanpassen');
    await pagina.locator('#wb-catalogus .wb-regel').first().locator('.wb-weg').click();
    await pagina.waitForTimeout(200);
    assert.equal(await pagina.locator('#wb-onderdeel-kop').textContent(), 'Onderdeel toevoegen',
      'het formulier blijft openstaan op een onderdeel dat er niet meer is');
    await pagina.close();
  });
});

/**
 * ÉÉN BROK ROMMEL IN EEN LIJST LEGT DE APP NIET PLAT.
 *
 * Een opslag die in zijn geheel onleesbaar is, ving de app al netjes op. Maar
 * één `null` tussen de onderdelen was fataal: het tekenen van de
 * onderdelenknoppen op het tabblad Offerte klapte er halverwege uit, dus je
 * kon geen onderdeel meer op een offerte zetten, en op het tabblad Onderdelen
 * stond er één in plaats van twee. Tabbladen wisselen deed het nog wel en
 * typen werd nog bewaard, dus niets wees erop dat er iets stuk was.
 */
describe('rommel tussen de bewaarde gegevens', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  const ONDERDEEL = (naam) => ({
    omschrijving: naam, soort: 'speakers-voor', merk: 'Gladen',
    inkoopCent: 20000, uren: 2, toebehoren: [],
  });

  async function metOpslag(bak, tab = 'offerte') {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.goto(`${paginaUrl('headroom')}?tab=${tab}`);
    await pagina.evaluate((b) => {
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(b));
    }, bak);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(350);
    const uit = await pagina.evaluate(() => ({
      knoppen: document.querySelectorAll('#wb-onderdelen .wb-toevoeg').length,
      rijen: document.querySelectorAll('#wb-catalogus .wb-regel').length,
      alarm: (document.querySelector('#wb-alarm:not([hidden])')?.textContent || '').trim(),
      breed: document.documentElement.scrollWidth,
    }));
    await pagina.close();
    return { ...uit, fouten };
  }

  test('een null tussen de onderdelen laat de andere twee staan', async () => {
    const uit = await metOpslag({ catalogus: [ONDERDEEL('Eerste'), null, ONDERDEEL('Tweede')] });
    assert.deepEqual(uit.fouten, [], `de app gooit een fout: ${uit.fouten.join(' | ')}`);
    assert.equal(uit.knoppen, 2,
      `er staan ${uit.knoppen} onderdelen om op te tikken in plaats van 2`);
    assert.equal(uit.breed, 390);
  });

  test('en de app zegt eerlijk dat er iets is overgeslagen', async () => {
    const uit = await metOpslag({ catalogus: [ONDERDEEL('Eerste'), null] });
    assert.match(uit.alarm, /niet te lezen/i, `de balk zegt: "${uit.alarm}"`);
  });

  test('een kapotte regel in het concept laat de rest heel', async () => {
    const uit = await metOpslag({
      catalogus: [ONDERDEEL('Eerste')],
      concept: { nummer: '2026-010', regels: [null], klant: {}, auto: {} },
    });
    assert.deepEqual(uit.fouten, [], `de app gooit een fout: ${uit.fouten.join(' | ')}`);
    assert.equal(uit.knoppen, 1);
  });

  test('zonder rommel komt die balk niet omhoog', async () => {
    // Anders zou "altijd waarschuwen" ook groen staan.
    const uit = await metOpslag({ catalogus: [ONDERDEEL('Eerste'), ONDERDEEL('Tweede')] });
    assert.equal(uit.alarm, '', `er staat onnodig een balk: "${uit.alarm}"`);
    assert.equal(uit.knoppen, 2);
  });
});

describe('bewaren met een kapotte datum', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  const ZONDER_DATUM = {
    id: 'o1', nummer: '2026-040', status: 'concept',
    klant: { naam: 'Mark de Vries', telefoon: '0612345678' },
    auto: { merk: 'Volkswagen', model: 'Golf', kenteken: 'XX99XX' },
    regels: [{ id: 'r1', omschrijving: 'Composet voor', aantal: 1, vastExclCent: 50000, toebehoren: [] }],
  };

  async function metConcept(concept) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.goto(`${paginaUrl('headroom')}?tab=offerte`);
    await pagina.evaluate((c) => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      s.offertes = [];
      s.concept = c;
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    }, concept);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.fill('#wb-naam', 'Mark de Vries-Jansen');
    await pagina.locator('#wb-naam').blur();
    await pagina.waitForTimeout(600);
    const bewaard = await pagina.evaluate(() =>
      (localStorage.getItem('aue-werkbak-v1') || '').includes('Mark de Vries-Jansen'));
    await pagina.close();
    return { bewaard, fouten };
  }

  test('zonder datum wordt je werk gewoon bewaard', async () => {
    const uit = await metConcept(ZONDER_DATUM);
    assert.ok(uit.bewaard, 'wat je typt komt niet in de opslag; je werk is weg bij het afsluiten');
    assert.deepEqual(uit.fouten, [], `de app gooit een fout: ${uit.fouten.join(' | ')}`);
  });

  test('met een onleesbare datum ook', async () => {
    const uit = await metConcept({ ...ZONDER_DATUM, datum: 'geen datum' });
    assert.ok(uit.bewaard, 'een onleesbare datum laat het bewaren omvallen');
    assert.deepEqual(uit.fouten, []);
  });

  test('met een gewone datum blijft het gewoon werken', async () => {
    // Zonder dit zou "alles maar vervangen door vandaag" ook groen staan.
    const pagina = await browser.newPage(telefoon);
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.goto(`${paginaUrl('headroom')}?tab=offerte`);
    await pagina.evaluate((c) => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      s.offertes = [];
      s.concept = c;
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    }, { ...ZONDER_DATUM, datum: '2026-03-04T00:00:00.000Z' });
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.fill('#wb-naam', 'Sanne Jansen');
    await pagina.locator('#wb-naam').blur();
    await pagina.waitForTimeout(600);
    const datum = await pagina.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      return s.concept?.datum || '';
    });
    assert.match(datum, /^2026-03-04/, `de datum is veranderd in ${datum}`);
    await pagina.close();
  });
});

/**
 * "OVERNEMEN UIT DE OFFERTE" ZEGT WAT HIJ HEEFT GEDAAN.
 *
 * Die knop vulde de velden stilletjes. Lag er geen offerte open, of stond er
 * nog geen klant of kenteken in, dan gebeurde er zichtbaar niets: geen veld
 * dat verandert, geen melding. Dan tik je nog eens, en vraag je je af of de
 * app stuk is.
 */
describe('overnemen uit de offerte', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  async function neemOver(concept) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.goto(`${paginaUrl('headroom')}?tab=meting`);
    await pagina.evaluate((c) => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      s.concept = c;
      s.meting = null;
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    }, concept);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(500);
    await pagina.evaluate(() => document.querySelector('#mr-uit-offerte').click());
    await pagina.waitForTimeout(300);
    const uit = await pagina.evaluate(() => ({
      melding: document.querySelector('#mr-overgenomen')?.hidden
        ? '' : (document.querySelector('#mr-overgenomen')?.textContent || '').trim(),
      klant: document.querySelector('#mr-klant').value,
      breed: document.documentElement.scrollWidth,
    }));
    await pagina.close();
    return { ...uit, fouten };
  }

  test('zonder offerte zegt hij dat er niets over te nemen valt', async () => {
    const uit = await neemOver(null);
    assert.notEqual(uit.melding, '', 'er gebeurt zichtbaar niets');
    assert.match(uit.melding, /niets over te nemen/i, `er staat: "${uit.melding}"`);
    assert.deepEqual(uit.fouten, []);
  });

  test('met een klant en een auto noemt hij wat hij heeft overgenomen', async () => {
    const uit = await neemOver({
      nummer: '2026-050', datum: '2026-11-16T00:00:00.000Z', regels: [],
      klant: { naam: 'Mark de Vries' },
      auto: { merk: 'Volkswagen', model: 'Golf', kenteken: 'XX99XX', bouwjaar: '2018' },
    });
    assert.match(uit.melding, /Overgenomen/, `er staat: "${uit.melding}"`);
    assert.match(uit.melding, /Mark de Vries/);
    assert.match(uit.melding, /Volkswagen Golf/);
    assert.equal(uit.klant, 'Mark de Vries', 'het veld is niet gevuld');
    assert.equal(uit.breed, 390);
    assert.deepEqual(uit.fouten, []);
  });

  test('de onderdelen worden erbij geteld', async () => {
    const uit = await neemOver({
      nummer: '2026-050', datum: '2026-11-16T00:00:00.000Z',
      klant: { naam: 'Sanne Jansen' },
      auto: { merk: 'Saab', model: '9-3', kenteken: '92DJHG', bouwjaar: '1999' },
      regels: [
        { id: 'r1', omschrijving: 'Composet voor', soort: 'speakers-voor', aantal: 1, vastExclCent: 50000 },
        { id: 'r2', omschrijving: 'Musway D8', soort: 'dsp', aantal: 1, vastExclCent: 80000 },
      ],
    });
    assert.match(uit.melding, /2 onderdelen/, `er staat: "${uit.melding}"`);
    assert.deepEqual(uit.fouten, []);
  });
});

describe('de balk onderaan', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  async function opTabblad(tab, offertes = []) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.goto(`${paginaUrl('headroom')}?tab=${tab}`);
    await pagina.evaluate((o) => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      s.offertes = o;
      s.concept = null;
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    }, offertes);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    const uit = await pagina.evaluate(() => {
      const som = document.querySelector('.wb-balk-som');
      const balk = document.querySelector('.wb-balk');
      return {
        label: som?.querySelector('span')?.textContent?.trim() || '',
        bedrag: som?.querySelector('strong')?.textContent?.trim() || '',
        opEenRegel: balk ? balk.scrollWidth <= balk.clientWidth + 1 : false,
        paginaBreed: document.documentElement.scrollWidth,
      };
    });
    await pagina.close();
    return { ...uit, fouten };
  }

  test('het bedrag heet niet zomaar "Totaal"', async () => {
    /* Op het tabblad Rapport staat het naast de omzetcijfers, en dan leest
       "Totaal" als het totaal van die cijfers. */
    const uit = await opTabblad('rapport');
    assert.notEqual(uit.label.toLowerCase(), 'totaal',
      'de balk zegt "Totaal" naast de omzetcijfers; dat leest als de omzet');
    assert.match(uit.label.toLowerCase(), /offerte/,
      `er hoort "offerte" in te staan, er staat "${uit.label}"`);
    assert.deepEqual(uit.fouten, []);
  });

  test('het label past op een telefoon, naast de knop', async () => {
    const uit = await opTabblad('offerte');
    assert.ok(uit.opEenRegel, 'de balk loopt over; het label is te lang geworden');
    assert.equal(uit.paginaBreed, 390, `de pagina is ${uit.paginaBreed} pixels breed`);
  });

  test('hij staat ook op het tabblad Offerte, waar hij hoort', async () => {
    const uit = await opTabblad('offerte');
    assert.match(uit.bedrag, /€/, 'er staat geen bedrag in de balk');
    assert.match(uit.label.toLowerCase(), /offerte/);
  });
});

/**
 * DE APP ZEGT HET ALS ER AL AFGEREKEND IS.
 *
 * Twee keer op Eindfactuur tikken gaf twee facturen van hetzelfde bedrag, en
 * niets zei er iets over. Nagespeeld in deze app op een offerte van
 * € 1.210,00: 2026-F002 én 2026-F003, allebei € 847,00. Blokkeren doen we niet
 * — is de klus groter geworden, dan klopt een tweede factuur — maar je moet het
 * zien voordat hij de deur uit gaat.
 */
/**
 * DE LIJST MET FACTUREN DIE NOG MOETEN BINNENKOMEN.
 *
 * Het blok zei "3 facturen, € 3.630,00" en wees naar de offertelijst. Daar
 * moest je dan zelf tussen gaan zoeken wie er niet betaald heeft. Nu staan ze
 * er gewoon bij, de oudste bovenaan.
 */
/**
 * EEN TARIEFWIJZIGING EN DE OFFERTES DIE AL DE DEUR UIT ZIJN.
 *
 * Twee dingen die hier misgingen. Het scherm liep achter op de pdf: de lijst
 * met opgeslagen offertes werd na een tariefwijziging niet opnieuw getekend,
 * dus stond er € 1.661,84 terwijl de pdf van diezelfde offerte € 1.730,81 zei.
 * En nergens stond dat een tariefwijziging het bedrag van verstuurde offertes
 * verschuift — terwijl zijn eigen voorwaarden zeggen dat een aanvaarde offerte
 * zijn prijs houdt.
 */
/**
 * FACTUREREN VOOR EEN ANDER BEDRAG DAN DE KLANT HEEFT GEKREGEN.
 *
 * De hele gang nagespeeld: offerte van € 1.661,84 versturen, daarna het
 * uurtarief van € 116,00 naar € 135,00, en dan de factuur maken. Zonder deze
 * melding ging er € 1.730,81 de deur uit — € 68,97 meer dan de klant heeft
 * aanvaard, en zijn voorwaarden zeggen in artikel 4 dat een aanvaarde offerte
 * zijn prijs houdt.
 */
/**
 * DE KNOP DIE HET AGENDABESTAND VAN EEN LUISTERSESSIE MAAKT.
 *
 * Die knop werkt met wat er in het formulier staat, en dat heeft nog geen id —
 * dat krijgt een sessie pas bij "Noteren". Daardoor kregen twee afspraken voor
 * twee verschillende klanten dezelfde UID, en dan houdt een agenda er maar
 * één van over.
 */
describe('het agendabestand uit het luistersessieformulier', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  async function haalOp(klanten) {
    const pagina = await browser.newPage({ ...telefoon, acceptDownloads: true });
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    await pagina.goto(`${paginaUrl('headroom')}?tab=agenda`);
    const uit = [];
    for (const k of klanten) {
      await pagina.evaluate((s) => {
        const zet = (kies, waarde) => {
          const el = document.querySelector(kies);
          if (!el) return;
          el.value = waarde;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        };
        zet('#wb-ls-voornaam', s.voornaam);
        zet('#wb-ls-kenteken', s.kenteken);
        zet('#wb-ls-datum', s.datum);
        zet('#wb-ls-tijd', s.tijd);
      }, k);
      const [download] = await Promise.all([
        pagina.waitForEvent('download', { timeout: 8000 }).catch(() => null),
        pagina.evaluate(() => document.querySelector('#wb-ls-ics')?.click()),
      ]);
      if (!download) { uit.push({ naam: '(geen bestand)', uid: '' }); continue; }
      const tekst = readFileSync(await download.path(), 'utf8');
      uit.push({
        naam: download.suggestedFilename(),
        uid: (tekst.match(/UID:(.*)/)?.[1] || '').trim(),
      });
    }
    await pagina.close();
    return { uit, fouten };
  }

  test('twee klanten krijgen twee verschillende afspraken', async () => {
    const { uit, fouten } = await haalOp([
      { voornaam: 'Mark', kenteken: 'XX99XX', datum: '2027-01-08', tijd: '10:00' },
      { voornaam: 'Sanne', kenteken: 'YY11YY', datum: '2027-01-09', tijd: '14:00' },
    ]);
    assert.equal(uit.length, 2);
    assert.ok(uit[0].uid, `er kwam geen UID uit: ${JSON.stringify(uit[0])}`);
    assert.notEqual(uit[0].uid, uit[1].uid,
      `allebei ${uit[0].uid}: in de agenda blijft er dan één van de twee over`);
    assert.doesNotMatch(uit[0].uid, /nieuw/, `de UID is ${uit[0].uid}`);
    assert.notEqual(uit[0].naam, uit[1].naam, 'de bestandsnamen horen ook te verschillen');
    assert.deepEqual(fouten, []);
  });

  /* De tegenhanger: dezelfde afspraak op een andere dag hoort de bestaande bij
     te werken, niet er eentje naast te zetten. */
  test('dezelfde auto op een andere dag blijft dezelfde afspraak', async () => {
    const { uit } = await haalOp([
      { voornaam: 'Mark', kenteken: 'XX99XX', datum: '2027-01-08', tijd: '10:00' },
      { voornaam: 'Mark', kenteken: 'XX-99-XX', datum: '2027-01-09', tijd: '16:30' },
    ]);
    assert.equal(uit[0].uid, uit[1].uid,
      'een verzette afspraak krijgt een nieuwe UID, dus staat hij dubbel in de agenda');
  });
});

describe('factureren voor een ander bedrag dan geoffreerd', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  async function gang({ nieuwTarief = null, zegJa = true } = {}) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    const vragen = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (d) => { vragen.push(d.message()); return zegJa ? d.accept() : d.dismiss(); });
    await pagina.goto(`${paginaUrl('headroom')}?tab=offerte`);
    await pagina.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      s.offertes = [{
        id: 'o-g', nummer: '2026-900', datum: '2026-12-01T10:00:00.000Z', status: 'verstuurd',
        klant: { naam: 'Mark de Vries', adres: 'Hoofdstraat 1, 7811 AA Emmen' },
        auto: { kenteken: 'XX99XX' },
        regels: [{ id: 'r1', soort: 'carplay', omschrijving: 'Alpine', aantal: 1, inkoopCent: 64900, margePct: 58, uren: 3, toebehoren: [] }],
        /* Dit legt de app vast bij het versturen: wat er op de pdf stond. */
        geoffreerdInclCent: 166184,
        geoffreerdOp: '2026-12-01T10:00:00.000Z',
      }];
      s.instellingen = { ...(s.instellingen || {}), uurtariefCent: 11600, margePct: 58, btwPct: 21, iban: 'NL00BANK0123456789', factuurVolgnummer: 1 };
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    });
    await pagina.reload();
    await pagina.evaluate(() => document.querySelectorAll('.wb-open-offerte')[0]?.click());
    if (nieuwTarief) {
      await pagina.evaluate((t) => {
        document.querySelector('[data-tab="instellingen"]').click();
        const el = document.querySelector('#wb-i-uurtarief');
        el.value = t;
        el.dispatchEvent(new Event('change', { bubbles: true }));
        document.querySelector('[data-tab="offerte"]').click();
      }, nieuwTarief);
    }
    const opScherm = await pagina.evaluate(() => {
      const m = [...document.querySelectorAll('#wb-aanbetaling .wb-waarschuwing')]
        .filter((el) => /gekregen/.test(el.innerText));
      return {
        tekst: m.map((el) => el.innerText.replace(/\s+/g, ' ').trim()),
        rechts: m.map((el) => Math.round(el.getBoundingClientRect().right)),
        breed: document.documentElement.scrollWidth,
      };
    });
    vragen.length = 0;
    await pagina.evaluate(() => document.querySelector('#wb-factuur')?.click());
    await pagina.waitForTimeout(400);
    const na = await pagina.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      const o = (s.offertes || []).find((x) => x.nummer === '2026-900') || {};
      return { facturen: (o.facturen || []).length, teller: s.instellingen?.factuurVolgnummer };
    });
    await pagina.close();
    return { ...opScherm, vragen, na, fouten };
  }

  test('op het scherm staat wat de klant heeft gekregen', async () => {
    const uit = await gang({ nieuwTarief: '135,00' });
    assert.equal(uit.tekst.length, 1, `er staan ${uit.tekst.length} meldingen`);
    assert.match(uit.tekst[0], /1\.661,84/);
    assert.match(uit.tekst[0], /1\.730,81/);
    assert.match(uit.tekst[0], /68,97 hoger/);
    /* Het artikelnummer komt uit de voorwaarden zelf, niet uit deze test:
       hier stond /artikel 4/, en dat was precies het verkeerde artikel. */
    assert.match(uit.tekst[0], new RegExp(`artikel ${ARTIKEL_PRIJSAFSPRAAK}\\b`));
    assert.deepEqual(uit.fouten, []);
  });

  test('en past op een telefoon', async () => {
    const uit = await gang({ nieuwTarief: '135,00' });
    assert.ok(uit.rechts[0] > 0 && uit.rechts[0] <= 390, `de melding loopt tot ${uit.rechts[0]} pixels`);
    assert.equal(uit.breed, 390, `de pagina is ${uit.breed} pixels breed geworden`);
  });

  test('de app vraagt het nog eens voor hij factureert', async () => {
    const uit = await gang({ nieuwTarief: '135,00' });
    const samen = uit.vragen.join(' ');
    assert.match(samen, /niet meer wat de klant heeft gekregen/);
    assert.match(samen, /1\.661,84/);
    assert.match(samen, /1\.730,81/);
  });

  test('zeg je nee, dan gaat er geen factuur de deur uit', async () => {
    const uit = await gang({ nieuwTarief: '135,00', zegJa: false });
    assert.equal(uit.na.facturen, 0, 'er is tóch een factuur gemaakt');
    assert.equal(uit.na.teller, 1, 'de factuurteller is tóch opgeschoven');
  });

  /* De tegenhanger: verandert er niets, dan hoort er geen melding en geen
     extra vraag te zijn. Anders staat hij straks bij elke factuur in de weg. */
  test('zonder wijziging blijft alles stil', async () => {
    const uit = await gang({});
    assert.deepEqual(uit.tekst, [], `er staat tóch een melding: ${uit.tekst.join(' | ')}`);
    assert.doesNotMatch(uit.vragen.join(' '), /niet meer wat de klant heeft gekregen/);
  });
});

describe('een tariefwijziging en verstuurde offertes', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  async function metTarief(nieuwTarief, status = 'verstuurd') {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    await pagina.goto(`${paginaUrl('headroom')}?tab=offerte`);
    await pagina.evaluate((st) => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      s.offertes = [{
        id: 'o-t', nummer: '2026-900', datum: '2026-12-01T10:00:00.000Z', status: st,
        klant: { naam: 'Mark de Vries' }, auto: { kenteken: 'XX99XX' },
        regels: [{ id: 'r1', soort: 'carplay', omschrijving: 'Alpine', aantal: 1, inkoopCent: 64900, margePct: 58, uren: 3, toebehoren: [] }],
      }];
      s.instellingen = { ...(s.instellingen || {}), uurtariefCent: 11600, margePct: 58, btwPct: 21 };
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    }, status);
    await pagina.reload();
    const voor = await pagina.evaluate(() => document.querySelector('#wb-bewaard .wb-regel')?.innerText.replace(/\s+/g, ' ') || '');
    await pagina.evaluate((t) => {
      document.querySelector('[data-tab="instellingen"]').click();
      const el = document.querySelector('#wb-i-uurtarief');
      el.value = t;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, nieuwTarief);
    const uit = await pagina.evaluate(() => {
      const m = document.querySelector('#wb-tariefmelding');
      const r = m && !m.hidden ? m.getBoundingClientRect() : null;
      document.querySelector('[data-tab="offerte"]').click();
      return {
        melding: m && !m.hidden ? m.innerText.replace(/\s+/g, ' ').trim() : '',
        rechts: r ? Math.round(r.right) : 0,
        breed: document.documentElement.scrollWidth,
        na: document.querySelector('#wb-bewaard .wb-regel')?.innerText.replace(/\s+/g, ' ') || '',
      };
    });
    await pagina.close();
    return { voor, ...uit, fouten };
  }

  test('de lijst loopt niet meer achter op de pdf', async () => {
    const uit = await metTarief('135,00');
    assert.match(uit.voor, /1\.661,84/, `vooraf stond er: ${uit.voor}`);
    assert.match(uit.na, /1\.730,81/,
      `de lijst toont nog het oude bedrag terwijl de pdf 1.730,81 zegt: ${uit.na}`);
    assert.deepEqual(uit.fouten, []);
  });

  test('de melding noemt het oude en het nieuwe bedrag', async () => {
    const uit = await metTarief('135,00');
    assert.match(uit.melding, /1 offerte die al de deur uit is/);
    assert.match(uit.melding, /2026-900/);
    assert.match(uit.melding, /Mark de Vries/);
    assert.match(uit.melding, /1\.661,84/);
    assert.match(uit.melding, /1\.730,81/);
    assert.match(uit.melding, /68,97 hoger/);
  });

  test('en past op een telefoon', async () => {
    const uit = await metTarief('135,00');
    assert.ok(uit.rechts > 0 && uit.rechts <= 390, `de melding loopt tot ${uit.rechts} pixels`);
    assert.equal(uit.breed, 390, `de pagina is ${uit.breed} pixels breed geworden`);
  });

  /* De tegenhanger: bij een concept hoort er geen melding te komen. */
  test('bij een concept blijft de melding weg', async () => {
    const uit = await metTarief('135,00', 'concept');
    assert.equal(uit.melding, '', `er staat tóch een melding: ${uit.melding}`);
  });

  test('en een lager tarief meldt dat het lager wordt', async () => {
    const uit = await metTarief('100,00');
    assert.match(uit.melding, /lager/);
  });
});

describe('de openstaande facturen op het rapport', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  const F = (nummer, soort, inclCent, datum) => ({ nummer, soort, inclCent, datum });
  const klus = (nummer, naam, facturen, status = 'gefactureerd') => ({
    id: nummer, nummer, datum: '2026-10-01T10:00:00.000Z', status,
    klant: { naam }, auto: { kenteken: 'XX99XX', merk: 'Volkswagen', model: 'Golf' },
    regels: [{ id: 'r1', soort: 'carplay', omschrijving: 'Alpine', aantal: 1, vastExclCent: 100000, uren: 0, toebehoren: [] }],
    factuur: facturen.find((f) => f.soort === 'aanbetaling') || null,
    facturen,
  });

  async function opRapport(offertes) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    await pagina.goto(`${paginaUrl('headroom')}?tab=rapport`);
    await pagina.clock.setFixedTime(new Date('2026-12-27T10:00:00'));
    await pagina.evaluate((o) => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      s.offertes = o;
      s.instellingen = { ...(s.instellingen || {}), betaaltermijnDagen: 14 };
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    }, offertes);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    const uit = await pagina.evaluate(() => {
      const vak = document.querySelector('#wb-r-openstaand');
      return {
        samen: (vak?.innerText || '').replace(/\s+/g, ' ').trim(),
        regels: [...(vak?.querySelectorAll('.wb-openlijst .wb-regel') || [])]
          .map((r) => ({
            tekst: r.innerText.replace(/\s+/g, ' ').trim(),
            rechts: Math.round(r.getBoundingClientRect().right),
            telaat: Boolean(r.querySelector('.wb-telaat')),
          })),
        breed: document.documentElement.scrollWidth,
      };
    });
    await pagina.close();
    return { ...uit, fouten };
  }

  const VERS = klus('2026-010', 'Mark de Vries', [F('2026-F001', 'eind', 121000, '2026-12-20T10:00:00.000Z')]);
  const OUD = klus('2026-011', 'Autobedrijf Van der Heijden-Oosterbroek B.V.',
    [F('2026-F002', 'eind', 121000, '2026-11-01T10:00:00.000Z')]);

  test('de facturen staan er met naam en bedrag bij', async () => {
    const uit = await opRapport([VERS, OUD]);
    assert.equal(uit.regels.length, 2, `er staan ${uit.regels.length} regels: ${uit.samen}`);
    assert.match(uit.regels.map((r) => r.tekst).join(' | '), /2026-F001/);
    assert.match(uit.regels.map((r) => r.tekst).join(' | '), /Mark de Vries/);
    assert.match(uit.regels.map((r) => r.tekst).join(' | '), /1\.210,00/);
    assert.deepEqual(uit.fouten, []);
  });

  test('de oudste staat bovenaan en is als te laat gemarkeerd', async () => {
    const uit = await opRapport([VERS, OUD]);
    assert.match(uit.regels[0].tekst, /2026-F002/, 'de oudste staat niet bovenaan');
    assert.equal(uit.regels[0].telaat, true, 'de te late factuur valt niet op');
    assert.equal(uit.regels[1].telaat, false, 'een factuur binnen de termijn is gemarkeerd');
  });

  test('een klus die alleen is aanbetaald staat niet in de lijst', async () => {
    const uit = await opRapport([
      klus('2026-013', 'Nog bezig', [F('2026-F004', 'aanbetaling', 36300, '2026-12-01T10:00:00.000Z')], 'aanbetaald'),
    ]);
    assert.equal(uit.regels.length, 0, `er staat tóch iets in de lijst: ${uit.regels.map((r) => r.tekst).join(' | ')}`);
    assert.match(uit.samen, /Restant na de aanbetaling/, 'het restant hoort wél in de samenvatting');
  });

  /* De tegenhanger: staat er niets open, dan is er ook geen blok. */
  test('zonder openstaande facturen is het blok leeg', async () => {
    const uit = await opRapport([klus('2026-014', 'Klaar', [F('2026-F005', 'eind', 121000, '2026-11-01T10:00:00.000Z')], 'betaald')]);
    assert.equal(uit.samen, '', `er staat iets terwijl alles betaald is: "${uit.samen}"`);
  });

  test('een lange bedrijfsnaam past op een telefoon', async () => {
    const uit = await opRapport([VERS, OUD]);
    assert.equal(uit.regels.length, 2, 'er staat niets in de lijst, dus dit meet niets');
    assert.equal(uit.breed, 390, `de pagina is ${uit.breed} pixels breed geworden`);
    for (const r of uit.regels) {
      assert.ok(r.rechts > 0 && r.rechts <= 390, `een regel loopt tot ${r.rechts} pixels`);
    }
  });
});

describe('de melding dat er al afgerekend is', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  const offerteMet = (facturen) => ({
    id: 'o-test', nummer: '2026-900', datum: '2026-12-01T10:00:00.000Z', status: 'gefactureerd',
    klant: { naam: 'Mark de Vries', adres: 'Hoofdstraat 1, 7811 AA Emmen', telefoon: '0612345678' },
    auto: { kenteken: 'XX99XX', merk: 'Volkswagen', model: 'Golf' },
    regels: [{ id: 'r1', soort: 'carplay', omschrijving: 'Alpine iLX-F905D', aantal: 1, vastExclCent: 100000, uren: 0, toebehoren: [] }],
    factuur: facturen.find((f) => f.soort === 'aanbetaling') || null,
    facturen,
  });

  async function bijSoort(facturen, soort) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    const vragen = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => { vragen.push(venster.message()); venster.dismiss(); });
    await pagina.goto(`${paginaUrl('headroom')}?tab=offerte`);
    await pagina.evaluate((o) => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      s.offertes = [o];
      s.instellingen = { ...(s.instellingen || {}), iban: 'NL00BANK0123456789', tenaamstelling: 'Audio Upgrade Emmen', factuurVolgnummer: 3 };
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    }, offerteMet(facturen));
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.evaluate(() => {
      document.querySelector('[data-tab="offerte"]')?.click();
      document.querySelectorAll('.wb-open-offerte')[0]?.click();
    });
    const uit = await pagina.evaluate((s) => {
      document.querySelector(`[data-factuur="${s}"]`).click();
      const w = document.querySelector('#wb-aanbetaling .wb-waarschuwing');
      return {
        melding: w ? w.innerText.replace(/\s+/g, ' ').trim() : '',
        breed: document.documentElement.scrollWidth,
        rechts: w ? Math.round(w.getBoundingClientRect().right) : null,
      };
    }, soort);
    /* En wat de app vraagt als je toch op de knop drukt. */
    await pagina.evaluate(() => document.querySelector('#wb-factuur').click());
    await pagina.waitForTimeout(200);
    const na = await pagina.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1'));
      const o = s.offertes.find((x) => x.nummer === '2026-900');
      return { aantal: (o?.facturen || []).length, teller: s.instellingen.factuurVolgnummer };
    });
    await pagina.close();
    return { ...uit, vragen, na, fouten };
  }

  const AANBETALING = { nummer: '2026-F001', soort: 'aanbetaling', inclCent: 36300, datum: '2026-12-02' };
  const EIND = { nummer: '2026-F002', soort: 'eind', inclCent: 84700, datum: '2026-12-10' };

  test('na een eindfactuur staat het op het scherm', async () => {
    const uit = await bijSoort([AANBETALING, EIND], 'eind');
    assert.match(uit.melding, /al factuur 2026-F002 verstuurd/i, `er stond: "${uit.melding}"`);
    assert.match(uit.melding, /847,00/, 'het bedrag staat er niet bij');
    assert.deepEqual(uit.fouten, []);
  });

  test('en de app vraagt het nog eens voor hij de deur uit gaat', async () => {
    const uit = await bijSoort([AANBETALING, EIND], 'eind');
    assert.equal(uit.vragen.length, 1, `verwachtte één vraag, kreeg er ${uit.vragen.length}`);
    assert.match(uit.vragen[0], /al afgerekend/i);
    assert.match(uit.vragen[0], /2026-F002/);
    assert.match(uit.vragen[0], /meer dan de offerte/i, 'hij zegt niet dat het boven het offertebedrag uitkomt');
  });

  test('zeg je nee, dan gaat er niets de deur uit', async () => {
    const uit = await bijSoort([AANBETALING, EIND], 'eind');
    assert.equal(uit.na.aantal, 2, 'er is tóch een factuur bijgekomen');
    assert.equal(uit.na.teller, 3, 'de factuurteller is tóch opgeschoven');
  });

  test('bij "Alles ineens" zegt hij het ook', async () => {
    const uit = await bijSoort([AANBETALING, EIND], 'volledig');
    assert.match(uit.melding, /al factuur 2026-F002 verstuurd/i);
  });

  /* De tegenhangers: zonder eindfactuur hoort er niets te staan, en een
     aanbetaling mag gewoon twee keer. */
  test('vóór de eindfactuur staat er niets over afrekenen', async () => {
    const uit = await bijSoort([AANBETALING], 'eind');
    assert.doesNotMatch(uit.melding, /al afgerekend|al factuur/i, `er stond: "${uit.melding}"`);
  });

  test('en bij een tweede aanbetaling vraagt hij niets', async () => {
    const uit = await bijSoort([AANBETALING], 'aanbetaling');
    assert.equal(uit.melding, '', `er stond: "${uit.melding}"`);
    assert.deepEqual(uit.vragen, [], 'een tweede aanbetaling hoeft niet bevestigd te worden');
  });

  test('de melding past op een telefoon', async () => {
    const uit = await bijSoort([
      AANBETALING, EIND, { nummer: '2026-F003', soort: 'eind', inclCent: 84700, datum: '2026-12-11' },
    ], 'eind');
    assert.match(uit.melding, /facturen 2026-F002 en 2026-F003/i, `er stond: "${uit.melding}"`);
    assert.equal(uit.breed, 390, `de pagina is ${uit.breed} pixels breed geworden`);
    assert.ok(uit.rechts > 0 && uit.rechts <= 390, `de melding loopt tot ${uit.rechts} pixels`);
  });
});

describe('de agenda waarschuwt bij een te volle dag', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  /**
   * Een datum in de toekomst, op een vaste weekdag.
   *
   * Eerst stond hier "zoveel dagen vooruit", en dat maakte deze tests
   * afhankelijk van welke dag het vandaag is: zodra de datum op een zondag
   * viel, telde de werkplaats die dag niet mee en viel de test om op een dag
   * dat er niets mis was. `n` telt hier in blokken van een week vanaf de
   * eerstvolgende maandag, zodat elke proef altijd op dezelfde weekdag valt.
   */
  const maandagOver = (weken, dagenErbij = 0) => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    /* Naar de eerstvolgende maandag, en dan nog `weken` weken verder. */
    d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7) + weken * 7 + dagenErbij);
    const twee = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${twee(d.getMonth() + 1)}-${twee(d.getDate())}`;
  };
  const overDagenISO = (n) => maandagOver(Math.floor(n / 5), n % 5);

  const klus = (nummer, naam, dagen, uren) => ({
    id: nummer, nummer, status: 'gegund', klant: { naam },
    auto: { merk: 'Volkswagen', model: 'Golf' },
    inbouwdatum: overDagenISO(dagen), inbouwtijd: '09:00',
    regels: [{ omschrijving: 'Werk', aantal: 1, inkoopCent: 24000, margePct: 60, uren }],
  });

  async function opAgenda(offertes, sessies = []) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.goto(`${paginaUrl('headroom')}?tab=agenda`);
    await pagina.evaluate(([o, ses]) => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      s.offertes = o;
      s.sessies = ses;
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    }, [offertes, sessies]);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    const uit = await pagina.evaluate(() => ({
      tekst: (document.querySelector('#wb-agenda-druk')?.textContent || '').trim(),
      breed: document.documentElement.scrollWidth,
    }));
    await pagina.close();
    return { ...uit, fouten };
  }

  test('een klus van twee dagen die op de tweede dag botst wordt gemeld', async () => {
    const uit = await opAgenda([
      klus('2026-050', 'Mark de Vries', 10, 16),
      klus('2026-051', 'Sanne Jansen', 11, 4),
    ]);
    assert.match(uit.tekst, /Past niet op een dag/i, `geen melding; er stond: "${uit.tekst}"`);
    assert.match(uit.tekst, /12 uur werk/, 'het aantal uren klopt niet');
    assert.match(uit.tekst, /Mark de Vries/);
    assert.match(uit.tekst, /Sanne Jansen/);
    assert.deepEqual(uit.fouten, []);
  });

  test('twee korte klussen op een dag geven geen melding', async () => {
    const uit = await opAgenda([
      klus('2026-054', 'Anja Bakker', 16, 2),
      klus('2026-055', 'Bert Smit', 16, 3),
    ]);
    assert.equal(uit.tekst, '', `hij klaagt terwijl 5 uur op een dag past: "${uit.tekst}"`);
    assert.deepEqual(uit.fouten, []);
  });

  test('de melding past op een telefoon', async () => {
    const uit = await opAgenda([
      klus('2026-056', 'Mevrouw Alexandra van der Heijden-Oosterbroek', 12, 16),
      klus('2026-057', 'Sanne Jansen', 13, 4),
    ]);
    assert.match(uit.tekst, /Past niet op een dag/i);
    assert.equal(uit.breed, 390, `de pagina is ${uit.breed} pixels breed geworden`);
  });

  test('twee luistersessies op een dag geven geen melding', async () => {
    /* Een luistersessie weet zijn duur in minuten, een inbouw in uren. De
       terugval "weet ik niet, reken een werkdag" pakte die sessies op, en dan
       telde drie kwartier praten voor acht uur. Twee sessies op een dag werden
       zo gemeld als zestien uur. */
    const uit = await opAgenda([], [
      { id: 's1', voornaam: 'Anja', kenteken: 'XX99XX', datum: overDagenISO(18), tijd: '10:00', duurMinuten: 45 },
      { id: 's2', voornaam: 'Bert', kenteken: 'YY88YY', datum: overDagenISO(18), tijd: '14:00', duurMinuten: 45 },
    ]);
    assert.equal(uit.tekst, '', `anderhalf uur praten wordt gemeld: "${uit.tekst}"`);
    assert.deepEqual(uit.fouten, []);
  });

  test('een volle dag met een luistersessie erbij leest als Nederlands', async () => {
    // "8.75 uur" en "0.75u" leest niemand; het moet uren en minuten zijn.
    const uit = await opAgenda([klus('2026-061', 'Ronald Bos', 19, 8)], [
      { id: 's3', voornaam: 'Peter', kenteken: 'XX99XX', datum: overDagenISO(19), tijd: '16:00', duurMinuten: 45 },
    ]);
    assert.match(uit.tekst, /Past niet op een dag/i, `geen melding: "${uit.tekst}"`);
    assert.match(uit.tekst, /8 uur en 45 minuten/, `de uren lezen niet: "${uit.tekst}"`);
    assert.match(uit.tekst, /Peter \(45 minuten\)/, `de sessie leest niet: "${uit.tekst}"`);
    assert.doesNotMatch(uit.tekst, /8\.75|0\.75/, 'er staat een punt-getal in de tekst');
    assert.deepEqual(uit.fouten, []);
  });

  test('een lege agenda geeft geen melding', async () => {
    const uit = await opAgenda([]);
    assert.equal(uit.tekst, '');
    assert.deepEqual(uit.fouten, []);
  });
});

describe('het meetrapport waarschuwt als het niet past', alsGebouwd, () => {
  const scherm = { viewport: { width: 1100, height: 1400 } };
  const ZIN = 'De linkervoordeur geeft een resonantie rond 90 Hz en de kofferklep rammelt mee. ';
  const BEELD = 'data:image/svg+xml;base64,' + Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="480">'
    + '<rect width="1280" height="480" fill="#222"/></svg>'
  ).toString('base64');

  const BASIS = {
    nummer: '26-001', datum: '2026-11-05', klant: 'Mark de Vries', kenteken: 'XX99XX',
    auto: 'Volkswagen Golf', bouwjaar: '2018', meetpositie: 'Oorhoogte bestuurder',
    nazorg: {}, systeem: [], kort: [], voorBeeld: '', naBeeld: '', faseVoor: '', faseNa: '',
    responsToelichting: '', faseToelichting: '', accu: { type: '', metingen: {} },
    accuToelichting: '',
  };

  const ACCU_METINGEN = {
    rustVoor: '12,4', rustNa: '12,7', belastVoor: '11,2',
    belastNa: '12,1', laadVoor: '13,9', laadNa: '14,4',
  };

  /** Afdrukken proberen. `akkoord` is wat Justus op de vraag antwoordt. */
  async function drukAf(meting, { akkoord = true } = {}) {
    const pagina = await browser.newPage(scherm);
    const vensters = [];
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', async (venster) => {
      vensters.push(venster.message());
      await (akkoord ? venster.accept() : venster.dismiss());
    });
    await pagina.goto(`${paginaUrl('headroom')}?tab=meting`);
    await pagina.evaluate((m) => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      s.meting = m;
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    }, meting);
    await pagina.reload();
    await pagina.evaluate(() => { window.__afgedrukt = 0; window.print = () => { window.__afgedrukt += 1; }; });
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.click('#mr-print');
    await pagina.waitForTimeout(400);
    const uit = await pagina.evaluate(() => ({
      afgedrukt: window.__afgedrukt,
      verborgen: getComputedStyle(document.querySelector('#wb-print')).display === 'none',
    }));
    await pagina.close();
    return { ...uit, vensters, fouten };
  }

  test('een gewoon rapport vraagt niets en drukt gewoon af', async () => {
    const uit = await drukAf({
      ...BASIS, soort: 'geluid', voorBeeld: BEELD, naBeeld: BEELD,
      systeem: [{ onderdeel: 'Composet voor', merktype: 'Gladen 165.2', plaats: 'Voordeuren' }],
      kort: [{ kop: 'Tijd', tekst: 'Het geluid komt nu van voren.' }],
    });
    assert.deepEqual(uit.vensters, [], `hij vraagt iets terwijl alles past: ${uit.vensters.join(' | ')}`);
    assert.equal(uit.afgedrukt, 1, 'er is niet afgedrukt');
    assert.deepEqual(uit.fouten, []);
  });

  test('een te vol samenvattingsblad wordt gemeld, met blad en millimeters', async () => {
    const lap = ZIN.repeat(12).trim();
    const uit = await drukAf({
      ...BASIS, soort: 'geluid', voorBeeld: BEELD, naBeeld: BEELD,
      systeem: Array.from({ length: 5 }, (_, i) => ({
        onderdeel: `Onderdeel ${i + 1}`, merktype: 'Gladen Mosconi Pro 165.2', plaats: 'Linkervoordeur',
      })),
      kort: [{ kop: 'Tijd', tekst: lap }, { kop: 'Klank', tekst: lap }, { kop: 'Balans', tekst: lap }],
    });
    const alles = uit.vensters.join(' | ');
    assert.match(alles, /past niet alles op het papier/i, `geen melding; hij zag: ${alles}`);
    assert.match(alles, /blad 1/, 'het blad wordt niet genoemd');
    assert.match(alles, /Jouw systeem/, 'de titel van het blad wordt niet genoemd');
    assert.match(alles, /\d+ mm te veel/, 'er staat niet bij hoeveel het scheelt');
    assert.equal(uit.afgedrukt, 1, 'na akkoord hoort hij alsnog af te drukken');
    assert.deepEqual(uit.fouten, []);
  });

  test('een te volle accutoelichting wordt gemeld', async () => {
    const uit = await drukAf({
      ...BASIS, soort: 'accu',
      accu: { type: 'Varta AGM 95Ah', metingen: ACCU_METINGEN },
      accuToelichting: ZIN.repeat(40).trim(),
    });
    const alles = uit.vensters.join(' | ');
    assert.match(alles, /past niet alles op het papier/i, `geen melding; hij zag: ${alles}`);
    assert.match(alles, /Gemeten aan je accu/, 'het accublad wordt niet bij naam genoemd');
    assert.deepEqual(uit.fouten, []);
  });

  test('annuleren drukt niet af', async () => {
    const uit = await drukAf({
      ...BASIS, soort: 'accu',
      accu: { type: 'Varta AGM 95Ah', metingen: ACCU_METINGEN },
      accuToelichting: ZIN.repeat(40).trim(),
    }, { akkoord: false });
    assert.match(uit.vensters.join(' | '), /past niet alles/i);
    assert.equal(uit.afgedrukt, 0, 'hij drukt af terwijl Justus annuleert');
  });

  test('het rapport blijft na de meting verborgen', async () => {
    // De meting zet het rapport heel even buiten beeld neer. Blijft dat zo
    // staan, dan heeft Justus een lap papier onder zijn app hangen.
    const uit = await drukAf({
      ...BASIS, soort: 'accu',
      accu: { type: 'Varta AGM 95Ah', metingen: ACCU_METINGEN },
      accuToelichting: ZIN.repeat(40).trim(),
    });
    assert.ok(uit.verborgen, 'het rapport staat na het meten nog in beeld');
  });
});

describe('een beschadigde reservekopie', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  /* Wat er in de app staat voordat er iets wordt ingelezen. */
  const EIGEN_WERK = {
    instellingen: { uurtarief: 8250, factuurVolgnummer: 14 },
    catalogus: [{ id: 'a1', omschrijving: 'Composet voor', artikelnummer: 'GL-1',
      inkoopCent: 24000, margePct: 60, uren: 3, toebehoren: [] }],
    offertes: [{ id: 'o1', nummer: '2026-001', klant: { naam: 'Mark de Vries' }, regels: [] }],
    dossiers: [{ sleutel: 'vw-golf', naam: 'Volkswagen Golf', vanJaar: 2013, totJaar: 2020 }],
    sessies: [], concept: null, meting: null, rapporten: [],
  };

  /* Een reservekopie die er verder helemaal goed uitziet. */
  const GOEDE_KOPIE = {
    soort: 'reservekopie',
    instellingen: { uurtarief: 7500, factuurVolgnummer: 20 },
    catalogus: [{ id: 'b1', omschrijving: 'Subwoofer', artikelnummer: 'JL-1',
      inkoopCent: 98926, margePct: 55, uren: 2, toebehoren: [] }],
    offertes: [], dossiers: [], sessies: [], concept: null, meting: null, rapporten: [],
  };

  async function open() {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    const meldingen = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', async (venster) => { meldingen.push(venster.message()); await venster.accept(); });
    await pagina.goto(paginaUrl('headroom'));
    await pagina.evaluate((w) => localStorage.setItem('aue-werkbak-v1', JSON.stringify(w)), EIGEN_WERK);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    return { pagina, fouten, meldingen };
  }

  const opslag = (pagina) =>
    pagina.evaluate(() => JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}'));

  async function lees(pagina, bestand) {
    await pagina.setInputFiles('#wb-import', {
      name: 'kopie.json',
      mimeType: 'application/json',
      buffer: Buffer.from(typeof bestand === 'string' ? bestand : JSON.stringify(bestand)),
    });
    await pagina.waitForTimeout(400);
  }

  /* Per geval: waar de rotte regel zit, en hoe de app hem moet noemen. */
  const STUK = [
    ['een onderdeel dat null is', { ...GOEDE_KOPIE, catalogus: [null] }, /onderdelen is regel 1/],
    ['een offerte die tekst is', { ...GOEDE_KOPIE, offertes: [{ id: 'x' }, 'kapot'] }, /offertes is regel 2/],
    ['een auto die een getal is', { ...GOEDE_KOPIE, dossiers: [42] }, /auto.s is regel 1/],
    ['een luistersessie die null is', { ...GOEDE_KOPIE, sessies: [null] }, /luistersessies is regel 1/],
    ['een rapport dat null is', { ...GOEDE_KOPIE, rapporten: [null] }, /rapporten is regel 1/],
  ];

  for (const [wat, bestand, waarschuwing] of STUK) {
    test(`${wat}: niets gewijzigd, en hij zegt waar het misgaat`, async () => {
      const { pagina, fouten, meldingen } = await open();
      await lees(pagina, bestand);

      const na = await opslag(pagina);
      assert.equal(na.offertes.length, 1, 'de offerte van Justus is weg');
      assert.equal(na.dossiers.length, 1, 'de auto van Justus is weg');
      assert.equal(na.catalogus[0]?.artikelnummer, 'GL-1', 'zijn eigen onderdeel is vervangen');
      assert.equal(na.instellingen.uurtarief, 8250, 'zijn uurtarief is overschreven');

      const alles = meldingen.join(' | ');
      assert.match(alles, /beschadigd/i, `geen waarschuwing; hij zag: ${alles}`);
      assert.match(alles, waarschuwing, `hij hoort te lezen waar het misgaat; hij zag: ${alles}`);
      assert.doesNotMatch(alles, /Teruggezet/,
        'hij krijgt te horen dat er is teruggezet terwijl er niets is teruggezet');
      assert.deepEqual(fouten, [], 'de app liep stuk op het bestand');
      await pagina.close();
    });
  }

  test('een goede reservekopie wordt gewoon teruggezet', async () => {
    // Zonder deze test zou "alles weigeren" ook groen staan.
    const { pagina, fouten, meldingen } = await open();
    await lees(pagina, GOEDE_KOPIE);
    const na = await opslag(pagina);
    assert.equal(na.catalogus[0]?.artikelnummer, 'JL-1', 'de kopie is niet teruggezet');
    assert.equal(na.instellingen.factuurVolgnummer, 20);
    assert.match(meldingen.join(' | '), /Teruggezet/);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een bestand dat geen json is, zegt dat het niet gelezen kon worden', async () => {
    const { pagina, meldingen } = await open();
    await lees(pagina, 'dit is geen json {{{');
    const na = await opslag(pagina);
    assert.equal(na.offertes.length, 1);
    assert.match(meldingen.join(' | '), /kon ik niet lezen/i);
    await pagina.close();
  });

  test('een aangeleverde lijst met een rotte regel wist ook niets', async () => {
    // Dit is geen reservekopie maar een aanvulling; die mag al helemaal niets wissen.
    const { pagina, fouten, meldingen } = await open();
    await lees(pagina, { catalogus: [{ omschrijving: 'Goed', artikelnummer: 'X1', inkoopCent: 100 }, null] });
    const na = await opslag(pagina);
    assert.equal(na.catalogus.length, 1, 'er is iets toegevoegd uit een beschadigd bestand');
    assert.equal(na.offertes.length, 1);
    assert.match(meldingen.join(' | '), /beschadigd/i);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });
});

describe('een prijslijst inlezen', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  /** Een aangeleverde lijst: alleen onderdelen en auto's, geen instellingen. */
  const PRIJSLIJST = {
    catalogus: [
      { omschrijving: '13W7AE-D1.5', soort: 'subwoofer', merk: 'JL Audio',
        leverancier: 'JL Audio', artikelnummer: '010-03032-00', inkoopCent: 98926, uren: 0, toebehoren: [] },
      { omschrijving: 'MSS 6', soort: 'speakers-voor', merk: 'STEG',
        leverancier: 'STEG', artikelnummer: 'MSS6', inkoopCent: 32182, uren: 0, toebehoren: [] },
    ],
    dossiers: [
      { sleutel: 'bmw-3-serie', naam: 'BMW 3er (E90)', vanJaar: '2005', totJaar: '2011',
        chassis: 'E90', pastVoor: 'ONE 202 BMW', bron: 'Gladen compatibiliteitslijst BMW, december 2020' },
    ],
  };

  async function lees(pagina, bestand) {
    await pagina.setInputFiles('#wb-import', {
      name: 'lijst.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(bestand)),
    });
    await pagina.waitForTimeout(300);
  }

  const opslag = (pagina) =>
    pagina.evaluate(() => JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}'));

  async function open() {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.goto(paginaUrl('headroom'));
    await pagina.evaluate(() => document.fonts.ready);
    return { pagina, fouten };
  }

  test('een prijslijst komt erbij en wist niets', async () => {
    const { pagina, fouten } = await open();
    // Eerst iets eigens neerzetten: een uurtarief en een eigen onderdeel.
    await pagina.click('[data-tab="instellingen"]');
    await pagina.fill('#wb-i-uurtarief', '82,50');
    await pagina.locator('#wb-i-uurtarief').blur();
    await pagina.click('[data-tab="catalogus"]');
    await pagina.fill('#wb-o-naam', 'Eigen rol butyl');
    await pagina.fill('#wb-o-inkoop', '39,00');
    await pagina.click('#wb-o-bewaar');

    await lees(pagina, PRIJSLIJST);

    const na = await opslag(pagina);
    assert.equal(na.catalogus.length, 3, 'de lijst is niet toegevoegd maar vervangen');
    assert.equal(na.dossiers.length, 1);
    assert.equal(na.instellingen.uurtariefCent, 8250, 'het uurtarief is gewist');
    assert.ok(
      na.catalogus.some((o) => o.omschrijving === 'Eigen rol butyl'),
      'het eigen onderdeel is verdwenen'
    );
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('twee keer inlezen zet niets dubbel in de lijst', async () => {
    const { pagina } = await open();
    await pagina.click('[data-tab="catalogus"]');
    await lees(pagina, PRIJSLIJST);
    await lees(pagina, PRIJSLIJST);
    const na = await opslag(pagina);
    assert.equal(na.catalogus.length, 2, 'de artikelen staan dubbel');
    assert.equal(na.dossiers.length, 1, 'de auto\'s staan dubbel');
    await pagina.close();
  });

  test('een reservekopie vervangt wél — dat is waar hij voor is', async () => {
    const { pagina } = await open();
    await pagina.click('[data-tab="instellingen"]');
    await pagina.fill('#wb-i-uurtarief', '82,50');
    await pagina.locator('#wb-i-uurtarief').blur();
    await pagina.click('[data-tab="catalogus"]');
    await lees(pagina, {
      soort: 'reservekopie',
      instellingen: { uurtariefCent: 6000, margePct: 45, btwPct: 21, geldigDagen: 14, volgnummer: 7 },
      catalogus: [PRIJSLIJST.catalogus[0]],
      dossiers: [],
      offertes: [],
    });
    const na = await opslag(pagina);
    assert.equal(na.catalogus.length, 1);
    assert.equal(na.instellingen.uurtariefCent, 6000, 'de reservekopie heeft de instellingen niet teruggezet');
    await pagina.close();
  });

  test('de ingelezen auto wordt bij het kenteken teruggevonden', async () => {
    // Een BMW 320i uit 2009 hoort het E90-dossier te vinden (2005-2011).
    const pagina = await browser.newPage(telefoon);
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.route(RDW_VOERTUIG, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([{
          kenteken: 'XX99XX', merk: 'BMW', handelsbenaming: '320I',
          voertuigsoort: 'Personenauto', datum_eerste_toelating: '20090417',
        }]),
      })
    );
    await pagina.goto(paginaUrl('headroom'));
    await pagina.click('[data-tab="catalogus"]');
    await lees(pagina, PRIJSLIJST);
    await pagina.click('[data-tab="offerte"]');
    await pagina.fill('#wb-kenteken', 'XX99XX');
    await pagina.click('#wb-kenteken-form button[type=submit]');
    await pagina.waitForFunction(() =>
      document.querySelector('#wb-auto-melding').textContent.includes('Gevonden')
    );
    await pagina.waitForTimeout(200);
    const melding = await pagina.textContent('#wb-dossier-melding');
    assert.match(melding, /BMW 3er \(E90\)/);
    // En hij blijft eerlijk over wat er nog niet is nagemeten.
    assert.match(melding, /Speakermaat voor/);
    await pagina.close();
  });

  test('een bestand dat niet uit Headroom komt wordt geweigerd', async () => {
    const pagina = await browser.newPage(telefoon);
    let gemeld = '';
    pagina.on('dialog', (venster) => { gemeld = venster.message(); venster.accept(); });
    await pagina.goto(paginaUrl('headroom'));
    await pagina.click('[data-tab="catalogus"]');
    await pagina.setInputFiles('#wb-import', {
      name: 'iets-anders.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ zomaar: 'iets' })),
    });
    await pagina.waitForTimeout(300);
    assert.match(gemeld, /kon ik niet lezen/);
    await pagina.close();
  });

  test('een bedrag met een punt als duizendtal komt heel binnen', async () => {
    /**
     * EEN PRIJSLIJST MET DE NEDERLANDSE SCHRIJFWIJZE ZONDER CENTEN.
     *
     * De punt werd als decimaalteken gelezen, dus een inkoopprijs van
     * "1.095" werd 110 cent. Gemeten in de app, met deze lijst ingelezen:
     *
     *   in het bestand   inkoopCent werd   hoort te zijn
     *   "1.095"          110               109500
     *   "€ 2.500"        250               250000
     *
     * Dit is erger dan hetzelfde bedrag in een veld intikken, want hier zie
     * je het niet staan, en er kwam geen melding: er was wél een getal
     * gelezen. Met zo'n inkoopprijs stelt de app een verkoopprijs van een
     * paar euro voor, en dan gaat er een offerte de deur uit die honderden
     * euro's te laag is.
     */
    const { pagina, fouten } = await open();
    await pagina.click('[data-tab="catalogus"]');
    await lees(pagina, {
      catalogus: [
        { omschrijving: 'Mosconi Pico 6|8 DSP', soort: 'dsp', inkoopCent: '1.095', uren: 0, toebehoren: [] },
        { omschrijving: 'JL Audio VX1000/5i', soort: 'versterker', inkoopCent: '\u20ac 2.500', uren: 0, toebehoren: [] },
        /* De tegenhangers: een bedrag met centen en een kaal aantal centen
           mogen niet opeens duizend keer zo hoog worden. */
        { omschrijving: 'Kabelschoen', soort: 'kabels', inkoopCent: '12.50', uren: 0, toebehoren: [] },
        { omschrijving: 'STEG MSS 6', soort: 'speakers-voor', inkoopCent: 32182, uren: 0, toebehoren: [] },
      ],
    });
    const na = await opslag(pagina);
    const prijs = (naam) => na.catalogus.find((o) => o.omschrijving === naam)?.inkoopCent;
    assert.equal(prijs('Mosconi Pico 6|8 DSP'), 109500, 'duizend keer te laag ingelezen');
    assert.equal(prijs('JL Audio VX1000/5i'), 250000, 'duizend keer te laag ingelezen');
    assert.equal(prijs('Kabelschoen'), 1250, 'een bedrag met centen is opgeblazen');
    assert.equal(prijs('STEG MSS 6'), 32182, 'een kaal aantal centen is veranderd');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });


  test('uren en marge met hun eenheid erbij komen heel binnen', async () => {
    /**
     * Een lijst van een leverancier is met de hand gemaakt, dus daar staat
     * "2 uur" en "40%" net zo goed in als een kaal getal. Gemeten vóór de
     * aanpassing: uren werden 0 en de marge werd NaN — en NaN staat na het
     * bewaren als null in je lijst. Dan mist bij elke offerte met dat
     * onderdeel het arbeidsloon, en rekent het met de standaardmarge.
     */
    const { pagina, fouten } = await open();
    await pagina.click('[data-tab="catalogus"]');
    await lees(pagina, {
      catalogus: [
        { omschrijving: 'Deurdemping per deur', soort: 'demping',
          inkoopCent: '45,00', uren: '2 uur', margePct: '40%', toebehoren: [] },
        /* De tegenhanger: kale getallen mogen niet verschuiven. */
        { omschrijving: 'STEG MSS 6', soort: 'speakers-voor',
          inkoopCent: 32182, uren: 1.5, margePct: 60, toebehoren: [] },
      ],
    });
    const na = await opslag(pagina);
    const demping = na.catalogus.find((o) => o.omschrijving === 'Deurdemping per deur');
    assert.equal(demping.uren, 2, `er staat ${JSON.stringify(demping.uren)} uur in je lijst`);
    assert.equal(demping.margePct, 40, `er staat ${JSON.stringify(demping.margePct)} als marge`);
    const steg = na.catalogus.find((o) => o.omschrijving === 'STEG MSS 6');
    assert.equal(steg.uren, 1.5);
    assert.equal(steg.margePct, 60);
    assert.equal(steg.inkoopCent, 32182);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

});

/**
 * DE AANBETALINGSFACTUUR IN DE APP.
 *
 * Dit is het enige document dat om geld vraagt. Twee dingen mogen hier nooit
 * misgaan: een factuur zonder rekeningnummer of naam de deur uit, en een
 * factuurnummer dat twee keer bestaat.
 */
describe('de aanbetaling', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  async function open({ iban = 'NL91 KNAB 0417 1643 00', klant = true } = {}) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    const meldingen = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => { meldingen.push(venster.message()); venster.accept(); });
    await pagina.route(RDW_VOERTUIG, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SAAB) })
    );
    await pagina.goto(paginaUrl('headroom'));
    await pagina.evaluate(() => document.fonts.ready);

    await pagina.click('[data-tab="instellingen"]');
    if (iban) {
      await pagina.fill('#wb-i-iban', iban);
      await pagina.locator('#wb-i-iban').blur();
    }
    await pagina.click('[data-tab="offerte"]');
    // Een echte factuur hoort bij een echte auto: kenteken er dus in.
    await pagina.fill('#wb-kenteken', '92DJHG');
    await pagina.click('#wb-kenteken-form button[type=submit]');
    await pagina.waitForFunction(() =>
      document.querySelector('#wb-auto-melding').textContent.includes('Gevonden')
    );
    if (klant) {
      await pagina.fill('#wb-naam', 'Mark de Vries');
      await pagina.fill('#wb-adres', 'Hoofdstraat 12, 7811 AA Emmen');
    }
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    await pagina.waitForTimeout(150);
    return { pagina, fouten, meldingen };
  }

  test('het percentage rekent meteen mee', async () => {
    const { pagina, fouten } = await open();
    // Het CarPlay-pakket is € 695,00. Dertig procent is € 208,50.
    assert.match(await pagina.textContent('#wb-aanbetaling'), /€ 208,50/);
    await pagina.fill('#wb-aanbetaling-pct', '50');
    await pagina.waitForTimeout(150);
    const tekst = await pagina.textContent('#wb-aanbetaling');
    assert.match(tekst, /€ 347,50/);
    // Aanbetaling en restant samen zijn precies het offertetotaal.
    assert.equal((tekst.match(/€ 347,50/g) || []).length, 2, 'restant klopt niet met de aanbetaling');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('de factuur komt eruit met een eigen nummerreeks', async () => {
    const { pagina, fouten } = await open();
    const wachten = pagina.waitForEvent('download');
    await pagina.click('#wb-factuur');
    const bestand = await wachten;
    assert.match(bestand.suggestedFilename(), /^factuur-\d{4}-F\d{3}-92DJHG\.pdf$/);

    // Het factuurnummer schuift één op, en niet meer dan één.
    await pagina.click('[data-tab="instellingen"]');
    assert.equal(await pagina.inputValue('#wb-i-factuurnummer'), '2');
    // De twee reeksen tellen los van elkaar. Het offertenummer staat ook op 2,
    // maar om een andere reden: bij het factureren is deze offerte bewaard, en
    // daarmee is 2026-001 vergeven. De teller wijst dus naar het eerste nummer
    // dat nog vrij is. Bleef hij op 1 staan, dan kreeg de volgende klant
    // hetzelfde nummer en overschreef die deze offerte.
    assert.equal(await pagina.inputValue('#wb-i-volgnummer'), '2');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('zonder rekeningnummer komt er geen factuur', async () => {
    // Een factuur waar de klant niet op kan betalen is erger dan geen factuur.
    const { pagina, meldingen } = await open({ iban: '' });
    await pagina.click('#wb-factuur');
    await pagina.waitForTimeout(250);
    assert.match(meldingen.join(' '), /rekeningnummer/i);
    await pagina.close();
  });

  test('en de app zegt het ook al vóór je op de knop drukt', async () => {
    const { pagina } = await open({ iban: '' });
    assert.match(await pagina.textContent('#wb-aanbetaling'), /rekeningnummer staat nog niet/i);
    await pagina.close();
  });

  test('zonder naam van de klant ook niet', async () => {
    const { pagina, meldingen } = await open({ klant: false });
    await pagina.click('#wb-factuur');
    await pagina.waitForTimeout(250);
    assert.match(meldingen.join(' '), /naam van de klant/i);
    await pagina.close();
  });

  test('zonder adres vraagt hij het eerst, want dat is wettelijk vereist', async () => {
    const pagina = await browser.newPage(telefoon);
    const meldingen = [];
    pagina.on('dialog', (venster) => { meldingen.push(venster.message()); venster.dismiss(); });
    await pagina.goto(paginaUrl('headroom'));
    await pagina.click('[data-tab="instellingen"]');
    await pagina.fill('#wb-i-iban', 'NL91 KNAB 0417 1643 00');
    await pagina.locator('#wb-i-iban').blur();
    await pagina.click('[data-tab="offerte"]');
    await pagina.fill('#wb-naam', 'Mark de Vries');
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    await pagina.waitForTimeout(150);
    await pagina.click('#wb-factuur');
    await pagina.waitForTimeout(250);
    assert.match(meldingen.join(' '), /geen adres/i);
    assert.match(meldingen.join(' '), /honderd euro/i);

    // Afgewezen: dan geen factuur, en het nummer schuift niet op.
    await pagina.click('[data-tab="instellingen"]');
    assert.equal(await pagina.inputValue('#wb-i-factuurnummer'), '1');
    await pagina.close();
  });

  test('het rekeningnummer blijft staan als je de app opnieuw opent', async () => {
    const { pagina } = await open();
    await pagina.reload();
    await pagina.click('[data-tab="instellingen"]');
    assert.equal(await pagina.inputValue('#wb-i-iban'), 'NL91 KNAB 0417 1643 00');
    await pagina.close();
  });

  test('de aanbetalingskaart past ook op een smal scherm', async () => {
    const pagina = await browser.newPage({ ...telefoon, viewport: { width: 320, height: 844 } });
    await pagina.goto(paginaUrl('headroom'));
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    await pagina.fill('#wb-aanbetaling-pct', '33,5');
    await pagina.waitForTimeout(150);
    const overloop = await pagina.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    assert.equal(overloop, 0);
    await pagina.close();
  });
});

/**
 * KORTING, DE DRIE SOORTEN FACTUUR, EN JE OFFERTES TERUGVINDEN.
 */
describe('korting en eindfactuur', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  async function open() {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.route(RDW_VOERTUIG, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SAAB) })
    );
    await pagina.goto(paginaUrl('headroom'));
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.click('[data-tab="instellingen"]');
    await pagina.fill('#wb-i-iban', 'NL84KNAB0776239147');
    await pagina.locator('#wb-i-iban').blur();
    await pagina.click('[data-tab="offerte"]');
    await pagina.fill('#wb-kenteken', '92DJHG');
    await pagina.click('#wb-kenteken-form button[type=submit]');
    await pagina.waitForFunction(() =>
      document.querySelector('#wb-auto-melding').textContent.includes('Gevonden')
    );
    await pagina.fill('#wb-naam', 'Mark de Vries');
    await pagina.fill('#wb-adres', 'Hoofdstraat 12, 7811 AA Emmen');
    // Het CarPlay-pakket: € 695,00.
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    await pagina.waitForTimeout(150);
    return { pagina, fouten };
  }

  test('een korting in euro gaat er meteen af', async () => {
    const { pagina, fouten } = await open();
    assert.equal(await pagina.textContent('#wb-totaal'), '€ 695,00');
    await pagina.fill('#wb-korting', '50');
    await pagina.waitForTimeout(200);
    assert.equal(await pagina.textContent('#wb-totaal'), '€ 645,00');
    assert.match(await pagina.textContent('#wb-korting-uitleg'), /-€ 50,00/);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een korting in procenten ook', async () => {
    const { pagina } = await open();
    await pagina.fill('#wb-korting', '10%');
    await pagina.waitForTimeout(200);
    // Tien procent van € 695,00 is € 69,50.
    assert.equal(await pagina.textContent('#wb-totaal'), '€ 625,50');
    await pagina.close();
  });

  test('de korting gaat ook van je marge af', async () => {
    const { pagina } = await open();
    const voor = await pagina.textContent('#wb-marge');
    await pagina.fill('#wb-korting', '50');
    await pagina.waitForTimeout(200);
    const na = await pagina.textContent('#wb-marge');
    assert.notEqual(voor, na, 'de marge is niet meeveranderd');
    await pagina.close();
  });

  test('en de aanbetaling rekent over het bedrag ná korting', async () => {
    const { pagina } = await open();
    await pagina.fill('#wb-korting', '50');
    await pagina.fill('#wb-aanbetaling-pct', '50');
    await pagina.waitForTimeout(200);
    // Vijftig procent van € 645,00 is € 322,50.
    assert.match(await pagina.textContent('#wb-aanbetaling'), /€ 322,50/);
    await pagina.close();
  });

  test('de eindfactuur trekt de aanbetaling eraf', async () => {
    const { pagina, fouten } = await open();
    await pagina.fill('#wb-aanbetaling-pct', '30');
    await pagina.waitForTimeout(150);

    const eerste = pagina.waitForEvent('download');
    await pagina.click('#wb-factuur');
    await eerste;

    await pagina.click('[data-factuur="eind"]');
    await pagina.waitForTimeout(200);
    const tekst = await pagina.textContent('#wb-aanbetaling');
    // € 695,00 min 30% (€ 208,50) is € 486,50.
    assert.match(tekst, /Al aanbetaald/);
    assert.match(tekst, /€ 208,50/);
    assert.match(tekst, /€ 486,50/);

    const tweede = pagina.waitForEvent('download');
    await pagina.click('#wb-factuur');
    assert.match((await tweede).suggestedFilename(), /^factuur-\d{4}-F002-92DJHG\.pdf$/);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  /**
   * ALLEEN DE AANBETALING BLIJFT STAAN ALS "AL BETAALD".
   *
   * In de app staat precies daarvoor een beschermingsregel, met de uitleg
   * erbij. Alleen: haal je hem weg, dan bleven alle 1104 tests groen. Dat is
   * nagegaan door hem er echt uit te halen en de hele ronde te draaien.
   *
   * Wat er dan misgaat zit niet op het scherm maar in de opslag, en komt pas
   * terug op het tabblad Rapport. De eindfactuur zou dan in offerte.factuur
   * komen, en "wat moet er nog binnenkomen" rekent met offertetotaal min dat
   * bedrag. Doorgerekend met een offerte van EUR 3.139,95 en 30% aanbetaling:
   * er zou EUR 941,99 openstaan — precies de aanbetaling die al bínnen is —
   * in plaats van de EUR 2.197,96 van de eindfactuur die nog moet komen.
   *
   * Deze test kijkt dus naar de opslag, en niet naar wat er op het scherm
   * staat: daar was het namelijk niet aan te zien.
   */
  test('na de eindfactuur staat de aanbetaling nog steeds als al betaald', async () => {
    const { pagina, fouten } = await open();
    await pagina.fill('#wb-aanbetaling-pct', '30');
    await pagina.waitForTimeout(150);

    const eerste = pagina.waitForEvent('download');
    await pagina.click('#wb-factuur');
    await eerste;

    /* De offerte staat bij het bewaren in de lijst, en zolang je eraan werkt
       ook als concept. Pak hem waar hij staat, op nummer. */
    const offerteUitOpslag = (pagina) => pagina.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      const uit = [...(s.offertes || []), s.concept].filter(Boolean);
      return uit.find((o) => o.facturen?.length) || uit.find((o) => o.factuur) || uit[0] || null;
    });
    const naAanbetaling = (await offerteUitOpslag(pagina))?.factuur || null;
    assert.ok(naAanbetaling, 'de aanbetaling is niet onthouden');
    assert.equal(naAanbetaling.inclCent, 20850, 'de aanbetaling van EUR 208,50 staat er niet');

    await pagina.click('[data-factuur="eind"]');
    await pagina.waitForTimeout(200);
    const tweede = pagina.waitForEvent('download');
    await pagina.click('#wb-factuur');
    await tweede;

    const bewaard = await offerteUitOpslag(pagina);
    const naEind = { factuur: bewaard?.factuur || null, facturen: bewaard?.facturen || [] };

    assert.equal(
      naEind.factuur.inclCent, 20850,
      `offerte.factuur is overschreven met EUR ${(naEind.factuur.inclCent / 100).toFixed(2)}; `
      + 'dan rekent het rapport de al betaalde aanbetaling als openstaand'
    );
    /* En allebei de facturen moeten wel teruggevonden kunnen worden. */
    assert.equal(naEind.facturen.length, 2, 'niet allebei de facturen zijn onthouden');
    assert.deepEqual(naEind.facturen.map((f) => f.soort), ['aanbetaling', 'eind']);
    assert.deepEqual(naEind.facturen.map((f) => f.inclCent), [20850, 48650]);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('het percentage verdwijnt als je geen aanbetaling maakt', async () => {
    const { pagina } = await open();
    assert.equal(await pagina.isVisible('#wb-pct-veld'), true);
    await pagina.click('[data-factuur="volledig"]');
    await pagina.waitForTimeout(150);
    assert.equal(await pagina.isVisible('#wb-pct-veld'), false);
    await pagina.close();
  });

  test('een eindfactuur zonder aanbetaling waarschuwt', async () => {
    // Anders stuur je per ongeluk het hele bedrag als "eindfactuur".
    const { pagina } = await open();
    await pagina.click('[data-factuur="eind"]');
    await pagina.waitForTimeout(200);
    assert.match(await pagina.textContent('#wb-aanbetaling'), /nog geen aanbetaling/i);
    await pagina.close();
  });

  test('een offerte staat één keer in je lijst, niet vier keer', async () => {
    /**
     * Bewaren, factureren en afrekenen zetten allemaal dezelfde offerte weg.
     * Zonder bijwerken-op-nummer stond hij daarna vier keer in de lijst.
     */
    const { pagina } = await open();
    await pagina.click('#wb-bewaar');
    await pagina.waitForTimeout(150);
    const eerste = pagina.waitForEvent('download');
    await pagina.click('#wb-factuur');
    await eerste;
    await pagina.click('#wb-bewaar');
    await pagina.waitForTimeout(200);
    const aantal = await pagina.evaluate(
      () => JSON.parse(localStorage.getItem('aue-werkbak-v1')).offertes.length
    );
    assert.equal(aantal, 1);
    await pagina.close();
  });

  test('de status schuift mee en je kunt hem zelf verzetten', async () => {
    const { pagina } = await open();
    const eerste = pagina.waitForEvent('download');
    await pagina.click('#wb-factuur');
    await eerste;
    await pagina.waitForTimeout(200);
    assert.match(await pagina.textContent('#wb-bewaard'), /aanbetaald/);
    await pagina.click('.wb-status');
    await pagina.waitForTimeout(150);
    assert.match(await pagina.textContent('#wb-bewaard'), /gefactureerd/);
    await pagina.close();
  });

  test('je vindt een offerte terug op kenteken of naam', async () => {
    const { pagina } = await open();
    await pagina.click('#wb-bewaar');
    await pagina.waitForTimeout(150);
    await pagina.fill('#wb-zoek', '92DJHG');
    await pagina.waitForTimeout(150);
    assert.match(await pagina.textContent('#wb-bewaard'), /Mark de Vries/);
    await pagina.fill('#wb-zoek', 'Vries');
    await pagina.waitForTimeout(150);
    assert.match(await pagina.textContent('#wb-bewaard'), /Mark de Vries/);
    await pagina.fill('#wb-zoek', 'bestaatniet');
    await pagina.waitForTimeout(150);
    assert.match(await pagina.textContent('#wb-bewaard'), /0 van de 1/);
    await pagina.close();
  });

  test('Headroom gedraagt zich als een app op je beginscherm', async () => {
    const pagina = await browser.newPage(telefoon);
    await pagina.goto(paginaUrl('headroom'));
    const manifest = await pagina.evaluate(async () => {
      const link = document.querySelector('link[rel=manifest]');
      if (!link) return null;
      return (await fetch(link.href)).json();
    });
    assert.ok(manifest, 'er hangt geen app-bestand aan de pagina');
    // Twaalf tekens is het maximum dat Android onder een icoon toont.
    assert.equal(manifest.short_name, 'Headroom');
    assert.ok(manifest.short_name.length <= 12, 'Android kapt de naam af');
    assert.equal(manifest.display, 'standalone', 'hij opent met een adresbalk');
    assert.ok(manifest.start_url.endsWith('/headroom'), 'hij start op de verkeerde pagina');
    assert.ok(manifest.icons.length >= 2, 'te weinig iconen');
    await pagina.close();
  });

  test('de oude adressen komen allebei op Headroom uit', async () => {
    // Het icoon op Justus zijn beginscherm wijst nog naar een oud adres. Dat
    // mag niet op een foutmelding uitkomen. De app heeft er twee gehad.
    for (const oud of ['werkbak', 'deck']) {
      const pagina = await browser.newPage(telefoon);
      await pagina.goto(paginaUrl(oud));
      await pagina.waitForURL(/\/headroom$/, { timeout: 5000 });
      assert.ok(await pagina.isVisible('#wb-kenteken'), `/${oud} opent de app niet`);
      await pagina.close();
    }
  });

  test('op een laptop wordt het scherm gebruikt in plaats van verspild', async () => {
    // Justus werkt ook op de computer. Een kolom van 640 pixels midden op een
    // breed scherm is zonde van de ruimte.
    const pagina = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await pagina.goto(`${paginaUrl('headroom')}?tab=agenda`);
    await pagina.evaluate(() => document.fonts.ready);

    const kolommen = await pagina.evaluate(
      () => getComputedStyle(document.querySelector('.wb-veldrij')).gridTemplateColumns.split(' ').length
    );
    assert.equal(kolommen, 3, 'de velden staan niet met drie naast elkaar');

    const breed = await pagina.evaluate(
      () => document.querySelector('main').getBoundingClientRect().width
    );
    assert.ok(breed > 800, `de kolom is nog maar ${Math.round(breed)} pixels breed`);

    // En nog steeds niets dat opzij uitsteekt.
    const overloop = await pagina.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    assert.equal(overloop, 0);
    await pagina.close();
  });

  test('alles past nog op 320 pixels', async () => {
    const pagina = await browser.newPage({ ...telefoon, viewport: { width: 320, height: 844 } });
    await pagina.goto(paginaUrl('headroom'));
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.click('#wb-pakketten .wb-toevoeg >> nth=0');
    await pagina.fill('#wb-korting', '10%');
    await pagina.click('[data-factuur="eind"]');
    await pagina.click('#wb-bewaar');
    await pagina.waitForTimeout(200);
    const overloop = await pagina.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    assert.equal(overloop, 0);
    await pagina.close();
  });
});

describe('instellingen uit een aangeleverd bestand', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  /** Een bestand zoals ik het aanlever: onderdelen plus een paar instellingen. */
  const LIJST = {
    catalogus: [{
      omschrijving: 'Testonderdeel', soort: 'overig', merk: 'Test',
      leverancier: 'Test', artikelnummer: 'T-1', inkoopCent: 1000, uren: 0, toebehoren: [],
    }],
    instellingen: { iban: 'NL84KNAB0776239147', tenaamstelling: 'Audio Upgrade Emmen' },
  };

  async function lees(pagina, bestand) {
    await pagina.setInputFiles('#wb-import', {
      name: 'lijst.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(bestand)),
    });
    await pagina.waitForTimeout(300);
  }

  test('een leeg rekeningnummer wordt ingevuld', async () => {
    const pagina = await browser.newPage(telefoon);
    pagina.on('dialog', (v) => v.accept());
    await pagina.goto(paginaUrl('headroom'));
    await pagina.click('[data-tab="catalogus"]');
    await lees(pagina, LIJST);
    await pagina.click('[data-tab="instellingen"]');
    assert.equal(await pagina.inputValue('#wb-i-iban'), 'NL84KNAB0776239147');
    assert.equal(await pagina.inputValue('#wb-i-tenaamstelling'), 'Audio Upgrade Emmen');
    await pagina.close();
  });

  test('maar wat je zelf hebt ingevuld blijft staan', async () => {
    /**
     * Dit is de hele reden dat het alleen lege velden vult. Een prijslijst die
     * je rekeningnummer of je uurtarief overschrijft is een stille fout die je
     * pas ziet als er een factuur de deur uit is.
     */
    const pagina = await browser.newPage(telefoon);
    pagina.on('dialog', (v) => v.accept());
    await pagina.goto(paginaUrl('headroom'));
    await pagina.click('[data-tab="instellingen"]');
    await pagina.fill('#wb-i-iban', 'NL00 EIGEN 0000 0000 00');
    await pagina.locator('#wb-i-iban').blur();
    await pagina.click('[data-tab="catalogus"]');
    await lees(pagina, LIJST);
    await pagina.click('[data-tab="instellingen"]');
    assert.equal(await pagina.inputValue('#wb-i-iban'), 'NL00 EIGEN 0000 0000 00');
    await pagina.close();
  });
});

describe('het bedradingsplan', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  /** Een offerte met CarPlay, twee versterkers, een sub en speakers voor. */
  const CONCEPT = {
    id: 'bd1', nummer: '2026-021', datum: '2026-10-03T10:00:00.000Z', zakelijk: false,
    klant: { naam: 'Henk' }, auto: { kenteken: '92DJHG', merk: 'Volkswagen', model: 'Golf', bouwjaar: '2017' },
    regels: [
      { id: 'r1', soort: 'carplay', omschrijving: 'Alpine iLX-705D', aantal: 1, inkoopCent: 0, uren: 0 },
      { id: 'r2', soort: 'versterker', omschrijving: 'Musway M4 4x100W', aantal: 1, inkoopCent: 0, uren: 0 },
      { id: 'r3', soort: 'versterker', omschrijving: 'JL monoblok 800W', aantal: 1, inkoopCent: 0, uren: 0 },
      { id: 'r4', soort: 'subwoofer', omschrijving: 'JL 12W3v3-D4', aantal: 1, inkoopCent: 0, uren: 0 },
      { id: 'r5', soort: 'speakers-voor', omschrijving: 'Gladen composet', aantal: 1, inkoopCent: 0, uren: 0 },
    ],
    opmerking: '', inbouwdatum: '', inbouwtijd: '09:00', afgevinkt: [],
  };

  async function openPlan() {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    await pagina.addInitScript((concept) => {
      if (localStorage.getItem('aue-werkbak-v1')) return;
      localStorage.setItem('aue-werkbak-v1', JSON.stringify({
        instellingen: {}, catalogus: [], offertes: [], dossiers: [], sessies: [], rapporten: [], concept,
      }));
    }, CONCEPT);
    await pagina.goto(paginaUrl('headroom?tab=bedrading'));
    return { pagina, fouten };
  }

  test('bouwt zich op uit de offerte, met beide tekeningen', async () => {
    const { pagina, fouten } = await openPlan();
    assert.equal(await pagina.isVisible('[data-paneel="bedrading"]'), true);
    assert.ok(await pagina.locator('#bd-stroom [data-ding="knoop:hoofdzekering"]').count());
    assert.ok(await pagina.locator('#bd-audio [data-ding^="kabel:spk-"]').count() >= 2);
    assert.match(await pagina.textContent('#bd-zekeringen'), /125 A/);
    const over = await pagina.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    assert.equal(over, 0, 'de pagina schuift zijwaarts op een telefoon');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een tik op een kabel geeft dikte, zekering en lengte, en de lengte rekent mee', async () => {
    const { pagina, fouten } = await openPlan();
    await pagina.locator('#bd-stroom [data-ding="kabel:plus-voeding"]').dispatchEvent('click');
    await pagina.waitForSelector('#bd-popup[open]');
    assert.match(await pagina.textContent('#bd-popup'), /2 AWG/);
    assert.match(await pagina.textContent('#bd-popup'), /125 A/);
    // Accu in de kofferbak, anderhalve meter: dan mag het dunner.
    await pagina.fill('#bd-popup-lengte', '1,5');
    await pagina.press('#bd-popup-lengte', 'Tab');
    await pagina.waitForFunction(() => /4 AWG/.test(document.querySelector('#bd-popup').textContent));
    await pagina.click('#bd-popup-sluit');
    assert.equal(await pagina.isVisible('#bd-popup'), false);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een tik op een onderdeel en dan Aanpassen opent het juiste blok', async () => {
    const { pagina } = await openPlan();
    const id = await pagina.locator('#bd-audio [data-ding^="knoop:"]', { hasText: 'monoblok' }).first().getAttribute('data-ding');
    await pagina.locator(`#bd-audio [data-ding="${id}"]`).click();
    await pagina.waitForSelector('#bd-popup[open]');
    assert.match(await pagina.textContent('#bd-popup'), /72 A/);
    await pagina.click('#bd-popup-aanpassen');
    assert.equal(await pagina.getAttribute(`#bd-c-${id.split(':')[1]}`, 'open'), '');
    await pagina.close();
  });

  test('de auto van boven: een andere plek geeft een andere kabellengte', async () => {
    const { pagina, fouten } = await openPlan();
    assert.ok(await pagina.locator('#bd-auto .bd-romp').count(), 'de auto staat er niet');
    const lengte = () => pagina.inputValue('[data-lengte="plus-voeding"]');
    const voor = await lengte();
    // De accu naar de kofferbak: dan is de voedingskabel ineens kort.
    const accu = pagina.locator('#bd-plekken details[data-plek="accu"]');
    await accu.locator('summary').click();
    await accu.locator('[data-inbouw="plek"]').selectOption('kofferbak-rechts');
    assert.notEqual(await lengte(), voor);
    assert.ok(Number((await lengte()).replace(',', '.')) < Number(voor.replace(',', '.')));
    // Een eigen lengte gaat voor de berekening.
    await pagina.fill('[data-lengte="plus-voeding"]', '6');
    await pagina.press('[data-lengte="plus-voeding"]', 'Tab');
    assert.equal(await lengte(), '6');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een sub onder de impedantie van de versterker wordt rood, en het blijft bewaard', async () => {
    const { pagina } = await openPlan();
    const sub = pagina.locator('.bd-onderdeel', { hasText: '12W3v3' });
    await sub.locator('summary').click();
    await sub.locator('[data-veld="aantal"]').selectOption('2');
    await sub.locator('[data-veld="ohmPerSpoel"]').selectOption('2');
    assert.match(await pagina.textContent('#bd-let'), /Klopt niet.*0,5 Ω/s);
    // Na opnieuw openen staat het er nog: het plan zit in de offerte.
    await pagina.reload();
    assert.match(await pagina.textContent('#bd-let'), /0,5 Ω/);
    await pagina.close();
  });
});

/**
 * HET GEKOZEN TABBLAD STAAT IN BEELD.
 *
 * Op 390 pixels passen er vier van de negen tabbladen naast elkaar; de strook
 * schuift zijwaarts. Tik je een tabblad aan, dan schuift de browser hem zelf
 * in beeld — daarom leek er niets aan de hand. Maar bij de twee manieren
 * waarop je er zonder tikken op terechtkomt ging het mis: een snelkoppeling
 * van je beginscherm (/headroom?tab=instellingen, en dat staat zo in de app
 * uitgelegd) en de terugknop van je telefoon.
 *
 * Nagemeten vóór de reparatie: bij ?tab=instellingen stond het paneel open,
 * maar het tabblad zelf op 678 tot 787 pixels terwijl je tot 390 ziet. Je zag
 * Offerte, Klanten, Bedrading en Agenda, met geen enkele oplichtend — alsof er
 * niets gekozen was. Vier van de negen tabbladen hadden dat.
 */
describe('het gekozen tabblad staat in beeld', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  const TABBLADEN = [
    'offerte', 'klanten', 'bedrading', 'agenda', 'rapport',
    'catalogus', 'autos', 'meting', 'instellingen',
  ];

  /* Waar het actieve tabblad staat ten opzichte van het venster van de strook. */
  const stand = (pagina) => pagina.evaluate(() => {
    const strook = document.querySelector('.wb-tabs');
    const aan = document.querySelector('.wb-tab.aan');
    const s = strook.getBoundingClientRect();
    const k = aan.getBoundingClientRect();
    return {
      tab: aan.dataset.tab,
      paneel: document.querySelector('.wb-paneel:not([hidden])')?.dataset.paneel,
      inBeeld: k.left >= s.left - 1 && k.right <= s.right + 1,
      schuift: strook.scrollWidth > strook.clientWidth + 1,
      links: Math.round(k.left - s.left),
      rechts: Math.round(k.right - s.left),
      venster: Math.round(s.width),
    };
  });

  async function opTabblad(tab) {
    const pagina = await browser.newPage(telefoon);
    await pagina.goto(`${paginaUrl('headroom')}?tab=${tab}`);
    await pagina.evaluate(() => document.fonts.ready);
    return pagina;
  }

  test('de strook schuift echt, anders bewijst de rest hieronder niets', async () => {
    // Past de hele strook ooit in het scherm, dan staat elk tabblad altijd in
    // beeld en kan de test niets meer vinden. Dan moet deze test omvallen,
    // zodat hij niet jarenlang groen staat zonder iets te meten.
    const pagina = await opTabblad('offerte');
    const r = await stand(pagina);
    assert.ok(r.schuift, 'de tabstrook schuift niet meer; de tests hieronder meten niets');
    await pagina.close();
  });

  for (const tab of TABBLADEN) {
    test(`?tab=${tab} opent met dat tabblad in beeld`, async () => {
      const pagina = await opTabblad(tab);
      const r = await stand(pagina);
      assert.equal(r.tab, tab, 'een ander tabblad licht op dan het paneel dat openstaat');
      assert.equal(r.paneel, tab);
      assert.ok(
        r.inBeeld,
        `het tabblad staat op ${r.links}..${r.rechts} terwijl je tot ${r.venster} ziet`
      );
      await pagina.close();
    });
  }

  test('de terugknop brengt het tabblad weer in beeld', async () => {
    const pagina = await opTabblad('offerte');
    await pagina.click('[data-tab="instellingen"]');
    await pagina.click('[data-tab="offerte"]');
    await pagina.goBack();
    await pagina.waitForFunction(
      () => document.querySelector('.wb-tab.aan')?.dataset.tab === 'instellingen',
      null, { timeout: 5000 }
    );
    const r = await stand(pagina);
    assert.equal(r.paneel, 'instellingen');
    assert.ok(r.inBeeld, `na de terugknop staat het tabblad op ${r.links}..${r.rechts}`);
    await pagina.close();
  });

  test('een knop die je naar een ander tabblad brengt, brengt het ook in beeld', async () => {
    // Er zijn knoppen in de app die je naar Auto's sturen. Die deden hetzelfde
    // als de snelkoppeling: het paneel wisselde, het tabblad bleef buiten beeld.
    const pagina = await opTabblad('offerte');
    await pagina.evaluate(() => {
      document.querySelector('.wb-tab[data-tab="autos"]').click();
    });
    await pagina.waitForFunction(
      () => document.querySelector('.wb-tab.aan')?.dataset.tab === 'autos',
      null, { timeout: 5000 }
    );
    const r = await stand(pagina);
    assert.ok(r.inBeeld, `het tabblad Auto's staat op ${r.links}..${r.rechts}`);
    await pagina.close();
  });

  test('een adres met een tabblad dat niet bestaat valt terug op de offerte', async () => {
    const pagina = await opTabblad('bestaatniet');
    const r = await stand(pagina);
    assert.equal(r.tab, 'offerte');
    assert.ok(r.inBeeld);
    await pagina.close();
  });
});

describe('de klantenlijst', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  const regel = { id: 'r1', soort: 'versterker', omschrijving: 'Musway M4 4x100W', aantal: 1, inkoopCent: 0, uren: 0 };
  const OFFERTES = [
    { id: 'k1', nummer: '2026-030', datum: '2026-09-01T10:00:00.000Z', zakelijk: false, status: 'betaald',
      klant: { naam: 'Henk', telefoon: '06-12345678' }, auto: { kenteken: '92DJHG', merk: 'Volkswagen', model: 'Golf' },
      regels: [regel], opmerking: '', inbouwdatum: '', inbouwtijd: '09:00', afgevinkt: [] },
    { id: 'k2', nummer: '2026-031', datum: '2026-10-01T10:00:00.000Z', zakelijk: false, status: 'concept',
      klant: { naam: 'Henk de Vries', telefoon: '+31 6 1234 5678' }, auto: { kenteken: '92DJHG', merk: 'Volkswagen', model: 'Golf' },
      regels: [regel], opmerking: '', inbouwdatum: '', inbouwtijd: '09:00', afgevinkt: [] },
    { id: 'k3', nummer: '2026-032', datum: '2026-08-01T10:00:00.000Z', zakelijk: false, status: 'concept',
      klant: { naam: 'Piet', email: 'piet@voorbeeld.nl' }, auto: {},
      regels: [], opmerking: '', inbouwdatum: '', inbouwtijd: '09:00', afgevinkt: [] },
  ];

  async function openKlanten() {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    await pagina.addInitScript((offertes) => {
      if (localStorage.getItem('aue-werkbak-v1')) return;
      localStorage.setItem('aue-werkbak-v1', JSON.stringify({
        instellingen: {}, catalogus: [], offertes, dossiers: [], sessies: [], rapporten: [],
      }));
    }, OFFERTES);
    await pagina.goto(paginaUrl('headroom?tab=klanten'));
    return { pagina, fouten };
  }

  test('voegt offertes per klant samen en zoekt', async () => {
    const { pagina, fouten } = await openKlanten();
    assert.equal(await pagina.locator('#kl-lijst .kl-rij').count(), 2);
    assert.match(await pagina.textContent('#kl-lijst .kl-rij >> nth=0'), /Henk de Vries[\s\S]*2 offertes/);
    await pagina.fill('#kl-zoek', 'piet');
    assert.equal(await pagina.locator('#kl-lijst .kl-rij').count(), 1);
    const over = await pagina.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    assert.equal(over, 0, 'de pagina schuift zijwaarts op een telefoon');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een klant heeft losse tabs, en van daaruit open je offerte of bedrading', async () => {
    const { pagina, fouten } = await openKlanten();
    await pagina.click('#kl-lijst .kl-rij >> nth=0');
    assert.equal(await pagina.isVisible('#kl-lijst-vak'), false);
    assert.match(await pagina.textContent('#kl-inhoud'), /92DJHG/);
    await pagina.click('[data-kltab="offertes"]');
    assert.equal(await pagina.locator('#kl-inhoud .kl-offerte').count(), 2);
    await pagina.click('[data-kltab="bedrading"]');
    assert.ok(await pagina.locator('#kl-inhoud [data-ding="knoop:hoofdzekering"]').count() >= 2);
    const over = await pagina.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    assert.equal(over, 0, 'de schema\'s schuiven de pagina zijwaarts');

    await pagina.click('#kl-inhoud [data-open="k1"][data-naar="bedrading"]');
    assert.equal(await pagina.isVisible('[data-paneel="bedrading"]'), true);
    assert.match(await pagina.textContent('#bd-voor'), /2026-030/);

    await pagina.click('[data-tab="klanten"]');
    assert.equal(await pagina.isVisible('#kl-klant'), true, 'terug bij dezelfde klant');
    await pagina.click('[data-kltab="offertes"]');
    await pagina.click('#kl-inhoud [data-open="k2"][data-naar="offerte"]');
    assert.equal(await pagina.inputValue('#wb-naam'), 'Henk de Vries');
    await pagina.click('[data-tab="klanten"]');
    await pagina.click('#kl-terug');
    assert.equal(await pagina.isVisible('#kl-lijst-vak'), true);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });
});

/**
 * DE VERSTUURKNOP MOET BIJ ELKE SCHRIJFWIJZE VAN EEN NUMMER UITKOMEN.
 *
 * "Pdf & versturen" opent na het delen WhatsApp met het gesprek van de klant.
 * Dat nummer werd hier met de hand omgezet: cijfers eruit, en begint het met
 * een nul, dan die nul vervangen door 31. In de app nagemeten met de oude
 * code, met het deelvenster uitgezet zodat je bij de WhatsApp-link uitkomt:
 *
 *   0612345678           31612345678       goed
 *   0031 6 44 37 98 44   31031644379844    ongeldig nummer
 *   0049 171 1234567     310491711234567   een Duits nummer met 31 ervoor
 *   612345678            er opende niets
 *
 * De laatste viel onder de ondergrens van elf cijfers, en dan gebeurde er na
 * het delen van de pdf dus niets meer — zonder melding. kaalNummer() uit
 * klanten.js kende deze schrijfwijzen al; de WhatsApp-knop van de
 * luistersessie gebruikt die functie, deze knop niet.
 *
 * Deze test kijkt naar wat de knop echt opent. De tegenhangers staan erbij:
 * de drie schrijfwijzen die het al goed deden mogen niet verschuiven, en
 * zonder nummer moet er nog steeds niets opengaan.
 */
describe('de verstuurknop en het telefoonnummer', alsGebouwd, () => {
  const telefoonOpzet = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  async function verstuur(telefoon) {
    const pagina = await browser.newPage(telefoonOpzet);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.addInitScript(() => {
      window.__geopend = [];
      window.open = (adres) => { window.__geopend.push(adres); return null; };
      /* Geen deelvenster, zoals op een computer: dan valt de knop door naar
         de WhatsApp-link, en dat is het stuk dat we willen zien. */
      navigator.canShare = () => false;
      navigator.share = undefined;
      /* De pdf's gaan anders als download de map in. */
      HTMLAnchorElement.prototype.click = function () {
        window.__gedownload = (window.__gedownload || 0) + 1;
      };
    });
    await pagina.goto(`${paginaUrl('headroom')}?tab=offerte`);
    await pagina.evaluate((tel) => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      s.offertes = [];
      s.concept = {
        id: 'o1', nummer: '2026-040', status: 'concept', datum: '2026-11-30T00:00:00.000Z',
        klant: { naam: 'Mark de Vries', telefoon: tel },
        auto: { merk: 'Volkswagen', model: 'Golf', kenteken: 'XX99XX' },
        regels: [{ id: 'r1', omschrijving: 'Composet voor', aantal: 1, vastExclCent: 50000, toebehoren: [] }],
      };
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    }, telefoon);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(400);
    await pagina.click('#wb-pdf');
    await pagina.waitForTimeout(900);
    const uit = await pagina.evaluate(() => ({
      geopend: window.__geopend,
      gedownload: window.__gedownload || 0,
    }));
    await pagina.close();
    const adres = uit.geopend[0] || '';
    return {
      nummer: adres.startsWith('https://wa.me/') ? adres.split('wa.me/')[1].split('?')[0] : '',
      adres,
      gedownload: uit.gedownload,
      fouten,
    };
  }

  test('een 06-nummer opent het gesprek van de klant', async () => {
    const uit = await verstuur('0612345678');
    assert.equal(uit.nummer, '31612345678', `er opende ${uit.adres || 'niets'}`);
    assert.ok(uit.gedownload >= 1, 'de pdf is niet eens gemaakt');
    assert.deepEqual(uit.fouten, []);
  });

  test('met 0031 ervoor ook', async () => {
    const uit = await verstuur('0031 6 44 37 98 44');
    assert.equal(uit.nummer, '31644379844', `er opende ${uit.adres || 'niets'}`);
    assert.deepEqual(uit.fouten, []);
  });

  test('een Duits nummer blijft Duits', async () => {
    /* Emmen ligt een kwartier van de grens; 0049 is hier geen uitzondering. */
    const uit = await verstuur('0049 171 1234567');
    assert.equal(uit.nummer, '491711234567', `er opende ${uit.adres || 'niets'}`);
    assert.deepEqual(uit.fouten, []);
  });

  test('zonder nul vooraan gaat er toch iets open', async () => {
    const uit = await verstuur('612345678');
    assert.equal(uit.nummer, '31612345678', `er opende ${uit.adres || 'niets'}`);
    assert.deepEqual(uit.fouten, []);
  });

  test('de schrijfwijzen die het al goed deden verschuiven niet', async () => {
    assert.equal((await verstuur('+49 171 1234567')).nummer, '491711234567');
    assert.equal((await verstuur('0591 61 23 45')).nummer, '31591612345');
  });

  test('zonder nummer gaat er geen gesprek open', async () => {
    /* Anders zou "altijd maar wa.me openen" ook groen staan, en dan komt
       Justus in een leeg WhatsApp-venster terecht. */
    const uit = await verstuur('');
    assert.equal(uit.adres, '', `er opende ${uit.adres}`);
    assert.ok(uit.gedownload >= 1, 'de pdf hoort er wél te zijn');
    assert.deepEqual(uit.fouten, []);
  });

  test('alle Nederlandse schrijfwijzen komen op hetzelfde gesprek uit', async () => {
    /* Eén klant, één gesprek. Lopen ze uiteen, dan staat de offerte in een
       ander gesprek dan waar de klant in de klantenlijst bij hoort. */
    const nummers = [];
    for (const schrijfwijze of ['06 44 37 98 44', '0644379844', '+31 6 44 37 98 44', '0031644379844']) {
      nummers.push((await verstuur(schrijfwijze)).nummer);
    }
    assert.deepEqual([...new Set(nummers)], ['31644379844']);
  });
});

/**
 * DE EENHEID ERBIJ TIKKEN MAG EEN BEDRAG OF EEN AANTAL NIET WISSEN.
 *
 * Vier velden in de app lazen hun getal met `Number(tekst.replace(',', '.'))`.
 * Dat leest alleen een kaal getal. Zet je de eenheid of het procentteken
 * erbij — en in een veld dat "uren" of "Percentage" heet doe je dat nogal
 * snel — dan las Number() er NaN in. Gemeten in de app, op een offerte met
 * één regel van € 200 inkoop:
 *
 *   veld            getypt      werd                  hoort te zijn
 *   uren            8 uur       0 uur, € 387,20       8 uur, € 1.113,20
 *   uren            1,5 uur     0 uur, € 387,20       1,5 uur, € 523,33
 *   marge           40%         de standaardmarge     40%
 *   percentage      30%         "betaalt nu € 0,00"   30% van het totaal
 *
 * Het urenveld was het ergste: dat liep leeg na het invullen, en in de
 * catalogus bleef "2 uur" als 0 uren staan — dan mist het arbeidsloon bij
 * elke offerte waarin dat onderdeel voorkomt.
 *
 * Alle vier lezen nu met getalOfNiets() uit rekenen.js, dezelfde functie als
 * de bedragen. De tegenhangers staan erbij: een kaal getal mag niet
 * verschuiven, een leeg margeveld moet nog steeds "de marge uit de
 * instellingen" betekenen, en onzin in het percentageveld mag geen factuur
 * van € 0,00 opleveren.
 */
describe('een eenheid in een getalveld', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  async function open() {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.goto(`${paginaUrl('headroom')}?tab=offerte`);
    await pagina.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}');
      s.offertes = [];
      s.concept = {
        id: 'o1', nummer: '2026-041', status: 'concept', datum: '2026-12-02T00:00:00.000Z',
        klant: { naam: 'Mark de Vries' },
        auto: { merk: 'Volkswagen', model: 'Golf', kenteken: 'XX99XX' },
        regels: [{ id: 'r1', omschrijving: 'Inbouw', aantal: 1, inkoopCent: 20000, uren: 0, open: true, toebehoren: [] }],
      };
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    });
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(400);
    return { pagina, fouten };
  }

  /** Vult één veld en geeft het totaal van de offerte terug. */
  async function metVeld(kies, waarde) {
    const { pagina, fouten } = await open();
    await pagina.fill(kies, waarde);
    await pagina.locator(kies).dispatchEvent('change');
    await pagina.waitForTimeout(300);
    const uit = await pagina.evaluate(() => ({
      totaal: document.querySelector('#wb-totaal')?.textContent.trim(),
      aanbetaling: (document.querySelector('#wb-aanbetaling')?.textContent || '')
        .replace(/\s+/g, ' ').trim(),
    }));
    await pagina.close();
    return { ...uit, fouten };
  }

  test('"8 uur" is acht uur en geen nul', async () => {
    const met = await metVeld('.wb-d-uren', '8 uur');
    const zonder = await metVeld('.wb-d-uren', '8');
    assert.equal(met.totaal, zonder.totaal, `"8 uur" geeft ${met.totaal} en "8" geeft ${zonder.totaal}`);
    assert.notEqual(met.totaal, '€ 387,20', 'het arbeidsloon is weggevallen');
    assert.deepEqual(met.fouten, []);
  });

  test('"1,5 uur" ook', async () => {
    const met = await metVeld('.wb-d-uren', '1,5 uur');
    const zonder = await metVeld('.wb-d-uren', '1,5');
    assert.equal(met.totaal, zonder.totaal);
  });

  test('"40%" in het margeveld is veertig procent', async () => {
    const met = await metVeld('.wb-d-marge', '40%');
    const zonder = await metVeld('.wb-d-marge', '40');
    assert.equal(met.totaal, zonder.totaal, `"40%" geeft ${met.totaal} en "40" geeft ${zonder.totaal}`);
  });

  test('een leeg margeveld betekent nog steeds de marge uit de instellingen', async () => {
    /* Tegenhanger: zou leeg opeens 0% gaan betekenen, dan verkoop je alles
       voor de inkoopprijs. */
    const leeg = await metVeld('.wb-d-marge', '');
    const standaard = await metVeld('.wb-d-toelichting', 'niets met geld');
    assert.equal(leeg.totaal, standaard.totaal, 'een leeg margeveld verandert de prijs');
  });

  test('"30%" bij de aanbetaling vraagt niet om nul euro', async () => {
    const met = await metVeld('#wb-aanbetaling-pct', '30%');
    const zonder = await metVeld('#wb-aanbetaling-pct', '30');
    /* 30% van € 387,20 is € 116,16. Een vast bedrag erbij, anders zou
       "allebei nul" ook groen staan. */
    assert.match(zonder.aanbetaling, /€ 116,16/, `er staat: ${zonder.aanbetaling.slice(0, 80)}`);
    assert.equal(met.aanbetaling, zonder.aanbetaling, `"30%" geeft iets anders: ${met.aanbetaling.slice(0, 80)}`);
    assert.doesNotMatch(met.aanbetaling, /betaalt nu\s*€ 0,00/);
  });

  test('onleesbare onzin valt terug op het percentage uit de instellingen', async () => {
    /* Nul is hier het gevaarlijkste antwoord: een factuur die om € 0,00
       vraagt. Terugvallen op de instelling is wat een leeg veld ook doet. */
    const onzin = await metVeld('#wb-aanbetaling-pct', 'dertig');
    const leeg = await metVeld('#wb-aanbetaling-pct', '');
    assert.equal(onzin.aanbetaling, leeg.aanbetaling);
    assert.doesNotMatch(onzin.aanbetaling, /betaalt nu\s*€ 0,00/);
  });

  test('in de catalogus blijven de uren en de marge staan zoals je ze intikt', async () => {
    /* Hier is het erger dan op een regel: wat hier verkeerd in je lijst komt
       te staan, mist daarna bij élke offerte met dit onderdeel. */
    const { pagina, fouten } = await open();
    await pagina.click('[data-tab="catalogus"]');
    await pagina.fill('#wb-o-naam', 'Proefonderdeel');
    await pagina.fill('#wb-o-inkoop', '200,00');
    await pagina.fill('#wb-o-marge', '40%');
    await pagina.fill('#wb-o-uren', '2 uur');
    await pagina.click('#wb-o-bewaar');
    await pagina.waitForTimeout(300);
    const bewaard = await pagina.evaluate(() => JSON.parse(localStorage.getItem('aue-werkbak-v1'))
      .catalogus.find((o) => o.omschrijving === 'Proefonderdeel'));
    assert.equal(bewaard.uren, 2, `er staat ${JSON.stringify(bewaard.uren)} uur in je lijst`);
    assert.equal(bewaard.margePct, 40, `er staat ${JSON.stringify(bewaard.margePct)} als marge in je lijst`);
    assert.equal(bewaard.inkoopCent, 20000);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });
});

/**
 * EEN KNOP DIE OP SLOT ZIT, MOET ER OOK ZO UITZIEN.
 *
 * Er stond nergens in dit project opmaak voor een uitgeschakelde knop. Er zijn
 * er twee in Headroom: "Rapport afdrukken" zolang het meetrapport niet
 * compleet is, en "+ Regel erbij" zodra er vijf systeemregels staan. Gemeten
 * in de app op 390 pixels, vóór de aanpassing:
 *
 *                        uitgeschakeld        een knop die het wél doet
 *   achtergrond          rgb(255, 94, 31)     rgb(255, 94, 31)
 *   tekstkleur           rgb(18, 18, 18)      rgb(18, 18, 18)
 *   dekking              1                    1
 *
 * Precies dezelfde knop dus, met het signatuuroranje en al. Het verschil zat
 * alleen in het `disabled`-kenmerk, en dat zie je niet: je tikt erop, er
 * gebeurt niets, en de app lijkt stuk. Op een telefoon is dat erger dan op
 * een computer, want daar wijst de muisaanwijzer het nog aan.
 *
 * Bij "+ Regel erbij" stond er bovendien nergens wát er aan de hand was.
 */
describe('een uitgeschakelde knop', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  /** Het contrast tussen twee kleuren, zoals WCAG het rekent. */
  function contrast(a, b) {
    const lum = (kleur) => {
      const [r, g, bl] = kleur.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
      const kanaal = (c) => {
        const v = c / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * kanaal(r) + 0.7152 * kanaal(g) + 0.0722 * kanaal(bl);
    };
    const [licht, donker] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (licht + 0.05) / (donker + 0.05);
  }

  async function opMeting(systeemregels = 0) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.goto(`${paginaUrl('headroom')}?tab=meting`);
    await pagina.evaluate((aantal) => {
      localStorage.clear();
      if (!aantal) return;
      localStorage.setItem('aue-werkbak-v1', JSON.stringify({
        meting: {
          soort: 'geluid', nummer: '2026-M001', datum: '2026-12-03',
          klant: 'Mark de Vries', auto: 'Volkswagen Golf', kenteken: 'XX99XX',
          systeem: Array.from({ length: aantal }, (x, i) => ({
            wat: `Onderdeel ${i + 1}`, merk: 'Alpine', type: 'X',
          })),
        },
      }));
    }, systeemregels);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(400);
    return { pagina, fouten };
  }

  const opmaakVan = (pagina, kies) => pagina.evaluate((k) => {
    const el = document.querySelector(k);
    if (!el) return null;
    const s = getComputedStyle(el);
    /* Doorzichtig? Dan is de achtergrond van de kaart eronder wat je ziet. */
    let achter = s.backgroundColor;
    let ouder = el.parentElement;
    while (achter === 'rgba(0, 0, 0, 0)' && ouder) {
      achter = getComputedStyle(ouder).backgroundColor;
      ouder = ouder.parentElement;
    }
    return { uit: !!el.disabled, achtergrond: achter, kleur: s.color, cursor: s.cursor, dekking: s.opacity };
  }, kies);

  test('de afdrukknop draagt het signatuuroranje niet meer als hij op slot zit', async () => {
    const { pagina, fouten } = await opMeting();
    const uit = await opmaakVan(pagina, '#mr-print');
    assert.equal(uit.uit, true, 'de knop staat niet op slot; dan meet deze test niets');
    assert.notEqual(uit.achtergrond, 'rgb(255, 94, 31)', 'hij ziet er nog uit als de hoofdknop');
    assert.equal(uit.cursor, 'not-allowed');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('en de tekst blijft leesbaar: minstens 3 op 1', async () => {
    /* Tegenhanger van "maak hem maar doorzichtig": met dekking .42 zakte de
       tekst naar ongeveer 1,6 op 1 weg, en dat lees je op een telefoon in een
       werkplaats niet meer. */
    const { pagina } = await opMeting();
    const uit = await opmaakVan(pagina, '#mr-print');
    const ratio = contrast(uit.kleur, uit.achtergrond);
    assert.ok(ratio >= 3, `het contrast is ${ratio.toFixed(2)} op 1 (${uit.kleur} op ${uit.achtergrond})`);
    assert.equal(uit.dekking, '1', 'de knop is doorzichtig gemaakt in plaats van omgekleurd');
    await pagina.close();
  });

  test('een knop die het wél doet houdt zijn oranje', async () => {
    /* Zonder deze zou "alle knoppen grijs" ook groen staan. */
    const { pagina } = await opMeting();
    await pagina.click('[data-tab="offerte"]');
    await pagina.waitForTimeout(200);
    const aan = await opmaakVan(pagina, '#wb-pdf');
    assert.equal(aan.uit, false);
    assert.equal(aan.achtergrond, 'rgb(255, 94, 31)', 'de hoofdknop is zijn kleur kwijt');
    assert.equal(aan.cursor, 'pointer');
    await pagina.close();
  });

  test('bij vijf systeemregels zegt de app waarom "+ Regel erbij" stopt', async () => {
    const { pagina, fouten } = await opMeting(5);
    const uit = await pagina.evaluate(() => {
      const knop = document.querySelector('#mr-systeem-erbij');
      const melding = document.querySelector('#mr-systeem-max');
      return {
        opSlot: !!knop.disabled,
        melding: melding && !melding.hidden ? melding.textContent.trim() : '',
        breed: document.documentElement.scrollWidth,
      };
    });
    assert.equal(uit.opSlot, true);
    assert.match(uit.melding, /5 regels/, `er staat: "${uit.melding}"`);
    assert.match(uit.melding, /haal dan eerst een regel weg/);
    assert.equal(uit.breed, 390, 'de melding duwt de pagina zijwaarts');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('met vier regels staat die melding er niet', async () => {
    const { pagina } = await opMeting(4);
    const uit = await pagina.evaluate(() => ({
      opSlot: !!document.querySelector('#mr-systeem-erbij').disabled,
      zichtbaar: !document.querySelector('#mr-systeem-max').hidden,
    }));
    assert.equal(uit.opSlot, false, 'de knop zit al op slot terwijl er nog een regel bij kan');
    assert.equal(uit.zichtbaar, false, 'de melding staat er terwijl er nog ruimte is');
    await pagina.close();
  });
});

/**
 * EEN BREDE VEEG DOOR DE HELE APP.
 *
 * De tests hiernaast kijken allemaal naar één ding dat een keer is misgegaan.
 * Deze twee kijken juist breed: ze tikken alles aan en vullen alles in, en
 * letten op de twee dingen die overal fout kunnen gaan en die je op een
 * telefoon pas merkt als het al verstuurd is.
 *
 * 1. Een knop die een fout gooit doet niets meer, zonder melding. In een app
 *    van één bestand van zesduizend regels is dat het makkelijkst te maken
 *    foutje dat er is: één veld dat er niet is, en de hele knop valt stil.
 *
 * 2. Een pagina die zijwaarts gaat schuiven. CLAUDE.md noemt dat met zoveel
 *    woorden: 99 van de 100 bezoekers zit op een telefoon, en een lang woord
 *    zonder spatie — een artikelnummer, een e-mailadres, een dubbele
 *    achternaam — is precies wat een vak uit elkaar duwt.
 *
 * De app staat hier vol: instellingen met rekeningnummer, drie onderdelen in
 * de catalogus, een offerte met drie regels, twee bewaarde offertes met een
 * factuur, een luistersessie, een autodossier en een meetrapport. Leeg vindt
 * een veegproef namelijk niets: de helft van de knoppen staat er dan niet.
 *
 * En met opzet staan er lange woorden zónder spatie in die gegevens: een
 * e-mailadres dat als klantnaam is ingevuld, en een artikelnummer uit een
 * prijslijst als omschrijving. Dat is precies wat deze veeg vond: in de lijst
 * met bewaarde offertes kon het linkervak niet krimpen, waardoor het bedrag
 * ernaast tot 395 pixels liep en de hele pagina zijwaarts ging schuiven op
 * een telefoon van 390.
 */
describe('een brede veeg door de app', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  const TABS = ['offerte', 'klanten', 'bedrading', 'agenda', 'rapport', 'catalogus', 'autos', 'meting', 'instellingen'];

  const STAAT = {
    instellingen: {
      uurtariefCent: 7500, margePct: 60, btwPct: 21, geldigDagen: 30,
      volgnummer: 12, factuurVolgnummer: 5, rapportVolgnummer: 3, aanbetalingPct: 30,
      bedrijf: 'Audio Upgrade Emmen', iban: 'NL91 KNAB 0417 1643 00',
      kvk: '96356723', btwNummer: 'NL005205204B66', bestelDagen: 14,
    },
    catalogus: [
      { id: 'c1', omschrijving: 'Mosconi Pico 6|8 DSP', soort: 'dsp', merk: 'Mosconi', inkoopCent: 54500, uren: 3, margePct: 55, toebehoren: [] },
      { id: 'c2', omschrijving: 'MOSCONI-PICO-6-8-DSP-ACHTKANAALS-PROCESSOR-MET-BLUETOOTH', soort: 'speakers-voor', merk: 'Gladen', inkoopCent: 23900, uren: 4, toebehoren: [] },
      { id: 'c3', omschrijving: 'Deurdemping per deur', soort: 'demping', inkoopCent: 4500, uren: 2, toebehoren: [] },
    ],
    concept: {
      id: 'o9', nummer: '2026-012', status: 'concept', datum: '2026-12-04T00:00:00.000Z',
      zakelijk: false,
      klant: { naam: 'Mark de Vries', telefoon: '0612345678', email: 'mark@example.nl', adres: 'Hoofdstraat 1', postcode: '7811 AA', plaats: 'Emmen' },
      auto: { merk: 'Volkswagen', model: 'Golf', kenteken: 'XX99XX', bouwjaar: '2018' },
      regels: [
        { id: 'r1', omschrijving: 'Mosconi Pico 6|8 DSP', soort: 'dsp', aantal: 1, inkoopCent: 54500, uren: 3, margePct: 55, toebehoren: [] },
        { id: 'r2', omschrijving: 'MOSCONI-PICO-6-8-DSP-ACHTKANAALS-PROCESSOR-MET-BLUETOOTH', soort: 'speakers-voor', aantal: 1, inkoopCent: 23900, uren: 4, toebehoren: [] },
        { id: 'r3', omschrijving: 'Deurdemping per deur', soort: 'demping', aantal: 4, inkoopCent: 4500, uren: 2, toebehoren: [] },
      ],
    },
    offertes: [
      { id: 'o1', nummer: '2026-010', status: 'verstuurd', datum: '2026-11-20T00:00:00.000Z',
        klant: { naam: 'sanne.jansen.van.der.heijden@een-heel-lang-bedrijfsdomein.nl', telefoon: '0611111111' },
        auto: { merk: 'Saab', model: '9-3', kenteken: '92DJHG', bouwjaar: '1999' },
        regels: [{ id: 'a1', omschrijving: 'Composet voor', aantal: 1, vastExclCent: 50000, toebehoren: [] }],
        facturen: [{ nummer: '2026-F004', soort: 'aanbetaling', inclCent: 18150, datum: '2026-11-21T00:00:00.000Z' }] },
      { id: 'o2', nummer: '2026-011', status: 'betaald', datum: '2026-11-25T00:00:00.000Z',
        klant: { naam: 'Henk de Vries', telefoon: '0622222222' },
        auto: { merk: 'BMW', model: '320i', kenteken: 'ZZ11ZZ', bouwjaar: '2012' },
        regels: [{ id: 'b1', omschrijving: 'Subwoofer onder de stoel', aantal: 1, vastExclCent: 80000, toebehoren: [] }],
        facturen: [] },
    ],
    sessies: [
      { id: 's1', voornaam: 'Mark', kenteken: 'XX99XX', telefoon: '0612345678', datum: '2026-12-10', tijd: '10:00', duurMinuten: 45 },
    ],
    dossiers: [
      { sleutel: 'volkswagen-golf', naam: 'MOSCONI-PICO-6-8-DSP-ACHTKANAALS-PROCESSOR-MET-BLUETOOTH', vanJaar: '2013', totJaar: '2020', chassis: 'VII', pastVoor: 'Gladen ONE 165', bron: 'eigen werk' },
    ],
    meting: {
      soort: 'geluid', nummer: '26-003', datum: '2026-12-04',
      klant: 'sanne.jansen.van.der.heijden@een-heel-lang-bedrijfsdomein.nl', auto: 'MOSCONI-PICO-6-8-DSP-ACHTKANAALS-PROCESSOR-MET-BLUETOOTH', kenteken: 'XX99XX', bouwjaar: '2018',
      meetpositie: 'Oorhoogte bestuurder, deuren dicht',
      systeem: [{ wat: 'DSP', merk: 'Mosconi', type: 'Pico 6|8' }, { wat: 'Voor', merk: 'Gladen', type: 'RS 165.2' }],
      kort: [], voorBeeld: '', naBeeld: '', faseVoor: '', faseNa: '',
      responsToelichting: 'Vlakker gemaakt tussen 80 en 4000 Hz.',
      faseToelichting: '', accu: { type: 'AGM', metingen: {} }, accuToelichting: '', nazorg: {},
    },
    rapporten: [
      { id: 'rp1', nummer: '26-002', datum: '2026-11-28', soort: 'geluid', klant: 'Sanne Jansen', kenteken: '92DJHG' },
    ],
  };

  async function gevuldeApp(tab) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.addInitScript(() => {
      /* Niets echt versturen, niets downloaden, geen printvenster. */
      window.open = () => null;
      navigator.canShare = () => false;
      navigator.share = undefined;
      HTMLAnchorElement.prototype.click = function () {};
      window.print = () => {};
    });
    /* De RDW wordt hier niet gebeld: dat is een test op zichzelf. */
    await pagina.route('https://opendata.rdw.nl/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await pagina.goto(`${paginaUrl('headroom')}?tab=${tab}`);
    await pagina.evaluate((s) => {
      localStorage.clear();
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    }, STAAT);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(350);
    return { pagina, fouten };
  }

  test('elke knop is aan te tikken zonder dat er iets omvalt', async () => {
    const gevallen = [];
    for (const tab of TABS) {
      const { pagina, fouten } = await gevuldeApp(tab);
      const aantal = await pagina.evaluate(() => [...document.querySelectorAll('button')]
        .filter((b) => b.offsetParent !== null && !b.dataset.tab && !b.disabled).length);
      for (let i = 0; i < aantal; i += 1) {
        await pagina.evaluate((n) => {
          const knoppen = [...document.querySelectorAll('button')]
            .filter((b) => b.offsetParent !== null && !b.dataset.tab && !b.disabled);
          knoppen[n]?.click();
        }, i);
        await pagina.waitForTimeout(60);
      }
      await pagina.waitForTimeout(300);
      const breed = await pagina.evaluate(() => document.documentElement.scrollWidth);
      if (fouten.length) gevallen.push(`${tab}: ${[...new Set(fouten)].join(' | ').slice(0, 200)}`);
      if (breed > 390) gevallen.push(`${tab}: de pagina is ${breed}px breed geworden`);
      await pagina.close();
    }
    assert.deepEqual(gevallen, [], `\n${gevallen.join('\n')}`);
  });

  test('een lang woord zonder spatie duwt geen enkele pagina zijwaarts', async () => {
    /* Wat mensen echt intikken en waar geen spatie in zit. */
    const LANG = [
      'ALPINE-ILX-F905D-9INCH-FLOATING-DISPLAY-MET-CARPLAY-2026',
      'mark.de.vries.van.der.heijden.junior@een-heel-lang-bedrijfsdomein.nl',
    ];
    const gevallen = [];
    for (const tab of TABS) {
      for (const waarde of LANG) {
        const { pagina, fouten } = await gevuldeApp(tab);
        await pagina.evaluate((tekst) => {
          const velden = [...document.querySelectorAll(
            'input[type=text], input:not([type]), input[type=email], input[type=tel], textarea'
          )].filter((el) => el.offsetParent !== null);
          for (const el of velden) {
            el.value = tekst;
            for (const soort of ['input', 'change', 'blur']) {
              el.dispatchEvent(new Event(soort, { bubbles: true }));
            }
          }
        }, waarde);
        await pagina.waitForTimeout(500);
        const uit = await pagina.evaluate(() => {
          const breed = document.documentElement.scrollWidth;
          if (breed <= 390) return { breed, schuldig: '' };
          /* Wie steekt eruit? Alleen elementen zonder kinderen, anders wijst
             hij de hele pagina aan. */
          for (const el of document.querySelectorAll('body *')) {
            const r = el.getBoundingClientRect();
            if (r.width && r.right > 391 && !el.children.length) {
              return { breed, schuldig: `${el.tagName}${el.id ? '#' + el.id : '.' + String(el.className).split(' ')[0]} tot ${Math.round(r.right)}px` };
            }
          }
          return { breed, schuldig: 'geen los element aan te wijzen' };
        });
        if (uit.breed > 390) gevallen.push(`${tab}: ${uit.breed}px breed — ${uit.schuldig}`);
        if (fouten.length) gevallen.push(`${tab}: ${[...new Set(fouten)].join(' | ').slice(0, 160)}`);
        await pagina.close();
      }
    }
    assert.deepEqual(gevallen, [], `\n${gevallen.join('\n')}`);
  });

  test('een lang woord in de lijst met bewaarde offertes duwt het bedrag niet weg', async () => {
    /**
     * De bevinding waar deze veeg mee begon, apart vastgelegd zodat je in de
     * uitslag meteen ziet wáár het misging. In een flexrij mag een vak
     * standaard niet smaller worden dan zijn inhoud nodig heeft; met één lang
     * woord zonder spatie erin duwt dat het bedrag de bladzijde uit.
     */
    const { pagina, fouten } = await gevuldeApp('offerte');
    const uit = await pagina.evaluate(() => {
      const kop = document.querySelector('#wb-bewaard .wb-regel-kop');
      const bedrag = kop?.querySelector('strong');
      return {
        breed: document.documentElement.scrollWidth,
        rechts: bedrag ? Math.round(bedrag.getBoundingClientRect().right) : null,
        bedrag: bedrag ? bedrag.textContent.trim() : '',
      };
    });
    assert.notEqual(uit.rechts, null, 'er staat geen bewaarde offerte in de lijst');
    assert.ok(uit.rechts <= 390, `het bedrag ${uit.bedrag} loopt tot ${uit.rechts}px`);
    assert.equal(uit.breed, 390, 'de pagina schuift zijwaarts');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });
});

/**
 * EEN BEWAARDE OFFERTE UIT EEN OUDERE VERSIE MAG DE APP NIET SLOPEN.
 *
 * Bij het opstarten haalt Headroom de offerte terug waar je mee bezig was.
 * Dat gebeurde met `{ ...staat.concept }`: alleen overnemen wat erin staat.
 * Ontbreekt er een veld, dan ontbreekt het ook in de offerte waarmee de app
 * verder werkt — en één regel verderop leest vulAutoVelden() `offerte.auto.merk`.
 *
 * Nagespeeld met een bewaarde offerte zonder `auto`, zoals die uit een oudere
 * reservekopie kan komen. Gemeten op alle negen tabbladen:
 *
 *   "Cannot read properties of undefined (reading 'merk')"
 *
 * Gegooid tijdens het opstarten, dus alles daarna werd niet meer uitgevoerd.
 * Je opent Headroom en krijgt een lege pagina, zonder melding, met je werk
 * nog gewoon in de opslag. Dat is het ergste wat deze app kan doen: hij lijkt
 * je werk kwijt te zijn terwijl het er nog staat.
 *
 * De bewaarde offerte gaat nu over een volledige lege offerte heen: wat erin
 * staat wint, wat ontbreekt is er toch — net als het meetrapport al deed.
 */
describe('een bewaarde offerte met ontbrekende velden', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  async function metConcept(concept, tab = 'offerte') {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.route('https://opendata.rdw.nl/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await pagina.goto(`${paginaUrl('headroom')}?tab=${tab}`);
    await pagina.evaluate((c) => {
      localStorage.clear();
      localStorage.setItem('aue-werkbak-v1', JSON.stringify({ concept: c }));
    }, concept);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(450);
    const uit = await pagina.evaluate(() => ({
      naam: document.querySelector('#wb-naam')?.value ?? null,
      /* Staat er überhaupt nog iets op het scherm? Bij een fout tijdens het
         opstarten blijft de helft van de app leeg. */
      tekens: (document.querySelector('[data-paneel]:not([hidden])')?.textContent || '')
        .replace(/\s+/g, ' ').trim().length,
      totaal: document.querySelector('#wb-totaal')?.textContent.trim() || '',
    }));
    return { pagina, fouten, ...uit };
  }

  const MET_WERK = {
    id: 'o1', nummer: '2026-001',
    klant: { naam: 'Mark de Vries' },
    regels: [{ id: 'r1', omschrijving: 'Composet voor', aantal: 1, vastExclCent: 50000, toebehoren: [] }],
  };

  test('zonder het veld auto start de app gewoon op', async () => {
    const uit = await metConcept(MET_WERK);
    assert.deepEqual(uit.fouten, [], `de app gooit een fout: ${uit.fouten.join(' | ')}`);
    assert.equal(uit.naam, 'Mark de Vries', 'je werk is niet teruggehaald');
    assert.ok(uit.tekens > 200, `het scherm is bijna leeg (${uit.tekens} tekens)`);
    assert.equal(uit.totaal, '€ 605,00', `het totaal klopt niet: ${uit.totaal}`);
    await uit.pagina.close();
  });

  test('en ook op de andere tabbladen', async () => {
    /* De fout zat in het opstarten, dus hij sloeg elk tabblad plat. */
    for (const tab of ['agenda', 'meting', 'instellingen']) {
      const uit = await metConcept(MET_WERK, tab);
      assert.deepEqual(uit.fouten, [], `${tab}: ${uit.fouten.join(' | ')}`);
      assert.ok(uit.tekens > 200, `${tab}: het scherm is bijna leeg (${uit.tekens} tekens)`);
      await uit.pagina.close();
    }
  });

  test('met null in plaats van de klant, de auto en de regels ook', async () => {
    const uit = await metConcept({ id: 'o1', nummer: '2026-001', klant: null, auto: null, regels: null,
      opmerking: 'iets' });
    assert.deepEqual(uit.fouten, []);
    assert.ok(uit.tekens > 200, `het scherm is bijna leeg (${uit.tekens} tekens)`);
    await uit.pagina.close();
  });

  test('en als er tekst staat waar een vak hoort te staan', async () => {
    const uit = await metConcept({ id: 'o1', nummer: '2026-001', klant: 'Mark', auto: 'Golf', regels: 'twee' });
    assert.deepEqual(uit.fouten, []);
    assert.ok(uit.tekens > 200, `het scherm is bijna leeg (${uit.tekens} tekens)`);
    await uit.pagina.close();
  });

  test('een offerte die wél compleet is verandert niet', async () => {
    /**
     * De tegenhanger. Zou de lege offerte over het bewaarde werk heen gaan in
     * plaats van eronder, dan ben je bij elke keer opstarten je klant, je
     * regels en je offertenummer kwijt — veel erger dan de fout zelf.
     */
    const compleet = {
      ...MET_WERK, nummer: '2026-077', datum: '2026-03-04T00:00:00.000Z',
      zakelijk: true, opmerking: 'Afgesproken bij de balie',
      klant: { naam: 'Sanne Jansen', telefoon: '0611111111' },
      auto: { merk: 'Saab', model: '9-3', kenteken: '92DJHG', bouwjaar: '1999' },
      regels: [
        { id: 'r1', omschrijving: 'Composet voor', aantal: 1, vastExclCent: 50000, toebehoren: [] },
        { id: 'r2', omschrijving: 'Subwoofer', aantal: 2, vastExclCent: 20000, toebehoren: [] },
      ],
    };
    const uit = await metConcept(compleet);
    assert.deepEqual(uit.fouten, []);
    assert.equal(uit.naam, 'Sanne Jansen');
    /* Zakelijk, dus zonder btw: 500 + 2 x 200 = 900. */
    assert.equal(uit.totaal, '€ 900,00', `het totaal klopt niet: ${uit.totaal}`);
    await uit.pagina.fill('#wb-naam', 'Sanne Jansen-Bakker');
    await uit.pagina.locator('#wb-naam').blur();
    await uit.pagina.waitForTimeout(600);
    const bewaard = await uit.pagina.evaluate(() =>
      JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}').concept);
    assert.equal(bewaard.nummer, '2026-077', 'het offertenummer is veranderd');
    assert.equal(bewaard.id, 'o1', 'het kenmerk van de offerte is veranderd');
    assert.equal(bewaard.regels.length, 2, 'er zijn regels verdwenen');
    assert.equal(bewaard.auto.kenteken, '92DJHG');
    assert.equal(bewaard.zakelijk, true);
    assert.match(bewaard.datum, /^2026-03-04/, `de datum is ${bewaard.datum} geworden`);
    await uit.pagina.close();
  });

  test('zonder datum staat er toch een datum op de offerte', async () => {
    /* Anders komt er straks een offerte bij de klant zonder datum erop, en
       dan weet niemand meer tot wanneer hij geldig was. */
    const uit = await metConcept({ ...MET_WERK, datum: undefined });
    await uit.pagina.fill('#wb-naam', 'Mark de Vries-Jansen');
    await uit.pagina.locator('#wb-naam').blur();
    await uit.pagina.waitForTimeout(600);
    const bewaard = await uit.pagina.evaluate(() =>
      JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}').concept);
    assert.match(String(bewaard.datum), /^\d{4}-\d{2}-\d{2}/, `de datum is ${bewaard.datum}`);
    await uit.pagina.close();
  });
});

/**
 * EEN BEWAARDE OFFERTE OPENEN — DRIE WEGEN, DEZELFDE TWEE GATEN.
 *
 * Je kunt een bewaarde offerte op drie plekken openen: in de lijst eronder,
 * vanuit de klantenlijst en vanuit de agenda. Alle drie deden dat met
 * `{ ...eerder, datum: new Date(...) }`, en dat heeft twee gaten.
 *
 * WAT ONTBREEKT, BLIJFT ONTBREKEN. Een offerte uit een oudere versie zonder
 * `auto` gaf "Cannot read properties of undefined (reading 'merk')". Die fout
 * valt vóór tekenAlles(), dus de regels worden niet meer getekend. Gemeten na
 * het openen van een offerte met één regel van € 605,00:
 *
 *   op het scherm:  klant "Mark de Vries", totaal € 0,00
 *
 * Een offerte die er compleet uitziet en waar niets op staat is erger dan een
 * lege pagina — je ziet niet dat er iets mis is.
 *
 * JE WIJZIGT DE BEWAARDE OFFERTE MEE. Een spread kopieert alleen de
 * buitenkant: `offerte.klant` is hetzelfde vak als in je lijst. Gemeten:
 * offerte 2026-011 openen, de naam veranderen, niets bewaren, en daarna een
 * uurtarief aanpassen (dat schrijft de opslag weg). In de lijst stond daarna
 * de nieuwe naam bij een offerte die allang de deur uit was.
 */
describe('een bewaarde offerte openen', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  /** Zoals een offerte eruitzag voordat er een autoveld bestond. */
  const ZONDER_AUTO = {
    id: 'o1', nummer: '2026-010', status: 'verstuurd', datum: '2026-11-20T00:00:00.000Z',
    klant: { naam: 'Mark de Vries', telefoon: '0612345678' },
    regels: [{ id: 'r1', omschrijving: 'Composet voor', aantal: 1, vastExclCent: 50000, toebehoren: [] }],
  };
  const COMPLEET = {
    ...ZONDER_AUTO, id: 'o2', nummer: '2026-011',
    klant: { naam: 'Sanne Jansen' },
    auto: { merk: 'Saab', model: '9-3', kenteken: '92DJHG', bouwjaar: '1999' },
  };

  async function metOffertes(tab, offertes) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.route('https://opendata.rdw.nl/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await pagina.goto(`${paginaUrl('headroom')}?tab=${tab}`);
    await pagina.evaluate((lijst) => {
      localStorage.clear();
      localStorage.setItem('aue-werkbak-v1', JSON.stringify({ offertes: lijst }));
    }, offertes);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(450);
    return { pagina, fouten };
  }

  const opScherm = (pagina) => pagina.evaluate(() => ({
    naam: document.querySelector('#wb-naam')?.value ?? null,
    kenteken: document.querySelector('#wb-kenteken')?.value ?? null,
    totaal: document.querySelector('#wb-totaal')?.textContent.trim() || '',
  }));

  test('uit de lijst eronder, ook zonder autoveld', async () => {
    const { pagina, fouten } = await metOffertes('offerte', [ZONDER_AUTO]);
    await pagina.click('#wb-bewaard .wb-open-offerte');
    await pagina.waitForTimeout(500);
    const uit = await opScherm(pagina);
    assert.deepEqual(fouten, [], `de app gooit een fout: ${fouten.join(' | ')}`);
    assert.equal(uit.naam, 'Mark de Vries');
    assert.equal(uit.totaal, '€ 605,00', `de regels zijn niet getekend: totaal ${uit.totaal}`);
    await pagina.close();
  });

  test('vanuit de klantenlijst ook', async () => {
    const { pagina, fouten } = await metOffertes('klanten', [ZONDER_AUTO]);
    await pagina.click('#kl-lijst-vak .kl-rij');
    await pagina.waitForTimeout(300);
    await pagina.click('[data-kltab="offertes"]');
    await pagina.click('#kl-inhoud [data-naar="offerte"]');
    await pagina.waitForTimeout(500);
    const uit = await opScherm(pagina);
    assert.deepEqual(fouten, [], `de app gooit een fout: ${fouten.join(' | ')}`);
    assert.equal(uit.naam, 'Mark de Vries');
    await pagina.close();
  });

  test('en vanuit de agenda ook', async () => {
    const { pagina, fouten } = await metOffertes('agenda',
      [{ ...ZONDER_AUTO, inbouwdatum: '2026-12-20', inbouwtijd: '09:00' }]);
    await pagina.click('.wb-open');
    await pagina.waitForTimeout(500);
    const uit = await opScherm(pagina);
    assert.deepEqual(fouten, [], `de app gooit een fout: ${fouten.join(' | ')}`);
    assert.equal(uit.naam, 'Mark de Vries');
    await pagina.close();
  });

  test('een offerte die je opent en niet bewaart, verandert niet in je lijst', async () => {
    const { pagina, fouten } = await metOffertes('offerte', [COMPLEET]);
    await pagina.click('#wb-bewaard .wb-open-offerte');
    await pagina.waitForTimeout(400);
    await pagina.fill('#wb-naam', 'IEMAND HEEL ANDERS');
    await pagina.locator('#wb-naam').blur();
    await pagina.waitForTimeout(300);
    /* Niets bewaren, maar wel iets anders doen dat de opslag wegschrijft. */
    await pagina.click('[data-tab="instellingen"]');
    await pagina.fill('#wb-i-uurtarief', '82,50');
    await pagina.locator('#wb-i-uurtarief').blur();
    await pagina.waitForTimeout(600);
    const bewaard = await pagina.evaluate(() =>
      JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}').offertes[0]);
    assert.equal(bewaard.klant.naam, 'Sanne Jansen',
      `de bewaarde offerte heet nu "${bewaard.klant.naam}"`);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('maar bewaren verandert hem natuurlijk wél', async () => {
    /**
     * De tegenhanger bij de test hierboven. Een kopie die zó los staat dat
     * bewaren niet meer aankomt, is erger dan het probleem: dan ben je elke
     * wijziging kwijt die je wél wilde vastleggen.
     */
    const { pagina, fouten } = await metOffertes('offerte', [COMPLEET]);
    await pagina.click('#wb-bewaard .wb-open-offerte');
    await pagina.waitForTimeout(400);
    await pagina.fill('#wb-naam', 'Sanne Jansen-Bakker');
    await pagina.locator('#wb-naam').blur();
    await pagina.click('#wb-bewaar');
    await pagina.waitForTimeout(600);
    const na = await pagina.evaluate(() =>
      JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}').offertes);
    assert.equal(na.length, 1, `er staan nu ${na.length} offertes in de lijst`);
    assert.equal(na[0].klant.naam, 'Sanne Jansen-Bakker', 'het bewaren is niet aangekomen');
    assert.equal(na[0].nummer, '2026-011', 'het offertenummer is veranderd');
    assert.equal(na[0].auto.kenteken, '92DJHG');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('een complete offerte komt ongewijzigd op het scherm', async () => {
    /* Tegenhanger: het lege onderstel mag niet over je eigen gegevens heen. */
    const { pagina } = await metOffertes('offerte', [COMPLEET]);
    await pagina.click('#wb-bewaard .wb-open-offerte');
    await pagina.waitForTimeout(500);
    const uit = await opScherm(pagina);
    assert.equal(uit.naam, 'Sanne Jansen');
    assert.equal(uit.kenteken, '92DJHG');
    assert.equal(uit.totaal, '€ 605,00');
    await pagina.close();
  });
});

/**
 * EEN BEWAARDE OFFERTE MET EEN VELD VAN DE VERKEERDE SOORT.
 *
 * Gevonden met twintigduizend willekeurige offertes door de rekensom (zie
 * headroom.test.js). Twee velden konden de app omver duwen zodra er iets in
 * stond wat geen getal of lijst is — zoals uit een teruggezette reservekopie
 * of een met de hand aangepast bestand komt:
 *
 *   toebehoren: "ja"      `.reduce is not a function`; in de app stond er
 *                         "Eerder bewaard (1):" en daaronder niets
 *   vastExclCent: "abc"   de regel werd NaN, en euro() maakt daar € 0,00 van
 *                         — dus een gratis regel op een offerte die weggaat
 *
 * Het eerste is zichtbaar stuk, het tweede juist niet: je ziet een nette
 * offerte waar een regel gratis op staat.
 */
describe('een bewaarde offerte met een veld van de verkeerde soort', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  async function metRegel(regel) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.route('https://opendata.rdw.nl/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await pagina.goto(`${paginaUrl('headroom')}?tab=offerte`);
    await pagina.evaluate((r) => {
      localStorage.clear();
      localStorage.setItem('aue-werkbak-v1', JSON.stringify({
        offertes: [{
          id: 'o1', nummer: '2026-010', status: 'verstuurd', datum: '2026-11-20T00:00:00.000Z',
          klant: { naam: 'Mark de Vries' },
          auto: { merk: 'Volkswagen', model: 'Golf', kenteken: 'XX99XX' },
          regels: [r],
        }],
      }));
    }, regel);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(450);
    const lijst = await pagina.evaluate(() =>
      (document.querySelector('#wb-bewaard')?.textContent || '').replace(/\s+/g, ' ').trim());
    return { pagina, fouten, lijst };
  }

  test('toebehoren die geen lijst is laat je offerte niet verdwijnen', async () => {
    for (const waarde of ['ja', {}, 3]) {
      const uit = await metRegel({
        id: 'r1', omschrijving: 'Composet', aantal: 1, vastExclCent: 50000, toebehoren: waarde,
      });
      assert.deepEqual(uit.fouten, [], `${JSON.stringify(waarde)}: ${uit.fouten.join(' | ')}`);
      assert.match(uit.lijst, /2026-010/, `je offerte staat niet in de lijst: "${uit.lijst}"`);
      assert.match(uit.lijst, /Mark de Vries/);
      await uit.pagina.close();
    }
  });

  test('een vaste prijs die geen getal is maakt de regel niet gratis', async () => {
    const uit = await metRegel({
      id: 'r1', omschrijving: 'Composet', aantal: 1,
      inkoopCent: 20000, uren: 2, vastExclCent: 'abc', toebehoren: [],
    });
    assert.deepEqual(uit.fouten, []);
    assert.doesNotMatch(uit.lijst, /€ 0,00/, `er staat een gratis offerte in de lijst: "${uit.lijst}"`);
    await uit.pagina.close();
  });

  test('en een gewone offerte staat er gewoon met het juiste bedrag', async () => {
    /* Tegenhanger: het bedrag mag niet veranderd zijn door al dit vangnet. */
    const uit = await metRegel({
      id: 'r1', omschrijving: 'Composet', aantal: 1, vastExclCent: 50000,
      toebehoren: [{ inkoopCent: 2500, aantal: 2 }],
    });
    assert.deepEqual(uit.fouten, []);
    assert.match(uit.lijst, /€ 605,00/, `er staat: "${uit.lijst}"`);
    await uit.pagina.close();
  });
});

/**
 * ZOEKEN BOVEN DE LIJST MET BEWAARDE OFFERTES.
 *
 * Een klant belt en leest zijn kenteken voor zoals het op de plaat staat, met
 * streepjes. Of hij belt over zijn factuur, en jij hebt zijn nummer op het
 * scherm staan. Gemeten in de app met één bewaarde offerte van Mark de Vries,
 * 06 12 34 56 78, kenteken XX99XX, offerte 2026-010, factuur 2026-F004:
 *
 *   wat je intikt       offertelijst   klantenlijst
 *   XX-99-XX                 0              1
 *   2026 010                 0              1
 *   06 12 34 56 78           0              1
 *
 * Dan zegt de app "0 van de 12 offertes" terwijl die offerte er gewoon staat.
 * Allebei de lijsten gebruiken nu dezelfde zoekregel uit klanten.js.
 */
describe('zoeken in de lijst met bewaarde offertes', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  async function metOffertes() {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.route('https://opendata.rdw.nl/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await pagina.goto(`${paginaUrl('headroom')}?tab=offerte`);
    await pagina.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('aue-werkbak-v1', JSON.stringify({
        offertes: [
          {
            id: 'o1', nummer: '2026-010', status: 'verstuurd', datum: '2026-11-20T00:00:00.000Z',
            klant: { naam: 'Mark de Vries', telefoon: '06 12 34 56 78' },
            auto: { merk: 'Volkswagen', model: 'Golf', kenteken: 'XX99XX' },
            regels: [{ id: 'r1', omschrijving: 'Composet voor', aantal: 1, vastExclCent: 50000, toebehoren: [] }],
            facturen: [{ nummer: '2026-F004', soort: 'aanbetaling', inclCent: 18150 }],
          },
          {
            id: 'o2', nummer: '2026-011', status: 'concept', datum: '2026-11-25T00:00:00.000Z',
            klant: { naam: 'Sanne Jansen', telefoon: '0611111111' },
            auto: { merk: 'Saab', model: '9-3', kenteken: 'ZZ11ZZ' },
            regels: [{ id: 'r2', omschrijving: 'Subwoofer', aantal: 1, vastExclCent: 20000, toebehoren: [] }],
          },
        ],
      }));
    });
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(450);
    return { pagina, fouten };
  }

  async function zoek(pagina, tekst) {
    await pagina.fill('#wb-zoek', tekst);
    await pagina.waitForTimeout(250);
    return pagina.evaluate(() =>
      [...document.querySelectorAll('#wb-bewaard .wb-regel')]
        .map((r) => (r.textContent.match(/2026-\d{3}/) || [''])[0]));
  }

  test('een kenteken met streepjes, een nummer met een spatie, een telefoonnummer', async () => {
    const { pagina, fouten } = await metOffertes();
    for (const tekst of ['XX-99-XX', 'xx 99 xx', '2026 010', '2026010',
                         '0612345678', '06 12 34 56 78', '+31612345678', '2026f004']) {
      const uit = await zoek(pagina, tekst);
      assert.deepEqual(uit, ['2026-010'], `"${tekst}" geeft ${uit.length} offertes: ${uit.join(', ')}`);
    }
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('en de andere offerte blijft erbuiten', async () => {
    /* Tegenhanger: zou het zoeken te ruim worden, dan krijg je bij elke
       zoekopdracht je hele lijst terug en heb je er niets aan. */
    const { pagina } = await metOffertes();
    assert.deepEqual(await zoek(pagina, 'ZZ-11-ZZ'), ['2026-011']);
    assert.deepEqual(await zoek(pagina, 'Sanne'), ['2026-011']);
    assert.deepEqual(await zoek(pagina, 'piet'), []);
    assert.deepEqual((await zoek(pagina, '')).sort(), ['2026-010', '2026-011']);
    await pagina.close();
  });
});

/**
 * ZOEKEN IN DE CATALOGUS EN IN HET ONDERDELENLIJSTJE OP DE OFFERTE.
 *
 * Twee zoekvelden met dezelfde tekst erboven: "naam, merk of artikelnummer".
 * Allebei zochten ze op wat er letterlijk stond. Gemeten in de app met Alpine
 * ILX-F905D, JL Audio 010-03032-00 en Mosconi PICO6-8 in de catalogus:
 *
 *   ILXF905D     0 gevonden        0100303200    0 gevonden
 *   ilx f905d    0 gevonden        pico68        0 gevonden
 *
 * De ene leverancier drukt zijn nummers met streepjes af, de volgende zonder,
 * en jij tikt wat je voor je ziet.
 */
describe('zoeken op een artikelnummer in de app', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  /* Dertien stuks: het zoekveld verschijnt pas boven de twaalf. */
  const CATALOGUS = [
    { id: 'c1', omschrijving: 'Alpine iLX-F905D', soort: 'carplay', merk: 'Alpine', artikelnummer: 'ILX-F905D', leverancier: 'Alpine', inkoopCent: 89900, uren: 3, toebehoren: [] },
    { id: 'c2', omschrijving: 'JL Audio 13W7AE-D1.5', soort: 'subwoofer', merk: 'JL Audio', artikelnummer: '010-03032-00', leverancier: 'JL Audio', inkoopCent: 98926, uren: 2, toebehoren: [] },
    { id: 'c3', omschrijving: 'Mosconi Pico 6|8 DSP', soort: 'dsp', merk: 'Mosconi', artikelnummer: 'PICO6-8', leverancier: 'Gladen', inkoopCent: 54500, uren: 3, toebehoren: [] },
    ...Array.from({ length: 10 }, (x, i) => ({
      id: `v${i}`, omschrijving: `Vulling ${i + 1}`, soort: 'overig', merk: 'Merk',
      artikelnummer: `V${i}`, leverancier: 'Leverancier', inkoopCent: 1000, uren: 0, toebehoren: [],
    })),
  ];

  async function metCatalogus(tab) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.route('https://opendata.rdw.nl/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await pagina.goto(`${paginaUrl('headroom')}?tab=${tab}`);
    await pagina.evaluate((c) => {
      localStorage.clear();
      localStorage.setItem('aue-werkbak-v1', JSON.stringify({ catalogus: c }));
    }, CATALOGUS);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(450);
    return { pagina, fouten };
  }

  const namenNa = async (pagina, veld, vak, tekst) => {
    await pagina.fill(veld, tekst);
    await pagina.waitForTimeout(250);
    return pagina.evaluate((kies) => [...document.querySelectorAll(`${kies} .wb-regel-kop > span`)]
      .map((s) => (s.childNodes[0]?.textContent || '').trim()).filter(Boolean), vak);
  };

  test('in de catalogus vind je een artikelnummer ook zonder streepjes', async () => {
    const { pagina, fouten } = await metCatalogus('catalogus');
    for (const [tekst, verwacht] of [
      ['ILX-F905D', 'Alpine iLX-F905D'], ['ILXF905D', 'Alpine iLX-F905D'],
      ['ilx f905d', 'Alpine iLX-F905D'], ['010-03032-00', 'JL Audio 13W7AE-D1.5'],
      ['0100303200', 'JL Audio 13W7AE-D1.5'], ['PICO6-8', 'Mosconi Pico 6|8 DSP'],
      ['pico68', 'Mosconi Pico 6|8 DSP'], ['pico 6 8', 'Mosconi Pico 6|8 DSP'],
    ]) {
      const uit = await namenNa(pagina, '#wb-cat-zoek', '#wb-catalogus', tekst);
      assert.deepEqual(uit, [verwacht], `"${tekst}" geeft ${uit.length}: ${uit.join(', ')}`);
    }
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('en je houdt er niet je hele catalogus mee over', async () => {
    /* Tegenhanger: te ruim zoeken maakt het veld waardeloos. */
    const { pagina } = await metCatalogus('catalogus');
    assert.deepEqual(await namenNa(pagina, '#wb-cat-zoek', '#wb-catalogus', 'bestaat niet'), []);
    assert.deepEqual(await namenNa(pagina, '#wb-cat-zoek', '#wb-catalogus', 'Vulling 7'), ['Vulling 7']);
    const alles = await namenNa(pagina, '#wb-cat-zoek', '#wb-catalogus', '');
    assert.equal(alles.length, 12, `zonder zoekterm staan er ${alles.length} in beeld`);
    await pagina.close();
  });
});

/**
 * HET KENTEKEN OP HET SCHERM: OVERAL DEZELFDE SPELLING.
 *
 * In de opslag staat XX99XX. Elk document dat weggaat zet er streepjes in,
 * op het scherm gebeurde dat maar op één plek. Gemeten met één klus en één
 * luistersessie op dezelfde auto, allebei in de agenda:
 *
 *   de klus            XX99XX
 *   de luistersessie   XX-99-XX
 *
 * Twee spellingen onder elkaar, voor dezelfde auto.
 */
describe('het kenteken in de lijsten', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  const STAAT = {
    offertes: [{
      id: 'o1', nummer: '2026-010', status: 'verstuurd', datum: '2026-12-01T00:00:00.000Z',
      klant: { naam: 'Mark de Vries', telefoon: '0612345678' },
      auto: { merk: 'Volkswagen', model: 'Golf', kenteken: 'XX99XX', bouwjaar: '2018' },
      regels: [{ id: 'r1', omschrijving: 'DSP', soort: 'dsp', aantal: 1, inkoopCent: 50000, uren: 4, toebehoren: [] }],
      inbouwdatum: '2026-12-22', inbouwtijd: '09:00',
    }],
    sessies: [{ id: 's1', voornaam: 'Mark', kenteken: 'XX99XX', telefoon: '0612345678', datum: '2026-12-18', tijd: '10:00', duurMinuten: 45 }],
  };

  async function open(tab) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.route('https://opendata.rdw.nl/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await pagina.goto(`${paginaUrl('headroom')}?tab=${tab}`);
    await pagina.evaluate((s) => {
      localStorage.clear();
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    }, STAAT);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(450);
    return { pagina, fouten };
  }

  const tekstVan = (pagina, kies) => pagina.evaluate((k) =>
    [...document.querySelectorAll(k)].map((e) => e.textContent.replace(/\s+/g, ' ')).join(' | '), kies);

  test('in de agenda staat de klus met dezelfde spelling als de luistersessie', async () => {
    const { pagina, fouten } = await open('agenda');
    const tekst = await tekstVan(pagina, '.wb-regel-kop');
    assert.match(tekst, /XX-99-XX/, `er staat: ${tekst.slice(0, 120)}`);
    assert.doesNotMatch(tekst, /XX99XX/, `er staat nog een kenteken zonder streepjes: ${tekst.slice(0, 120)}`);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('en in de offertelijst en de klantenlijst ook', async () => {
    for (const [tab, kies] of [['offerte', '#wb-bewaard'], ['klanten', '#kl-lijst-vak']]) {
      const { pagina, fouten } = await open(tab);
      const tekst = await tekstVan(pagina, kies);
      assert.match(tekst, /XX-99-XX/, `${tab}: er staat ${tekst.slice(0, 120)}`);
      assert.doesNotMatch(tekst, /XX99XX/, `${tab}: zonder streepjes — ${tekst.slice(0, 120)}`);
      assert.deepEqual(fouten, []);
      await pagina.close();
    }
  });

  test('zoeken blijft werken op allebei de schrijfwijzen', async () => {
    /**
     * De tegenhanger die het belangrijkst is. In de opslag verandert er
     * niets, dus het zoeken moet nog steeds op de kale letters werken — én
     * op wat er nu op het scherm staat.
     */
    const { pagina } = await open('offerte');
    for (const tekst of ['XX99XX', 'XX-99-XX', 'xx99xx', 'xx 99 xx']) {
      await pagina.fill('#wb-zoek', tekst);
      await pagina.waitForTimeout(250);
      const aantal = await pagina.evaluate(() => document.querySelectorAll('#wb-bewaard .wb-regel').length);
      assert.equal(aantal, 1, `"${tekst}" geeft ${aantal} offertes`);
    }
    await pagina.close();
  });
});

/**
 * HEADROOM OPENT OOK ZONDER BEREIK.
 *
 * Headroom staat op het beginscherm met een eigen icoon en opent zonder
 * adresbalk, maar het is een webpagina: die moet elke keer opgehaald worden.
 * Nagespeeld met de verbinding uit:
 *
 *   met verbinding      het hele scherm, de bewaarde offerte erbij
 *   zonder verbinding   ERR_INTERNET_DISCONNECTED — de foutpagina van de
 *                       browser, nul tekens van Headroom
 *
 * Je offertes stonden nog gewoon in de opslag, maar je kon er niet bij. In
 * een loods van staal of bij een klant op de oprit is dat precies het moment
 * dat je ze nodig hebt, en omdat het als een app opent is de eerste gedachte
 * niet "geen bereik" maar "mijn offertes zijn weg".
 *
 * Sinds headroom-sw.js.js bewaart de browser de bestanden van de app zodra je
 * hem één keer met verbinding hebt geopend.
 */
/**
 * DE MELDING BIJ DE JAARWISSEL, IN DE ECHTE APP.
 *
 * Het offertenummer begint met het jaartal, maar de teller loopt door: was je
 * laatste offerte van 2026 dus 2026-014, dan wordt de eerste van 2027
 * 2027-015 en niet 2027-001. Dat mag allebei, maar je moet het weten voordat
 * de offerte bij de klant ligt — daarna kun je er niets meer aan doen zonder
 * je boekhouding overhoop te halen.
 *
 * De klok wordt hier vastgezet, want anders meet deze test iets anders zodra
 * het echt januari is.
 */
describe('de melding bij de jaarwissel', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  const STAAT = {
    instellingen: { uurtariefCent: 11600, margePct: 58, btwPct: 21, volgnummer: 15, factuurVolgnummer: 7 },
    catalogus: [],
    offertes: [
      { id: 'o1', nummer: '2026-014', status: 'betaald', datum: '2026-11-20T10:00:00.000Z',
        klant: { naam: 'Mark de Vries' }, auto: { kenteken: 'XX99XX' }, regels: [],
        facturen: [{ nummer: '2026-F006', soort: 'eind' }] },
    ],
    dossiers: [], sessies: [], concept: null, meting: null, rapporten: [],
  };

  async function openInstellingen(klok, staat = STAAT) {
    const pagina = await browser.newPage(telefoon);
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    await pagina.clock.setFixedTime(new Date(klok));
    await pagina.addInitScript((s) => {
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    }, staat);
    await pagina.goto(`${paginaUrl('headroom')}?tab=instellingen`);
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(400);
    return { pagina, fouten };
  }

  const stand = (pagina) => pagina.evaluate(() => {
    const el = document.querySelector('#wb-jaarwissel');
    const d = document.documentElement;
    return {
      erIs: !!el,
      zichtbaar: !!el && !el.hidden,
      tekst: el ? el.textContent.trim() : '',
      rechts: el && !el.hidden ? Math.round(el.getBoundingClientRect().right) : null,
      over: d.scrollWidth - d.clientWidth,
    };
  });

  test('staat er niet zolang het nog hetzelfde jaar is', async () => {
    const { pagina, fouten } = await openInstellingen('2026-12-22T09:00:00');
    const uit = await stand(pagina);
    assert.equal(uit.erIs, true, 'het vakje hoort in de pagina te staan');
    assert.equal(uit.zichtbaar, false, `de melding staat er in december al: "${uit.tekst}"`);
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('verschijnt in januari met de nummers die eruit gaan komen', async () => {
    const { pagina, fouten } = await openInstellingen('2027-01-02T09:00:00');
    const uit = await stand(pagina);
    assert.equal(uit.zichtbaar, true, 'de melding blijft weg in het nieuwe jaar');
    assert.match(uit.tekst, /2026-014/, 'het laatste nummer van vorig jaar staat er niet in');
    assert.match(uit.tekst, /2027-015/, 'wat er gebeurt als je niets doet staat er niet in');
    assert.match(uit.tekst, /2027-F007/, 'het factuurnummer staat er niet in');
    assert.match(uit.tekst, /2027-001/, 'de uitkomst met de teller op 1 staat er niet in');
    assert.deepEqual(fouten, []);
    await pagina.close();
  });

  test('en past op een telefoon', async () => {
    const { pagina } = await openInstellingen('2027-01-02T09:00:00');
    const uit = await stand(pagina);
    /* Eerst vaststellen dat hij er staat: anders meet je hieronder niets.
       Een verborgen melding heeft geen rechterkant, en null <= 390 is waar. */
    assert.equal(uit.zichtbaar, true, 'de melding staat er niet, dus valt er niets te meten');
    assert.equal(uit.over, 0, 'de pagina schuift zijwaarts');
    assert.ok(uit.rechts > 0 && uit.rechts <= 390, `de melding loopt tot ${uit.rechts}px`);
    await pagina.close();
  });

  test('verdwijnt zodra er een nummer van het nieuwe jaar vergeven is', async () => {
    const metNieuw = {
      ...STAAT,
      offertes: [...STAAT.offertes, {
        id: 'o2', nummer: '2027-015', status: 'concept', datum: '2027-01-03T10:00:00.000Z',
        klant: { naam: 'Piet Jansen' }, auto: {}, regels: [], facturen: [],
      }],
    };
    const { pagina } = await openInstellingen('2027-01-05T09:00:00', metNieuw);
    const uit = await stand(pagina);
    assert.equal(uit.zichtbaar, false, `de melding staat er nog: "${uit.tekst}"`);
    await pagina.close();
  });
});

describe('Headroom zonder verbinding', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  const OFFERTE = {
    id: 'o1', nummer: '2026-010', status: 'verstuurd', datum: '2026-12-01T00:00:00.000Z',
    klant: { naam: 'Mark de Vries' },
    auto: { merk: 'Volkswagen', model: 'Golf', kenteken: 'XX99XX' },
    regels: [{ id: 'r1', omschrijving: 'Composet voor', aantal: 1, vastExclCent: 50000, toebehoren: [] }],
  };

  /** Een eigen venster, want alleen daar kun je de stekker eruit trekken. */
  async function metEigenVenster() {
    const context = await browser.newContext(telefoon);
    const pagina = await context.newPage();
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.route('https://opendata.rdw.nl/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await pagina.goto(`${paginaUrl('headroom')}?tab=offerte`);
    await pagina.evaluate((o) => {
      localStorage.setItem('aue-werkbak-v1', JSON.stringify({ offertes: [o] }));
    }, OFFERTE);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    /* Wachten tot het hulpje aan staat én alles wat de pagina gebruikt in de
       kopie zit. Niet op de klok wachten: dan is de test de ene keer wel en
       de andere keer niet klaar, en dat is precies het soort test waar je
       later niets meer van gelooft. */
    /* Met een wekker erop: is er geen hulpje aangemeld, dan blijft
       serviceWorker.ready eeuwig wachten en hangt de test in plaats van te
       zakken. Een test die hangt vertelt je niets. */
    await pagina.evaluate(() => Promise.race([
      navigator.serviceWorker.ready.then(() => true),
      new Promise((klaar) => setTimeout(() => klaar(false), 5000)),
    ]));
    await pagina.waitForFunction(async (naam) => {
      const nodig = [...document.querySelectorAll('script[src]')].map((e) => e.src);
      if (!nodig.length) return false;
      const kast = await caches.open(naam);
      const erin = (await kast.keys()).map((v) => v.url);
      const bronnen = performance.getEntriesByType('resource')
        .map((r) => r.name)
        .filter((n) => n.includes('/_astro/'));
      return [...nodig, ...bronnen].every((a) => erin.some((b) => b.split('?')[0] === a.split('?')[0]));
    }, APP.kopieNaam, { timeout: 15000 });
    return { context, pagina, fouten };
  }

  test('na één keer openen met bereik staat de app in de kopie', async () => {
    const { context, pagina } = await metEigenVenster();
    const bewaard = await pagina.evaluate(async (naam) => {
      const kast = await caches.open(naam);
      return (await kast.keys()).map((v) => new URL(v.url).pathname);
    }, APP.kopieNaam);
    assert.ok(bewaard.some((p) => p.endsWith('/headroom')), `de pagina zelf ontbreekt: ${bewaard.join(', ')}`);
    assert.ok(bewaard.some((p) => /\/_astro\/.*\.js$/.test(p)),
      `het script van de app ontbreekt: ${bewaard.join(', ')}`);
    assert.ok(bewaard.some((p) => /\/_astro\/.*\.css$/.test(p)), 'de opmaak ontbreekt');
    assert.ok(bewaard.some((p) => p.endsWith('.woff2')), 'de lettertypen ontbreken');
    await context.close();
  });

  test('en dan opent hij ook met de stekker eruit', async () => {
    const { context, pagina, fouten } = await metEigenVenster();
    await context.setOffline(true);
    await pagina.reload({ waitUntil: 'domcontentloaded' });
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(600);
    const uit = await pagina.evaluate(() => ({
      titel: document.title,
      offertes: document.querySelectorAll('#wb-bewaard .wb-regel').length,
      inBeeld: (document.querySelector('[data-paneel]:not([hidden])')?.textContent || '')
        .replace(/\s+/g, ' ').trim().length,
      alarm: (() => {
        const b = document.querySelector('.wb-alarm, #wb-alarm');
        return !b || b.hidden || getComputedStyle(b).display === 'none' ? '' : b.textContent.trim();
      })(),
      opslag: (localStorage.getItem('aue-werkbak-v1') || '').includes('2026-010'),
    }));
    assert.match(uit.titel, /Headroom/, `er staat: ${uit.titel}`);
    assert.equal(uit.offertes, 1, 'je bewaarde offerte staat er niet');
    assert.ok(uit.inBeeld > 200, `het scherm is bijna leeg (${uit.inBeeld} tekens)`);
    assert.equal(uit.alarm, '', `er staat een alarmbalk: ${uit.alarm}`);
    assert.equal(uit.opslag, true);
    assert.deepEqual(fouten, []);
    await context.close();
  });

  test('met bereik wint de server het van de kopie', async () => {
    /**
     * De tegenhanger, en die is hier het belangrijkst. Een werkbak die een
     * oude versie van zichzelf laat zien terwijl er een nieuwe staat, is
     * erger dan het probleem zelf. Daarom eerst het net en dan pas de kopie.
     *
     * Dat toetsen we door er met opzet een verkeerde pagina in te leggen:
     * met verbinding mag je die nooit te zien krijgen, zonder verbinding
     * juist wel. Zou de kopie vóór het net gaan, dan zakt de eerste controle
     * meteen door het ijs.
     */
    const { context, pagina } = await metEigenVenster();
    await pagina.evaluate(async (naam) => {
      const kast = await caches.open(naam);
      await kast.put(location.pathname, new Response(
        '<!doctype html><html><head><title>OUDE VERSIE</title></head><body>oud</body></html>',
        { headers: { 'content-type': 'text/html; charset=utf-8' } }
      ));
    }, APP.kopieNaam);

    await pagina.reload();
    await pagina.waitForTimeout(400);
    assert.match(await pagina.title(), /Headroom/,
      'met verbinding kwam de pagina toch uit de kopie');

    await context.setOffline(true);
    await pagina.reload({ waitUntil: 'domcontentloaded' });
    await pagina.waitForTimeout(400);
    assert.equal(await pagina.title(), 'OUDE VERSIE',
      'zonder verbinding werd de kopie niet gebruikt');
    await context.close();
  });

  test('de RDW gaat niet door de kopie heen', async () => {
    /* Die hoort gewoon te mislukken zonder verbinding; de app zegt dat zelf
       al netjes. Een bewaard RDW-antwoord zou een auto van vorige week bij
       een nieuw kenteken kunnen laten zien. */
    const { context, pagina } = await metEigenVenster();
    const bewaard = await pagina.evaluate(async (naam) => {
      const kast = await caches.open(naam);
      return (await kast.keys()).map((v) => v.url);
    }, APP.kopieNaam);
    assert.ok(!bewaard.some((u) => u.includes('rdw')), `de RDW zit in de kopie: ${bewaard.join(', ')}`);
    assert.ok(!bewaard.some((u) => u.includes('google') || u.includes('wa.me')));
    await context.close();
  });
});

/**
 * EEN RESERVEKOPIE MAG NIETS KWIJTRAKEN.
 *
 * Dit is de enige knop in de app die er is om te voorkómen dat je werk
 * verdwijnt: bewaar als bestand, en als je telefoon stukgaat lees je hem
 * weer in. Raakt er iets zoek tussen die twee stappen, dan merk je dat op
 * het slechtst denkbare moment.
 *
 * De staat heeft acht vakken (instellingen, catalogus, offertes, auto's,
 * luistersessies, het concept, het meetrapport en de rapportnummers). Het
 * terugzetten schrijft die acht met de hand over. Komt er ooit een negende
 * bij en vergeet iemand die regel, dan verdwijnt dat vak stilletjes bij elke
 * teruggezette kopie — precies wat hier eerder al gebeurde met het concept
 * en het meetrapport.
 *
 * Deze test maakt een échte reservekopie met de knop, gooit alles weg, leest
 * het bestand weer in en kijkt veld voor veld of er niets ontbreekt. Wat de
 * app erbij zet (standaardinstellingen, de lege velden van een offerte) mag:
 * het gaat erom dat er niets wegraakt.
 */
describe('een reservekopie maken en terugzetten', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, acceptDownloads: true };

  /* Alle acht de vakken gevuld, met velden die er echt in staan. */
  const STAAT = {
    instellingen: {
      uurtariefCent: 8250, margePct: 55, btwPct: 21, geldigDagen: 21, volgnummer: 42,
      factuurVolgnummer: 9, rapportVolgnummer: 4, aanbetalingPct: 40,
      bedrijf: 'Audio Upgrade Emmen', iban: 'NL91 KNAB 0417 1643 00',
      kvk: '96356723', btwNummer: 'NL005205204B66', bestelDagen: 10,
    },
    catalogus: [{
      id: 'c1', omschrijving: 'Mosconi Pico 6|8', soort: 'dsp', merk: 'Mosconi',
      artikelnummer: 'PICO6-8', leverancier: 'Gladen', inkoopCent: 54500, uren: 3, margePct: 55,
      toebehoren: [{ omschrijving: 'Kabelset', inkoopCent: 4500, aantal: 1 }],
    }],
    offertes: [{
      id: 'o1', nummer: '2026-041', status: 'aanbetaald', datum: '2026-12-01T00:00:00.000Z',
      zakelijk: true, opmerking: 'Hek bellen', kortingExclCent: 5000,
      klant: {
        naam: 'Mark de Vries', telefoon: '0612345678', email: 'mark@example.nl',
        adres: 'Hoofdstraat 1', postcode: '7811 AA', plaats: 'Emmen', bedrijf: 'De Vries BV',
      },
      auto: { merk: 'Volkswagen', model: 'Golf', kenteken: 'XX99XX', bouwjaar: '2018' },
      regels: [{ id: 'r1', omschrijving: 'DSP', soort: 'dsp', aantal: 1, inkoopCent: 54500, uren: 3, toebehoren: [] }],
      inbouwdatum: '2026-12-22', inbouwtijd: '09:00', besteld: true, afgevinkt: ['Deuren uit'],
      facturen: [{ nummer: '2026-F009', soort: 'aanbetaling', inclCent: 18150, datum: '2026-12-02T00:00:00.000Z' }],
    }],
    dossiers: [{
      sleutel: 'volkswagen-golf', naam: 'Volkswagen Golf VII', vanJaar: '2013', totJaar: '2020',
      chassis: 'VII', pastVoor: 'Gladen ONE 165', bron: 'eigen werk',
    }],
    sessies: [{ id: 's1', voornaam: 'Mark', kenteken: 'XX99XX', telefoon: '0612345678', datum: '2026-12-18', tijd: '10:00', duurMinuten: 45 }],
    concept: {
      id: 'o9', nummer: '2026-042', status: 'concept', datum: '2026-12-16T00:00:00.000Z',
      klant: { naam: 'Sanne Jansen' }, auto: { merk: 'Saab', model: '9-3', kenteken: '92DJHG' },
      regels: [{ id: 'r9', omschrijving: 'Composet', aantal: 1, vastExclCent: 50000, toebehoren: [] }],
    },
    meting: {
      soort: 'geluid', nummer: '26-004', datum: '2026-12-16', klant: 'Mark de Vries',
      auto: 'Volkswagen Golf', kenteken: 'XX99XX', bouwjaar: '2018',
      meetpositie: 'Oorhoogte bestuurder', systeem: [{ wat: 'DSP', merk: 'Mosconi', type: 'Pico 6|8' }],
      kort: [], responsToelichting: 'Vlakker tussen 80 en 4000 Hz.',
      accu: { type: 'AGM', metingen: { voor: '12,4' } }, nazorg: {},
    },
    rapporten: [{ id: 'rp1', nummer: '26-003', datum: '2026-12-10', soort: 'geluid', klant: 'Mark de Vries', kenteken: 'XX99XX' }],
  };

  /** Wat er uit `was` verdwenen of veranderd is in `nu`. Erbij mag. */
  function watIsErWeg(was, nu, plek = '') {
    const soort = (x) => (x === null ? 'null' : Array.isArray(x) ? 'lijst' : typeof x);
    if (soort(was) !== soort(nu)) return [`${plek}: was ${soort(was)}, is nu ${soort(nu)}`];
    if (soort(was) === 'lijst') {
      if (was.length !== nu.length) return [`${plek}: ${was.length} stuks geworden ${nu.length}`];
      return was.flatMap((x, i) => watIsErWeg(x, nu[i], `${plek}[${i}]`));
    }
    if (soort(was) === 'object') {
      return Object.keys(was).flatMap((sleutel) => (
        sleutel in nu
          ? watIsErWeg(was[sleutel], nu[sleutel], `${plek}.${sleutel}`)
          : [`${plek}.${sleutel}: weg (was ${JSON.stringify(was[sleutel]).slice(0, 40)})`]
      ));
    }
    return was === nu ? [] : [`${plek}: ${JSON.stringify(was)} werd ${JSON.stringify(nu)}`];
  }

  test('alles komt heel terug uit het bestand', async () => {
    const context = await browser.newContext(telefoon);
    const pagina = await context.newPage();
    const fouten = [];
    pagina.on('pageerror', (e) => fouten.push(e.message));
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.route('https://opendata.rdw.nl/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));

    await pagina.goto(`${paginaUrl('headroom')}?tab=catalogus`);
    await pagina.evaluate((s) => {
      localStorage.clear();
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    }, STAAT);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(500);

    /* De échte knop gebruiken, niet het bestand zelf in elkaar zetten. */
    const [download] = await Promise.all([
      pagina.waitForEvent('download', { timeout: 15000 }),
      pagina.click('#wb-export'),
    ]);
    assert.match(download.suggestedFilename(), /^headroom-\d{4}-\d{2}-\d{2}\.json$/,
      `het bestand heet ${download.suggestedFilename()}`);
    const bestand = await download.path();

    /* Alles weg, zoals na een nieuwe telefoon. */
    await pagina.evaluate(() => localStorage.removeItem('aue-werkbak-v1'));
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(400);
    await pagina.setInputFiles('#wb-import', bestand);
    await pagina.waitForTimeout(900);

    const terug = await pagina.evaluate(() =>
      JSON.parse(localStorage.getItem('aue-werkbak-v1') || '{}'));

    const kwijt = Object.keys(STAAT).flatMap((veld) => (
      veld in terug
        ? watIsErWeg(STAAT[veld], terug[veld], veld)
        : [`${veld}: het hele vak is weg`]
    ));
    assert.deepEqual(kwijt, [], `\n${kwijt.join('\n')}`);
    assert.deepEqual(fouten, []);
    await context.close();
  });

  test('en het bestand zelf bevat alle acht de vakken', async () => {
    /**
     * De tegenhanger bij de test hierboven: die kijkt naar wat er ná het
     * terugzetten staat, en zou dus ook groen blijven als de app een vak
     * zelf opnieuw verzint in plaats van het uit het bestand te halen. Hier
     * kijken we in het bestand.
     */
    const context = await browser.newContext(telefoon);
    const pagina = await context.newPage();
    pagina.on('dialog', (venster) => venster.accept());
    await pagina.goto(`${paginaUrl('headroom')}?tab=catalogus`);
    await pagina.evaluate((s) => {
      localStorage.clear();
      localStorage.setItem('aue-werkbak-v1', JSON.stringify(s));
    }, STAAT);
    await pagina.reload();
    await pagina.evaluate(() => document.fonts.ready);
    await pagina.waitForTimeout(500);
    const [download] = await Promise.all([
      pagina.waitForEvent('download', { timeout: 15000 }),
      pagina.click('#wb-export'),
    ]);
    const inhoud = JSON.parse(readFileSync(await download.path(), 'utf8'));
    assert.equal(inhoud.soort, 'reservekopie',
      'zonder dit merkje leest de app het bestand als een prijslijst en vervangt hij niets');
    for (const veld of Object.keys(STAAT)) {
      assert.ok(veld in inhoud, `${veld} staat niet in de reservekopie`);
    }
    assert.deepEqual(watIsErWeg(STAAT, { ...STAAT, ...inhoud }), [],
      'het bestand komt niet overeen met wat er in de app stond');
    await context.close();
  });
});

/**
 * GEEN ENKELE PAGINA MAG ZIJWAARTS SCHUIVEN OP EEN TELEFOON.
 *
 * CLAUDE.md zet het bovenaan bij "Mobiel is de site": 99 van de 100 bezoekers
 * zit op een telefoon, geen horizontale overflow, en controleer het met
 * `document.documentElement.scrollWidth`. Voor Headroom staat die controle er
 * al. Voor de site zelf werd hij op een handvol pagina's gedaan.
 *
 * Juist daar groeit het: een nieuwe modelpagina is één record in models.js,
 * en die records bevatten vrije tekst — een lange modelnaam, een lange vraag.
 * Een van de honderdvijftig modelpagina's die scheef gaat staan, ziet niemand
 * tot een klant het meldt.
 *
 * Deze test loopt daarom álle gebouwde pagina's af, op 390 pixels, en zegt bij
 * een treffer meteen welk element eruit steekt. Elementen die binnen een vak
 * met eigen schuifbalk vallen tellen niet mee: een tabel of een schema dat
 * zélf mag schuiven is geen fout, de pagina eromheen schuiven wel.
 *
 * Kosten: ongeveer tien seconden voor tweehonderdacht pagina's.
 */
describe('geen enkele pagina schuift zijwaarts op 390 pixels', alsGebouwd, () => {
  const telefoon = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

  /** Elke .html die de bouw heeft opgeleverd, als adres. */
  function allePaginas(map = DIST, uit = []) {
    for (const naam of readdirSync(map)) {
      const pad = join(map, naam);
      if (statSync(pad).isDirectory()) { allePaginas(pad, uit); continue; }
      if (!naam.endsWith('.html')) continue;
      uit.push(`/${relative(DIST, pad).replace(/\.html$/, '').replace(/\/index$/, '')}`);
    }
    return uit;
  }

  test('alle gebouwde pagina\'s passen op een telefoon', async () => {
    const paginas = allePaginas().sort();
    assert.ok(paginas.length > 150, `maar ${paginas.length} pagina's gevonden om te controleren`);

    const pagina = await browser.newPage(telefoon);
    /* De kaart en de RDW horen hier niet bij; die hebben hun eigen tests. */
    await pagina.route('https://www.google.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: 'kaart' }));
    await pagina.route('https://opendata.rdw.nl/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));

    const meet = () => pagina.evaluate(() => document.fonts.ready).then(() => pagina.evaluate(() => {
      const breed = document.documentElement.scrollWidth;
      if (breed <= 390) return { breed };
      /* Zit het element in een vak dat zelf mag schuiven, dan is het geen
         fout: dan schuift dat vak en niet de pagina. */
      const knipt = (el) => {
        let ouder = el.parentElement;
        while (ouder && ouder !== document.body) {
          if (['hidden', 'auto', 'scroll', 'clip'].includes(getComputedStyle(ouder).overflowX)) return true;
          ouder = ouder.parentElement;
        }
        return false;
      };
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (!r.width || r.right <= 391 || el.children.length || knipt(el)) continue;
        return {
          breed,
          wie: `${el.tagName}${el.id ? `#${el.id}` : ''}${el.className ? `.${String(el.className).split(' ')[0]}` : ''}`,
          tot: Math.round(r.right),
          tekst: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 50),
        };
      }
      return { breed, wie: '(geen los element aan te wijzen)' };
    }));

    const scheef = [];
    for (const pad of paginas) {
      await pagina.goto(`${paginaUrl('')}${pad}`.replace(/\/\//g, '/').replace(':/', '://'), { waitUntil: 'load' });
      let uit;
      /* Eén herkansing: vlak na het laden kan een meting net tussen twee
         stappen van de browser vallen. */
      try { uit = await meet(); } catch (eenKeer) { uit = await meet(); }
      if (uit.breed > 390) {
        scheef.push(`${pad}: ${uit.breed}px — ${uit.wie}${uit.tot ? ` tot ${uit.tot}px` : ''} "${uit.tekst || ''}"`);
      }
    }
    await pagina.close();
    assert.deepEqual(scheef, [], `\n${scheef.join('\n')}`);
  });
});
