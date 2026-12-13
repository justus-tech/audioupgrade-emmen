/**
 * DE KLANTENLIJST — welke offertes bij welke klant horen.
 *
 * Gaat dit mis, dan staat Henk twee keer in je lijst, of erger: zie je bij
 * Henk de offerte van een andere Henk. Daarom vooral tests op het samenvoegen.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  kaalNummer, klantSleutels, klantenUit, klantPast, offertePast, tekstPast, zoekKlant,
} from '../src/lib/headroom/klanten.js';

const o = (id, datum, klant, extra = {}) => ({ id, nummer: id, datum, klant, regels: [], ...extra });

describe('de klantenlijst', () => {
  test('een telefoonnummer is hetzelfde, hoe je het ook schrijft', () => {
    /* Het gaat om de gelijkheid, niet om de precieze vorm van de sleutel:
       daarom hier vergelijken en niet één getal uitschrijven. */
    const nl = kaalNummer('06-12345678');
    assert.equal(nl, '31612345678', 'met landnummer erbij');
    assert.equal(kaalNummer('+31 6 1234 5678'), nl);
    assert.equal(kaalNummer('0031612345678'), nl);
    assert.equal(kaalNummer('+31612345678'), nl);
    /* Een vast nummer uit Emmen net zo. */
    assert.equal(kaalNummer('0591-123456'), kaalNummer('+31 591 123456'));
    assert.equal(kaalNummer('1234'), '');
  });

  test('twee Duitse nummers zijn twee klanten en niet één', () => {
    /**
     * WAAROM DEZE TEST BESTAAT
     * De sleutel was "de laatste negen cijfers". Voor Nederland klopt dat,
     * maar een Duits mobiel nummer heeft een netprefix van drie cijfers en
     * daarachter acht. Van +49 151 23456789 bleef alleen "123456789" over, en
     * +49 171 23456789 gaf precies hetzelfde. Emmen ligt een kwartier van de
     * grens en de site staat in het Duits, dus dit is geen randgeval.
     *
     * Nagespeeld: vijf Duitse nummers gaven drie klanten, en bij de
     * samengevoegde stond de omzet van drie mensen opgeteld onder de naam en
     * het nummer van de laatste.
     */
    const nummers = ['+49 151 23456789', '+49 171 23456789', '+49 160 23456789', '+49 176 23456789'];
    const sleutels = nummers.map(kaalNummer);
    assert.equal(new Set(sleutels).size, nummers.length, 'elk nummer hoort zijn eigen sleutel te hebben');

    const regels = [{ omschrijving: 'DSP', vastExclCent: 100000 }];
    const klanten = klantenUit(nummers.map((telefoon, i) => ({
      id: `d${i}`, nummer: `25-10${i}`, datum: `2026-09-0${i + 1}`, status: 'betaald',
      klant: { naam: `Klant ${i}`, telefoon }, regels,
    })));
    assert.equal(klanten.length, nummers.length, 'vier Duitse klanten blijven vier klanten');
    for (const k of klanten) {
      assert.equal(k.offertes.length, 1, `${k.naam} hoort één offerte te hebben`);
      assert.equal(k.omzetCent, 121000, `${k.naam} hoort niet de omzet van een ander te tonen`);
    }
  });

  test('offertes met hetzelfde nummer zijn één klant', () => {
    const k = klantenUit([
      o('a', '2026-01-01', { naam: 'Henk', telefoon: '06-12345678' }),
      o('b', '2026-02-01', { naam: 'Henk de Vries', telefoon: '+31612345678' }),
    ]);
    assert.equal(k.length, 1);
    assert.equal(k[0].offertes.length, 2);
    assert.equal(k[0].naam, 'Henk de Vries', 'de nieuwste naam gaat voor');
    assert.equal(k[0].offertes[0].id, 'b', 'de nieuwste offerte bovenaan');
  });

  test('twee keer Jan met een ander nummer zijn twee mensen', () => {
    const k = klantenUit([
      o('a', '2026-01-01', { naam: 'Jan', telefoon: '0611111111' }),
      o('b', '2026-01-02', { naam: 'Jan', telefoon: '0622222222' }),
    ]);
    assert.equal(k.length, 2);
  });

  test('via een derde: nummer van A bij B, e-mail van B bij C', () => {
    const k = klantenUit([
      o('a', '2026-01-01', { naam: 'Piet', telefoon: '0612345678' }),
      o('b', '2026-01-02', { naam: 'Piet', telefoon: '0612345678', email: 'piet@voorbeeld.nl' }),
      o('c', '2026-01-03', { naam: 'P.', email: 'Piet@Voorbeeld.nl ' }),
    ]);
    assert.equal(k.length, 1);
    assert.equal(k[0].offertes.length, 3);
    assert.equal(k[0].telefoon, '0612345678', 'nummer van een oudere offerte als de nieuwste er geen heeft');
  });

  test('zonder nummer of e-mail telt de naam', () => {
    assert.deepEqual(klantSleutels(o('a', '', { naam: '  Karel  Jansen ' })), ['naam:karel jansen']);
    const k = klantenUit([
      o('a', '2026-01-01', { naam: 'Karel Jansen' }),
      o('b', '2026-01-02', { naam: 'karel jansen' }),
      o('c', '2026-01-03', {}),
    ]);
    assert.equal(k.length, 1, 'een offerte zonder klant komt er niet in');
    assert.equal(k[0].offertes.length, 2);
  });

  test("auto's één keer, op kenteken", () => {
    const k = klantenUit([
      o('a', '2026-01-01', { telefoon: '0612345678' }, { auto: { kenteken: '92-DJH-G', merk: 'Volkswagen', model: 'Golf' } }),
      o('b', '2026-01-02', { telefoon: '0612345678' }, { auto: { kenteken: '92DJHG', merk: 'Volkswagen', model: 'Golf' } }),
    ]);
    assert.equal(k[0].autos.length, 1);
    assert.equal(k[0].autos[0].kenteken, '92DJHG');
  });

  test('omzet telt alleen wat doorging', () => {
    const regel = { id: 'r', soort: 'overig', omschrijving: 'x', aantal: 1, vastExclCent: 10000, inkoopCent: 0, uren: 0 };
    const k = klantenUit([
      o('a', '2026-01-01', { telefoon: '0612345678' }, { status: 'concept', regels: [regel] }),
      o('b', '2026-01-02', { telefoon: '0612345678' }, { status: 'betaald', regels: [regel] }),
    ], {});
    const een = klantenUit([o('b', '2026-01-02', { telefoon: '0612345678' }, { status: 'betaald', regels: [regel] })], {});
    assert.ok(een[0].omzetCent >= 10000, 'een betaalde offerte telt mee');
    assert.equal(k[0].omzetCent, een[0].omzetCent, 'het concept telt niet mee');
  });

  test('de nieuwste klant bovenaan, en terug te vinden op elke sleutel', () => {
    const k = klantenUit([
      o('a', '2026-01-01', { naam: 'Oud', telefoon: '0611111111' }),
      o('b', '2026-05-01', { naam: 'Nieuw', telefoon: '0622222222', email: 'n@v.nl' }),
    ]);
    assert.equal(k[0].naam, 'Nieuw');
    assert.equal(zoekKlant(k, 'mail:n@v.nl').naam, 'Nieuw');
    assert.equal(zoekKlant(k, 'tel:999999999'), null);
  });

  test('zoeken op naam, kenteken, offertenummer en nummer', () => {
    const [k] = klantenUit([
      o('2026-014', '2026-01-01', { naam: 'Henk de Vries', telefoon: '06-12345678' }, { auto: { kenteken: '92DJHG' } }),
    ]);
    assert.ok(klantPast(k, ''));
    assert.ok(klantPast(k, 'henk'));
    assert.ok(klantPast(k, '92-djh-g'));
    assert.ok(klantPast(k, '2026-014'));
    assert.ok(klantPast(k, '+31 6 1234 5678'));
    assert.ok(!klantPast(k, 'piet'));
  });
});

/**
 * ZOEKEN IN DE LIJST MET BEWAARDE OFFERTES.
 *
 * Boven die lijst zit een zoekveld. Dat deed `hooiberg.includes(zoek)` en
 * verder niets; de klantenlijst keek al wél door streepjes en spaties heen en
 * herkende een telefoonnummer. Gemeten in de app met één bewaarde offerte van
 * Mark de Vries, 06 12 34 56 78, kenteken XX99XX, offerte 2026-010, factuur
 * 2026-F004:
 *
 *   wat je intikt       offertelijst   klantenlijst
 *   XX-99-XX                 0              1
 *   xx 99 xx                 0              1
 *   2026 010                 0              1
 *   0612345678               0              1
 *   06 12 34 56 78           0              1
 *   +31612345678             0              1
 *   2026-F004                1              0
 *
 * Een klant belt over zijn factuur of leest zijn kenteken voor zoals het op
 * de plaat staat — met streepjes — en de app zegt dan "0 van de 12 offertes"
 * terwijl die offerte er gewoon staat. Allebei de lijsten gebruiken nu
 * dezelfde regel, dus wat de ene vindt, vindt de andere ook.
 */
describe('zoeken in je offertes', () => {
  const OFFERTE = {
    id: 'o1', nummer: '2026-010', status: 'verstuurd', datum: '2026-11-20T00:00:00.000Z',
    klant: { naam: 'Mark de Vries', telefoon: '06 12 34 56 78', email: 'mark@example.nl' },
    auto: { merk: 'Volkswagen', model: 'Golf', kenteken: 'XX99XX', bouwjaar: '2018' },
    regels: [{ id: 'r1', omschrijving: 'Composet voor', aantal: 1, vastExclCent: 50000, toebehoren: [] }],
    facturen: [{ nummer: '2026-F004', soort: 'aanbetaling', inclCent: 18150 }],
  };

  test('een kenteken vind je ook zoals het op de plaat staat', () => {
    for (const zoek of ['XX99XX', 'xx99xx', 'XX-99-XX', 'xx 99 xx', 'xx-99-xx']) {
      assert.ok(offertePast(OFFERTE, zoek), `"${zoek}" vindt de offerte niet`);
    }
  });

  test('een offerte- of factuurnummer met en zonder streepje', () => {
    for (const zoek of ['2026-010', '2026 010', '2026010', '2026-F004', '2026f004', '2026 F004']) {
      assert.ok(offertePast(OFFERTE, zoek), `"${zoek}" vindt de offerte niet`);
    }
  });

  test('en het telefoonnummer, hoe je het ook opschrijft', () => {
    for (const zoek of ['0612345678', '06 12 34 56 78', '06-12345678', '+31612345678', '0031612345678']) {
      assert.ok(offertePast(OFFERTE, zoek), `"${zoek}" vindt de offerte niet`);
    }
  });

  test('de naam, het merk en het model gewoon ook', () => {
    for (const zoek of ['Mark', 'mark de vries', 'Golf', 'volkswagen golf', 'mark@example.nl']) {
      assert.ok(offertePast(OFFERTE, zoek), `"${zoek}" vindt de offerte niet`);
    }
  });

  test('wat er niet bij hoort, vind je niet', () => {
    /**
     * De tegenhanger, en die is hier het belangrijkst. Door streepjes en
     * spaties weg te laten wordt er ruimer gezocht; zou dat te ruim worden,
     * dan krijg je bij elke zoekopdracht je hele lijst terug en is het veld
     * waardeloos.
     */
    for (const zoek of ['ZZ11ZZ', 'zz-11-zz', 'piet', '2026-011', '2027', 'Saab',
                        '0611111111', '+31611111111', 'piet@example.nl']) {
      assert.ok(!offertePast(OFFERTE, zoek), `"${zoek}" vindt ten onrechte wél iets`);
    }
  });

  test('een leeg zoekveld laat alles staan', () => {
    for (const zoek of ['', '   ', null, undefined]) {
      assert.ok(offertePast(OFFERTE, zoek), 'een leeg zoekveld verbergt je offertes');
    }
  });

  test('een offerte zonder klant of auto laat het zoeken niet omvallen', () => {
    /* Zulke offertes kunnen uit een oudere reservekopie komen. */
    for (const kapot of [{}, { nummer: '2026-011' }, { klant: null, auto: null, facturen: null },
                         { klant: 'tekst', auto: 3, facturen: 'nee' }, null, undefined]) {
      assert.doesNotThrow(() => offertePast(kapot, 'mark'), `${JSON.stringify(kapot)} laat het zoeken omvallen`);
    }
    assert.ok(offertePast({ nummer: '2026-011' }, '2026 011'));
  });

  test('de klantenlijst vindt nu ook een factuurnummer', () => {
    /* Die kon je er eerst niet mee terugvinden, terwijl een klant juist
       daarover belt. */
    const klanten = klantenUit([OFFERTE], {});
    assert.equal(klanten.length, 1);
    assert.ok(klantPast(klanten[0], '2026-F004'), 'het factuurnummer vindt de klant niet');
    assert.ok(klantPast(klanten[0], '2026f004'));
    assert.ok(klantPast(klanten[0], 'XX-99-XX'), 'het kenteken met streepjes vindt de klant niet');
    assert.ok(!klantPast(klanten[0], '2026-F005'), 'een ander factuurnummer vindt hem wél');
  });
});

/**
 * ZOEKEN IN DE CATALOGUS — EEN ARTIKELNUMMER TIKT NIEMAND TWEE KEER HETZELFDE.
 *
 * Boven het zoekveld in de catalogus staat "naam, merk of artikelnummer", en
 * datzelfde veld zit op het tabblad Offerte waarmee je een onderdeel op een
 * offerte zet. Het deed `.includes(zoek)` en verder niets. Gemeten in de app
 * met Alpine ILX-F905D, JL Audio 010-03032-00 en Mosconi PICO6-8:
 *
 *   ILX-F905D      1 gevonden        ILXF905D        0
 *   010-03032-00   1 gevonden        0100303200      0
 *   PICO6-8        1 gevonden        pico68          0
 *
 * Een leverancier drukt zijn nummers met streepjes af, de volgende zonder, en
 * jij tikt wat je voor je ziet. Alle vier de zoekvelden in de app gebruiken
 * nu dezelfde regel.
 */
describe('zoeken op een artikelnummer', () => {
  const tekstVan = (o) => [o.omschrijving, o.merk, o.artikelnummer, o.leverancier].filter(Boolean).join(' ');
  const ALPINE = tekstVan({ omschrijving: 'Alpine iLX-F905D', merk: 'Alpine', artikelnummer: 'ILX-F905D', leverancier: 'Alpine' });
  const JL = tekstVan({ omschrijving: 'JL Audio 13W7AE-D1.5', merk: 'JL Audio', artikelnummer: '010-03032-00', leverancier: 'JL Audio' });
  const MOSCONI = tekstVan({ omschrijving: 'Mosconi Pico 6|8 DSP', merk: 'Mosconi', artikelnummer: 'PICO6-8', leverancier: 'Gladen' });

  test('met en zonder streepjes vind je hetzelfde onderdeel', () => {
    for (const zoek of ['ILX-F905D', 'ilx-f905d', 'ILXF905D', 'ilx f905d', 'ilxf905d']) {
      assert.ok(tekstPast(ALPINE, zoek), `"${zoek}" vindt de Alpine niet`);
    }
    for (const zoek of ['010-03032-00', '0100303200', '01003032 00']) {
      assert.ok(tekstPast(JL, zoek), `"${zoek}" vindt de JL Audio niet`);
    }
    for (const zoek of ['PICO6-8', 'pico68', 'pico 6 8']) {
      assert.ok(tekstPast(MOSCONI, zoek), `"${zoek}" vindt de Mosconi niet`);
    }
  });

  test('en je vindt er niet het halve magazijn mee', () => {
    /* De tegenhanger. Streepjes weglaten maakt het zoeken ruimer; te ruim en
       je krijgt bij elke zoekopdracht je hele catalogus terug. */
    for (const zoek of ['ILX-F905D', 'ilxf905d', 'alpine']) {
      assert.ok(!tekstPast(JL, zoek), `"${zoek}" vindt ten onrechte de JL Audio`);
      assert.ok(!tekstPast(MOSCONI, zoek), `"${zoek}" vindt ten onrechte de Mosconi`);
    }
    for (const zoek of ['pico68', 'mosconi', 'gladen']) {
      assert.ok(!tekstPast(ALPINE, zoek), `"${zoek}" vindt ten onrechte de Alpine`);
    }
  });

  test('op merk en leverancier zoeken blijft gewoon werken', () => {
    assert.ok(tekstPast(ALPINE, 'Alpine'));
    assert.ok(tekstPast(MOSCONI, 'Gladen'), 'op leverancier vind je hem niet');
    assert.ok(tekstPast(JL, 'JL Audio'));
    assert.ok(tekstPast(JL, 'jl audio'));
  });

  test('een leeg zoekveld laat de hele lijst staan', () => {
    for (const zoek of ['', '   ', null, undefined]) {
      assert.ok(tekstPast(ALPINE, zoek));
      assert.ok(tekstPast(JL, zoek));
    }
  });

  test('een onderdeel zonder naam of nummer laat het zoeken niet omvallen', () => {
    for (const tekst of ['', null, undefined, 0]) {
      assert.doesNotThrow(() => tekstPast(tekst, 'alpine'));
      assert.ok(!tekstPast(tekst, 'alpine'));
    }
  });
});
