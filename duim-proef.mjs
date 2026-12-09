/* Tijdelijke proef: is elk knopje met een duim te raken op 390 pixels? */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, extname } from 'node:path';
import { chromium } from 'playwright';
const DIST = '/home/user/audioupgrade-emmen/dist/';
const T = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8' };
const server = createServer((v, a) => {
  let p = decodeURIComponent(new URL(v.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  let b = join(DIST, p);
  if (!extname(b) && (!existsSync(b) || statSync(b).isDirectory())) b += '.html';
  if (!existsSync(b) || statSync(b).isDirectory()) { a.writeHead(404).end('nee'); return; }
  a.writeHead(200, { 'content-type': T[extname(b)] || 'application/octet-stream' });
  a.end(readFileSync(b));
});
await new Promise((k) => server.listen(0, '127.0.0.1', k));
const basis = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();

const STAAT = {
  instellingen: { uurtariefCent: 7500, margePct: 60, btwPct: 21, geldigDagen: 30, volgnummer: 12,
    factuurVolgnummer: 5, rapportVolgnummer: 3, aanbetalingPct: 30, bedrijf: 'Audio Upgrade Emmen',
    iban: 'NL91 KNAB 0417 1643 00', kvk: '96356723', btwNummer: 'NL005205204B66', bestelDagen: 14 },
  catalogus: [
    { id: 'c1', omschrijving: 'Mosconi Pico 6|8 DSP', soort: 'dsp', merk: 'Mosconi', inkoopCent: 54500, uren: 3, margePct: 55, toebehoren: [{ omschrijving: 'Kabelset', inkoopCent: 4500, aantal: 1 }] },
    { id: 'c2', omschrijving: 'Gladen RS 165.2', soort: 'speakers-voor', merk: 'Gladen', inkoopCent: 23900, uren: 4, toebehoren: [] },
  ],
  concept: { id: 'o9', nummer: '2026-012', status: 'concept', datum: '2026-12-09T00:00:00.000Z',
    klant: { naam: 'Mark de Vries', telefoon: '0612345678', adres: 'Hoofdstraat 1', postcode: '7811 AA', plaats: 'Emmen' },
    auto: { merk: 'Volkswagen', model: 'Golf', kenteken: 'XX99XX', bouwjaar: '2018' },
    inbouwdatum: '2026-12-20', inbouwtijd: '09:00',
    regels: [
      { id: 'r1', omschrijving: 'Mosconi Pico 6|8 DSP', soort: 'dsp', aantal: 1, inkoopCent: 54500, uren: 3, open: true, toebehoren: [{ omschrijving: 'Kabelset', inkoopCent: 4500, aantal: 1 }] },
      { id: 'r2', omschrijving: 'Gladen RS 165.2', soort: 'speakers-voor', aantal: 1, inkoopCent: 23900, uren: 4, toebehoren: [] },
    ] },
  offertes: [
    { id: 'o1', nummer: '2026-010', status: 'verstuurd', datum: '2026-11-20T00:00:00.000Z',
      klant: { naam: 'Sanne Jansen', telefoon: '0611111111' },
      auto: { merk: 'Saab', model: '9-3', kenteken: '92DJHG', bouwjaar: '1999' },
      regels: [{ id: 'a1', omschrijving: 'Composet voor', soort: 'speakers-voor', aantal: 1, vastExclCent: 50000, toebehoren: [] }],
      inbouwdatum: '2026-12-18', inbouwtijd: '09:00',
      facturen: [{ nummer: '2026-F004', soort: 'aanbetaling', inclCent: 18150, datum: '2026-11-21T00:00:00.000Z' }] },
  ],
  sessies: [{ id: 's1', voornaam: 'Mark', kenteken: 'XX99XX', telefoon: '0612345678', datum: '2026-12-10', tijd: '10:00', duurMinuten: 45 }],
  dossiers: [{ sleutel: 'volkswagen-golf', naam: 'Volkswagen Golf VII', vanJaar: '2013', totJaar: '2020', chassis: 'VII', pastVoor: 'Gladen ONE 165', bron: 'eigen werk' }],
  meting: { soort: 'geluid', nummer: '26-003', datum: '2026-12-09', klant: 'Mark de Vries',
    auto: 'Volkswagen Golf', kenteken: 'XX99XX', bouwjaar: '2018',
    meetpositie: 'Oorhoogte bestuurder', systeem: [{ wat: 'DSP', merk: 'Mosconi', type: 'Pico 6|8' }],
    kort: [], accu: { type: 'AGM', metingen: {} }, nazorg: {} },
  rapporten: [{ id: 'rp1', nummer: '26-002', datum: '2026-11-28', soort: 'geluid', klant: 'Sanne Jansen', kenteken: '92DJHG' }],
};

const pagina = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
pagina.on('dialog', (d) => d.accept());
await pagina.route('https://opendata.rdw.nl/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
await pagina.goto(`${basis}/headroom?tab=bedrading`);
await pagina.evaluate((s) => { localStorage.clear(); localStorage.setItem('aue-werkbak-v1', JSON.stringify(s)); }, STAAT);
await pagina.reload();
await pagina.evaluate(() => document.fonts.ready);
await pagina.waitForTimeout(600);

const uit = await pagina.evaluate(() => {
  const inSvg = new Map();
  const buitenSvg = new Map();
  for (const el of document.querySelectorAll('[data-ding]')) {
    const sleutel = el.getAttribute('data-ding');
    const r = el.getBoundingClientRect();
    const maat = { b: Math.round(r.width), h: Math.round(r.height) };
    const doel = el.ownerSVGElement ? inSvg : buitenSvg;
    const eerder = doel.get(sleutel);
    if (!eerder || maat.h > eerder.h) doel.set(sleutel, maat);
  }
  const alleen = [];
  for (const [sleutel, maat] of inSvg) {
    const buiten = buitenSvg.get(sleutel);
    if (!buiten || buiten.h < 40) {
      alleen.push({ sleutel, inTekening: `${maat.b}x${maat.h}`, buiten: buiten ? `${buiten.b}x${buiten.h}` : 'niet in een lijst' });
    }
  }
  return {
    inTekening: inSvg.size, inLijsten: buitenSvg.size,
    alleenKlein: alleen,
    /* Hoe hoog zijn de rijen in de lijst eronder? */
    rijen: [...document.querySelectorAll('.bd-onderdeel summary, .bd-plek-kop, #bd-lengtes label')]
      .filter((e) => e.offsetParent !== null)
      .map((e) => Math.round(e.getBoundingClientRect().height)),
  };
});
console.log(`aanklikbaar in de tekening: ${uit.inTekening}, in lijsten eronder: ${uit.inLijsten}`);
console.log(`rijhoogtes in de lijsten: ${[...new Set(uit.rijen)].sort((a, b) => a - b).join(', ')}`);
console.log(`\nalleen via een klein vlak te bereiken: ${uit.alleenKlein.length}`);
for (const a of uit.alleenKlein.slice(0, 20)) {
  console.log(`  ${a.sleutel.padEnd(34)} tekening ${a.inTekening.padEnd(8)} lijst: ${a.buiten}`);
}
await pagina.close();
await browser.close(); server.close();
