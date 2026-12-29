/**
 * DE INBOUWTIJD — de klant weet vooraf hoe lang hij zijn auto kwijt is.
 *
 * Justus (29-12-2026): alles duurt minimaal twee dagen, en klanten moeten dat
 * van tevoren weten. Deze tests letten erop dat die tijd vanzelf op een nieuwe
 * offerte staat, dat er nooit twee verschillende tijden op één blad staan, en
 * dat de site hetzelfde zegt.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { bouwOfferte } from '../scripts/offerte.mjs';
import { offertePdf } from '../src/lib/headroom/offerte-pdf.js';
import {
  STANDAARD_INBOUWDUUR, inbouwduurVan, inbouwUitleg, inbouwZin, noemtEenDuur,
} from '../src/lib/headroom/inbouwduur.js';
import { PACKAGES } from '../src/data/site.js';

const basis = {
  nummer: '2026-999',
  datum: '2026-12-29',
  klant: { naam: 'Voorbeeld Klant' },
  auto: { merk: 'Ford', model: 'Focus', kenteken: 'AA-123-B' },
  regels: [{ omschrijving: 'The OEM+ Executive', incl: '2195,00', toelichting: 'DSP, speakers en subwoofer.' }],
};

/** De leesbare tekst uit de pdf. */
const tekstVan = (offerte) => Buffer.from(offertePdf(offerte).naarBytes()).toString('latin1');

describe('de inbouwtijd op de offerte', () => {
  test('niets ingevuld: dan staat er minimaal twee werkdagen', () => {
    const offerte = bouwOfferte(basis);
    assert.equal(offerte.inbouwduur, STANDAARD_INBOUWDUUR);
    const tekst = tekstVan(offerte);
    assert.match(tekst, /INBOUWTIJD/);
    assert.match(tekst, /Minimaal twee werkdagen/);
    assert.match(tekst, /ander vervoer/);
  });

  test('een korte klus krijgt zijn eigen tijd, zonder uitleg over vervoer', () => {
    const tekst = tekstVan(bouwOfferte({ ...basis, inbouwduur: 'Een dagdeel' }));
    assert.match(tekst, /Een dagdeel/);
    assert.doesNotMatch(tekst, /Minimaal twee werkdagen|ander vervoer/);
  });

  test('leeg laten mag niet', () => {
    assert.throws(() => bouwOfferte({ ...basis, inbouwduur: ' ' }), /inbouwduur/);
  });

  test('een tweede tijd in de opmerking wordt tegengehouden', () => {
    /* Letterlijk uit offertes die in 2026 de deur uit gingen. */
    for (const opmerking of [
      "De inbouw duurt één werkdag: 's ochtends brengen, aan het eind van de dag ophalen.",
      'De inbouw duurt een halve dag; je kunt erop wachten.',
      'Inbouw in anderhalf tot twee werkdagen.',
      'Klaar in een halve dag.',
      'Je bus staat twee tot drie werkdagen bij ons.',
    ]) {
      assert.ok(noemtEenDuur(opmerking), opmerking);
      assert.throws(() => bouwOfferte({ ...basis, opmerking }), /maar één tijd/);
    }
  });

  test('een datum in de opmerking mag gewoon', () => {
    for (const opmerking of [
      'De inbouw staat gepland op maandag 4 januari 2027.',
      'Voor de inbouw heb ik woensdag 28 en donderdag 29 oktober vrij.',
      'Voordat we bestellen controleren we op jouw kenteken de passing van de speakers.',
    ]) {
      assert.ok(!noemtEenDuur(opmerking), opmerking);
      assert.ok(bouwOfferte({ ...basis, opmerking }).opmerking.includes(opmerking));
    }
  });

  test('een offerte van vóór dit veld verandert niet', () => {
    const oud = bouwOfferte(basis);
    delete oud.inbouwduur;
    assert.equal(inbouwduurVan(oud), '');
    assert.doesNotMatch(tekstVan(oud), /INBOUWTIJD/);
  });

  test('het bericht bij de offerte noemt dezelfde tijd', () => {
    assert.equal(inbouwZin(STANDAARD_INBOUWDUUR), 'Reken voor de inbouw op minimaal twee werkdagen.');
    assert.equal(inbouwZin('Een dagdeel'), 'Reken voor de inbouw op een dagdeel.');
    assert.equal(inbouwZin(''), '');
    assert.equal(inbouwUitleg('Een dagdeel'), '');
  });
});

describe('de site belooft geen kortere inbouwtijd', () => {
  test('de geluidspakketten zeggen minimaal twee werkdagen', () => {
    for (const slug of ['akoestische-basis', 'oem-plus-executive']) {
      assert.match(PACKAGES.find((p) => p.slug === slug).duur, /minimaal twee werkdagen/);
    }
  });

  test('nergens staat nog "één werkdag", "inbouw in één dag" of "halve dag"', () => {
    const map = new URL('../src/data/', import.meta.url);
    const bestanden = [
      'vragen.js', 'dealers.js', 'generiek.js',
      ...readdirSync(new URL('modellen/', map)).map((naam) => `modellen/${naam}`),
    ];
    for (const bestand of bestanden) {
      /* Zonder het commentaar: daar mag de geschiedenis gewoon staan. */
      const tekst = readFileSync(new URL(bestand, map), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      assert.doesNotMatch(tekst, /één werkdag|inbouw in één dag|halve dag/, bestand);
    }
  });
});
