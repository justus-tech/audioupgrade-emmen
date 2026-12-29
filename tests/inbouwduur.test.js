/**
 * DE INBOUWTIJD — de klant weet vooraf hoe lang hij zijn auto kwijt is.
 *
 * Justus (29-12-2026): grote klussen duren minimaal twee dagen en klanten
 * moeten dat van tevoren weten; voor klein werk geldt het nadrukkelijk niet.
 * Deze tests letten erop dat elke offerte een tijd heeft, dat een kleine klus
 * geen twee dagen krijgt, dat er nooit twee tijden op één blad staan, en dat
 * de site hetzelfde zegt.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { bouwOfferte } from '../scripts/offerte.mjs';
import { offertePdf } from '../src/lib/headroom/offerte-pdf.js';
import {
  GROTE_KLUS, duurVoorRegels, inbouwduurVan, inbouwUitleg, inbouwZin, noemtEenDuur,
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
  test('een grote klus krijgt vanzelf minimaal twee werkdagen', () => {
    const offerte = bouwOfferte(basis);
    assert.equal(offerte.inbouwduur, GROTE_KLUS);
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

  test('een klein pakket houdt zijn eigen tijd', () => {
    const met = (omschrijving) => bouwOfferte({ ...basis, regels: [{ omschrijving, incl: '695,00' }] });
    assert.equal(met('Draadloze CarPlay Upgrade').inbouwduur, 'Een dagdeel');
    assert.equal(met('Accu & Voeding').inbouwduur, 'Ongeveer twee uur');
    assert.equal(met('Akoestische Basis').inbouwduur, 'Eén werkdag');
  });

  test('ander werk: dan moet je de tijd zelf opschrijven', () => {
    const los = { ...basis, regels: [{ omschrijving: 'Hoedenplank dempen', incl: '495,00' }] };
    assert.throws(() => bouwOfferte(los), /inbouwduur/);
    assert.throws(() => bouwOfferte({ ...los, inbouwduur: ' ' }), /inbouwduur/);
    assert.equal(bouwOfferte({ ...los, inbouwduur: 'Een halve tot een hele dag' }).inbouwduur,
      'Een halve tot een hele dag');
  });

  test('de grootste klus telt, en bij twijfel wordt er niets geraden', () => {
    const duur = (...namen) => duurVoorRegels(namen.map((omschrijving) => ({ omschrijving })));
    assert.equal(duur('Draadloze CarPlay Upgrade', 'OEM+ Executive, Tesla-uitvoering'), GROTE_KLUS);
    assert.equal(duur('The OEM+ Executive', 'The Reference Edition'), 'Twee tot drie werkdagen');
    /* Twee kleine klussen samen duren langer dan een van de twee. */
    assert.equal(duur('Draadloze CarPlay Upgrade', 'Akoestische Basis'), '');
    assert.equal(duur('Akoestische Basis', 'Subwoofer op maat'), '');
    assert.equal(duur(), '');
    assert.equal(duurVoorRegels(undefined), '');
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
    assert.equal(inbouwZin('Eén werkdag'), 'Reken voor de inbouw op één werkdag.');
    assert.equal(inbouwZin(GROTE_KLUS), 'Reken voor de inbouw op minimaal twee werkdagen.');
    assert.equal(inbouwZin('Een dagdeel'), 'Reken voor de inbouw op een dagdeel.');
    assert.equal(inbouwZin(''), '');
    assert.equal(inbouwUitleg('Een dagdeel'), '');
  });
});

describe('de site belooft geen kortere inbouwtijd', () => {
  const pakket = (slug) => PACKAGES.find((p) => p.slug === slug);

  test('alleen de grote klussen zeggen twee dagen of meer', () => {
    assert.match(pakket('oem-plus-executive').duur, /minimaal twee werkdagen/);
    assert.deepEqual(PACKAGES.filter((p) => p.grooteKlus).map((p) => p.slug),
      ['oem-plus-executive', 'reference-edition', 'competitie-show']);
    for (const p of PACKAGES.filter((x) => !x.grooteKlus)) {
      assert.doesNotMatch(`${p.duur} ${p.inbouwduur ?? ''}`, /twee werkdagen|twee tot drie/, p.slug);
    }
  });

  test('een modelpagina belooft twee dagen alleen bij het grote werk', () => {
    const map = new URL('../src/data/modellen/', import.meta.url);
    for (const naam of readdirSync(map)) {
      const antwoorden = readFileSync(new URL(naam, map), 'utf8').split('\n')
        .filter((r) => /^\s*a: /.test(r) && /twee werkdagen/.test(r));
      for (const antwoord of antwoorden) {
        assert.match(antwoord, /subwoofer|compleet systeem|volledige/i, `${naam}: ${antwoord.trim()}`);
      }
    }
  });

  test('nergens staat nog "inbouw in één dag" of "halve dag"', () => {
    const map = new URL('../src/data/', import.meta.url);
    const bestanden = [
      'vragen.js', 'dealers.js', 'generiek.js',
      ...readdirSync(new URL('modellen/', map)).map((naam) => `modellen/${naam}`),
    ];
    for (const bestand of bestanden) {
      /* Zonder het commentaar: daar mag de geschiedenis gewoon staan. */
      const tekst = readFileSync(new URL(bestand, map), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      assert.doesNotMatch(tekst, /opdrachten één werkdag|inbouw in één dag|halve dag/, bestand);
    }
  });
});
