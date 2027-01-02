/**
 * HEADROOM — de offerte-app.
 *
 * Twee dingen moeten hier altijd kloppen, en allebei om geld.
 *
 *   1. De rekensom. Een fout van een cent per regel valt niemand op tot een
 *      klant zijn factuur naast de offerte legt.
 *   2. Wat er NIET op de pdf staat. Inkoopprijzen, marges en het uurtarief
 *      zijn van Justus. Belanden die op een offerte, dan weet een klant —
 *      of een concurrent — precies wat hij verdient. Die test staat
 *      onderaan en is de belangrijkste van dit bestand.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { qrSvg } from '../src/lib/qr.js';
import { fileURLToPath } from 'node:url';
import {
  euro, naarCent, getalOfNiets, regelPrijs, totalen, marge, offertenummer, datumNl, geldigTot,
  stuklijst, soortenIn, aanbetaling, eindafrekening, kortingNaarExcl, factuurnummer,
  STANDAARD_INSTELLINGEN, SOORTEN, BTW_PCT, btwVan, datumVeld, toebehorenVan, jaarwissel,
  nummerOfNiets, tekstOfNiets, alBetaaldVan, alGefactureerdVan,
  verschovenOffertes,
  geoffreerdVerschil,
} from '../src/lib/headroom/rekenen.js';
import { nieuwPdf, naarPdfTekens, breedteVan, breekAf, A4 } from '../src/lib/headroom/pdf.js';
import { ONDERGRENS } from '../src/lib/headroom/opmaak.js';
import { offertePdf, pdfBestandsnaam } from '../src/lib/headroom/offerte-pdf.js';
import { werkbonPdf, werkbonBestandsnaam } from '../src/lib/headroom/werkbon.js';
import { factuurPdf, factuurBestandsnaam } from '../src/lib/headroom/factuur.js';
import { blokkenVoor, stappenlijst, WERKBLOKKEN } from '../src/lib/headroom/stappen.js';
import {
  kernpunten, volledigeVoorwaarden, annuleertermijn, zonderOpmaak,
} from '../src/lib/headroom/voorwaarden.js';
import {
  agenda, agendaItem, bestelUiterlijk, dagenTussen, opMiddernacht, hoeLangNog, drukkeDagen,
  urenVanItem,
  icsVoorKlus, icsBestandsnaam, icsTekst, vouwOp, ontvouw, werkBlok,
  googleAgendaLink, googleLinksVoorKlus, googleEmbedUrl,
} from '../src/lib/headroom/agenda.js';
import { voorbereiding, voorbereidingMetWaarom, WEEK } from '../src/lib/headroom/voorbereiding.js';
import {
  bevestiging, datumVoluit, icsLuistersessie, luistersessieBestandsnaam,
  luistersessieItems, whatsappBericht, googleLinkLuistersessie,
} from '../src/lib/headroom/luistersessie.js';
import { SITE, ADRES } from '../src/data/site.js';
import { kaalNummer, klantenUit } from '../src/lib/headroom/klanten.js';
import { herroepingPdf, herroepingBestandsnaam, hoortErBij } from '../src/lib/headroom/herroeping.js';
import { planUitOfferte, bouwPlan, bedradingHtml, HOOFDZEKERING_DOEL_CM, HOOFDZEKERING_MAX_CM } from '../src/lib/headroom/bedrading.js';
import { autoNaam } from '../src/lib/headroom/autos.js';
import {
  RAPPORT_SOORTEN, ACCU_METINGEN, KORTE_PUNTEN, NAZORG_TIPS, MEETKOP,
  leegRapport, rapportnummer, rapportenVoor, ontbreekt, meetrapportHtml,
  meetrapportBestandsnaam, SYSTEEM_MAX,
} from '../src/lib/headroom/meetrapport.js';
import {
  DOSSIER_VELDEN, autoSleutel, zoekDossier, dossierStand, leegDossier, dossierNaam,
  sleutelUitNaam, sleutelsVoor,
} from '../src/lib/headroom/autos.js';
import { MODELS } from '../src/data/models.js';
import { TABBLADEN } from '../src/data/app.js';
import { BRAND } from '../src/data/brand.js';
import {
  rapport, periodes, telDatum, soortNaam, rapportPdf, rapportBestandsnaam,
  openstaandeFacturen,
} from '../src/lib/headroom/rapport.js';

const INST = { ...STANDAARD_INSTELLINGEN, uurtariefCent: 7500, margePct: 60, btwPct: 21 };

describe('bedragen lezen en schrijven', () => {
  test('centen worden nette euro\'s', () => {
    assert.equal(euro(69500), '€ 695,00');
    assert.equal(euro(0), '€ 0,00');
    assert.equal(euro(5), '€ 0,05');
    assert.equal(euro(123456789), '€ 1.234.567,89');
    assert.equal(euro(-1250), '-€ 12,50');
  });

  test('ingetypte bedragen worden goed gelezen', () => {
    // Alle vormen die iemand op een telefoon intypt moeten hetzelfde opleveren.
    assert.equal(naarCent('1.234,56'), 123456);
    assert.equal(naarCent('1,234.56'), 123456);
    assert.equal(naarCent('1234,56'), 123456);
    assert.equal(naarCent(1234.56), 123456);
  });

  test('"€ 89,-" is negenentachtig euro en geen nul', () => {
    // Het streepje betekent "en nul cent". Werd dat als minteken gelezen,
    // dan kwam er NaN uit en stond er stilletjes € 0,00 op de offerte.
    assert.equal(naarCent('€ 89,-'), 8900);
    assert.equal(naarCent('89,-'), 8900);
  });

  test('de Nederlandse schrijfwijze zonder centen is een duizendtal', () => {
    /**
     * EEN PUNT MET DRIE CIJFERS ERACHTER IS GEEN DECIMAALTEKEN.
     *
     * De punt werd altijd als decimaalteken gelezen. Dat gaat goed bij
     * "12.50" en mis bij een bedrag dat je van de site van een leverancier
     * plakt. Nagemeten in de app, in het prijsveld van een offerteregel:
     *
     *   getypt      werd        hoort te zijn
     *   1.095       € 1,10      € 1.095,00
     *   € 1.095     € 1,10      € 1.095,00
     *   2.500       € 2,50      € 2.500,00
     *   1.234.567   € 0,00      € 1.234.567,00   (Number() las er NaN in)
     *
     * In een ingelezen prijslijst is het erger: daar zie je het bedrag niet
     * staan, en er kwam geen melding omdat er wél een getal was gelezen.
     */
    assert.equal(naarCent('1.095'), 109500);
    assert.equal(naarCent('€ 1.095'), 109500);
    assert.equal(naarCent('2.500'), 250000);
    assert.equal(naarCent('1.234'), 123400);
    assert.equal(naarCent('1.234.567'), 123456700);
    assert.equal(naarCent('-1.500'), -150000);
    /* En de Nederlandse schrijfwijzen van hetzelfde bedrag komen uit op
       hetzelfde aantal centen. */
    for (const vorm of ['1.095', '1.095,00', '1095', '1095,00', '€ 1.095,-']) {
      assert.equal(naarCent(vorm), 109500, `${vorm} werd iets anders`);
    }
  });

  test('een punt met twee cijfers erachter blijft het decimaalteken', () => {
    /**
     * De tegenhanger van de test hierboven. Zonder deze zou "alle punten
     * eruit" ook groen staan, en dan wordt € 12,50 opeens € 1.250,00 —
     * precies de fout die we net hebben weggehaald, maar andersom.
     */
    assert.equal(naarCent('12.50'), 1250);
    assert.equal(naarCent('0.75'), 75);
    assert.equal(naarCent('1.5'), 150);
    assert.equal(naarCent('1234.56'), 123456);
    assert.equal(naarCent('1.2345'), 123);
    assert.equal(naarCent('1.234,56'), 123456);
    assert.equal(naarCent('1,234.56'), 123456);
  });

  test('onzin levert nul op in plaats van een foutmelding', () => {
    for (const invoer of ['', '   ', 'abc', null, undefined]) {
      assert.equal(naarCent(invoer), 0);
    }
  });

  test('getalOfNiets zegt het verschil tussen nul en niets', () => {
    /**
     * WAAROM DIT VERSCHIL BESTAAT
     * Bij een bedrag mag een leeg veld 0 worden: een offerteregel van nul
     * euro bestaat. Bij een instélling is 0 juist het gevaarlijkste antwoord
     * dat er is — een btw-tarief van 0 levert facturen zonder btw op, en een
     * marge van 0 verkoopt alles voor de inkoopprijs. Daarom moet er een
     * manier zijn om "ik kon er geen getal in lezen" terug te geven.
     */
    assert.equal(getalOfNiets('0'), 0, 'een nul die er staat is een nul');
    assert.equal(getalOfNiets(0), 0);
    for (const niets of ['', '   ', 'abc', 'eenentwintig', null, undefined, NaN, '%', '-']) {
      assert.equal(getalOfNiets(niets), null, `${JSON.stringify(niets)} is geen getal`);
    }
    /* Zo typen mensen een percentage en een bedrag echt. */
    assert.equal(getalOfNiets('21%'), 21);
    assert.equal(getalOfNiets('60 %'), 60);
    assert.equal(getalOfNiets('€ 75,00'), 75);
    assert.equal(getalOfNiets('1.234,56'), 1234.56);
    assert.equal(getalOfNiets('1,234.56'), 1234.56);
    assert.equal(getalOfNiets('9,5'), 9.5);
  });

  test('zonder btw-tarief wordt gerekend met het standaardtarief', () => {
    /**
     * Hier stond `Number(inst.btwPct) ?? BTW_PCT`. Die terugval kon nooit
     * werken: `??` vangt alleen null en undefined, en `Number()` geeft NaN.
     * Instellingen zonder btw-tarief maakten dus elk bedrag NaN, en dan staat
     * er op de factuur "NaN" in plaats van een bedrag.
     *
     * Een 0 die er bewust staat blijft wél 0: 0% btw bestaat.
     */
    const regels = [{ vastExclCent: 100000 }];
    const verwacht = Math.round(100000 * (1 + BTW_PCT / 100));

    for (const inst of [
      { uurtariefCent: 7500 },
      { ...STANDAARD_INSTELLINGEN, btwPct: null },
      { ...STANDAARD_INSTELLINGEN, btwPct: '' },
      { ...STANDAARD_INSTELLINGEN, btwPct: 'eenentwintig' },
    ]) {
      const t = totalen(regels, inst);
      assert.ok(Number.isFinite(t.inclCent), `${JSON.stringify(inst.btwPct)} geeft geen getal`);
      assert.equal(t.inclCent, verwacht);
      /* En de facturen rekenen met hetzelfde tarief. */
      const a = aanbetaling(regels, inst, 30);
      const e = eindafrekening(regels, inst, 0, a.inclCent);
      assert.ok(Number.isFinite(a.inclCent) && Number.isFinite(e.teBetalenInclCent));
      assert.equal(a.inclCent + e.teBetalenInclCent, verwacht, 'de facturen samen zijn het totaal');
    }

    /* 0% btw blijft 0% btw. */
    const nul = totalen(regels, { ...STANDAARD_INSTELLINGEN, btwPct: 0 });
    assert.equal(nul.btwCent, 0);
    assert.equal(nul.inclCent, 100000);
  });
});

describe('een regel doorrekenen', () => {
  const composet = { omschrijving: 'Composet voor', inkoopCent: 20000, margePct: 60, uren: 2 };

  test('onderdeel met marge plus montage-uren', () => {
    const p = regelPrijs(composet, INST);
    assert.equal(p.perStukExcl, 32000 + 15000, '200 + 60% = 320, plus 2 uur à 75 = 150');
    assert.equal(p.exclCent, 47000);
    assert.equal(p.btwCent, 9870);
    assert.equal(p.inclCent, 56870);
  });

  test('het aantal vermenigvuldigt alles', () => {
    const p = regelPrijs({ ...composet, aantal: 3 }, INST);
    assert.equal(p.exclCent, 47000 * 3);
    assert.equal(p.kostprijsCent, 20000 * 3);
    assert.equal(p.urenTotaal, 6);
  });

  test('een aantal van nul of min kan niet bestaan', () => {
    assert.equal(regelPrijs({ ...composet, aantal: 0 }, INST).aantal, 1);
    assert.equal(regelPrijs({ ...composet, aantal: -4 }, INST).aantal, 1);
  });

  test('zonder eigen marge geldt de marge uit de instellingen', () => {
    const zonder = regelPrijs({ inkoopCent: 10000 }, INST);
    assert.equal(zonder.perStukExcl, 16000);
  });

  test('een marge van 0% mag, en is niet hetzelfde als geen marge', () => {
    // Zou 0 hier als "niets ingevuld" gelden, dan kreeg een onderdeel dat
    // bewust zonder opslag gaat er stilletjes 60% bij.
    assert.equal(regelPrijs({ inkoopCent: 10000, margePct: 0 }, INST).perStukExcl, 10000);
  });

  test('een vaste prijs overrulet de rekensom', () => {
    // Zo staan de pakketten van de site erin: die hebben hun prijs al.
    const p = regelPrijs({ vastExclCent: 57438, inkoopCent: 22000, uren: 9 }, INST);
    assert.equal(p.exclCent, 57438);
    assert.equal(p.kostprijsCent, 22000, 'de inkoop telt nog wel mee voor de marge');
  });

  test('een pakketprijs van de site komt precies weer uit', () => {
    // € 695,00 inclusief btw moet na het rekenen weer € 695,00 zijn.
    const exclCent = Math.round(69500 / 1.21);
    assert.equal(regelPrijs({ vastExclCent: exclCent }, INST).inclCent, 69500);
  });
});

describe('de offerte bij elkaar', () => {
  const regels = [
    { vastExclCent: 57438, inkoopCent: 22000 },
    { inkoopCent: 24000, margePct: 60, uren: 3 },
  ];

  test('de totalen tellen op zoals de regels', () => {
    const t = totalen(regels, INST);
    const som = regels.reduce((n, r) => n + regelPrijs(r, INST).exclCent, 0);
    assert.equal(t.exclCent, som);
    assert.equal(t.inclCent, t.exclCent + t.btwCent);
  });

  test('het totaal wijkt geen cent af van de regels bij elkaar', () => {
    // De reden dat er in centen gerekend wordt. Met kommagetallen loopt dit
    // na een stuk of tien regels mis.
    const veel = Array.from({ length: 17 }, () => ({ inkoopCent: 3333, margePct: 33, uren: 0.7 }));
    const t = totalen(veel, INST);
    const perRegel = veel.reduce((n, r) => n + regelPrijs(r, INST).inclCent, 0);
    assert.equal(t.inclCent, perRegel);
  });

  test('de marge is de marge op de verkoopprijs', () => {
    const m = marge([{ inkoopCent: 10000, margePct: 100, uren: 0 }], INST);
    assert.equal(m.omzetCent, 20000);
    assert.equal(m.kostprijsCent, 10000);
    assert.equal(m.margeCent, 10000);
    // 100% opslag is 50% marge. Die twee door elkaar halen kost geld.
    assert.equal(Math.round(m.margePct), 50);
  });

  test('een lege offerte rekent niet stuk', () => {
    const m = marge([], INST);
    assert.equal(m.omzetCent, 0);
    assert.equal(m.margePct, 0);
  });
});

describe('nummers en datums', () => {
  test('het offertenummer heeft het jaar en drie cijfers', () => {
    assert.equal(offertenummer(14, new Date('2026-09-15')), '2026-014');
    assert.equal(offertenummer(1, new Date('2026-01-02')), '2026-001');
    assert.equal(offertenummer(999, new Date('2027-01-02')), '2027-999');
  });

  test('datums staan zoals iedereen ze in Nederland leest', () => {
    assert.equal(datumNl(new Date('2026-09-15')), '15-09-2026');
  });

  test('een kapotte datum levert niets op, geen NaN-NaN-NaN', () => {
    // Dat stond anders zo op een offerte die naar een klant gaat.
    assert.equal(datumNl('geen datum'), '');
    assert.equal(datumNl(undefined) !== '', true, 'zonder datum hoort vandaag te zijn');
  });

  test('de geldigheid telt de dagen er netjes bij op', () => {
    assert.equal(datumNl(geldigTot(new Date('2026-09-15'), 30)), '15-10-2026');
    // Ook over een maandgrens en een jaargrens heen.
    assert.equal(datumNl(geldigTot(new Date('2026-12-20'), 30)), '19-01-2027');
  });
});

/**
 * DE JAARWISSEL.
 *
 * Het nummer begint met het jaartal, maar de teller loopt door. Was de laatste
 * offerte van 2026 dus 2026-014, dan wordt de eerste van 2027 niet 2027-001
 * maar 2027-015. Allebei mag — een doorlopende reeks is toegestaan — maar je
 * moet het weten vóórdat de offerte bij de klant ligt.
 *
 * jaarwissel() zegt alleen DÁT er iets te kiezen valt, en wat er bij allebei
 * de keuzes uit komt. Hij verandert zelf geen enkel nummer.
 */
describe('de melding bij de jaarwissel', () => {
  const STAAT = {
    instellingen: { volgnummer: 15, factuurVolgnummer: 7 },
    offertes: [
      { nummer: '2026-014', facturen: [{ nummer: '2026-F006' }] },
      /* Opslag van vóór de facturenlijst: één los veld. */
      { nummer: '2026-013', factuur: { nummer: '2026-F005' } },
    ],
  };

  test('zegt niets zolang het nog hetzelfde jaar is', () => {
    assert.equal(jaarwissel(STAAT, new Date(2026, 11, 31, 23, 59)), null);
  });

  test('en ook niet als er nog nooit een nummer vergeven is', () => {
    assert.equal(jaarwissel({ instellingen: {}, offertes: [] }, new Date(2027, 0, 2)), null);
    assert.equal(jaarwissel({}, new Date(2027, 0, 2)), null);
  });

  test('meldt bij het nieuwe jaar wat er gebeurt als je niets doet', () => {
    const w = jaarwissel(STAAT, new Date(2027, 0, 2));
    assert.equal(w.vorigJaar, 2026);
    assert.equal(w.jaarNu, 2027);
    assert.equal(w.laatsteOfferte, '2026-014');
    assert.equal(w.laatsteFactuur, '2026-F006', 'de oude losse factuur telt ook mee');
    assert.equal(w.volgendeOfferte, '2027-015');
    assert.equal(w.volgendeFactuur, '2027-F007');
  });

  test('en wat eruit komt als je de teller op 1 zet', () => {
    const w = jaarwissel(STAAT, new Date(2027, 0, 2));
    assert.equal(w.bijTellerEen.offerte, '2027-001');
    assert.equal(w.bijTellerEen.factuur, '2027-F001');
  });

  test('blijft staan zolang er nog geen nummer van dit jaar vergeven is', () => {
    /* Halverwege januari, nog niets nieuws uitgeschreven: nog steeds melden. */
    assert.notEqual(jaarwissel(STAAT, new Date(2027, 0, 20)), null);
  });

  test('en verdwijnt zodra er een nummer van dit jaar staat', () => {
    const metNieuw = {
      ...STAAT,
      offertes: [...STAAT.offertes, { nummer: '2027-015', facturen: [] }],
    };
    assert.equal(jaarwissel(metNieuw, new Date(2027, 0, 20)), null);
  });

  test('trekt zich niets aan van een nummer dat geen nummer is', () => {
    const rommel = {
      instellingen: { volgnummer: 3, factuurVolgnummer: 2 },
      offertes: [
        { nummer: 'concept' }, { nummer: null }, { nummer: '26-14' },
        { nummer: '2026-014', facturen: [{ nummer: 'nog niet' }, null] },
      ],
    };
    const w = jaarwissel(rommel, new Date(2027, 0, 2));
    assert.equal(w.laatsteOfferte, '2026-014');
    assert.equal(w.laatsteFactuur, null, 'er is geen geldig factuurnummer');
    assert.equal(w.volgendeFactuur, '2027-F002');
  });

  test('neemt het hoogste nummer, niet het laatste in de lijst', () => {
    const doorElkaar = {
      instellingen: { volgnummer: 9, factuurVolgnummer: 4 },
      offertes: [
        { nummer: '2025-100' }, { nummer: '2026-008' }, { nummer: '2026-002' },
      ],
    };
    const w = jaarwissel(doorElkaar, new Date(2027, 0, 5));
    assert.equal(w.laatsteOfferte, '2026-008');
    assert.equal(w.vorigJaar, 2026);
  });

  test('een jaar overslaan werkt ook', () => {
    /* Een half jaar niets gefactureerd en dan weer beginnen. */
    const w = jaarwissel(STAAT, new Date(2028, 2, 1));
    assert.equal(w.vorigJaar, 2026);
    assert.equal(w.volgendeOfferte, '2028-015');
  });
});

/**
 * GEEN "UNDEFINED" OP PAPIER.
 *
 * In de documenten stond overal `Nr. ${nummer}`. Ontbreekt dat nummer, dan
 * maakt JavaScript daar de letterlijke tekst "Nr. undefined" van — boven aan
 * de offerte, op de werkbon, en op de factuur in de regel waar de klant leest
 * waarvoor hij betaalt: "Aanbetaling 30% op offerte undefined".
 *
 * Uit de app zelf komt altijd een nummer. Maar het opschonen bij het laden
 * garandeert het niet, dus een teruggezette reservekopie of een bestand dat
 * met de hand is aangepast kan een offerte zonder nummer bevatten. De datum
 * had deze bescherming al (datumNl geeft niets bij een kapotte datum), het
 * nummer niet.
 */
/**
 * EEN BEDRAG DAT GEEN BEDRAG MEER IS.
 *
 * euro() zette alles om wat erin kwam. Werd een bedrag oneindig — bijvoorbeeld
 * doordat er in het urenveld een IBAN of telefoonnummer is geplakt en dat maal
 * het uurtarief gaat — dan kwam er "€ Infinity,NaN" op de offerte te staan. En
 * bleef het eindig maar werd het gigantisch, dan gingen de punten voor de
 * duizendtallen dwars door de wetenschappelijke notatie heen:
 * "€ 1.5.595.555.555.555.554e+21,76".
 */
describe('een bedrag dat geen bedrag meer is', () => {
  const STREEP = '€ —';

  test('oneindig en NaN-achtige bedragen worden een streepje', () => {
    assert.equal(euro(Infinity), STREEP);
    assert.equal(euro(-Infinity), STREEP);
    assert.equal(euro(1e308), STREEP, 'eindig maar niet in centen te tellen');
    assert.equal(euro(1.5595e21), STREEP, 'hier kwam de wetenschappelijke notatie doorheen');
    assert.equal(euro(Number.MAX_SAFE_INTEGER + 1000), STREEP);
  });

  test('en er komt nooit rommel uit', () => {
    for (const v of [Infinity, -Infinity, NaN, 1e308, 1.5595e21, '1e400', null, undefined, {}, []]) {
      assert.doesNotMatch(euro(v), /Infinity|NaN|undefined|e\+\d/, `euro(${JSON.stringify(v)}) = ${euro(v)}`);
    }
  });

  /* De tegenhangers: een leeg veld bleef altijd € 0,00, en dat hoort zo te
     blijven — een regel van nul euro bestaat. */
  test('een leeg of ontbrekend bedrag blijft gewoon nul', () => {
    for (const v of [0, null, undefined, NaN, '', '   ']) {
      assert.equal(euro(v), '€ 0,00', `euro(${JSON.stringify(v)}) hoort € 0,00 te zijn`);
    }
  });

  test('en een gewoon bedrag verandert niet', () => {
    assert.equal(euro(69500), '€ 695,00');
    assert.equal(euro(123456789), '€ 1.234.567,89');
    assert.equal(euro(-1234), '-€ 12,34');
    assert.equal(euro(Number.MAX_SAFE_INTEGER), '€ 90.071.992.547.409,91', 'de grens zelf telt nog mee');
  });

  test('een offerte met een onmogelijk aantal uren zet geen Infinity op papier', () => {
    const offerte = {
      id: 'o1', nummer: '2026-014', datum: '2026-12-01',
      klant: { naam: 'Mark de Vries' }, auto: { kenteken: 'XX99XX' },
      regels: [{ id: 'r1', omschrijving: 'Montage', aantal: 1, uren: Infinity }],
    };
    for (const doc of [offertePdf(offerte, INST), factuurPdf(offerte, INST)]) {
      const pdf = Buffer.from(doc.naarBytes()).toString('latin1');
      const fout = [...pdf.matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]).filter((t) => /Infinity|NaN/.test(t));
      assert.deepEqual(fout, [], `dit staat op het blad: ${fout.join(' | ')}`);
    }
  });
});

/**
 * EEN VELD DAT GEEN TEKST OF GETAL IS.
 *
 * De vangnetten in de documenten (`regel.omschrijving || 'Werkzaamheden'` en
 * `.filter(Boolean)` om de klantgegevens) kijken alleen of er íéts staat. Een
 * object is íéts, dus het vangnet sloeg over en String() maakte er
 * "[object Object]" van — midden op de offerte, de werkbon, de factuur en het
 * herroepingsformulier. Met tekstOfNiets() ervoor valt het veld leeg en doet
 * het vangnet dat er al was weer gewoon zijn werk.
 */
describe('een veld dat geen tekst of getal is', () => {
  const basis = () => ({
    id: 'o1', nummer: '2026-014', datum: '2026-12-01', status: 'aanbetaald',
    klant: { naam: 'Mark de Vries', telefoon: '06-12345678' },
    auto: { kenteken: 'XX99XX', merk: 'Volkswagen', model: 'Golf' },
    regels: [{ id: 'r1', omschrijving: 'Alpine iLX-F905D', aantal: 1, inkoopCent: 64900, margePct: 58, uren: 3, toebehoren: [] }],
  });

  const opPapier = (doc) => {
    const pdf = Buffer.from(doc.naarBytes()).toString('latin1');
    return [...pdf.matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]);
  };

  const ALLE = [
    ['de offerte', (o) => offertePdf(o, INST)],
    ['de werkbon', (o) => werkbonPdf(o, null)],
    ['de factuur', (o) => factuurPdf(o, INST)],
    ['het herroepingsformulier', (o) => herroepingPdf(o, INST)],
  ];

  for (const [waar, veld, zet] of [
    ['de naam', 'een object', (o) => { o.klant.naam = { voor: 'Mark', achter: 'de Vries' }; }],
    ['de naam', 'een lijst', (o) => { o.klant.naam = ['Mark', 'de Vries']; }],
    ['het bedrijf', 'een object', (o) => { o.klant.bedrijf = { naam: 'Garage Jansen' }; }],
    ['de omschrijving', 'een object', (o) => { o.regels[0].omschrijving = { tekst: 'Alpine' }; }],
    ['het nummer', 'een object', (o) => { o.nummer = { jaar: 2026, nr: 14 }; }],
  ]) {
    for (const [soort, maak] of ALLE) {
      test(`${soort}: ${waar} als ${veld} geeft geen [object Object]`, () => {
        const offerte = basis();
        zet(offerte);
        const doc = maak(offerte);
        if (!doc) return;
        const fout = opPapier(doc).filter((t) => /\[object|undefined|NaN/.test(t));
        assert.deepEqual(fout, [], `dit staat op het blad: ${fout.join(' | ')}`);
      });
    }
  }

  test('en het vangnet dat er al was doet weer zijn werk', () => {
    const offerte = basis();
    offerte.regels[0].omschrijving = { tekst: 'Alpine' };
    const tekst = opPapier(offertePdf(offerte, INST)).join(' ');
    assert.match(tekst, /Werkzaamheden/, 'de offerte valt niet terug op "Werkzaamheden"');
  });

  test('tekstOfNiets houdt alleen leesbare tekst over', () => {
    assert.equal(tekstOfNiets('Mark de Vries'), 'Mark de Vries');
    assert.equal(tekstOfNiets(''), '', 'een lege tekst blijft leeg');
    assert.equal(tekstOfNiets(2018), '2018', 'een getal is leesbaar');
    for (const geen of [{ a: 1 }, ['a'], null, undefined, true, NaN, Infinity, () => {}]) {
      assert.equal(tekstOfNiets(geen), '', `${JSON.stringify(geen) ?? String(geen)} hoort niets op te leveren`);
    }
  });

  /* De tegenhanger: gewone tekst komt er gewoon op te staan. */
  test('gewone gegevens blijven er gewoon op staan', () => {
    const tekst = opPapier(offertePdf(basis(), INST)).join(' ');
    assert.match(tekst, /Mark de Vries/);
    assert.match(tekst, /Alpine iLX-F905D/);
    assert.match(tekst, /Nr\. 2026-014/);
  });
});

describe('een document zonder nummer', () => {
  const ROMMEL = /undefined|NaN|\bnull\b|Invalid Date|\[object/;

  /* Alles wat er zichtbaar op het blad staat. */
  const zichtbaar = (doc) => {
    const pdf = Buffer.from(doc.naarBytes()).toString('latin1');
    return [...pdf.matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]);
  };

  const KAAL = [
    ['helemaal leeg', {}],
    ['nummer ontbreekt', { id: 'o1', klant: {}, auto: {}, regels: [] }],
    ['nummer is null', { id: 'o1', nummer: null, klant: {}, auto: {}, regels: [] }],
    ['nummer is de tekst undefined', { id: 'o1', nummer: 'undefined', klant: {}, auto: {}, regels: [] }],
  ];

  const MAKERS = [
    ['de offerte', (o) => offertePdf(o, INST)],
    ['de werkbon', (o) => werkbonPdf(o, null)],
    ['de factuur', (o) => factuurPdf(o, INST)],
  ];

  for (const [wat, offerte] of KAAL) {
    for (const [soort, maak] of MAKERS) {
      test(`${soort}: ${wat} geeft geen rommel op papier`, () => {
        const doc = maak(offerte);
        const fout = zichtbaar(doc).filter((t) => ROMMEL.test(t));
        assert.deepEqual(fout, [], `dit staat op het blad: ${fout.join(' | ')}`);
      });
    }
  }

  /* De tegenhanger: met een nummer hoort het er gewoon op te staan. */
  test('met een nummer staat het er nog steeds op', () => {
    const offerte = { id: 'o1', nummer: '2026-014', klant: { naam: 'Mark de Vries' },
      auto: { kenteken: 'XX99XX' }, regels: [] };
    assert.ok(zichtbaar(offertePdf(offerte, INST)).some((t) => t.includes('Nr. 2026-014')),
      'het nummer staat niet meer boven aan de offerte');
    assert.ok(zichtbaar(factuurPdf(offerte, INST)).some((t) => t.includes('2026-014')),
      'de factuur verwijst niet meer naar de offerte');
  });

  test('nummerOfNiets houdt alleen een echt nummer over', () => {
    assert.equal(nummerOfNiets('2026-014'), '2026-014');
    assert.equal(nummerOfNiets('  2026-001  '), '2026-001', 'spaties eromheen horen weg');
    assert.equal(nummerOfNiets(2026), '2026', 'een getal mag ook');
    for (const leeg of [undefined, null, '', '   ', 'undefined', 'null']) {
      assert.equal(nummerOfNiets(leeg), '', `${JSON.stringify(leeg)} hoort niets op te leveren`);
    }
  });
});

describe('de pdf-schrijver', () => {
  test('het euroteken komt op de juiste plek terecht', () => {
    // Staat dit verkeerd, dan zie je een leeg vakje in plaats van een bedrag.
    assert.equal(naarPdfTekens('€').charCodeAt(0), 128);
    assert.equal(naarPdfTekens('ë').charCodeAt(0), 235);
  });

  test('een teken dat de pdf niet kent wordt een vraagteken', () => {
    // Liever een vraagteken dan een bestand dat niet opengaat.
    assert.equal(naarPdfTekens('emoji 😀'), 'emoji ?');
  });

  test('breedtes kloppen met de letters', () => {
    assert.ok(breedteVan('WWW', 10) > breedteVan('iii', 10));
    assert.ok(breedteVan('tekst', 10, true) > breedteVan('tekst', 10, false), 'vet is breder');
    assert.equal(breedteVan('', 10), 0);
  });

  test('afbreken houdt woorden heel', () => {
    const regels = breekAf('een tamelijk lange omschrijving van het werk', 100, 9);
    assert.ok(regels.length > 1);
    assert.equal(regels.join(' '), 'een tamelijk lange omschrijving van het werk');
    for (const regel of regels) assert.ok(breedteVan(regel, 9) <= 100 || !regel.includes(' '));
  });

  test('een regeleinde dat je zelf typt, blijft staan', () => {
    // Anders wordt een opsomming in een toelichting één grijze lap tekst.
    const regels = breekAf('Wat er gebeurt:\nDe DSP erin\nInmeten', 400, 9);
    assert.deepEqual(regels, ['Wat er gebeurt:', 'De DSP erin', 'Inmeten']);
  });

  test('een lege regel blijft een lege regel', () => {
    // Zo staat er witruimte tussen twee alinea's.
    assert.deepEqual(breekAf('Eerste.\n\nTweede.', 400, 9), ['Eerste.', '', 'Tweede.']);
  });

  test('elke getypte regel wordt nog steeds apart afgebroken op breedte', () => {
    const regels = breekAf('kort\neen tamelijk lange omschrijving van het werk', 100, 9);
    assert.equal(regels[0], 'kort');
    assert.ok(regels.length > 2, 'de tweede regel hoort nog steeds afgebroken te worden');
    assert.equal(regels.slice(1).join(' '), 'een tamelijk lange omschrijving van het werk');
  });

  test('witruimte aan het eind levert geen lege regel op', () => {
    // Een tekst die op een enter eindigt zou anders onderaan ruimte pakken
    // die niemand getypt heeft.
    assert.deepEqual(breekAf('een zin\n', 400, 9), ['een zin']);
    assert.deepEqual(breekAf('   ', 400, 9), ['']);
    assert.deepEqual(breekAf('', 400, 9), ['']);
    assert.deepEqual(breekAf(null, 400, 9), ['']);
  });

  test('een leeg document levert nog steeds een geldige pdf', () => {
    const bytes = nieuwPdf().naarBytes();
    assert.ok(bytes.length > 0);
  });

  test('de inhoudsopgave achterin wijst naar de juiste bytes', () => {
    /**
     * Dit is waar een zelfgemaakte pdf op stukgaat. Achterin staat per
     * object op welke byte hij begint; klopt dat niet, dan weigert de lezer
     * het bestand. Deze test loopt die tabel na en controleert of daar ook
     * echt "<nummer> 0 obj" staat.
     */
    const doc = nieuwPdf({ titel: 'Controle' });
    doc.vlak(0, 0, 100, 20, '#ff5e1f').tekst('Test € 1.234,56', 10, 40, { grootte: 12 });
    const tekst = Buffer.from(doc.naarBytes()).toString('latin1');

    assert.ok(tekst.startsWith('%PDF-'), 'begint niet als pdf');
    assert.ok(tekst.trimEnd().endsWith('%%EOF'), 'eindigt niet als pdf');

    const startxref = Number(tekst.match(/startxref\s+(\d+)/)[1]);
    assert.equal(tekst.slice(startxref, startxref + 4), 'xref', 'startxref wijst niet naar de tabel');

    const tabel = tekst.slice(startxref);
    const posities = [...tabel.matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]));
    assert.ok(posities.length >= 5, 'te weinig objecten in de tabel');
    posities.forEach((positie, i) => {
      assert.match(
        tekst.slice(positie, positie + 12),
        new RegExp(`^${i + 1} 0 obj`),
        `object ${i + 1} staat niet op byte ${positie}`
      );
    });
  });

  test('de bestandstitel verminkt geen leestekens', () => {
    // Een liggend streepje in de titel kwam er als "Š" uit: buiten de pagina
    // gebruikt een pdf een andere tekenset dan erop.
    const tekst = Buffer.from(nieuwPdf({ titel: 'Offerte — proef' }).naarBytes()).toString('latin1');
    assert.match(tekst, /\/Title <FEFF[0-9A-F]+>/, 'de titel is niet als UTF-16 geschreven');
    assert.doesNotMatch(tekst, /\/Title \(Offerte/, 'de titel staat nog in de verkeerde tekenset');
  });
});

/* ======================================================================
   DE BELANGRIJKSTE TEST VAN DIT BESTAND
   ====================================================================== */
describe('wat er niet op de offerte mag staan', () => {
  const datum = new Date('2026-09-15');
  const offerte = {
    nummer: '2026-014',
    datum,
    geldigTot: geldigTot(datum, 30),
    zakelijk: false,
    klant: { naam: 'Mark de Vries', telefoon: '06 12 34 56 78' },
    auto: { kenteken: 'XX99XX', merk: 'Volkswagen', model: 'Golf', bouwjaar: '2018' },
    regels: [
      { omschrijving: 'Draadloze CarPlay Upgrade', aantal: 1, vastExclCent: 57438, inkoopCent: 22222 },
      { omschrijving: 'Composet voor', aantal: 1, inkoopCent: 24444, margePct: 63, uren: 3 },
    ],
  };
  const tekst = () => Buffer.from(offertePdf(offerte, INST).naarBytes()).toString('latin1');
  /* Dezelfde offerte, maar zonder de bijlage met de algemene voorwaarden.
     Daarin staat "tegen het geldende uurtarief" — dat is een afspraak, geen
     bedrag. Het woord mag daar staan, maar niet in de offerte zelf. */
  const zonderBijlage = () => Buffer.from(
    offertePdf({ ...offerte, voorwaardenBijlage: false }, INST).naarBytes()
  ).toString('latin1');

  test('geen inkoopprijs', () => {
    const pdf = tekst();
    for (const bedrag of ['222,22', '244,44', '22222', '24444']) {
      assert.doesNotMatch(pdf, new RegExp(bedrag.replace('.', '\\.')), `inkoop ${bedrag} staat erop`);
    }
  });

  test('geen marge', () => {
    const pdf = tekst();
    const m = marge(offerte.regels, INST);
    assert.doesNotMatch(pdf, /63\s*%/, 'het margepercentage staat erop');
    assert.doesNotMatch(pdf, /marge/i, 'het woord marge staat erop');
    // Ook het bedrag zelf mag nergens opduiken.
    assert.ok(m.margeCent > 0);
    assert.ok(!pdf.includes(euro(m.margeCent).replace('€ ', '')), 'het margebedrag staat erop');
  });

  test('geen uurtarief en geen aantal uren', () => {
    const pdf = tekst();
    assert.doesNotMatch(pdf, /75,00/, 'het uurtarief staat erop');
    assert.doesNotMatch(pdf, /\d\s*uur/i, 'de montage-uren staan erop');
    assert.doesNotMatch(zonderBijlage(), /uurtarief/i);
  });

  test('wat er wél op staat: de klant, de auto en het bedrag', () => {
    const pdf = tekst();
    assert.match(pdf, /Mark de Vries/);
    assert.match(pdf, /Volkswagen Golf/);
    assert.match(pdf, /XX-99-XX/, 'het kenteken staat er niet netjes op');
    // Het bedrag op de pdf moet hetzelfde zijn als wat de app uitrekent.
    const totaal = totalen(offerte.regels, INST);
    assert.ok(
      pdf.includes(euro(totaal.inclCent).replace('€ ', '')),
      `het totaal ${euro(totaal.inclCent)} staat niet op de offerte`
    );
  });

  test('bij een particulier staan de bedragen inclusief btw', () => {
    const pdf = tekst();
    assert.match(pdf, /Inclusief montage en 21% btw/);
  });

  test('bij een zakelijke klant staan ze exclusief, met de btw apart', () => {
    const pdf = Buffer.from(
      offertePdf({ ...offerte, zakelijk: true }, INST).naarBytes()
    ).toString('latin1');
    assert.match(pdf, /Subtotaal excl\. btw/);
    assert.match(pdf, /Btw 21%/);
    assert.match(pdf, /Totaal incl\. btw/);
  });

  test('de beloftes van de site staan er ook op', () => {
    const pdf = tekst();
    assert.match(pdf, /all-in/i, 'de all-in belofte ontbreekt');
    assert.match(pdf, /fabrieksgarantie/i, 'de garantiebelofte ontbreekt');
    assert.match(pdf, /geldig tot en met 15-10-2026/);
  });

  test('een offerte met veel regels loopt door naar een tweede blad', () => {
    const veel = Array.from({ length: 22 }, (_, i) => ({
      omschrijving: `Onderdeel ${i + 1}`,
      toelichting: 'Met een toelichting die over twee regels heen loopt zodat er echt hoogte in zit.',
      inkoopCent: 5000, margePct: 50, uren: 1,
    }));
    const doc = offertePdf({ ...offerte, regels: veel }, INST);
    assert.ok(doc.paginas >= 2, `alles op ${doc.paginas} pagina — de regels vallen van het blad`);
  });

  test('de bestandsnaam zegt om welke offerte het gaat', () => {
    assert.equal(pdfBestandsnaam(offerte), 'offerte-2026-014-XX99XX.pdf');
    assert.equal(pdfBestandsnaam({ nummer: '2026-001', auto: {} }), 'offerte-2026-001.pdf');
  });
});

describe('de soorten onderdelen', () => {
  test('elke soort heeft een eigen id en een naam', () => {
    const ids = SOORTEN.map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length, 'dubbele id');
    for (const soort of SOORTEN) assert.ok(soort.naam, `${soort.id} heeft geen naam`);
  });

  test('het btw-tarief staat op één plek', () => {
    assert.equal(BTW_PCT, 21);
    assert.equal(STANDAARD_INSTELLINGEN.btwPct, BTW_PCT);
  });
});

/* ====================================================================== */
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const erIsGebouwd = existsSync(DIST);
const alsGebouwd = { skip: erIsGebouwd ? false : 'nog niet gebouwd — draai npm run build' };

describe('Headroom blijft buiten de zoekresultaten', alsGebouwd, () => {
  const headroomPagina = () => readFileSync(`${DIST}headroom.html`, 'utf8');

  test('de pagina is gebouwd', () => {
    assert.ok(existsSync(`${DIST}headroom.html`));
  });

  test('hij zegt tegen Google dat hij niet opgenomen mag worden', () => {
    assert.match(headroomPagina(), /<meta name="robots" content="noindex, nofollow"/);
  });

  test('hij staat niet in de sitemap', () => {
    // De sitemap is de lijst die je zelf bij Google aanmeldt. Wat daar in
    // staat, wordt gevonden — en dit is geen pagina voor klanten.
    assert.doesNotMatch(readFileSync(`${DIST}sitemap.xml`, 'utf8'), /headroom/);
  });

  test('geen enkele pagina van de site linkt ernaartoe', () => {
    // Zonder link komt er ook niemand per ongeluk terecht.
    const paginas = ['index', 'upgrades', 'contact', 'over-ons', 'werkwijze'];
    for (const naam of paginas) {
      const bestand = `${DIST}${naam}.html`;
      if (!existsSync(bestand)) continue;
      assert.doesNotMatch(readFileSync(bestand, 'utf8'), /href="[^"]*headroom/, `${naam} linkt ernaartoe`);
    }
  });

  test('er staat geen inkoopprijs in de code van de pagina', () => {
    /**
     * Deze map staat openbaar op GitHub en de gebouwde pagina staat op het
     * internet. De catalogus van Justus hoort dus in zijn telefoon en niet
     * hier. Deze test let erop dat er nooit "even" een prijslijst in de
     * code wordt gezet.
     */
    const html = headroomPagina();
    assert.doesNotMatch(html, /inkoopCent\s*:\s*[1-9]/, 'er staat een inkoopbedrag in de pagina');
  });
});

/* ======================================================================
   ELK KABELTJE MOET KLOPPEN
   ====================================================================== */
describe('wat er verplicht bij een onderdeel hoort', () => {
  const composet = {
    omschrijving: 'Premium 2-weg composet voor',
    artikelnummer: 'GL-165-2W',
    leverancier: 'Gladen',
    soort: 'speakers-voor',
    inkoopCent: 24000, margePct: 60, uren: 3, aantal: 1,
    toebehoren: [
      { omschrijving: 'Adapterringen VW 165 mm', artikelnummer: 'ACV-271120-05', leverancier: 'ACV', aantal: 2, inkoopCent: 1450 },
      { omschrijving: 'Speakeradapterkabel VW', artikelnummer: 'ACV-51-1210-03', leverancier: 'ACV', aantal: 2, inkoopCent: 650 },
    ],
  };

  test('de kabels tellen mee in de inkoop', () => {
    // 240,00 + 2x 14,50 + 2x 6,50 = 282,00. Tellen ze niet mee, dan lijkt de
    // marge 42 euro hoger dan hij is — elke klus opnieuw.
    const p = regelPrijs(composet, INST);
    assert.equal(p.kostprijsCent, 28200);
  });

  test('en dus ook in de verkoopprijs', () => {
    const zonder = regelPrijs({ ...composet, toebehoren: [] }, INST);
    const met = regelPrijs(composet, INST);
    assert.ok(met.exclCent > zonder.exclCent, 'de kabels zitten niet in de prijs');
    // 282,00 + 60% = 451,20, plus 3 uur à 75 = 225. Samen 676,20 excl.
    assert.equal(met.perStukExcl, 67620);
  });

  test('de marge klopt met de kabels erin', () => {
    const m = marge([composet], INST);
    assert.equal(m.kostprijsCent, 28200);
    assert.equal(m.margeCent, m.omzetCent - 28200);
  });

  test('twee composets betekent vier ringen', () => {
    const lijst = stuklijst([{ ...composet, aantal: 2 }]);
    const ringen = lijst.find((r) => r.artikelnummer === 'ACV-271120-05');
    assert.equal(ringen.aantal, 4, 'het aantal per stuk is niet vermenigvuldigd');
    assert.equal(lijst[0].aantal, 2);
  });

  test('de stuklijst noemt elk artikel met zijn nummer en leverancier', () => {
    const lijst = stuklijst([composet]);
    assert.equal(lijst.length, 3, 'niet elk artikel staat erin');
    assert.equal(lijst[0].hoofd, true);
    assert.equal(lijst[1].hoofd, false, 'toebehoren horen niet als hoofdartikel te tellen');
    for (const artikel of lijst) {
      assert.ok(artikel.omschrijving, 'artikel zonder omschrijving');
      assert.ok(artikel.artikelnummer, 'artikel zonder artikelnummer');
      assert.ok(artikel.leverancier, 'artikel zonder leverancier');
    }
  });

  test('een onderdeel zonder toebehoren levert gewoon één regel', () => {
    assert.equal(stuklijst([{ omschrijving: 'Losse rol butyl', aantal: 1 }]).length, 1);
  });
});

describe('welk werk hoort bij deze offerte', () => {
  test('losse onderdelen leveren hun eigen soort', () => {
    assert.deepEqual(
      soortenIn([{ soort: 'carplay' }, { soort: 'demping' }, { soort: 'carplay' }]).sort(),
      ['carplay', 'demping']
    );
  });

  test('een pakket raakt meerdere soorten tegelijk', () => {
    // De Akoestische Basis is speakers én demping: allebei de blokken moeten
    // op de werkbon komen, anders sla je de halve klus over.
    const soorten = soortenIn([{ soorten: ['speakers-voor', 'demping'] }]);
    assert.deepEqual(soorten.sort(), ['demping', 'speakers-voor']);
  });

  test('regels zonder soort doen geen kwaad', () => {
    assert.deepEqual(soortenIn([{ omschrijving: 'Eigen regel' }]), []);
  });
});

describe('de werkinstructie', () => {
  test('voorbereiding en afronden staan er altijd op', () => {
    const namen = blokkenVoor([]).map((b) => b.id);
    assert.deepEqual(namen, ['voorbereiding', 'afronden']);
  });

  test('alleen de blokken die bij dit werk horen', () => {
    const ids = blokkenVoor(['carplay']).map((b) => b.id);
    assert.ok(ids.includes('carplay'));
    assert.ok(!ids.includes('demping'), 'demping hoort hier niet bij');
    assert.ok(!ids.includes('speakers'), 'speakers horen hier niet bij');
  });

  test('de volgorde is die van de inbouw, niet die van de offerte', () => {
    // Deur open vóór demping, demping vóór speakers erin, afronden als laatste.
    const ids = blokkenVoor(['speakers-voor', 'demping']).map((b) => b.id);
    assert.ok(ids.indexOf('deur-open') < ids.indexOf('demping'));
    assert.ok(ids.indexOf('demping') < ids.indexOf('speakers'));
    assert.equal(ids[ids.length - 1], 'afronden');
  });

  test('de stappen zijn doorlopend genummerd over de blokken heen', () => {
    const blokken = stappenlijst(['speakers-voor', 'demping'], {});
    const nummers = blokken.flatMap((b) => b.stappen).map((s) => s.nummer);
    assert.deepEqual(nummers, nummers.map((_, i) => i + 1));
  });

  test('een vastgelegd gegeven komt in de stap te staan', () => {
    const blokken = stappenlijst(['speakers-voor'], { speakerVoor: '165 mm' });
    const stap = blokken.flatMap((b) => b.stappen).find((s) => s.veld === 'speakerVoor');
    assert.equal(stap.waarde, '165 mm');
    assert.equal(stap.invullen, false);
  });

  test('en wat niet vastligt wordt een lege regel, geen gok', () => {
    /**
     * Dit is de belangrijkste test van dit blok. Een verzonnen speakermaat of
     * stekkertype kost een middag; een verzonnen draadkleur kost de
     * fabrieksgarantie van de klant. De app hoort te zwijgen waar ze het niet
     * weet.
     */
    const blokken = stappenlijst(['speakers-voor'], {});
    const stap = blokken.flatMap((b) => b.stappen).find((s) => s.veld === 'speakerVoor');
    assert.equal(stap.waarde, '', 'er staat een waarde die nergens vandaan komt');
    assert.equal(stap.invullen, true, 'er komt geen invulregel op de bon');
  });

  test('elk blok heeft stappen en elke stap een tekst', () => {
    for (const blok of WERKBLOKKEN) {
      assert.ok(blok.naam, `${blok.id} heeft geen naam`);
      assert.ok(blok.stappen.length, `${blok.id} heeft geen stappen`);
      assert.ok(blok.soorten.length, `${blok.id} hoort bij geen enkel soort werk`);
      for (const stap of blok.stappen) assert.ok(stap.tekst, `lege stap in ${blok.id}`);
    }
  });

  test('elk veld waar een stap naar verwijst bestaat ook echt', () => {
    // Anders vraagt de werkbon om iets wat je nergens kunt invullen.
    const bekend = new Set(DOSSIER_VELDEN.map((v) => v.id));
    for (const blok of WERKBLOKKEN) {
      for (const stap of blok.stappen) {
        if (stap.meet) assert.ok(bekend.has(stap.meet), `onbekend veld: ${stap.meet}`);
      }
    }
  });
});

describe('het autodossier', () => {
  const golf = { merk: 'VOLKSWAGEN', handelsbenaming: 'GOLF VII 1.4 TSI', voertuigsoort: 'Personenauto' };

  test('de RDW-naam wordt herleid tot het model van de site', () => {
    // "GOLF VII 1.4 TSI" en "GOLF PLUS" horen bij hetzelfde dossier.
    assert.equal(autoSleutel(golf, MODELS), 'volkswagen-golf');
    assert.equal(
      autoSleutel({ ...golf, handelsbenaming: 'GOLF PLUS' }, MODELS),
      'volkswagen-golf'
    );
  });

  test('een model dat de site niet kent krijgt toch een sleutel', () => {
    assert.equal(autoSleutel({ merk: 'PROTON', handelsbenaming: 'SAVVY' }, MODELS), 'proton-savvy');
  });

  test('het bouwjaar kiest de juiste generatie', () => {
    // Een Golf 7 is geen Golf 4: andere speakers, ander scherm, andere stekker.
    const dossiers = [
      { ...leegDossier('volkswagen-golf', 'Volkswagen Golf'), vanJaar: 2013, totJaar: 2020, speakerVoor: '165 mm' },
      { ...leegDossier('volkswagen-golf', 'Volkswagen Golf'), vanJaar: 2003, totJaar: 2012, speakerVoor: '165 mm oud' },
    ];
    assert.equal(zoekDossier(dossiers, 'volkswagen-golf', 2018).vanJaar, 2013);
    assert.equal(zoekDossier(dossiers, 'volkswagen-golf', 2008).vanJaar, 2003);
  });

  test('een dossier zonder jaren geldt voor alle jaren', () => {
    const dossiers = [{ ...leegDossier('saab-9-3', 'Saab 9-3'), speakerVoor: '165 mm' }];
    assert.ok(zoekDossier(dossiers, 'saab-9-3', 1999));
    assert.ok(zoekDossier(dossiers, 'saab-9-3', 2010));
  });

  test('een onbekend model levert niets in plaats van iets willekeurigs', () => {
    assert.equal(zoekDossier([], 'volkswagen-golf', 2018), null);
    const dossiers = [{ ...leegDossier('volkswagen-golf'), vanJaar: 2013, totJaar: 2020 }];
    assert.equal(zoekDossier(dossiers, 'bmw-3-serie', 2018), null);
  });

  test('de stand zegt eerlijk wat er nog ontbreekt', () => {
    const leeg = dossierStand(null);
    assert.equal(leeg.deel, 0);
    assert.ok(leeg.ontbreekt.length, 'een leeg dossier zou compleet lijken');

    const half = dossierStand({ ...leegDossier('x'), speakerVoor: '165 mm', radio: 'MIB2' });
    assert.deepEqual(half.ontbreekt, ['stekker']);
  });

  test('opgave van de leverancier staat los van wat je zelf nameet', () => {
    /**
     * "Past volgens de leverancier" en "zelf nagemeten" zijn twee
     * verschillende dingen. Een compatibiliteitslijst van vijf jaar oud kent
     * de auto van vorig jaar niet, en een opgave is geen maat. Daarom eigen
     * velden, plus een bronveld zodat op de werkbon staat waar het vandaan
     * komt.
     */
    const ids = DOSSIER_VELDEN.map((v) => v.id);
    for (const veld of ['pastVoor', 'pastAchter', 'pastCenter', 'chassis', 'bron']) {
      assert.ok(ids.includes(veld), `${veld} ontbreekt`);
    }
    // De opgave van de leverancier telt niet mee als "zelf nagemeten": een
    // dossier met alleen die velden mag niet compleet lijken.
    const alleenOpgave = {
      ...leegDossier('bmw-3-serie'),
      pastVoor: 'ONE 202 BMW', chassis: 'E90', bron: 'lijst 2020',
    };
    assert.deepEqual(dossierStand(alleenOpgave).ontbreekt, ['speakerVoor', 'radio', 'stekker']);
  });

  test('de naam laat de bouwjaren zien', () => {
    assert.equal(
      dossierNaam({ sleutel: 'volkswagen-golf', naam: 'Volkswagen Golf', vanJaar: 2013, totJaar: 2020 }),
      'Volkswagen Golf (2013-2020)'
    );
    assert.equal(dossierNaam({ sleutel: 'x', naam: 'Zonder jaren' }), 'Zonder jaren');
  });

  test('zonder naam en zonder sleutel zegt hij niet "undefined"', () => {
    /* Door het formulier kan dit niet, want daar is een naam verplicht. Uit
       een reservekopie van een andere Headroom wel — en dan stond het woord
       "undefined" in de lijst op het tabblad Auto's. */
    for (const kaal of [{}, { vanJaar: 2015 }, { naam: '', sleutel: '' }]) {
      const naam = dossierNaam(kaal);
      assert.doesNotMatch(naam, /undefined|null|\[object/,
        `er staat "${naam}" in de lijst`);
      assert.ok(naam.length > 0, 'er staat helemaal niets');
    }
  });
});

describe('de werkbon', () => {
  const datum = new Date('2026-09-15');
  const offerte = {
    nummer: '2026-014', datum,
    klant: { naam: 'Mark de Vries', telefoon: '06 12 34 56 78' },
    auto: { kenteken: 'XX99XX', merk: 'Volkswagen', model: 'Golf VII', bouwjaar: '2018' },
    regels: [
      {
        omschrijving: 'Premium 2-weg composet voor', artikelnummer: 'GL-165-2W', leverancier: 'Gladen',
        soort: 'speakers-voor', aantal: 1, inkoopCent: 24000, margePct: 63, uren: 3,
        toebehoren: [
          { omschrijving: 'Adapterringen VW 165 mm', artikelnummer: 'ACV-271120-05', leverancier: 'ACV', aantal: 2, inkoopCent: 1450 },
        ],
      },
    ],
  };
  const dossier = {
    ...leegDossier('volkswagen-golf', 'Volkswagen Golf'),
    vanJaar: 2013, totJaar: 2020,
    speakerVoor: '165 mm (6,5")', radio: 'Composition Media', stekker: 'Quadlock',
    stroom: 'Rubber doorvoer linksonder schutbord, achter de zekeringkast',
  };
  const tekst = (d = dossier) => Buffer.from(werkbonPdf(offerte, d).naarBytes()).toString('latin1');

  test('elk artikel staat erop, met artikelnummer', () => {
    const pdf = tekst();
    assert.match(pdf, /Premium 2-weg composet voor/);
    assert.match(pdf, /GL-165-2W/);
    assert.match(pdf, /Adapterringen VW 165 mm/, 'de ringen staan niet op de bon');
    assert.match(pdf, /ACV-271120-05/, 'het artikelnummer van de ringen ontbreekt');
    assert.match(pdf, /2x/, 'het aantal ringen ontbreekt');
  });

  test('de vastgelegde gegevens staan erop', () => {
    const pdf = tekst();
    assert.match(pdf, /Composition Media/);
    assert.match(pdf, /Quadlock/);
    assert.match(pdf, /165 mm/);
  });

  test('zonder dossier zegt hij dat, in plaats van iets te verzinnen', () => {
    const pdf = tekst(null);
    assert.match(pdf, /nog niets vastgelegd/i);
    assert.match(pdf, /Meet na en noteer/, 'er komen geen invulregels op de bon');
  });

  test('er staat GEEN prijs op', () => {
    /**
     * Een werkbon ligt op de bumper en gaat mee de werkplaats in. Daar hoort
     * geen inkoopprijs, geen marge en geen verkoopprijs op te liggen.
     */
    const pdf = tekst();
    for (const verboden of ['240,00', '14,50', '63\\s*%', 'marge', 'Totaal', 'btw']) {
      assert.doesNotMatch(pdf, new RegExp(verboden, 'i'), `"${verboden}" staat op de werkbon`);
    }
    assert.doesNotMatch(pdf, /€/, 'er staat een bedrag op de werkbon');
  });

  test('de bron van de gegevens staat erbij', () => {
    // Zelf nagemeten weegt zwaarder dan een lijst van vijf jaar oud. Dat
    // verschil moet je op de bon kunnen zien.
    const metBron = { ...dossier, bron: 'Gladen compatibiliteitslijst BMW, december 2020' };
    assert.match(tekst(metBron), /Bron: Gladen compatibiliteitslijst BMW, december 2020/);
  });

  test('hij zegt zelf dat hij niet naar de klant mag', () => {
    assert.match(tekst(), /niet aan de klant/i);
  });

  test('de stappen staan erop, genummerd', () => {
    const pdf = tekst();
    // De kopjes staan in hoofdletters op de bon, vandaar de i.
    assert.match(pdf, /Stap voor stap/i);
    assert.match(pdf, /Deurpaneel eruit/);
    assert.match(pdf, /Speakers monteren/);
    assert.match(pdf, /Afronden en controleren/);
  });

  test('geen enkele tekst wordt onderweg verminkt', () => {
    /**
     * De tekenset van een pdf kent geen pijl en geen vinkje. Zulke tekens
     * worden een vraagteken, en op papier zie je dat pas als het document al
     * bij de auto ligt.
     *
     * We tellen daarom vraagtekens vóór en ná de omzetting. Een stap die
     * eindigt op een échte vraag ("past de magneet vrij achter het raam?")
     * mag zijn vraagteken houden; alleen een vraagteken dat erbíj komt is
     * een verminkt teken.
     */
    const teksten = WERKBLOKKEN.flatMap((blok) =>
      blok.stappen.flatMap((stap) => [stap.tekst, stap.let].filter(Boolean))
    );
    for (const regel of teksten) {
      const voor = (regel.match(/\?/g) || []).length;
      const na = (naarPdfTekens(regel).match(/\?/g) || []).length;
      assert.equal(na, voor, `verminkt teken in: ${regel}`);
    }
  });

  test('het teken voor een vastgelegd gegeven komt er goed uit', () => {
    // Hier stond een pijl, en die bestaat niet in een pdf: op papier werd het
    // "? 165 mm" in plaats van "» 165 mm".
    const pdf = tekst();
    assert.match(pdf, /\xbb 165 mm/, 'het gegeven staat er niet netjes op');
    assert.doesNotMatch(pdf, /\? 165 mm/, 'er staat een verminkt teken voor');
  });

  test('de bon loopt netjes door over meerdere bladzijden', () => {
    const doc = werkbonPdf(offerte, dossier);
    assert.ok(doc.paginas >= 2, 'alles op één blad — dat kan niet met deze instructie');
  });

  test('de bestandsnaam zegt om welke auto het gaat', () => {
    assert.equal(werkbonBestandsnaam(offerte), 'werkbon-2026-014-XX99XX.pdf');
  });
});

/* ======================================================================
   DE AANBETALING EN DE FACTUUR
   ====================================================================== */
describe('de aanbetaling uitrekenen', () => {
  const regels = [{ vastExclCent: 57438 }, { inkoopCent: 24000, margePct: 63, uren: 3 }];
  const totaal = totalen(regels, INST);

  test('het percentage gaat over het bedrag dat de klant overmaakt', () => {
    // 30% van het totaal inclusief btw, want dat is wat er op de rekening komt.
    const a = aanbetaling(regels, INST, 30);
    assert.equal(a.inclCent, Math.round(totaal.inclCent * 0.3));
  });

  test('aanbetaling plus restant is exact het totaal', () => {
    /**
     * Hier gaat het mis als je het restant apart uitrekent in plaats van
     * aftrekt: twee keer afronden laat er een cent tussen vallen, en dan
     * klopt de eindfactuur niet met wat er al betaald is.
     */
    for (const pct of [0, 1, 7, 30, 33.3, 50, 66.67, 99, 100]) {
      const a = aanbetaling(regels, INST, pct);
      assert.equal(a.inclCent + a.restInclCent, totaal.inclCent, `bij ${pct}%`);
    }
  });

  test('bedrag zonder btw plus btw is exact de aanbetaling', () => {
    for (const pct of [7, 30, 33.3, 50, 66.67, 100]) {
      const a = aanbetaling(regels, INST, pct);
      assert.equal(a.exclCent + a.btwCent, a.inclCent, `bij ${pct}%`);
    }
  });

  test('zonder percentage geldt de standaard uit de instellingen', () => {
    const inst = { ...INST, aanbetalingPct: 40 };
    assert.equal(aanbetaling(regels, inst).pct, 40);
  });

  test('een onmogelijk percentage wordt teruggebracht tot iets mogelijks', () => {
    // Een typefout mag geen factuur van min duizend euro opleveren.
    assert.equal(aanbetaling(regels, INST, -20).pct, 0);
    assert.equal(aanbetaling(regels, INST, 500).pct, 100);
    assert.equal(aanbetaling(regels, INST, 500).inclCent, totaal.inclCent);
  });

  test('een lege offerte rekent niet stuk', () => {
    const a = aanbetaling([], INST, 30);
    assert.equal(a.inclCent, 0);
    assert.equal(a.restInclCent, 0);
  });

  test('het factuurnummer is een eigen reeks, los van de offertes', () => {
    // Anders zitten er gaten in je factuurreeks zodra een offerte niet doorgaat.
    assert.equal(factuurnummer(14, new Date('2026-09-16')), '2026-F014');
    assert.equal(factuurnummer(1, new Date('2026-01-02')), '2026-F001');
    assert.notEqual(factuurnummer(14, new Date('2026-09-16')), offertenummer(14, new Date('2026-09-16')));
  });
});

describe('de aanbetalingsfactuur', () => {
  const datum = new Date('2026-09-16');
  const inst = {
    ...INST,
    iban: 'NL91 KNAB 0417 1643 00',
    tenaamstelling: 'Audio Upgrade Emmen',
    betaaltermijnDagen: 14,
  };
  const offerte = {
    nummer: '2026-014',
    datum,
    klant: {
      naam: 'Mark de Vries',
      adres: 'Hoofdstraat 12, 7811 AA Emmen',
      email: 'mark@example.nl',
    },
    auto: { kenteken: 'XX99XX', merk: 'Volkswagen', model: 'Golf VII', bouwjaar: '2018' },
    regels: [
      { omschrijving: 'Draadloze CarPlay Upgrade', aantal: 1, vastExclCent: 57438, inkoopCent: 22222 },
      { omschrijving: 'Premium 2-weg composet voor', aantal: 1, inkoopCent: 24444, margePct: 63, uren: 3 },
    ],
  };
  const maak = (opties = {}) =>
    factuurPdf(offerte, inst, { nummer: '2026-F014', datum, percentage: 30, ...opties });
  const tekst = (opties) => Buffer.from(maak(opties).naarBytes()).toString('latin1');

  test('alles staat erop wat er volgens de Belastingdienst op moet', () => {
    const pdf = tekst();
    assert.match(pdf, /2026-F014/, 'geen factuurnummer');
    assert.match(pdf, /16-09-2026/, 'geen factuurdatum');
    assert.match(pdf, /Mark de Vries/, 'geen naam van de klant');
    assert.match(pdf, /Hoofdstraat 12/, 'geen adres van de klant');
    assert.match(pdf, /KVK 96356723/, 'geen KVK-nummer');
    assert.match(pdf, /NL005205204B66/, 'geen btw-nummer');
    assert.match(pdf, /Charles Darwinstraat/, 'geen adres van het bedrijf');
    assert.match(pdf, /Btw 21%/, 'geen btw-tarief');
  });

  test('het bedrag klopt met de rekensom van de app', () => {
    const a = aanbetaling(offerte.regels, inst, 30);
    const pdf = tekst();
    assert.ok(pdf.includes(euro(a.inclCent).replace('€ ', '')), 'het te betalen bedrag ontbreekt');
    assert.ok(pdf.includes(euro(a.exclCent).replace('€ ', '')), 'het bedrag zonder btw ontbreekt');
    assert.ok(pdf.includes(euro(a.btwCent).replace('€ ', '')), 'het btw-bedrag ontbreekt');
    assert.ok(pdf.includes(euro(a.restInclCent).replace('€ ', '')), 'het restant ontbreekt');
  });

  test('de klant kan zien hoe hij moet betalen', () => {
    const pdf = tekst();
    assert.match(pdf, /NL91 KNAB 0417 1643 00/, 'geen rekeningnummer');
    assert.match(pdf, /Audio Upgrade Emmen/, 'geen tenaamstelling');
    assert.match(pdf, /Kenmerk/, 'geen betaalkenmerk');
    assert.match(pdf, /30-09-2026/, 'geen vervaldatum (14 dagen)');
  });

  test('en waar de aanbetaling voor is', () => {
    const pdf = tekst();
    assert.match(pdf, /Aanbetaling 30% op offerte 2026-014/);
    assert.match(pdf, /Draadloze CarPlay Upgrade/);
    assert.match(pdf, /vooruitbetaling/i);
  });

  test('er staat GEEN inkoopprijs, marge of uurtarief op', () => {
    // Dezelfde regel als bij de offerte: dit gaat naar een klant toe.
    const pdf = tekst();
    for (const verboden of ['222,22', '244,44', '63\\s*%', 'marge', '75,00']) {
      assert.doesNotMatch(pdf, new RegExp(verboden, 'i'), `"${verboden}" staat op de factuur`);
    }
    // Het woord "uurtarief" hoort alleen in de voorwaarden achterin thuis.
    const zonderBijlage = Buffer.from(
      factuurPdf({ ...offerte, voorwaardenBijlage: false }, inst,
        { nummer: '2026-F014', datum, percentage: 30 }).naarBytes()
    ).toString('latin1');
    assert.doesNotMatch(zonderBijlage, /uurtarief/i);
  });

  test('zonder rekeningnummer zegt de factuur dat met zoveel woorden', () => {
    // De app blokkeert dit, maar mocht er ooit toch een doorheen glippen, dan
    // moet er geen lege regel staan waar de klant overheen leest.
    const pdf = Buffer.from(
      factuurPdf(offerte, { ...inst, iban: '' }, { nummer: '2026-F014', datum }).naarBytes()
    ).toString('latin1');
    assert.match(pdf, /nog niet ingevuld/);
  });

  test('geen enkele tekst raakt onderweg verminkt', () => {
    const zichtbaar = [...tekst().matchAll(/\(([^)]*)\) Tj/g)].map((m) => m[1]);
    const verdacht = zichtbaar.filter((regel) => /\?/.test(regel) && !/\?$/.test(regel));
    assert.deepEqual(verdacht, []);
  });

  test('de bestandsnaam zegt om welke factuur het gaat', () => {
    assert.equal(factuurBestandsnaam('2026-F014', offerte), 'factuur-2026-F014-XX99XX.pdf');
  });

  test('een offerte met veel regels loopt netjes door', () => {
    const veel = Array.from({ length: 30 }, (_, i) => ({
      omschrijving: `Onderdeel met een tamelijk lange naam nummer ${i + 1}`,
      inkoopCent: 5000, margePct: 50, uren: 1,
    }));
    const doc = factuurPdf({ ...offerte, regels: veel }, inst, { nummer: '2026-F014', datum });
    assert.ok(doc.paginas >= 1);
    const pdf = Buffer.from(doc.naarBytes()).toString('latin1');
    assert.match(pdf, /Kenmerk/, 'het betaalblok is van het blad gevallen');
  });
});

/* ======================================================================
   KORTING, EINDFACTUUR EN DE HELE KLUS IN ÉÉN KEER
   ====================================================================== */
describe('korting geven', () => {
  const regels = [{ vastExclCent: 57438, inkoopCent: 22000 }, { inkoopCent: 24000, margePct: 60, uren: 3 }];
  const kaal = totalen(regels, INST);

  test('een bedrag bij een particulier is inclusief btw', () => {
    /**
     * Typt Justus "50", dan bedoelt hij vijftig euro van het bedrag dat de
     * klant ziet. Zou de app die vijftig van het bedrag zónder btw aftrekken,
     * dan geeft hij € 60,50 weg en loopt hij 21% mis op elke korting.
     */
    const korting = kortingNaarExcl('50', kaal.exclCent, false, 21);
    const t = totalen(regels, INST, korting);
    assert.equal(t.kortingInclCent, 5000, 'de klant ziet geen vijftig euro korting');
    assert.equal(t.inclCent, kaal.inclCent - 5000);
  });

  test('bij een bedrijf is hetzelfde bedrag exclusief btw', () => {
    const korting = kortingNaarExcl('50', kaal.exclCent, true, 21);
    assert.equal(korting, 5000);
    assert.equal(totalen(regels, INST, korting).exclCent, kaal.exclCent - 5000);
  });

  test('een percentage kan ook', () => {
    const korting = kortingNaarExcl('10%', kaal.exclCent, false, 21);
    assert.equal(korting, Math.round(kaal.exclCent * 0.1));
    assert.equal(kortingNaarExcl('10 %', kaal.exclCent, false, 21), korting, 'spatie maakt niet uit');
  });

  test('onzin levert geen korting op', () => {
    for (const invoer of ['', '   ', 'abc', '0', '-20', null, undefined]) {
      assert.equal(kortingNaarExcl(invoer, kaal.exclCent, false, 21), 0, `bij ${JSON.stringify(invoer)}`);
    }
  });

  test('de korting wordt nooit groter dan de offerte zelf', () => {
    // Een typefout mag geen offerte met een negatief totaal opleveren.
    const veel = kortingNaarExcl('99999', kaal.exclCent, false, 21);
    const t = totalen(regels, INST, veel);
    assert.equal(t.exclCent, 0);
    assert.equal(t.inclCent, 0);
    assert.equal(kortingNaarExcl('500%', kaal.exclCent, false, 21), kaal.exclCent);
  });

  test('na korting klopt bedrag zonder btw plus btw nog steeds met het totaal', () => {
    for (const invoer of ['50', '10%', '1,23', '33,33%', '999']) {
      const korting = kortingNaarExcl(invoer, kaal.exclCent, false, 21);
      const t = totalen(regels, INST, korting);
      assert.equal(t.exclCent + t.btwCent, t.inclCent, `bij korting ${invoer}`);
    }
  });

  test('de korting gaat van je marge af, niet van je inkoop', () => {
    // Anders lijkt een klus met korting even winstgevend als een zonder.
    const zonder = marge(regels, INST, 0);
    const met = marge(regels, INST, 5000);
    assert.equal(met.kostprijsCent, zonder.kostprijsCent, 'de inkoop is veranderd');
    assert.equal(met.margeCent, zonder.margeCent - 5000, 'de korting komt niet van de marge af');
  });
});

/**
 * ER MAG NERGENS EEN CENT ZOEK RAKEN, EN NERGENS EEN MINBEDRAG STAAN.
 *
 * Dit kwam uit een doorrekening van 6000 combinaties van regels, kortingen en
 * aanbetalingspercentages. Wat eruit kwam: de btw op de regels is de som van
 * de btw per regel, maar de btw op de korting werd over het hele
 * kortingbedrag in één keer gerekend. Die twee ronden verschillend af.
 *
 * Bij een korting ter grootte van het subtotaal bleef er dan negatieve btw
 * over. Met gewone bedragen: € 59,07 + € 62,38 + € 65,69 is € 187,14, met
 * € 187,14 korting gaf dat btw € -0,01 en een totaal van € -0,01. Een
 * coulanceklus of iets opnieuw doen onder garantie kwam dus uit op min één
 * cent. Van 9600 doorgerekende offertes met zo'n korting deed 14% dat.
 *
 * Deze tests rekenen het veld af in plaats van één geval: als er ooit weer
 * ergens een cent tussenuit valt, valt er hier iets om.
 */
/**
 * DE AANBETALING ROND NAAR HET DICHTSTBIJZIJNDE CENT.
 *
 * Gevonden door de rekensom te veranderen en te kijken of de tests het zien.
 * Negen kleine wijzigingen in rekenen.js, zeven werden betrapt. Deze niet:
 * Math.round vervangen door Math.floor bij het uitrekenen van de aanbetaling,
 * en alle tests bleven groen.
 *
 * Dat is geen theoretisch gevalletje. Nagerekend over 1.285.587 combinaties
 * van offertebedragen tussen een en tienduizend euro met de gangbare
 * percentages: in 614.221 daarvan — bijna de helft — geeft naar beneden
 * afronden een ander bedrag.
 *
 * Het scheelt één cent, dus er gaat niets kapot. Maar het is wel de regel
 * waarmee het bedrag op de aanbetalingsfactuur wordt bepaald, en die stond
 * nergens vast. Het voorbeeld hieronder staat letterlijk in de uitleg bij
 * aanbetaling() in rekenen.js: 30% van € 1.488,63 is € 446,59. Naar beneden
 * zou dat € 446,58 zijn, en dan klopt de code niet meer met zijn eigen
 * uitleg.
 *
 * De andere wijziging die niemand opmerkte is géén gat: de btw terugrekenen
 * met x100/121 of met /1,21 gaf in diezelfde 1.285.587 gevallen nul keer een
 * ander bedrag. Die twee zijn hetzelfde, en daar hoort dus geen test bij.
 */
describe('het afronden van de aanbetaling', () => {
  const INST = { ...STANDAARD_INSTELLINGEN };
  /* Eén regel van € 1.230,27 zonder btw is € 1.488,63 met btw. */
  const regels = [{ omschrijving: 'Pakket', aantal: 1, vastExclCent: 123027 }];

  test('het voorbeeld uit de uitleg bij aanbetaling() klopt', () => {
    const t = totalen(regels, INST, 0);
    assert.equal(t.inclCent, 148863, `het offertetotaal is € ${(t.inclCent / 100).toFixed(2)}`);
    const a = aanbetaling(regels, INST, 30, 0);
    assert.equal(
      a.inclCent, 44659,
      `30% van € 1.488,63 hoort € 446,59 te zijn, niet € ${(a.inclCent / 100).toFixed(2)}`
    );
  });

  test('dit bedrag ligt echt op een afrondingsgrens', () => {
    /* Zonder deze controle bewaakt de test hierboven niets: ligt het bedrag
       niet op een halve cent, dan geven naar boven en naar beneden afronden
       hetzelfde en staat hij groen zonder iets te meten. */
    const t = totalen(regels, INST, 0);
    assert.notEqual(
      Math.round((t.inclCent * 30) / 100),
      Math.floor((t.inclCent * 30) / 100),
      'dit bedrag ligt niet meer op een afrondingsgrens; kies een ander voorbeeld'
    );
  });

  test('overal waar het uitmaakt gaat de halve cent omhoog', () => {
    /* Niet één geval maar het hele veld: elk bedrag tussen een en tweeduizend
       euro, met de percentages die Justus gebruikt. */
    let grensgevallen = 0;
    for (let excl = 10000; excl <= 200000; excl += 137) {
      const r = [{ omschrijving: 'Pakket', aantal: 1, vastExclCent: excl }];
      const t = totalen(r, INST, 0);
      for (const pct of [10, 25, 30, 33, 50]) {
        const a = aanbetaling(r, INST, pct, 0);
        const omhoog = Math.round((t.inclCent * pct) / 100);
        const omlaag = Math.floor((t.inclCent * pct) / 100);
        if (omhoog !== omlaag) grensgevallen += 1;
        assert.equal(a.inclCent, omhoog,
          `${pct}% van € ${(t.inclCent / 100).toFixed(2)} rondt verkeerd af`);
      }
    }
    assert.ok(grensgevallen > 1000,
      `maar ${grensgevallen} grensgevallen doorgerekend; de test meet te weinig`);
  });

  test('de aanbetaling telt nog steeds precies op', () => {
    // Afronden mag nooit een cent laten verdwijnen tussen aanbetaling en rest.
    const t = totalen(regels, INST, 0);
    const a = aanbetaling(regels, INST, 30, 0);
    assert.equal(a.exclCent + a.btwCent, a.inclCent);
    assert.equal(a.inclCent + a.restInclCent, t.inclCent);
  });
});

describe('de bedragen lopen altijd rond', () => {
  const INST = { ...STANDAARD_INSTELLINGEN };

  /* Bedragen die zo gekozen zijn dat afronden pijn doet. */
  const BEDRAGEN = [1, 2, 3, 7, 33, 99, 101, 999, 1234, 5050, 9999, 12345, 57438, 123456];
  const AANTALLEN = [1, 2, 3, 7, 13];
  const PERCENTAGES = [0, 1, 7, 25, 30, 33, 50, 66, 75, 99, 100];

  const regelsVan = (n, basis) => Array.from({ length: n }, (_, i) => ({
    omschrijving: `Regel ${i + 1}`, aantal: 1, vastExclCent: basis + i * 7,
  }));

  test('geen enkel bedrag is negatief, met welke korting dan ook', () => {
    let geteld = 0;
    for (const n of AANTALLEN) {
      for (const basis of BEDRAGEN) {
        const regels = regelsVan(n, basis);
        const vol = totalen(regels, INST, 0).exclCent;
        /* Juist de kortingen rond het subtotaal: daar ging het mis. */
        for (const korting of [0, 1, 1000, vol - 2, vol - 1, vol, vol + 500]) {
          if (korting < 0) continue;
          geteld += 1;
          const t = totalen(regels, INST, korting);
          assert.ok(t.exclCent >= 0, `totaal zonder btw is negatief bij korting ${korting}`);
          assert.ok(t.btwCent >= 0,
            `btw is ${t.btwCent} cent bij ${n} regels vanaf ${basis} en korting ${korting}`);
          assert.ok(t.inclCent >= 0, `totaal is negatief bij korting ${korting}`);
        }
      }
    }
    assert.ok(geteld > 300, `te weinig gevallen doorgerekend (${geteld})`);
  });

  test('regels min korting is precies het totaal', () => {
    for (const n of AANTALLEN) {
      for (const basis of BEDRAGEN) {
        const regels = regelsVan(n, basis);
        const kaal = totalen(regels, INST, 0);
        for (const korting of [0, 1, 1000, kaal.exclCent - 1, kaal.exclCent]) {
          if (korting < 0) continue;
          const t = totalen(regels, INST, korting);
          assert.equal(t.exclCent + t.btwCent, t.inclCent, 'excl + btw is niet incl');
          assert.equal(kaal.inclCent - t.kortingInclCent, t.inclCent,
            `regels min korting klopt niet bij ${n} regels vanaf ${basis}, korting ${korting}`);
          assert.equal(kaal.exclCent - t.kortingExclCent, t.exclCent);
        }
      }
    }
  });

  test('aanbetaling plus eindfactuur is tot de cent het totaal', () => {
    let geteld = 0;
    for (const n of AANTALLEN) {
      for (const basis of BEDRAGEN) {
        const regels = regelsVan(n, basis);
        for (const korting of [0, 1234]) {
          const t = totalen(regels, INST, korting);
          for (const pct of PERCENTAGES) {
            geteld += 1;
            const a = aanbetaling(regels, INST, pct, korting);
            const e = eindafrekening(regels, INST, korting, a.inclCent);
            const waar = `${n} regels vanaf ${basis}, korting ${korting}, ${pct}%`;

            assert.equal(a.exclCent + a.btwCent, a.inclCent, `aanbetaling telt niet op: ${waar}`);
            assert.equal(a.inclCent + a.restInclCent, t.inclCent, `aanbetaling + restant != totaal: ${waar}`);
            assert.ok(a.inclCent >= 0 && a.exclCent >= 0 && a.btwCent >= 0,
              `negatief bedrag in de aanbetaling: ${waar}`);

            assert.equal(e.reedsBetaaldInclCent + e.teBetalenInclCent, t.inclCent, `incl loopt niet rond: ${waar}`);
            assert.equal(e.reedsBetaaldExclCent + e.teBetalenExclCent, t.exclCent, `excl loopt niet rond: ${waar}`);
            assert.equal(e.reedsBetaaldBtwCent + e.teBetalenBtwCent, t.btwCent, `btw loopt niet rond: ${waar}`);
            assert.equal(e.teBetalenInclCent, a.restInclCent, `eindfactuur != restant: ${waar}`);
            assert.equal(e.reedsBetaaldBtwCent, a.btwCent, `btw van de aanbetaling wijkt af: ${waar}`);
            assert.ok(e.teBetalenInclCent >= 0, `negatieve eindfactuur: ${waar}`);
          }
        }
      }
    }
    assert.ok(geteld > 500, `te weinig gevallen doorgerekend (${geteld})`);
  });

  test('het gevonden geval zelf, met de bedragen erbij', () => {
    // Dit is de offerte waarmee het boven water kwam. Hij staat er apart bij,
    // zodat in de foutmelding de echte bedragen staan en niet een lusnummer.
    const regels = [5907, 6238, 6569].map((c, i) => ({
      omschrijving: `Regel ${i + 1}`, aantal: 1, vastExclCent: c,
    }));
    const t = totalen(regels, INST, 18714);
    assert.equal(t.exclCent, 0, 'alles weggegeven, dus nul zonder btw');
    assert.equal(t.btwCent, 0, `de btw is € ${(t.btwCent / 100).toFixed(2)} in plaats van € 0,00`);
    assert.equal(t.inclCent, 0, `het totaal is € ${(t.inclCent / 100).toFixed(2)} in plaats van € 0,00`);
  });
});

/**
 * EEN AANBETALING VAN 100% IS PRECIES DE OFFERTE — OOK DE BTW-REGEL.
 *
 * Het bedrag zonder btw werd op de factuur teruggerekend uit het bedrag
 * inclusief btw, met x100/121. Dat lijkt hetzelfde als het offertebedrag
 * zonder btw, maar dat is het niet: de btw op de offerte wordt per regel
 * afgerond en dan opgeteld, en die optelling kun je niet met één deling
 * terugdraaien.
 *
 * Nagespeeld met een offerte van € 1.911,83 en een aanbetaling van 100%:
 *
 *   op de offerte            zonder btw € 1.580,03   btw € 331,80
 *   op de aanbetaling 100%   zonder btw € 1.580,02   btw € 331,81
 *
 * Een rekening voor precies dezelfde klus met een andere btw erop dan de
 * offerte. En op de eindfactuur bleef dit staan:
 *
 *   Bedrag zonder btw  € 0,01     Btw 21%  -€ 0,01     Te betalen € 0,00
 *
 * Een eindfactuur met een negatieve btw. Van 270.000 doorgerekende
 * combinaties ging het er in 16.679 mis — bij een aanbetaling van 100% ruim
 * een op de vijf, en bij heel kleine bedragen ook bij andere percentages.
 *
 * De oude controle hiernaast keek of de bedragen samen rondliepen, en dat
 * deden ze: incl, excl en btw telden alle drie precies op. Wat hij niet deed
 * was kijken of elk los bedrag ook kán bestaan.
 */
describe('de btw op de facturen klopt met de offerte', () => {
  const INST = { ...STANDAARD_INSTELLINGEN };

  test('het gevonden geval zelf, met de bedragen erbij', () => {
    const regels = [
      { omschrijving: 'Composet voor', aantal: 1, vastExclCent: 45001 },
      { omschrijving: 'DSP-versterker', aantal: 1, vastExclCent: 78002 },
      { omschrijving: 'Demping voordeuren', aantal: 2, vastExclCent: 17500 },
    ];
    const t = totalen(regels, INST, 0);
    assert.equal(t.inclCent, 191183, `het offertetotaal is ${euro(t.inclCent)}`);
    assert.equal(t.exclCent, 158003);
    assert.equal(t.btwCent, 33180);
    /* Zonder deze controle bewaakt de test niets: valt het terugrekenen hier
       toevallig goed uit, dan staat hij groen zonder iets te meten. */
    assert.notEqual(Math.round((t.inclCent * 100) / 121), t.exclCent,
      'dit bedrag ligt niet meer op een afrondingsgrens; kies een ander voorbeeld');

    const a = aanbetaling(regels, INST, 100, 0);
    assert.equal(a.exclCent, t.exclCent,
      `de factuur zegt ${euro(a.exclCent)} zonder btw, de offerte ${euro(t.exclCent)}`);
    assert.equal(a.btwCent, t.btwCent,
      `de factuur zegt ${euro(a.btwCent)} btw, de offerte ${euro(t.btwCent)}`);

    const e = eindafrekening(regels, INST, 0, a.inclCent);
    assert.equal(e.teBetalenInclCent, 0);
    assert.equal(e.teBetalenBtwCent, 0, `de eindfactuur drukt ${euro(e.teBetalenBtwCent)} btw af`);
    assert.equal(e.teBetalenExclCent, 0, `de eindfactuur drukt ${euro(e.teBetalenExclCent)} zonder btw af`);
  });

  test('geen enkel bedrag op een factuur kan negatief zijn', () => {
    /* Het hele veld langs: drie btw-tarieven, bedragen die op een
       afrondingsgrens liggen, met en zonder korting, alle percentages. */
    let grensgevallen = 0;
    let geteld = 0;
    for (const btwPct of [0, 9, 21]) {
      const inst = { ...STANDAARD_INSTELLINGEN, btwPct };
      for (const basis of [1, 2, 99, 1234, 45000, 78003, 999999]) {
        /* Meer regels is meer afrondingen om op te tellen, en juist die
           optelling kan een deling niet terugdraaien. */
        for (const aantalRegels of [1, 3, 5]) {
          const regels = Array.from({ length: aantalRegels }, (_, i) => ({
            omschrijving: `Regel ${i + 1}`, aantal: 1 + (i % 3), vastExclCent: basis + i * 37,
          }));
          const vol = totalen(regels, inst, 0).exclCent;
          for (const korting of [0, 1, 1234, Math.max(0, vol - 1)]) {
            const t = totalen(regels, inst, korting);
            if (t.exclCent * btwPct !== 0 && t.inclCent - t.exclCent !== Math.round((t.exclCent * btwPct) / 100)) {
              grensgevallen += 1;
            }
            for (const pct of [0, 1, 7, 25, 30, 33, 50, 66.67, 75, 99, 100]) {
              geteld += 1;
              const a = aanbetaling(regels, inst, pct, korting);
              const e = eindafrekening(regels, inst, korting, a.inclCent);
              const waar = `btw ${btwPct}%, ${aantalRegels} regels vanaf ${basis}, korting ${korting}, ${pct}%`;

              assert.ok(a.exclCent >= 0 && a.btwCent >= 0 && a.inclCent >= 0,
                `negatief bedrag op de aanbetaling (${euro(a.exclCent)} + ${euro(a.btwCent)}): ${waar}`);
              assert.ok(
                e.teBetalenExclCent >= 0 && e.teBetalenBtwCent >= 0 && e.teBetalenInclCent >= 0,
                `negatief bedrag op de eindfactuur (${euro(e.teBetalenExclCent)} + `
                + `${euro(e.teBetalenBtwCent)}): ${waar}`
              );
              /* De eindfactuur drukt af wat er al betaald is. Dat moet
                 hetzelfde zijn als wat op de aanbetalingsfactuur stond. */
              assert.equal(e.reedsBetaaldExclCent, a.exclCent, `het al betaalde bedrag zonder btw wijkt af: ${waar}`);
              assert.equal(e.reedsBetaaldBtwCent, a.btwCent, `de al betaalde btw wijkt af: ${waar}`);

              if (pct === 100) {
                assert.equal(a.exclCent, t.exclCent, `100% is niet het offertebedrag zonder btw: ${waar}`);
                assert.equal(a.btwCent, t.btwCent, `100% heeft niet de btw van de offerte: ${waar}`);
                assert.equal(e.teBetalenInclCent, 0, `na 100% staat er nog ${euro(e.teBetalenInclCent)} open: ${waar}`);
              }
            }
          }
        }
      }
    }
    assert.ok(geteld > 2000, `te weinig gevallen doorgerekend (${geteld})`);
    /* Zonder optelbare afrondingen bewaakt deze test niets: dan geeft
       terugrekenen met een deling hetzelfde antwoord en staat hij groen. */
    assert.ok(grensgevallen > 20,
      `maar ${grensgevallen} offertes waarin de btw-afrondingen optellen; de test meet te weinig`);
  });
});

describe('de eindafrekening', () => {
  const regels = [{ vastExclCent: 57438 }, { inkoopCent: 24000, margePct: 63, uren: 3 }];

  test('aanbetaling plus eindfactuur is exact het offertetotaal', () => {
    /**
     * De klant legt straks twee facturen naast elkaar. Schelen ze samen één
     * cent met de offerte, dan belt hij. Getest met en zonder korting.
     */
    for (const korting of [0, 5000, 12345]) {
      for (const pct of [0, 25, 30, 50, 66.67, 100]) {
        const a = aanbetaling(regels, INST, pct, korting);
        const e = eindafrekening(regels, INST, korting, a.inclCent);
        assert.equal(
          a.inclCent + e.teBetalenInclCent, e.totaalInclCent,
          `bij ${pct}% en korting ${korting}`
        );
        assert.equal(e.teBetalenExclCent + e.teBetalenBtwCent, e.teBetalenInclCent);
        assert.equal(e.reedsBetaaldBtwCent + e.teBetalenBtwCent, e.totaalBtwCent);
      }
    }
  });

  test('zonder aanbetaling is de eindfactuur de hele klus', () => {
    const e = eindafrekening(regels, INST, 0, 0);
    const t = totalen(regels, INST);
    assert.equal(e.teBetalenInclCent, t.inclCent);
    assert.equal(e.reedsBetaaldInclCent, 0);
  });

  test('er kan nooit meer af dan er staat', () => {
    // Een negatieve factuur bestaat niet, ook niet na een tikfout.
    const e = eindafrekening(regels, INST, 0, 99999999);
    assert.equal(e.teBetalenInclCent, 0);
    assert.equal(e.reedsBetaaldInclCent, e.totaalInclCent);
  });
});

/**
 * TWEE AANBETALINGEN MOGEN ER NIET EEN LATEN VERDWIJNEN.
 *
 * In offerte.factuur staat maar één aanbetaling, en wel de laatste: een tweede
 * aanbetalingsfactuur overschrijft de eerste. De eindfactuur trok daardoor
 * alleen die laatste eraf.
 *
 * Nagespeeld in de app zelf met een offerte van € 1.210,00: eerst 30%
 * gefactureerd (€ 363,00), daarna 20% (€ 242,00). Allebei die facturen stonden
 * netjes in offerte.facturen, maar de eindfactuur vroeg € 968,00 terwijl de
 * klant al € 605,00 had overgemaakt en er nog € 605,00 openstond: € 363,00 te
 * veel in rekening gebracht, zonder enige waarschuwing.
 */
describe('alles wat er al aanbetaald is', () => {
  const f = (nummer, soort, inclCent) => ({ nummer, soort, inclCent });

  test('telt alle aanbetalingsfacturen bij elkaar op', () => {
    const r = alBetaaldVan({
      facturen: [f('2026-F001', 'aanbetaling', 36300), f('2026-F002', 'aanbetaling', 24200)],
      factuur: f('2026-F002', 'aanbetaling', 24200),
    });
    assert.equal(r.inclCent, 60500, 'hier werd alleen de laatste aanbetaling geteld');
    assert.deepEqual(r.nummers, ['2026-F001', '2026-F002']);
  });

  test('telt een eindfactuur of een factuur ineens niet mee', () => {
    assert.equal(alBetaaldVan({
      facturen: [f('2026-F001', 'aanbetaling', 36300), f('2026-F002', 'eind', 84700)],
    }).inclCent, 36300);
    assert.equal(alBetaaldVan({
      facturen: [f('2026-F001', 'volledig', 121000)],
    }).inclCent, 0, 'alles ineens is geen aanbetaling');
  });

  test('oudere opslag zonder die lijst valt terug op de losse aanbetaling', () => {
    const r = alBetaaldVan({ factuur: f('2026-F001', 'aanbetaling', 36300) });
    assert.equal(r.inclCent, 36300);
    assert.deepEqual(r.nummers, ['2026-F001']);
  });

  test('en zonder facturen is er niets betaald', () => {
    for (const leeg of [{}, { facturen: [] }, { facturen: null }, null, undefined]) {
      assert.deepEqual(alBetaaldVan(leeg), { inclCent: 0, nummers: [] });
    }
  });

  test('een kapot bedrag in de lijst telt als nul en niet als NaN', () => {
    const r = alBetaaldVan({
      facturen: [f('2026-F001', 'aanbetaling', 36300), f('2026-F002', 'aanbetaling', undefined)],
    });
    assert.equal(r.inclCent, 36300);
  });

  test('de eindfactuur trekt allebei de aanbetalingen eraf', () => {
    const offerte = {
      id: 'o1', nummer: '2026-900', datum: '2026-12-01',
      klant: { naam: 'Mark de Vries', adres: 'Hoofdstraat 1' }, auto: { kenteken: 'XX99XX' },
      regels: [{ id: 'r1', soort: 'carplay', omschrijving: 'Alpine', aantal: 1, vastExclCent: 100000, uren: 0, toebehoren: [] }],
      factuur: f('2026-F002', 'aanbetaling', 24200),
      facturen: [f('2026-F001', 'aanbetaling', 36300), f('2026-F002', 'aanbetaling', 24200)],
    };
    const pdf = Buffer.from(factuurPdf(offerte, INST, { soort: 'eind', nummer: '2026-F003' }).naarBytes()).toString('latin1');
    const tekst = [...pdf.matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]);
    const samen = tekst.join(' ');
    assert.match(samen, /2026-F001/, 'de eerste aanbetaling staat niet op de eindfactuur');
    assert.match(samen, /2026-F002/, 'de tweede aanbetaling staat niet op de eindfactuur');
    assert.ok(tekst.some((t) => /-.*605,00/.test(t)), `er is geen € 605,00 afgetrokken: ${tekst.filter((t) => /,00/.test(t)).join(' | ')}`);
    assert.ok(!tekst.some((t) => /968,00/.test(t)), 'hier stond het te hoge bedrag van € 968,00');
  });

  /* De tegenhanger: met één aanbetaling blijft er "factuur" staan, enkelvoud. */
  test('met één aanbetaling blijft het enkelvoud', () => {
    const offerte = {
      id: 'o1', nummer: '2026-900', datum: '2026-12-01',
      klant: { naam: 'Mark de Vries', adres: 'Hoofdstraat 1' }, auto: { kenteken: 'XX99XX' },
      regels: [{ id: 'r1', soort: 'carplay', omschrijving: 'Alpine', aantal: 1, vastExclCent: 100000, uren: 0, toebehoren: [] }],
      factuur: f('2026-F001', 'aanbetaling', 36300),
      facturen: [f('2026-F001', 'aanbetaling', 36300)],
    };
    const tekst = [...Buffer.from(factuurPdf(offerte, INST, { soort: 'eind', nummer: '2026-F002' }).naarBytes())
      .toString('latin1').matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]);
    /* In een pdf staan haakjes met een schuine streep ervoor; die halen we
       eraf om te lezen wat er op het blad staat. */
    const kaal = tekst.map((t) => t.replace(/\\([()])/g, '$1'));
    assert.ok(kaal.some((t) => t.includes('Al betaald (factuur 2026-F001)')),
      `de enkelvoudsvorm is weg: ${kaal.filter((t) => t.includes('Al betaald')).join(' | ')}`);
    assert.ok(!kaal.some((t) => t.includes('facturen')), 'hier staat het meervoud bij één factuur');
  });
});

/**
 * IS DE KLUS NA DE AANBETALING KLEINER GEWORDEN, DAN KRIJGT DE KLANT GELD TERUG.
 *
 * Dat gebeurt in dit vak gewoon: de klant ziet af van de subwoofer, of er gaat
 * een goedkopere speaker in omdat de bestelde niet leverbaar is. Dan is er meer
 * aanbetaald dan de klus kost.
 *
 * De eindfactuur trok nooit meer af dan het totaal -- terecht, een negatieve
 * factuur bestaat niet -- maar zette dat afgeknipte bedrag ook op papier naast
 * het nummer van de aanbetalingsfactuur: "Al betaald (factuur 2026-F001)
 * -€ 363,00", terwijl die factuur € 450,00 was. Een onjuiste mededeling over
 * een factuur die de klant al heeft liggen, én het verzweeg dat hij geld
 * terugkrijgt.
 */
/**
 * EEN EINDFACTUUR HOORT MAAR ÉÉN KEER TE GAAN.
 *
 * Een aanbetaling mag twee keer — eerst voor de onderdelen, later nog eens —
 * maar afrekenen doe je één keer. Toch kon dat, en niets zei er iets over.
 *
 * Nagespeeld in de app zelf, op een offerte van € 1.210,00: 30% aanbetaald en
 * daarna twee keer op Eindfactuur getikt. Er gingen twee facturen de deur uit,
 * 2026-F002 én 2026-F003, allebei van € 847,00 — samen met de aanbetaling
 * € 2.057,00 gefactureerd op een klus van € 1.210,00.
 */
describe('wat er al afgerekend is', () => {
  const f = (nummer, soort, inclCent) => ({ nummer, soort, inclCent });

  test('telt de eindfacturen en de facturen ineens op', () => {
    const r = alGefactureerdVan({
      facturen: [f('2026-F001', 'aanbetaling', 36300), f('2026-F002', 'eind', 84700), f('2026-F003', 'eind', 84700)],
    });
    assert.equal(r.inclCent, 169400);
    assert.deepEqual(r.nummers, ['2026-F002', '2026-F003']);
  });

  test('een aanbetaling telt hier niet mee', () => {
    const r = alGefactureerdVan({ facturen: [f('2026-F001', 'aanbetaling', 36300)] });
    assert.deepEqual(r, { inclCent: 0, nummers: [] }, 'een aanbetaling is nog geen afrekening');
  });

  test('alles ineens telt wel mee', () => {
    assert.equal(alGefactureerdVan({ facturen: [f('2026-F001', 'volledig', 121000)] }).inclCent, 121000);
  });

  test('zonder facturen is er niets afgerekend', () => {
    for (const leeg of [{}, { facturen: [] }, { facturen: null }, null, undefined,
      { factuur: f('2026-F001', 'aanbetaling', 36300) }]) {
      assert.deepEqual(alGefactureerdVan(leeg), { inclCent: 0, nummers: [] });
    }
  });

  test('een kapot bedrag telt als nul en niet als NaN', () => {
    assert.equal(alGefactureerdVan({
      facturen: [f('2026-F002', 'eind', 84700), f('2026-F003', 'eind', undefined)],
    }).inclCent, 84700);
  });

  /* De twee hangen samen: wat al betaald is en wat al afgerekend is mogen
     elkaar niet overlappen, anders telt een factuur twee keer mee. */
  test('een factuur telt maar bij één van de twee', () => {
    const offerte = {
      facturen: [f('2026-F001', 'aanbetaling', 36300), f('2026-F002', 'eind', 84700)],
    };
    assert.equal(alBetaaldVan(offerte).inclCent, 36300);
    assert.equal(alGefactureerdVan(offerte).inclCent, 84700);
    assert.equal(
      alBetaaldVan(offerte).inclCent + alGefactureerdVan(offerte).inclCent,
      121000,
      'samen hoort dat het hele offertebedrag te zijn'
    );
  });
});

describe('meer aanbetaald dan de klus kost', () => {
  const regels = [{ id: 'r1', soort: 'carplay', omschrijving: 'Alpine', aantal: 1, vastExclCent: 30000, uren: 0, toebehoren: [] }];
  const offerte = {
    id: 'o1', nummer: '2026-014', datum: '2026-12-01',
    klant: { naam: 'Mark de Vries', adres: 'Hoofdstraat 1' }, auto: { kenteken: 'XX99XX' },
    regels,
    factuur: { nummer: '2026-F001', soort: 'aanbetaling', inclCent: 45000 },
    facturen: [{ nummer: '2026-F001', soort: 'aanbetaling', inclCent: 45000 }],
  };

  test('de rekensom houdt het werkelijk betaalde bedrag apart', () => {
    const e = eindafrekening(regels, INST, 0, 45000);
    assert.equal(e.totaalInclCent, 36300);
    assert.equal(e.betaaldInclCent, 45000, 'dit is wat de klant werkelijk heeft overgemaakt');
    assert.equal(e.reedsBetaaldInclCent, 36300, 'en niet meer dan dit kan er afgetrokken worden');
    assert.equal(e.terugTeBetalenInclCent, 8700);
    assert.equal(e.teBetalenInclCent, 0, 'een negatieve eindfactuur bestaat niet');
  });

  test('de factuur noemt het bedrag dat de klant echt heeft betaald', () => {
    const tekst = [...Buffer.from(factuurPdf(offerte, INST, { soort: 'eind', nummer: '2026-F002' }).naarBytes())
      .toString('latin1').matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]);
    const regel = tekst.findIndex((t) => t.includes('Al betaald'));
    assert.ok(regel >= 0, 'de regel "Al betaald" staat er niet');
    assert.ok(tekst.some((t) => /-.*450,00/.test(t)),
      `er staat niet -€ 450,00 op: ${tekst.filter((t) => /,00/.test(t)).join(' | ')}`);
    assert.ok(!tekst.some((t) => /-.*363,00/.test(t)),
      'hier stond het afgeknipte bedrag, alsof factuur F001 € 363,00 was');
  });

  test('en zegt erbij dat de klant geld terugkrijgt', () => {
    const tekst = [...Buffer.from(factuurPdf(offerte, INST, { soort: 'eind', nummer: '2026-F002' }).naarBytes())
      .toString('latin1').matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]).join(' ');
    assert.match(tekst, /Te veel betaald/, 'nergens staat dat er te veel betaald is');
    assert.match(tekst, /87,00/, 'het bedrag dat de klant terugkrijgt staat er niet bij');
  });

  /* De tegenhanger: bij een gewone eindfactuur hoort die regel er niet te
     staan, anders schrik je de klant onnodig op. */
  test('bij een gewone eindfactuur staat die regel er niet', () => {
    const gewoon = {
      ...offerte,
      factuur: { nummer: '2026-F001', soort: 'aanbetaling', inclCent: 10890 },
      facturen: [{ nummer: '2026-F001', soort: 'aanbetaling', inclCent: 10890 }],
    };
    const tekst = [...Buffer.from(factuurPdf(gewoon, INST, { soort: 'eind', nummer: '2026-F002' }).naarBytes())
      .toString('latin1').matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]).join(' ');
    assert.doesNotMatch(tekst, /Te veel betaald/);
    assert.match(tekst, /254,10/, 'het gewone restant klopt niet meer');
  });

  test('precies afbetaald geeft geen terugbetaling', () => {
    const e = eindafrekening(regels, INST, 0, 36300);
    assert.equal(e.terugTeBetalenInclCent, 0);
    assert.equal(e.teBetalenInclCent, 0);
  });
});

describe('de drie soorten factuur', () => {
  const datum = new Date('2026-09-20');
  const inst = { ...INST, iban: 'NL84KNAB0776239147', tenaamstelling: 'Audio Upgrade Emmen' };
  const basis = {
    nummer: '2026-014', datum, kortingExclCent: 5000,
    klant: { naam: 'Mark de Vries', adres: 'Hoofdstraat 12, 7811 AA Emmen' },
    auto: { kenteken: 'XX99XX', merk: 'Volkswagen', model: 'Golf VII' },
    regels: [{ omschrijving: 'CarPlay', aantal: 1, vastExclCent: 57438, inkoopCent: 22222 }],
  };
  const deel = aanbetaling(basis.regels, inst, 30, basis.kortingExclCent);
  const metAanbetaling = { ...basis, factuur: { nummer: '2026-F014', inclCent: deel.inclCent } };
  const tekst = (soort, offerte = basis) => Buffer.from(
    factuurPdf(offerte, inst, { soort, nummer: '2026-F015', datum, percentage: 30 }).naarBytes()
  ).toString('latin1');

  test('de eindfactuur laat zien wat er al betaald is', () => {
    const pdf = tekst('eind', metAanbetaling);
    assert.match(pdf, /Eindafrekening offerte 2026-014/);
    // De haakjes staan in een pdf met een schuine streep ervoor, dus daar
    // zoeken we niet op.
    assert.match(pdf, /Al betaald/, 'de aanbetaling wordt niet verantwoord');
    assert.match(pdf, /2026-F014/, 'het nummer van de aanbetalingsfactuur ontbreekt');
    assert.ok(pdf.includes(euro(deel.inclCent).replace('€ ', '')), 'het betaalde bedrag ontbreekt');
    const e = eindafrekening(basis.regels, inst, basis.kortingExclCent, deel.inclCent);
    assert.ok(pdf.includes(euro(e.teBetalenInclCent).replace('€ ', '')), 'het restbedrag ontbreekt');
  });

  test('en dat de klus daarmee is afgerekend', () => {
    assert.match(tekst('eind', metAanbetaling), /volledig afgerekend/i);
    assert.match(tekst('eind', metAanbetaling), /uitgevoerd en de auto is opgeleverd/i);
  });

  test('alles ineens rekent geen aanbetaling af', () => {
    const pdf = tekst('volledig');
    assert.doesNotMatch(pdf, /Al betaald/);
    const e = eindafrekening(basis.regels, inst, basis.kortingExclCent, 0);
    assert.ok(pdf.includes(euro(e.teBetalenInclCent).replace('€ ', '')));
  });

  test('de korting staat op elke soort factuur', () => {
    for (const soort of ['eind', 'volledig']) {
      assert.match(tekst(soort, metAanbetaling), /Korting/, `ontbreekt bij ${soort}`);
    }
  });

  test('een onbekende soort valt terug op de aanbetaling', () => {
    // Liever een aanbetalingsfactuur dan een lege pagina.
    assert.match(tekst('zomaariets'), /Aanbetaling 30%/);
  });

  test('ook een eindfactuur verklapt geen inkoop of marge', () => {
    const pdf = tekst('eind', metAanbetaling);
    for (const verboden of ['222,22', 'marge', '75,00']) {
      assert.doesNotMatch(pdf, new RegExp(verboden, 'i'), `"${verboden}" staat erop`);
    }
    // Zonder de voorwaarden achterin komt het woord "uurtarief" er niet op voor.
    assert.doesNotMatch(
      tekst('eind', { ...metAanbetaling, voorwaardenBijlage: false }),
      /uurtarief/i
    );
  });
});

/**
 * DE AFSPRAKEN OP PAPIER.
 *
 * Justus appte deze dingen los na elke offerte: hoe lang hij geldig is,
 * wanneer je kosteloos kunt afzeggen, wat de garantie inhoudt. Eén vergeten
 * en het staat nergens zwart op wit. Nu staan ze op de pdf, dus moeten ze er
 * ook echt op staan — en niet per ongeluk een belofte doen die niet geldt.
 */
describe('de afspraken op de offerte en de factuur', () => {
  test('sterretjes van de site horen niet in een pdf', () => {
    assert.equal(zonderOpmaak('een **vette** kop'), 'een vette kop');
    assert.equal(zonderOpmaak(''), '');
    assert.equal(zonderOpmaak(undefined), '');
  });

  test('de annuleertermijn komt uit de eigen voorwaarden', () => {
    // Staat er in artikel 9 ineens een ander aantal dagen, dan schuift dat
    // hier vanzelf mee. Twee verschillende termijnen op één stuk papier is
    // precies de ruzie die je niet wilt.
    const dagen = annuleertermijn();
    assert.ok(Number.isInteger(dagen) && dagen > 0, `rare termijn: ${dagen}`);
    const punten = kernpunten({ annuleerDagen: dagen }).join(' ');
    assert.ok(punten.includes(`${dagen} dagen voor de afgesproken dag`));
  });

  test('op afstand afgesproken: dan staat de bedenktijd erop', () => {
    const punten = kernpunten({ opAfstand: true }).join(' ');
    assert.match(punten, /14 dagen bedenktijd/);
  });

  test('in de werkplaats afgesproken: dan juist niet', () => {
    // Er is dan geen wettelijke bedenktijd. Hem toch beloven kost Justus geld.
    const punten = kernpunten({ opAfstand: false }).join(' ');
    assert.doesNotMatch(punten, /bedenktijd/i);
    assert.doesNotMatch(punten, /herroep/i);
  });

  test('vraagt de klant om direct te beginnen, dan staat dat er ook op', () => {
    // Zonder die zin moet Justus bij afzeggen álles terugbetalen, ook het
    // werk dat er al in zit. Mét die zin alleen wat er al gedaan is.
    const met = kernpunten({ opAfstand: true, startDirect: true }).join(' ');
    assert.match(met, /uitdrukkelijk/);
    const zonder = kernpunten({ opAfstand: true, startDirect: false }).join(' ');
    assert.doesNotMatch(zonder, /uitdrukkelijk/);
  });

  test('"direct beginnen" kan niet zonder bedenktijd', () => {
    // Anders staat er een zin over 14 dagen die nergens op slaat.
    const punten = kernpunten({ opAfstand: false, startDirect: true }).join(' ');
    assert.doesNotMatch(punten, /uitdrukkelijk/);
  });

  test('een zakelijke klant krijgt geen bedenktijd en geen btw-belofte', () => {
    // De bedenktijd is een consumentenrecht, en bij een bedrijf staan de
    // bedragen exclusief btw. "Inclusief btw" zou er dan pertinent naast zitten.
    const punten = kernpunten({ opAfstand: true, startDirect: true, zakelijk: true }).join(' ');
    assert.doesNotMatch(punten, /bedenktijd/i);
    assert.doesNotMatch(punten, /inclusief montage en btw/i);
    assert.match(punten, /btw staat er apart bij/i);
  });

  test('werken op afspraak staat er nog steeds op', () => {
    // Stond op de oude offerte en hoort er nog steeds op: alles gaat op afspraak.
    assert.match(kernpunten().join(' '), /uitsluitend op afspraak/i);
  });

  test('de drie conversietroeven staan er altijd op', () => {
    for (const opties of [{ opAfstand: true }, { opAfstand: false }]) {
      const punten = kernpunten(opties).join(' ');
      assert.match(punten, /all-in/i, 'de all-in prijs ontbreekt');
      assert.match(punten, /fabrieksgarantie/i, 'de fabrieksgarantie ontbreekt');
      assert.match(punten, /levenslange garantie/i, 'de garantie op montage ontbreekt');
    }
  });

  test('op een factuur staat het eigendomsvoorbehoud, op een offerte niet', () => {
    assert.match(kernpunten({ soort: 'factuur' }).join(' '), /eigendom totdat/i);
    assert.doesNotMatch(kernpunten({ soort: 'offerte' }).join(' '), /eigendom totdat/i);
  });

  test('de geldigheidsdatum en de vervaldatum staan op het juiste stuk', () => {
    assert.match(kernpunten({ soort: 'offerte', geldigTot: '30-09-2026' }).join(' '), /30-09-2026/);
    assert.match(kernpunten({ soort: 'factuur', vervaldatum: '14-10-2026' }).join(' '), /14-10-2026/);
  });

  test('het blijven er weinig genoeg om te lezen', () => {
    // Wie vijf regels ziet leest ze, wie twintig regels ziet leest er geen een.
    assert.ok(kernpunten({ opAfstand: true, startDirect: true }).length <= 10);
  });

  test('de bijlage is één op één de voorwaarden van de site', () => {
    const v = volledigeVoorwaarden();
    assert.ok(v.artikelen.length >= 10, 'er ontbreken artikelen');
    assert.ok(v.kop && v.bijgewerkt, 'kop of datum ontbreekt');
    // Geen sterretjes meer: die betekenen in een pdf niets.
    const alles = v.artikelen.flatMap((a) => a.punten).join(' ');
    assert.doesNotMatch(alles, /\*\*/);
    // Elk artikel heeft tekst; een lege kop in een bijlage is slordig.
    for (const a of v.artikelen) {
      assert.ok(a.punten.length > 0, `${a.kop} is leeg`);
    }
  });
});

/**
 * DE VOORWAARDEN OP DE PDF ZELF.
 *
 * Voorwaarden gelden pas als de klant ze ook echt gekregen heeft. Staan ze
 * er niet op, dan kun je je er achteraf niet op beroepen.
 */
describe('de voorwaarden op de pdf', () => {
  const offerte = {
    nummer: '2026-020',
    datum: new Date('2026-09-16T10:00:00'),
    geldigTot: '30-09-2026',
    klant: { naam: 'Mark de Vries', adres: 'Hoofdstraat 12, 7811 AA Emmen' },
    auto: { kenteken: 'XX99XX', merk: 'Volkswagen', model: 'Golf VII' },
    regels: [{ omschrijving: 'CarPlay', aantal: 1, vastExclCent: 57438 }],
  };
  const lees = (extra = {}) => Buffer.from(
    offertePdf({ ...offerte, ...extra }, INST).naarBytes()
  ).toString('latin1');

  test('de korte punten staan op de offerte', () => {
    const pdf = lees();
    assert.match(pdf, /14 dagen bedenktijd/);
    assert.match(pdf, /levenslange garantie/);
    assert.match(pdf, /fabrieksgarantie/);
  });

  test('de volledige voorwaarden gaan als bijlage mee', () => {
    const pdf = lees();
    assert.match(pdf, /Artikel 1/, 'de bijlage ontbreekt');
    assert.match(pdf, /Herroeping/, 'het herroepingsrecht ontbreekt in de bijlage');
    assert.ok(pdf.match(/\/Type \/Page[^s]/g).length >= 2, 'de bijlage past niet op een pagina');
  });

  test('zet je de bijlage uit, dan is het weer één blaadje', () => {
    const pdf = lees({ voorwaardenBijlage: false });
    assert.equal(pdf.match(/\/Type \/Page[^s]/g).length, 1);
    assert.doesNotMatch(pdf, /Artikel 1/);
  });

  test('in de werkplaats afgesproken: geen bedenktijd op de offerte', () => {
    const pdf = lees({ opAfstand: false, voorwaardenBijlage: false });
    assert.doesNotMatch(pdf, /bedenktijd/i);
  });

  test('een offerte van voor deze versie krijgt gewoon de voorwaarden', () => {
    // Zonder de velden: dan gelden de standaarden, en die staan aan.
    const oud = { ...offerte };
    delete oud.opAfstand;
    delete oud.voorwaardenBijlage;
    const pdf = Buffer.from(offertePdf(oud, INST).naarBytes()).toString('latin1');
    assert.match(pdf, /14 dagen bedenktijd/);
    assert.match(pdf, /Artikel 1/);
  });

  test('de factuur krijgt dezelfde afspraken mee', () => {
    const pdf = Buffer.from(
      factuurPdf(offerte, { ...INST, iban: 'NL00BANK0123456789' },
        { nummer: '2026-F020', datum: offerte.datum, percentage: 30 }).naarBytes()
    ).toString('latin1');
    assert.match(pdf, /14 dagen bedenktijd/);
    assert.match(pdf, /eigendom totdat/i);
    assert.match(pdf, /Artikel 1/);
  });
});

/**
 * DE AGENDA.
 *
 * Een inbouw gaat niet mis op de dag zelf, maar twee weken eerder toen de
 * onderdelen nog niet besteld waren. Daarom moeten deze datums kloppen — en
 * moet er nooit "bestellen" staan bij een klant die nog niet aanbetaald heeft.
 */
describe('de agenda', () => {
  const inst = { bestelDagen: 14 };
  const vandaag = new Date(2026, 8, 16);   // 16 september 2026
  const klus = (extra = {}) => ({
    nummer: '2026-014',
    klant: { naam: 'Mark de Vries', telefoon: '0612345678' },
    auto: { merk: 'Volkswagen', model: 'Golf VII', kenteken: 'XX99XX' },
    regels: [{ omschrijving: 'CarPlay', soort: 'carplay', aantal: 1, vastExclCent: 57438 }],
    inbouwdatum: '2026-10-07',
    inbouwtijd: '09:00',
    status: 'verstuurd',
    ...extra,
  });

  test('een datum schuift niet op door de tijdzone', () => {
    // new Date('2026-10-07') is middernacht in Greenwich. Links van ons is dat
    // 6 oktober, en dan staat de klant een dag te vroeg voor de deur.
    const d = opMiddernacht('2026-10-07');
    assert.equal(d.getDate(), 7);
    assert.equal(d.getMonth(), 9);
    assert.equal(d.getFullYear(), 2026);
  });

  test('dagen tellen gaat over de zomertijd heen goed', () => {
    // In de nacht van 25 oktober 2026 gaat de klok een uur terug. Reken je in
    // uren, dan kom je er een dag naast te zitten.
    assert.equal(dagenTussen('2026-10-20', '2026-11-03'), 14);
    assert.equal(dagenTussen('2026-03-25', '2026-04-08'), 14);
  });

  test('de besteldag ligt het ingestelde aantal dagen ervoor', () => {
    assert.equal(datumNl(bestelUiterlijk('2026-10-07', 14)), '23-09-2026');
    assert.equal(datumNl(bestelUiterlijk('2026-10-07', 21)), '16-09-2026');
    // Ook over een maandgrens heen.
    assert.equal(datumNl(bestelUiterlijk('2026-01-05', 14)), '22-12-2025');
  });

  test('hoe lang nog staat er in gewone taal', () => {
    assert.equal(hoeLangNog(0), 'vandaag');
    assert.equal(hoeLangNog(1), 'morgen');
    assert.equal(hoeLangNog(-1), 'gisteren');
    assert.equal(hoeLangNog(9), 'over 9 dagen');
    assert.equal(hoeLangNog(-4), '4 dagen geleden');
  });

  test('zonder aanbetaling zegt de app: nog niet bestellen', () => {
    // De belangrijkste regel van dit hele scherm. Bestel je op eigen kosten
    // voor een klant die niet aanbetaalt, dan lig jij met de onderdelen.
    const i = agendaItem(klus({ status: 'verstuurd' }), inst, vandaag);
    assert.equal(i.aanbetaald, false);
    assert.equal(i.bestellen, 'wacht');
  });

  test('met aanbetaling en de besteldag bereikt: nu bestellen', () => {
    const i = agendaItem(klus({ status: 'aanbetaald' }), inst, new Date(2026, 8, 23));
    assert.equal(i.bestellen, 'nu');
    assert.equal(i.bestelDagenTot, 0);
  });

  test('met aanbetaling en nog tijd zeurt hij niet', () => {
    const i = agendaItem(klus({ status: 'aanbetaald' }), inst, vandaag);
    assert.equal(i.bestellen, 'straks');
  });

  test('besteldag voorbij zonder aanbetaling is te laat', () => {
    const i = agendaItem(klus({ status: 'verstuurd' }), inst, new Date(2026, 8, 30));
    assert.equal(i.bestellen, 'te-laat');
  });

  test('is er besteld, dan houdt hij erover op', () => {
    const i = agendaItem(klus({ status: 'aanbetaald', besteld: true }), inst, new Date(2026, 8, 30));
    assert.equal(i.bestellen, 'gedaan');
  });

  test('een klus zonder datum staat niet in de agenda', () => {
    assert.equal(agendaItem(klus({ inbouwdatum: '' }), inst, vandaag), null);
    assert.equal(agenda([klus({ inbouwdatum: '' }), klus()], inst, vandaag).length, 1);
  });

  test('de eerstvolgende klus staat bovenaan', () => {
    const lijst = agenda([
      klus({ nummer: 'a', inbouwdatum: '2026-11-02' }),
      klus({ nummer: 'b', inbouwdatum: '2026-09-20' }),
      klus({ nummer: 'c', inbouwdatum: '2026-10-07' }),
    ], inst, vandaag);
    assert.deepEqual(lijst.map((i) => i.nummer), ['b', 'c', 'a']);
  });
});

/**
 * HET AGENDABESTAND.
 *
 * Dit is wat de melding daadwerkelijk geeft: de app kan dat zelf niet, de
 * agenda op de telefoon wel. Gaat hier iets mis, dan piept er niets en staat
 * Justus op een dinsdag zonder onderdelen.
 */
describe('het agendabestand', () => {
  const item = agendaItem({
    nummer: '2026-014',
    klant: { naam: 'Mark, de Vries; en zoon', telefoon: '0612345678' },
    auto: { merk: 'Volkswagen', model: 'Golf VII', kenteken: 'XX99XX' },
    inbouwdatum: '2026-10-07',
    inbouwtijd: '09:00',
    status: 'aanbetaald',
  }, { bestelDagen: 14 }, new Date(2026, 8, 16));
  const ics = () => icsVoorKlus(item, { voorbereiding: voorbereiding({ regels: [] }) });
  /* Een lange regel staat in stukken in het bestand. Een agenda plakt hem bij
     het inlezen weer aan elkaar; om te controleren wat er staat doen wij dat
     hier ook. */
  const gelezen = (t = ics()) => ontvouw(t);

  test('het is een geldig agendabestand', () => {
    const t = ics();
    assert.match(t, /^BEGIN:VCALENDAR\r\n/);
    assert.match(t, /END:VCALENDAR\r\n$/);
    assert.match(t, /VERSION:2\.0/);
    // Regeleindes met een wagenretour: zonder dat weigeren sommige agenda's hem.
    assert.ok(!/[^\r]\n/.test(t), 'er staat een regeleinde zonder wagenretour in');
  });

  test('er staan twee afspraken in: de inbouw en het bestellen', () => {
    const t = ics();
    assert.equal(t.match(/BEGIN:VEVENT/g).length, 2);
    assert.match(t, /DTSTART:20261007T090000/, 'de inbouwdag klopt niet');
    assert.match(t, /DTSTART:20260923T080000/, 'de besteldag klopt niet');
  });

  test('de wekkers staan een week en een dag van tevoren', () => {
    const t = ics();
    assert.match(t, /TRIGGER:-P7D/, 'de wekker van een week vooraf ontbreekt');
    assert.match(t, /TRIGGER:-P1D/, 'de wekker van een dag vooraf ontbreekt');
    assert.equal(t.match(/BEGIN:VALARM/g).length, 3);
  });

  test('een komma in een klantnaam breekt het bestand niet', () => {
    // Zonder ontsnappen houdt de agenda de helft van de regel over.
    assert.match(gelezen(), /Mark\\, de Vries\\; en zoon/);
    assert.equal(icsTekst('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');
  });

  test('geen regel langer dan 75 tekens', () => {
    // Dat is de grens die de norm stelt; erboven weigeren agenda's het bestand.
    for (const regel of ics().split('\r\n')) {
      assert.ok(regel.length <= 75, `te lang (${regel.length}): ${regel.slice(0, 40)}...`);
    }
    // En wat opgevouwen is moet met een spatie beginnen, anders is het een
    // nieuwe regel in plaats van een vervolg.
    assert.deepEqual(vouwOp('x'.repeat(150)).slice(1).map((r) => r[0]), [' ', ' ']);
    // En na het weer aan elkaar plakken moet er hetzelfde staan als ervoor.
    assert.equal(ontvouw(vouwOp('x'.repeat(150)).join('\r\n')), 'x'.repeat(150));
  });

  test('de voorbereiding gaat mee in de afspraak', () => {
    const t = gelezen(icsVoorKlus(item, { voorbereiding: voorbereiding({ regels: [{ soort: 'dsp' }] }) }));
    assert.match(t, /Werkbon uitgedraaid/);
    assert.match(t, /tuningsoftware/, 'de dsp-stap ontbreekt');
  });

  test('de bestandsnaam zegt om welke auto het gaat', () => {
    assert.equal(icsBestandsnaam(item), 'inbouw-2026-014-XX99XX.ics');
  });
});

/**
 * DE VOORBEREIDING.
 *
 * Twee lijstjes: een week vooraf en de dag ervoor. Ze moeten meebewegen met
 * wat er op de offerte staat — een dsp-stap bij een klus zonder dsp is ruis,
 * en ruis is hoe je stopt met lezen.
 */
describe('de voorbereiding', () => {
  /**
   * WAT DE WERKBLOKKEN WETEN, MOET DE VOORBEREIDING OOK WETEN.
   *
   * Een actieve subwoofer onder de stoel heeft een kabel vanaf de accu, een
   * zekering bij de pluspool en een massapunt nodig -- net als een
   * versterker. De werkblokken wisten dat (het blok 'accu-voor' en het
   * versterkerblok staan allebei op 'subwoofer'), maar de voorbereiding niet:
   * de stroomstap stond alleen op 'versterker' en 'dsp'.
   *
   * Stond er op de offerte alleen een sub, dan kwam "Stroomplan rond" nergens
   * voor en lag de soldeerbout niet klaar, terwijl de werkbon je een week
   * later wel afrekent op een zekering binnen de 30 cm.
   *
   * Deze test legt de twee lijsten naast elkaar in plaats van de soorten nog
   * een keer op te schrijven: welk soort werk de werkblokken als stroomwerk
   * zien, ziet de voorbereiding ook zo.
   */
  test('elk soort dat stroomwerk is, staat ook op de stroomstap vooraf', () => {
    const stroomBlokken = WERKBLOKKEN.filter((b) =>
      b.stappen.some((s) => /stroomkabel|zekering|massa/i.test(`${s.tekst} ${s.let || ''}`))
    );
    const soortenMetStroomwerk = new Set(
      stroomBlokken.flatMap((b) => b.soorten).filter((s) => s !== '*')
    );
    assert.ok(soortenMetStroomwerk.size >= 3, 'geen stroomblokken gevonden -- deze test kijkt naar niets');

    const stroomStap = WEEK.find((s) => /Stroomplan/.test(s.tekst));
    assert.ok(stroomStap, 'de stroomstap staat niet meer in de weeklijst');
    for (const soort of soortenMetStroomwerk) {
      assert.ok(
        stroomStap.soorten.includes(soort),
        `${soort} is stroomwerk op de werkbon, maar staat niet op de stroomstap van de voorbereiding`
      );
    }
  });

  test('een klus met alleen een subwoofer krijgt het stroomplan en de soldeerbout', () => {
    const v = voorbereiding({ regels: [{ naam: 'Actieve subwoofer', soort: 'subwoofer', aantal: 1 }] });
    assert.ok(v.week.some((t) => /Stroomplan rond/.test(t)), 'geen stroomplan bij een sub-only klus');
    assert.ok(v.dag.some((t) => /Soldeerbout/.test(t)), 'geen soldeerbout bij een sub-only klus');
  });

  /* De afstand van de hoofdzekering stond op twee plekken los ingetikt: het
     plan zei 45 cm en de werkbon 30 cm, allebei als harde grens. Nu komen ze
     uit bedrading.js. Deze test bewaakt dat er nergens weer een los getal
     binnensluipt. */
  test('de afstand van de hoofdzekering staat nergens los ingetikt', () => {
    const bronnen = ['src/lib/headroom/stappen.js', 'src/lib/headroom/werkbon.js', 'src/pages/headroom.astro'];
    for (const pad of bronnen) {
      if (!existsSync(pad)) continue;
      const bron = readFileSync(pad, 'utf8');
      const losse = bron.match(/\b\d{2}\s*cm\b(?=[^\n]*(?:zekering|accupool|pluspool))/gi) || [];
      assert.deepEqual(losse, [], `${pad}: hier staat de afstand met de hand ingetikt (${losse.join(', ')})`);
    }
    const lijst = stappenlijst(['versterker']);
    const tekst = JSON.stringify(lijst);
    assert.ok(tekst.includes(`${HOOFDZEKERING_DOEL_CM} cm`), 'het doel staat niet in de werkinstructie');
    assert.ok(tekst.includes(`${HOOFDZEKERING_MAX_CM} cm`), 'de grens staat niet in de werkinstructie');
  });

  test('altijd-stappen staan er bij elke klus op', () => {
    const v = voorbereiding({ regels: [] });
    assert.ok(v.week.some((t) => /Onderdelen besteld/.test(t)));
    assert.ok(v.dag.some((t) => /uitgepakt en gecontroleerd/.test(t)));
    assert.ok(v.dag.some((t) => /Werkbon/.test(t)));
  });

  test('stappen die er niet bij horen blijven weg', () => {
    const zonder = voorbereiding({ regels: [{ soort: 'carplay' }] });
    assert.ok(!zonder.dag.some((t) => /tuningsoftware/.test(t)), 'dsp-stap bij een klus zonder dsp');
    const met = voorbereiding({ regels: [{ soort: 'dsp' }] });
    assert.ok(met.dag.some((t) => /tuningsoftware/.test(t)));
  });

  test('bij carplay wordt naar het fabrieksscherm gevraagd', () => {
    const v = voorbereiding({ regels: [{ soort: 'carplay' }] });
    assert.ok(v.week.some((t) => /fabrieksscherm/i.test(t)));
  });

  test('het blijven lijstjes die je nog leest', () => {
    const v = voorbereiding({ regels: [{ soort: 'carplay' }, { soort: 'dsp' }, { soort: 'demping' }] });
    assert.ok(v.week.length <= 9, `te lang: ${v.week.length}`);
    assert.ok(v.dag.length <= 10, `te lang: ${v.dag.length}`);
  });

  test('op het scherm staat er uitleg bij waar dat helpt', () => {
    const v = voorbereidingMetWaarom({ regels: [] });
    assert.ok(v.dag.every((s) => typeof s.tekst === 'string'));
    assert.ok(v.dag.some((s) => s.waarom), 'nergens uitleg');
  });
});

/**
 * DE SNELKOPPELINGEN NAAR ELK TABBLAD.
 *
 * Justus wil de agenda rechtstreeks vanaf zijn beginscherm kunnen openen.
 * Daarvoor moet elk tabblad een eigen adres hebben, en moeten die adressen in
 * het app-bestand staan. Klopt er één niet, dan kom je op de offerte uit.
 */
describe('elk tabblad heeft een eigen adres', alsGebouwd, () => {
  const manifest = () => JSON.parse(readFileSync(`${DIST}headroom-manifest.json`, 'utf8'));

  test('de snelkoppelingen staan in het app-bestand', () => {
    const kort = manifest().shortcuts;
    assert.ok(Array.isArray(kort) && kort.length >= 4, 'er staan geen snelkoppelingen in');
    // Agenda bovenaan: Samsung toont er maar een paar, en dit is wat je
    // 's ochtends wilt zien.
    assert.equal(kort[0].name, 'Agenda');
  });

  test('elke snelkoppeling wijst naar een bestaand tabblad', () => {
    const html = readFileSync(`${DIST}headroom.html`, 'utf8');
    for (const kort of manifest().shortcuts) {
      const tab = new URL(kort.url, 'https://audioupgradeemmen.nl').searchParams.get('tab');
      assert.ok(tab, `geen tabblad in ${kort.url}`);
      assert.ok(TABBLADEN.some((t) => t.id === tab), `onbekend tabblad: ${tab}`);
      assert.match(html, new RegExp(`data-paneel="${tab}"`), `het paneel ${tab} bestaat niet`);
      assert.ok(kort.icons?.length, `${kort.name} heeft geen icoon`);
    }
  });

  test('elke snelkoppeling begint binnen de app', () => {
    // Valt een adres buiten het bereik van de app, dan opent hij in een
    // browservenster met adresbalk in plaats van als app.
    const m = manifest();
    for (const kort of m.shortcuts) {
      assert.ok(kort.url.startsWith(m.scope), `${kort.url} valt buiten ${m.scope}`);
    }
  });
});

/**
 * DE LUISTERSESSIE.
 *
 * Dit bericht gaat rechtstreeks naar een klant. Ontbreekt de instructie over
 * het hek, dan staat er iemand voor niets te wachten voor een dicht hek — en
 * dat is precies de afspraak die je niet goed begint.
 */
describe('de afspraak voor een luistersessie', () => {
  const sessie = {
    id: 'a1',
    voornaam: 'Mark',
    kenteken: 'XX99XX',
    datum: '2026-10-07',
    tijd: '14:00',
    duurMinuten: 45,
  };
  const tekst = (extra = {}) => bevestiging({ ...sessie, ...extra });

  test('de datum staat voluit met de dag erbij', () => {
    // "07-10" leest de een als 7 oktober en de ander als juli. Met de dagnaam
    // erbij kan dat niet meer misgaan, en zie je meteen of het je uitkomt.
    assert.equal(datumVoluit('2026-10-07'), 'woensdag 7 oktober 2026');
    assert.match(tekst(), /woensdag 7 oktober 2026/);
  });

  test('alles wat Justus gevraagd heeft staat erin', () => {
    const t = tekst();
    assert.match(t, /^Hoi Mark,/, 'de voornaam ontbreekt');
    assert.match(t, /14:00/, 'het tijdstip ontbreekt');
    assert.match(t, /XX-99-XX/, 'het kenteken ontbreekt');
    assert.match(t, /Charles Darwinstraat 35/, 'het adres ontbreekt');
    assert.match(t, /hek/, 'de instructie over het hek ontbreekt');
    assert.match(t, new RegExp(SITE.phoneDisplay.replace(/\+/g, '\\+')), 'het telefoonnummer ontbreekt');
  });

  test('het kenteken staat er met streepjes in', () => {
    // Zoals het op zijn kentekenbewijs staat, niet als een rij tekens.
    assert.match(tekst({ kenteken: 'xx99xx' }), /XX-99-XX/);
  });

  test('alleen de voornaam, ook als je de achternaam intikt', () => {
    assert.match(tekst({ voornaam: 'Mark de Vries' }), /^Hoi Mark,/);
  });

  test('zonder naam blijft het een net bericht', () => {
    // Geen "Hoi ," met een losse komma erin.
    assert.match(tekst({ voornaam: '' }), /^Hoi,/);
  });

  test('zonder duur geen verzonnen eindtijd', () => {
    // De app weet niet hoe lang het duurt; dan zegt hij er ook niets over.
    const t = tekst({ duurMinuten: 0 });
    assert.match(t, /Hoe laat: 14:00/);
    assert.doesNotMatch(t, /tot ongeveer/);
  });

  test('de eindtijd klopt en loopt niet over middernacht heen', () => {
    assert.match(tekst({ tijd: '14:00', duurMinuten: 45 }), /14:00 tot ongeveer 14:45/);
    assert.match(tekst({ tijd: '09:30', duurMinuten: 90 }), /09:30 tot ongeveer 11:00/);
    assert.match(tekst({ tijd: '23:30', duurMinuten: 90 }), /23:30 tot ongeveer 23:59/);
  });

  test('er staat niets in wat we niet kunnen waarmaken', () => {
    const t = tekst();
    assert.doesNotMatch(t, /garanti/i, 'een belofte die hier niet hoort');
    assert.doesNotMatch(t, /\bu\b/, 'op de hele site is het "je", niet "u"');
  });
});

/**
 * HET ADRES IN DE AGENDA-AFSPRAAK KOMT UIT SITE.JS.
 *
 * Het stond hier hard ingetikt, met de komma al ontsnapt:
 * "LOCATION:Charles Darwinstraat 35\\, 7825 AB Emmen". Vandaag klopte dat,
 * want het is hetzelfde adres als in site.js. Maar het is wel een tweede plek.
 *
 * Nagespeeld: ik heb het adres in site.js op een ander straatnaam gezet.
 * De offerte, de factuur en de werkbon gingen mee, de agenda-afspraak niet —
 * die bleef de klant naar het oude adres sturen. Dat is precies het geval dat
 * eraan komt: CLAUDE.md zegt dat er vanaf september 2026 een eigen loods komt
 * en dat het adres nog volgt.
 *
 * Een klant die naar het verkeerde adres rijdt is een afspraak kwijt, dus dit
 * moet één bron hebben. Deze test bewaakt dat.
 */
/**
 * DE AFSPRAAK IS ZO LANG ALS HET WERK DUURT.
 *
 * Elke afspraak liep van 09:00 tot 17:00, wat voor klus het ook was. De app
 * wist het wel — bij elk onderdeel staat hoeveel uur het kost en de offerte
 * telt dat op — maar gaf het nooit door aan de agenda.
 *
 * Dat kost op twee manieren werk. Een klus van twee uur zette zijn hele dag
 * vol, dus zei hij nee tegen iemand die er nog bij had gekund. En een klus van
 * twee dagen stond als één dag in de agenda, dus boekte hij de tweede dag
 * iemand anders in. Dat tweede is sinds The OEM+ Executive op twee werkdagen
 * staat de regel in plaats van de uitzondering.
 *
 * Nagemeten voor de reparatie: 2 uur, 16 uur en 24 uur werk gaven alle drie
 * precies dezelfde afspraak van 09:00 tot 17:00 op één dag.
 */
/**
 * TWEE KLUSSEN ZONDER OFFERTENUMMER MOGEN ELKAAR NIET OPETEN.
 *
 * Een agenda herkent een afspraak aan de UID. Die was `inbouw-<nummer>`, en
 * zonder nummer werd dat voor élke klus `inbouw-undefined`. Zet je er twee in
 * je agenda, dan is dat voor Google dezelfde afspraak: de tweede overschrijft
 * de eerste, zonder melding. Je mist een inbouw.
 */
describe('het kenmerk van een agenda-afspraak', () => {
  const klus = (extra) => agendaItem({
    id: 'o1', nummer: '2026-014',
    klant: { naam: 'Mark de Vries', telefoon: '0612345678' },
    auto: { merk: 'Volkswagen', model: 'Golf', kenteken: 'XX99XX' },
    regels: [{ id: 'r1', uren: 4, vastExclCent: 50000 }],
    inbouwdatum: '2027-02-10', inbouwtijd: '09:00', status: 'aanbetaald',
    ...extra,
  }, INST, new Date(2027, 0, 2));

  const uids = (item) => String(icsVoorKlus(item, { voorbereiding: voorbereiding({ regels: [] }) }))
    .split(/\r\n/).filter((r) => r.startsWith('UID:'));

  test('gebruikt gewoon het offertenummer', () => {
    assert.deepEqual(uids(klus({})), [
      'UID:inbouw-2026-014@audioupgradeemmen.nl',
      'UID:bestellen-2026-014@audioupgradeemmen.nl',
    ]);
  });

  test('en valt zonder nummer terug op het eigen kenmerk van de offerte', () => {
    const a = uids(klus({ id: 'oA', nummer: undefined }));
    const b = uids(klus({ id: 'oB', nummer: undefined, inbouwdatum: '2027-02-11' }));
    assert.notDeepEqual(a, b, 'twee klussen zonder nummer krijgen hetzelfde kenmerk');
    for (const u of [...a, ...b]) {
      assert.doesNotMatch(u, /undefined|null/, `het kenmerk is onbruikbaar: ${u}`);
    }
  });

  test('ook zonder nummer én zonder eigen kenmerk blijft het uit elkaar te houden', () => {
    const a = uids(klus({ id: undefined, nummer: undefined }));
    const b = uids(klus({ id: undefined, nummer: undefined, inbouwdatum: '2027-03-04' }));
    assert.notDeepEqual(a, b, 'twee klussen op verschillende dagen delen een kenmerk');
    for (const u of [...a, ...b]) assert.doesNotMatch(u, /undefined|null/);
  });

  test('zonder nummer staat er ook geen lege verwijzing in de omschrijving', () => {
    const t = ontvouw(String(icsVoorKlus(klus({ nummer: undefined }), {
      voorbereiding: voorbereiding({ regels: [] }),
    })));
    assert.doesNotMatch(t, /Offerte undefined/);
    assert.doesNotMatch(t, /DESCRIPTION:Offerte\s*\\n/, 'er staat een lege verwijzing naar een offerte');
  });
});

describe('hoe lang de auto in de agenda staat', () => {
  const INST = { ...STANDAARD_INSTELLINGEN };
  const VANDAAG = new Date(2026, 10, 9);
  /* 20 november 2026 is een vrijdag. Daardoor valt dag drie van een lange
     klus op een zondag, en dat is precies het geval dat we willen zien. */
  const VRIJDAG = new Date(2026, 10, 20);

  const offerteMet = (uren) => ({
    nummer: '2026-050', status: 'gegund',
    klant: { naam: 'Mark de Vries', telefoon: '0612345678' },
    auto: { merk: 'Volkswagen', model: 'Golf', kenteken: 'XX99XX' },
    inbouwdatum: VRIJDAG, inbouwtijd: '09:00',
    regels: uren === null ? [{ omschrijving: 'Nog niet ingevuld', aantal: 1, vastExclCent: 50000 }]
      : [{ omschrijving: 'Werk', aantal: 1, inkoopCent: 24000, margePct: 60, uren }],
  });

  const stempels = (uren) => {
    const ics = String(icsVoorKlus(agendaItem(offerteMet(uren), INST, VANDAAG), {
      voorbereiding: { dag: [] },
    }));
    return {
      start: ics.match(/DTSTART:(\d+T\d+)/)[1],
      eind: ics.match(/DTEND:(\d+T\d+)/)[1],
    };
  };

  test('een klus van twee uur blokkeert twee uur, niet de hele dag', () => {
    const { start, eind } = stempels(2);
    assert.equal(start, '20261120T090000');
    assert.equal(eind, '20261120T110000', `de afspraak loopt tot ${eind}`);
  });

  test('een klus van een werkdag loopt tot het eind van die dag', () => {
    const { eind } = stempels(8);
    assert.equal(eind, '20261120T170000');
  });

  test('The OEM+ Executive van twee werkdagen loopt door naar de volgende dag', () => {
    // Zestien uur werk. Stond dit op één dag, dan boekt hij dag twee dubbel.
    const { start, eind } = stempels(16);
    assert.equal(start, '20261120T090000');
    assert.equal(eind, '20261121T170000', `de tweede dag wordt niet geblokkeerd (${eind})`);
  });

  test('een halve tweede dag loopt tot halverwege die dag', () => {
    const { eind } = stempels(12);
    assert.equal(eind, '20261121T130000');
  });

  test('een lange klus slaat de zondag over, want dan is de werkplaats dicht', () => {
    /* 24 uur is drie werkdagen: vrijdag 20, zaterdag 21, en dan niet zondag
       22 maar maandag 23. */
    const { eind } = stempels(24);
    assert.equal(eind, '20261123T170000', `de zondag wordt meegeteld (${eind})`);
  });

  test('zonder uren in de offerte blijft het de werkdag die er altijd stond', () => {
    // Liever de oude aanname dan een afspraak van nul minuten.
    const { start, eind } = stempels(null);
    assert.equal(start, '20261120T090000');
    assert.equal(eind, '20261120T170000');
  });

  test('de Google-link blokkeert dezelfde twee dagen', () => {
    const links = googleLinksVoorKlus(agendaItem(offerteMet(16), INST, VANDAAG), {
      voorbereiding: { dag: [] },
    });
    const dates = new URL(links.inbouw.url).searchParams.get('dates');
    assert.equal(dates, '20261120T090000/20261121T170000');
  });

  test('een klus die later begint loopt ook later af', () => {
    // De eindtijd moet meebewegen met de starttijd, niet vastzitten op 17:00.
    const offerte = { ...offerteMet(3), inbouwtijd: '13:00' };
    const ics = String(icsVoorKlus(agendaItem(offerte, INST, VANDAAG), { voorbereiding: { dag: [] } }));
    assert.match(ics, /DTSTART:20261120T130000/);
    assert.match(ics, /DTEND:20261120T160000/);
  });

  /**
   * DE EINDTIJD IS ALTIJD EEN TIJD DIE OP EEN KLOK BESTAAT.
   *
   * De app telt de uren van een offerte op als `uren × aantal` per regel. Dat
   * zijn kommagetallen, en die tellen in een computer niet precies op: 3 uur
   * maal 3 plus 0,2 plus 0,2 wordt 9,399999999999999 in plaats van 9,4.
   * Daarna gaat er een werkdag van acht uur af en blijft er
   * 1,3999999999999995 uur over — maal zestig is dat 83,99999999999997
   * minuut.
   *
   * Zo rolde er een eindtijd "09:6.000000000000114" uit, en in het
   * agendabestand "DTEND:20261107T096.00000000000011400". Daar kan geen
   * agenda iets mee: je tikt op het bestand en er gebeurt niets, of de
   * afspraak komt er verminkt in.
   *
   * Nagerekend over 5184 offertes van drie regels met gewone uren: in tien
   * ervan was de eindtijd onbruikbaar. Het treft alleen klussen van meer dan
   * één werkdag — en sinds The OEM+ Executive op twee dagen staat, is dat
   * geen uitzondering meer.
   */
  test('de eindtijd is altijd uu:mm, ook bij uren die niet rond optellen', () => {
    const geldig = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
    let gemeten = 0;
    let scheef = 0;
    /* Uren zoals de app ze uitrekent: per regel een kommagetal maal een
       aantal, en dat opgeteld. */
    const perRegel = [0.1, 0.2, 0.25, 0.3, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4];
    for (const a of perRegel) {
      for (const b of perRegel) {
        for (const c of perRegel) {
          for (const aantal of [1, 3]) {
            const uren = totalen([
              { omschrijving: 'A', aantal, uren: a, inkoopCent: 1000 },
              { omschrijving: 'B', aantal: 1, uren: b, inkoopCent: 1000 },
              { omschrijving: 'C', aantal: 1, uren: c, inkoopCent: 1000 },
            ], INST).urenTotaal;
            /* Wat er na de hele werkdagen overblijft is het stuk dat de
               eindtijd bepaalt — en daar ontstaat de scheve minuut. Alleen
               die gevallen bewaken iets. */
            const restant = uren - (Math.max(1, Math.ceil(uren / 8)) - 1) * 8;
            if (!Number.isInteger(restant * 60)) scheef += 1;
            gemeten += 1;
            const tijd = werkBlok(VRIJDAG, '09:00', uren).eindTijd;
            assert.match(tijd, geldig,
              `bij ${uren} uur komt er "${tijd}" uit`);
          }
        }
      }
    }
    assert.ok(gemeten > 300, `te weinig gevallen nagerekend (${gemeten})`);
    assert.ok(scheef > 10,
      `maar ${scheef} urensommen laten een scheve minuut over; de test meet te weinig`);
  });

  test('en dan staat er ook een bruikbare tijd in het agendabestand', () => {
    /* 16,1 uur is het geval uit de uitleg hierboven: twee werkdagen plus zes
       minuten. */
    const ics = String(icsVoorKlus({
      datum: VRIJDAG, tijd: '09:00', uren: 16.1,
      besteldag: new Date(2026, 10, 6), wie: 'Jan Jansen', nummer: '2026-001',
    }, { voorbereiding: { dag: [] } }));
    for (const regel of ics.split(/\r?\n/).filter((r) => /^DT(START|END|STAMP)/.test(r))) {
      assert.match(regel, /^DT(START|END|STAMP):\d{8}T\d{6}Z?$/,
        `onbruikbare regel in het agendabestand: "${regel}"`);
    }
  });

  /**
   * EEN KLUS DIE OVER MIDDERNACHT LOOPT.
   *
   * De eindtijd bleef op 23:59 staan zodra hij over middernacht ging, omdat
   * de dag niet meeschoof. Een klus van acht uur die op donderdagavond om
   * 17:00 begint — koopavond, de werkplaats is open tot 20:00 — eindigde
   * volgens de agenda om 23:59 in plaats van om 01:00 de dag erna.
   */
  test('loopt de klus over middernacht, dan schuift de dag mee', () => {
    const blok = werkBlok(VRIJDAG, '17:00', 8);
    assert.equal(blok.eindTijd, '01:00', `de klus eindigt om ${blok.eindTijd}`);
    assert.equal(blok.dagen, 1, 'acht uur is en blijft één werkdag');
    const dagOp = Math.round((blok.eindDatum - opMiddernacht(VRIJDAG)) / 86400000);
    assert.equal(dagOp, 1, 'de einddatum schuift niet mee over middernacht');
  });

  test('en een gewone klus overdag blijft op dezelfde dag', () => {
    // Anders zou "altijd een dag erbij" ook groen staan.
    const blok = werkBlok(VRIJDAG, '09:00', 6);
    assert.equal(blok.eindTijd, '15:00');
    assert.equal(Math.round((blok.eindDatum - opMiddernacht(VRIJDAG)) / 86400000), 0);
  });

  test('werkBlok rekent de dagen zelf ook goed uit', () => {
    // De rekensom apart, zodat een fout hier niet pas in een ics opvalt.
    assert.equal(werkBlok(VRIJDAG, '09:00', 2).dagen, 1);
    assert.equal(werkBlok(VRIJDAG, '09:00', 8).dagen, 1);
    assert.equal(werkBlok(VRIJDAG, '09:00', 9).dagen, 2);
    assert.equal(werkBlok(VRIJDAG, '09:00', 16).dagen, 2);
    assert.equal(werkBlok(VRIJDAG, '09:00', 24).dagen, 3);
    assert.equal(werkBlok(VRIJDAG, '09:00', 0).dagen, 1, 'nul uur hoort één dag te geven');
  });
});

/**
 * TWEE KLUSSEN OP EEN DAG DIE ER NIET ALLEBEI IN PASSEN.
 *
 * De app plande ze zonder er iets van te zeggen. Nagespeeld met vier
 * offertes: een klus van zestien uur op vrijdag — die loopt door tot
 * zaterdag — met op diezelfde zaterdag een klus van vier uur, en op dinsdag
 * een klus van acht uur naast een van twee uur. Twee echte botsingen, en in
 * de agenda stond alleen netjes onder elkaar wanneer elke klus begint.
 *
 * Dat tweede geval kon al voordat klussen meerdere dagen gingen beslaan. Het
 * eerste is er sindsdien bij gekomen, en dat is geen uitzondering meer nu
 * The OEM+ Executive twee werkdagen duurt.
 *
 * Er wordt op uren gekeken en niet op "zelfde dag": twee klussen van twee uur
 * is een goed ingedeelde ochtend en middag. Een melding bij elke tweede klus
 * zou zeuren zijn, en een melding waar je overheen leest is er geen meer.
 */
describe('dagen waarop meer staat dan erin past', () => {
  const INST = { ...STANDAARD_INSTELLINGEN };
  const VANDAAG = new Date(2026, 10, 10);
  /* 20 november 2026 is een vrijdag. */
  const dagNa = (n) => new Date(2026, 10, 20 + n);

  const klus = (nummer, naam, datum, uren) => ({
    nummer, status: 'gegund', klant: { naam },
    auto: { merk: 'Volkswagen', model: 'Golf' },
    inbouwdatum: datum, inbouwtijd: '09:00',
    regels: [{ omschrijving: 'Werk', aantal: 1, inkoopCent: 24000, margePct: 60, uren }],
  });
  const druk = (offertes) => drukkeDagen(agenda(offertes, INST, VANDAAG));

  test('een klus van twee dagen die op de tweede dag botst wordt gemeld', () => {
    const uit = druk([
      klus('2026-050', 'Mark de Vries', dagNa(0), 16),
      klus('2026-051', 'Sanne Jansen', dagNa(1), 4),
    ]);
    assert.equal(uit.length, 1, 'de botsing wordt niet gezien');
    assert.equal(uit[0].uren, 12, `er staat ${uit[0].uren} uur gemeld in plaats van 12`);
    assert.deepEqual(uit[0].klussen.map((k) => k.nummer), ['2026-050', '2026-051']);
    assert.equal(uit[0].datum.getDate(), 21, 'de verkeerde dag wordt gemeld');
  });

  test('acht uur naast twee uur op dezelfde dag wordt gemeld', () => {
    const uit = druk([
      klus('2026-052', 'Ronald Bos', dagNa(4), 8),
      klus('2026-053', 'Peter Smit', dagNa(4), 2),
    ]);
    assert.equal(uit.length, 1);
    assert.equal(uit[0].uren, 10);
  });

  test('twee korte klussen op een dag worden niet gemeld', () => {
    // Anders zeurt hij bij elke tweede klus, en daar kijk je overheen.
    const uit = druk([
      klus('2026-054', 'Anja', dagNa(5), 2),
      klus('2026-055', 'Bert', dagNa(5), 3),
    ]);
    assert.deepEqual(uit, [], `hij klaagt terwijl 5 uur op een dag gewoon past`);
  });

  test('klussen netjes na elkaar worden niet gemeld', () => {
    const uit = druk([
      klus('2026-056', 'Carla', dagNa(3), 8),
      klus('2026-057', 'Dirk', dagNa(4), 8),
    ]);
    assert.deepEqual(uit, []);
  });

  test('een lange klus in zijn eentje is geen botsing', () => {
    // Vier dagen werk is druk, maar het botst met niemand.
    const uit = druk([klus('2026-058', 'Eva', dagNa(0), 24)]);
    assert.deepEqual(uit, []);
  });

  test('zonder uren valt een klus terug op een hele dag, en dan botst hij wel', () => {
    const zonderUren = {
      nummer: '2026-059', status: 'gegund', klant: { naam: 'Frank' },
      auto: { merk: 'VW', model: 'Golf' }, inbouwdatum: dagNa(6), inbouwtijd: '09:00',
      regels: [{ omschrijving: 'Nog in te vullen', aantal: 1, vastExclCent: 50000 }],
    };
    const uit = druk([zonderUren, klus('2026-060', 'Gerda', dagNa(6), 4)]);
    assert.equal(uit.length, 1, 'een offerte zonder uren telt als nul in plaats van een dag');
    assert.equal(uit[0].uren, 12);
  });

  /**
   * EEN LUISTERSESSIE IS GEEN WERKDAG.
   *
   * Dit ging mis zodra de melding er stond. Een inbouw weet zijn duur in uren,
   * een luistersessie in minuten — en die laatste heeft dus geen `uren`-veld.
   * De terugval "weet ik niet, reken een werkdag" pakte dat op.
   *
   * Nagespeeld: twee luistersessies op een dag zijn samen anderhalf uur, maar
   * de app meldde zestien uur. Een klus van vier uur met een luistersessie
   * erbij is vier uur drie kwartier; daar maakte de app twaalf uur van en
   * zette er een waarschuwing bij. Precies het zeuren dat deze melding niet
   * mag doen — en dus de snelste manier om hem waardeloos te maken.
   */
  test('twee luistersessies op een dag zijn geen zestien uur', () => {
    const sessies = luistersessieItems([
      { id: 's1', voornaam: 'Anja', kenteken: 'XX99XX', datum: '2026-11-24', tijd: '10:00', duurMinuten: 45 },
      { id: 's2', voornaam: 'Bert', kenteken: 'YY88YY', datum: '2026-11-24', tijd: '14:00', duurMinuten: 45 },
    ], VANDAAG);
    assert.deepEqual(drukkeDagen(sessies), [],
      'anderhalf uur aan gesprekken wordt gemeld als een te volle dag');
  });

  test('een klus van vier uur met een luistersessie erbij past gewoon', () => {
    const items = [
      ...agenda([klus('2026-061', 'Mark', new Date(2026, 10, 24), 4)], INST, VANDAAG),
      ...luistersessieItems([
        { id: 's3', voornaam: 'Sanne', kenteken: 'XX99XX', datum: '2026-11-24', tijd: '14:00', duurMinuten: 45 },
      ], VANDAAG),
    ];
    assert.deepEqual(drukkeDagen(items), []);
  });

  test('een volle dag met een luistersessie erbij wordt wel gemeld', () => {
    // Acht uur inbouwen en dan ook nog een klant op bezoek past niet.
    const items = [
      ...agenda([klus('2026-062', 'Ronald', new Date(2026, 10, 24), 8)], INST, VANDAAG),
      ...luistersessieItems([
        { id: 's4', voornaam: 'Peter', kenteken: 'XX99XX', datum: '2026-11-24', tijd: '16:00', duurMinuten: 45 },
      ], VANDAAG),
    ];
    const uit = drukkeDagen(items);
    assert.equal(uit.length, 1, 'acht uur plus een sessie wordt niet gemeld');
    assert.equal(uit[0].uren, 8.75, `er staat ${uit[0].uren} uur gemeld`);
  });

  test('een klus die op zondag begint telt zijn eigen dag wel mee', () => {
    /* De lus sloeg elke zondag over, ook de dag waarop de klus zelf begint.
       De uren van die dag verdwenen dan uit de telling. Dat kwam aan het licht
       doordat een browsertest omviel zodra zijn datum op een weekend viel: de
       ene dag meldde hij de botsing, de andere dag niet. 22 november 2026 is
       een zondag. */
    const zondag = new Date(2026, 10, 22);
    const uit = drukkeDagen(agenda([
      klus('2026-070', 'Mark', zondag, 6),
      klus('2026-071', 'Sanne', zondag, 4),
    ], INST, VANDAAG));
    assert.equal(uit.length, 1, 'tien uur op een zondag wordt niet gezien');
    assert.equal(uit[0].uren, 10);
    assert.equal(uit[0].datum.getDay(), 0, 'de gemelde dag is geen zondag');
  });

  test('urenVanItem kiest de juiste maat', () => {
    assert.equal(urenVanItem({ duurMinuten: 45 }), 0.75, 'minuten worden niet gelezen');
    assert.equal(urenVanItem({ uren: 6 }), 6);
    assert.equal(urenVanItem({}), 8, 'onbekend hoort een werkdag te zijn');
    assert.equal(urenVanItem({ uren: 0 }), 8);
    /* Staan ze er allebei, dan wint de minuten-maat: die is preciezer. */
    assert.equal(urenVanItem({ duurMinuten: 30, uren: 8 }), 0.5);
  });

  test('een lege agenda geeft niets', () => {
    assert.deepEqual(drukkeDagen([]), []);
    assert.deepEqual(drukkeDagen(), []);
  });
});

describe('het adres in de agenda-afspraak', () => {
  const item = {
    nummer: '2026-050', wie: 'Mark de Vries', wat: 'Volkswagen Golf',
    datum: new Date(2026, 10, 20), tijd: '09:00',
    besteldag: new Date(2026, 10, 6), telefoon: '06 12 34 56 78',
  };
  const locatieregel = () => String(icsVoorKlus(item, { voorbereiding: { dag: [] } }))
    .split(/\r?\n/)
    .find((r) => r.startsWith('LOCATION:'));

  test('staat er, en is het adres uit site.js', () => {
    const regel = locatieregel();
    assert.ok(regel, 'er staat geen adres in de agenda-afspraak');
    assert.equal(regel, `LOCATION:${icsTekst(ADRES)}`,
      'het adres in de agenda is niet hetzelfde als in site.js');
  });

  test('de komma in het adres is ontsnapt, anders breekt de agenda de regel af', () => {
    // Een kale komma betekent in een agendabestand "hier begint een nieuwe
    // waarde". Dan houdt de agenda alleen de straatnaam over.
    const regel = locatieregel();
    assert.match(regel, /\\,/, 'de komma in het adres is niet ontsnapt');
    assert.doesNotMatch(regel.replace(/\\,/g, ''), /,/, 'er staat nog een kale komma in');
  });

  test('de straatnaam staat nergens los in agenda.js', () => {
    // Zonder deze test kan er morgen een tweede hard ingetikt adres bij komen,
    // bijvoorbeeld in een nieuwe soort afspraak.
    const bron = readFileSync(
      fileURLToPath(new URL('../src/lib/headroom/agenda.js', import.meta.url)), 'utf8'
    );
    const straat = SITE.street.split(' ')[0];
    assert.ok(!bron.includes(straat),
      `"${straat}" staat los in agenda.js; haal het uit site.js in plaats daarvan`);
  });
});

/**
 * TWEE LUISTERSESSIES MOETEN TWEE AFSPRAKEN ZIJN.
 *
 * Een agenda herkent een afspraak aan zijn UID. Dezelfde UID betekent: dit is
 * niet een tweede afspraak maar een wijziging van de eerste.
 *
 * Hier stond `id = 'nieuw'` als terugval, en de knop in het formulier geeft
 * geen id mee — dat krijgt een sessie pas bij "Noteren". Nagemeten: Mark op
 * 8 januari en Sanne op 9 januari, andere auto en andere tijd, kregen allebei
 * `UID:luistersessie-nieuw@audioupgradeemmen.nl`. De bestandsnamen verschillen
 * wél, dus je ziet het niet aankomen.
 */
describe('het kenmerk van een luistersessie', () => {
  const uid = (sessie) => (icsLuistersessie(sessie).match(/UID:(.*)/)?.[1] || '').trim();
  const mark = { voornaam: 'Mark', kenteken: 'XX99XX', datum: '2027-01-08', tijd: '10:00' };
  const sanne = { voornaam: 'Sanne', kenteken: 'YY11YY', datum: '2027-01-09', tijd: '14:00' };

  test('twee klanten krijgen twee verschillende afspraken', () => {
    assert.notEqual(uid(mark), uid(sanne),
      'allebei dezelfde UID: in de agenda blijft er dan één van de twee over');
    assert.ok(uid(mark).includes('XX99XX'), `de UID is ${uid(mark)}`);
  });

  test('er staat geen "nieuw" meer in', () => {
    assert.doesNotMatch(uid(mark), /nieuw/, `de UID is ${uid(mark)}`);
    assert.doesNotMatch(uid({ datum: '2027-01-08' }), /nieuw/);
  });

  /* Het belangrijkste geval: een verzette afspraak hoort de bestaande bij te
     werken. Krijgt hij een nieuw kenmerk, dan staan ze allebei in de agenda
     van de klant en komt hij op de verkeerde dag. */
  test('een verzette afspraak werkt de bestaande bij', () => {
    assert.equal(uid({ ...mark, datum: '2027-01-09' }), uid(mark), 'andere dag');
    assert.equal(uid({ ...mark, tijd: '16:30' }), uid(mark), 'andere tijd');
    assert.equal(uid({ ...mark, duurMinuten: 90 }), uid(mark), 'andere duur');
  });

  test('het kenteken met of zonder streepjes is dezelfde afspraak', () => {
    assert.equal(uid({ ...mark, kenteken: 'XX-99-XX' }), uid(mark));
    assert.equal(uid({ ...mark, kenteken: 'xx99xx' }), uid(mark));
  });

  /* De knop in het formulier en de knop in de lijst moeten hetzelfde kenmerk
     geven: alleen de tweede heeft een id, en anders staat dezelfde afspraak
     alsnog dubbel in de agenda. */
  test('uit het formulier en uit de lijst is dezelfde afspraak', () => {
    assert.equal(uid({ ...mark, id: 'abc123' }), uid(mark));
  });

  test('zonder kenteken telt de voornaam', () => {
    const zonder = { voornaam: 'Pieter', datum: '2027-01-10', tijd: '09:00' };
    assert.ok(uid(zonder).includes('pieter'), `de UID is ${uid(zonder)}`);
    assert.notEqual(uid(zonder), uid({ voornaam: 'Sanne', datum: '2027-01-10', tijd: '09:00' }));
  });

  test('zonder naam en zonder kenteken tellen de dag en de tijd', () => {
    const a = uid({ datum: '2027-01-11', tijd: '09:00' });
    const b = uid({ datum: '2027-01-11', tijd: '13:00' });
    assert.ok(a, 'er komt helemaal geen UID uit');
    assert.notEqual(a, b, 'twee tijden op dezelfde dag geven dezelfde UID');
  });

  test('rare invoer levert geen rommel op', () => {
    for (const raar of [
      { kenteken: {}, voornaam: [], datum: '2027-01-12' },
      { kenteken: '  ', voornaam: '  ', datum: '2027-01-12', tijd: '' },
      { kenteken: 'XX 99 XX!', voornaam: 'M@rk', datum: '2027-01-12' },
    ]) {
      const u = uid(raar);
      assert.ok(u, `geen UID bij ${JSON.stringify(raar)}`);
      assert.doesNotMatch(u, /undefined|NaN|\[object|,|;/, `de UID is ${u}`);
    }
  });

  /* Zonder dag is er geen afspraak, en dan hoort er ook geen bestand te komen. */
  test('zonder datum komt er nog steeds geen bestand', () => {
    assert.equal(icsLuistersessie({ voornaam: 'Mark', kenteken: 'XX99XX' }), '');
  });
});

describe('het agendabestand van een luistersessie', () => {
  const sessie = {
    id: 'a1', voornaam: 'Mark', kenteken: 'XX99XX',
    datum: '2026-10-07', tijd: '14:00', duurMinuten: 45,
  };
  const ics = () => icsLuistersessie(sessie);

  test('het is een geldig agendabestand met één afspraak', () => {
    const t = ics();
    assert.match(t, /^BEGIN:VCALENDAR\r\n/);
    assert.match(t, /END:VCALENDAR\r\n$/);
    assert.equal(t.match(/BEGIN:VEVENT/g).length, 1);
    assert.ok(!/[^\r]\n/.test(t), 'een regeleinde zonder wagenretour');
  });

  test('begin- en eindtijd kloppen', () => {
    const t = ics();
    assert.match(t, /DTSTART:20261007T140000/);
    assert.match(t, /DTEND:20261007T144500/);
  });

  test('het adres en het hek staan ook in de afspraak zelf', () => {
    // Een klant die op de dag zelf zijn agenda opent moet daar alles vinden
    // zonder terug te scrollen in WhatsApp.
    const t = ontvouw(ics());
    assert.match(t, /LOCATION:Charles Darwinstraat 35/);
    assert.match(t, /hek/);
  });

  test('er zit een wekker een dag en een uur van tevoren in', () => {
    const t = ics();
    assert.match(t, /TRIGGER:-P1D/);
    assert.match(t, /TRIGGER:-PT1H/);
  });

  test('geen regel langer dan 75 tekens', () => {
    for (const regel of ics().split('\r\n')) {
      assert.ok(regel.length <= 75, `te lang (${regel.length})`);
    }
  });

  test('de bestandsnaam zegt wanneer en welke auto', () => {
    assert.equal(luistersessieBestandsnaam(sessie), 'luistersessie-2026-10-07-XX99XX.ics');
  });
});

describe('de luistersessie in de agenda', () => {
  const vandaag = new Date(2026, 8, 16);
  const sessies = [
    { id: 'a', voornaam: 'Mark', kenteken: 'XX99XX', datum: '2026-10-07', tijd: '14:00' },
    { id: 'b', voornaam: 'Sanne', kenteken: 'YY11YY', datum: '2026-09-20', tijd: '10:00' },
    { id: 'c', voornaam: 'Zonder datum' },
  ];

  test('alleen sessies met een datum, de eerstvolgende bovenaan', () => {
    const lijst = luistersessieItems(sessies, vandaag);
    assert.deepEqual(lijst.map((i) => i.id), ['b', 'a']);
  });

  test('ze hebben dezelfde vorm als een inbouw', () => {
    // Zo kunnen ze in één lijst door elkaar staan: je agenda is één agenda.
    const [eerste] = luistersessieItems(sessies, vandaag);
    assert.equal(eerste.soort, 'luistersessie');
    assert.equal(eerste.hoeLang, 'over 4 dagen');
    assert.equal(eerste.kenteken, 'YY-11-YY');
    assert.ok(eerste.datum instanceof Date);
  });

  test('de voornaam blijft eraan hangen om opnieuw te kunnen sturen', () => {
    const [eerste] = luistersessieItems(sessies, vandaag);
    assert.match(bevestiging(eerste), /^Hoi Sanne,/);
  });
});

describe('de WhatsApp-link', () => {
  test('een 06-nummer wordt een nummer waar WhatsApp mee overweg kan', () => {
    assert.match(whatsappBericht('hoi', '06 12 34 56 78'), /^https:\/\/wa\.me\/31612345678\?/);
    assert.match(whatsappBericht('hoi', '+31612345678'), /^https:\/\/wa\.me\/31612345678\?/);
  });

  test('zonder nummer kies je zelf de contactpersoon', () => {
    assert.match(whatsappBericht('hoi'), /^https:\/\/wa\.me\/\?text=/);
  });

  test('ook de schrijfwijzen met 00 ervoor leveren een werkende link', () => {
    /**
     * Hier stond een eigen omzetting die alleen 06, 316 en een los
     * negencijferig nummer kende. Vier schrijfwijzen vielen daarbuiten en
     * gaven een adres waar WhatsApp "ongeldig nummer" van maakt. Nagemeten:
     * 0031 644379844 werd 0031644379844, en 0049 171 1234567 werd
     * 00491711234567.
     *
     * Een geldig nummer in een wa.me-adres begint altijd met een landcode en
     * nooit met een nul, dus daar kijkt deze test op.
     */
    for (const invoer of [
      '06 44 37 98 44', '0644379844', '+31 6 44 37 98 44', '+31644379844',
      '0031 6 44 37 98 44', '0031644379844', '31644379844',
      '+49 171 1234567', '0049 171 1234567', '0591 61 23 45',
    ]) {
      const nummer = whatsappBericht('hoi', invoer).match(/wa\.me\/(\d*)/)[1];
      assert.ok(nummer, `${invoer} levert helemaal geen nummer op`);
      assert.doesNotMatch(nummer, /^0/, `${invoer} wordt ${nummer}, en dat begint met een nul`);
    }
    /* En de Nederlandse schrijfwijzen komen allemaal op hetzelfde nummer uit. */
    const nl = ['06 44 37 98 44', '0644379844', '+31644379844', '0031644379844']
      .map((t) => whatsappBericht('x', t).match(/wa\.me\/(\d*)/)[1]);
    assert.deepEqual([...new Set(nl)], ['31644379844']);
  });

  test('de knop herkent hetzelfde nummer als de klantenlijst', () => {
    /* Twee omzettingen die uiteenlopen betekent dat de WhatsApp-knop naar een
       ander nummer gaat dan waarop de klant in de lijst staat. */
    for (const invoer of ['06 44 37 98 44', '+31644379844', '0031644379844', '0049 171 1234567']) {
      assert.equal(
        whatsappBericht('x', invoer).match(/wa\.me\/(\d*)/)[1],
        kaalNummer(invoer),
        `de knop en de klantenlijst zijn het niet eens over ${invoer}`
      );
    }
  });

  test('het bericht gaat er onverminkt in mee', () => {
    const tekst = bevestiging({ voornaam: 'Mark', datum: '2026-10-07', tijd: '14:00' });
    const link = whatsappBericht(tekst);
    assert.equal(decodeURIComponent(link.split('text=')[1]), tekst);
  });
});

/**
 * LANGE NAMEN EN LANGE MODELNAMEN.
 *
 * Deze stukken gaan naar een klant. Liep er iets over de kolom heen, dan stond
 * dat zo op de offerte die bij hem op tafel ligt. Op de factuur werd de
 * klantnaam al afgebroken, op de offerte niet — en de modelnaam op geen van
 * beide.
 */
describe('niets loopt de kolom uit op de pdf', () => {
  const datum = new Date(2026, 8, 18);
  const LANGE_NAAM = 'Mevrouw Alexandra Wilhelmina van der Heijden-Oosterbroek';
  const LANG_ADRES = 'Een heel erg lange straatnaam met huisnummer 1234A, 9999 ZZ Nieuw-Amsterdam';
  const LANG_MODEL = 'C 180 Kompressor Avantgarde Estate';
  const basis = {
    nummer: '2026-042',
    datum,
    geldigTot: geldigTot(datum, 30),
    klant: { naam: LANGE_NAAM, adres: LANG_ADRES },
    auto: { kenteken: 'XX99XX', merk: 'Mercedes-Benz', model: LANG_MODEL, bouwjaar: '2018' },
    regels: [{ omschrijving: 'CarPlay', aantal: 1, vastExclCent: 57438 }],
    voorwaardenBijlage: false,
  };
  const lees = (doc) => Buffer.from(doc.naarBytes()).toString('latin1');

  for (const [wat, maak] of [
    ['de offerte', () => offertePdf(basis, INST)],
    ['de factuur', () => factuurPdf(basis, { ...INST, iban: 'NL00BANK0123456789' },
      { nummer: '2026-F042', datum, percentage: 30 })],
  ]) {
    test(`${wat} breekt een lange klantnaam af`, () => {
      // Staat de naam er in één stuk op, dan is hij niet afgebroken en loopt
      // hij dus dwars door het blok met de auto heen.
      const pdf = lees(maak());
      assert.ok(!pdf.includes(LANGE_NAAM), 'de naam staat in één stuk op de pdf');
      assert.match(pdf, /Heijden-Oosterbroek/, 'de naam staat er helemaal niet meer op');
    });

    test(`${wat} breekt een lange modelnaam af`, () => {
      const pdf = lees(maak());
      assert.ok(!pdf.includes(LANG_MODEL), 'de modelnaam staat in één stuk op de pdf');
      assert.match(pdf, /Avantgarde Estate/, 'de modelnaam staat er helemaal niet meer op');
    });

    test(`${wat} blijft heel zonder auto en zonder klant`, () => {
      // Een half ingevulde offerte mag geen lege regels of gaten geven.
      const kaal = { ...basis, klant: {}, auto: {} };
      const pdf = wat === 'de offerte'
        ? lees(offertePdf(kaal, INST))
        : lees(factuurPdf(kaal, { ...INST, iban: 'NL00BANK0123456789' },
          { nummer: '2026-F042', datum, percentage: 30 }));
      assert.match(pdf, /2026-042|2026-F042/);
    });
  }

  test('een korte naam blijft gewoon op één regel staan', () => {
    // De afbreking mag niet zomaar overal gaan knippen.
    const pdf = lees(offertePdf({ ...basis, klant: { naam: 'Mark de Vries' } }, INST));
    assert.match(pdf, /Mark de Vries/);
  });
});

/**
 * NIETS LOOPT DE ONDERRAND AF.
 *
 * De vorige controle kijkt naar de breedte: loopt een lange naam de kolom
 * uit. Deze kijkt naar de hoogte, en dat is de ergere van de twee. Loopt
 * tekst de onderrand af, dan komt hij niet uit de printer en zie je in de
 * app niet dat hij weg is. Hij loopt ook dwars door de voetregel met de
 * bedrijfsgegevens heen.
 *
 * Wat dit vond: een offerte met een toelichting van achtduizend tekens zette
 * de laatste regels op y=1028, op een blad dat 842 punten hoog is. De
 * ruimtecheck sloeg de bladzijde één keer om, en een blok dat op geen enkel
 * blad past liep daarna gewoon door. Hetzelfde gold voor een lange opmerking
 * onderaan de offerte en voor een werkstap met een lang "let op".
 */
describe('niets loopt de onderrand af op de pdf', () => {
  const datum = new Date(2026, 8, 18);

  /* De schrijflijn van elk stuk tekst, gerekend vanaf de bovenkant van het
     blad. De pdf telt van onderen, vandaar het aftrekken. */
  const schrijflijnen = (doc) => {
    const pdf = Buffer.from(doc.naarBytes()).toString('latin1');
    return [...pdf.matchAll(/stream\n([\s\S]*?)\nendstream/g)].flatMap((blad, nr) =>
      [...blad[1].matchAll(/1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm \((.*?)\) Tj/g)].map((t) => ({
        blad: nr + 1,
        vanBoven: A4.hoogte - Number(t[2]),
        tekst: t[3],
      })));
  };

  /* De voetregel hoort onder de ondergrens te staan; die is niet de fout. */
  const isVoetregel = (r) =>
    /^(Audio Upgrade Emmen|KVK |Pagina |Interne werkbon|Alleen voor jezelf)/.test(r.tekst);

  const teDiep = (doc) =>
    schrijflijnen(doc).filter((r) => !isVoetregel(r) && r.vanBoven > ONDERGRENS);

  const zeg = (regels) => regels.length
    ? `${regels.length} regel(s) voorbij de ondergrens, diepste op y=` +
      `${Math.max(...regels.map((r) => r.vanBoven)).toFixed(0)} van ${A4.hoogte.toFixed(0)}: ` +
      `"${regels[0].tekst.slice(0, 40)}"`
    : '';

  const basis = {
    nummer: '2026-042',
    datum,
    geldigTot: geldigTot(datum, 30),
    klant: { naam: 'Jan Jansen' },
    auto: { kenteken: 'XX99XX', merk: 'BMW', model: '320i', bouwjaar: '2019' },
    voorwaardenBijlage: false,
  };
  /* Lang genoeg om op geen enkel blad te passen. */
  const lap = (n) => 'Wat we bij deze auto doen, stap voor stap, zwart op wit. '.repeat(n);

  test('een toelichting van meerdere bladen gaat door op de volgende bladzijde', () => {
    const doc = offertePdf({
      ...basis,
      regels: [{
        omschrijving: 'Volledige demping',
        toelichting: lap(140),
        aantal: 1,
        vastExclCent: 100000,
      }],
    }, INST);
    const diep = teDiep(doc);
    assert.equal(diep.length, 0, zeg(diep));
    assert.ok(doc.paginas > 1, 'zo veel tekst hoort niet op één blad te passen');
  });

  test('een lange opmerking onderaan de offerte loopt het blad niet af', () => {
    const diep = teDiep(offertePdf({
      ...basis,
      regels: [{ omschrijving: 'Werk', aantal: 1, vastExclCent: 50000 }],
      opmerking: lap(90),
    }, INST));
    assert.equal(diep.length, 0, zeg(diep));
  });

  test('een werkstap met een lang "let op" loopt het blad niet af', () => {
    const diep = teDiep(werkbonPdf(
      { ...basis, regels: [{ omschrijving: 'Werk', aantal: 1, vastExclCent: 50000 }] },
      null,
      [{ naam: 'Eigen blok', stappen: [{ nummer: 1, tekst: lap(130), let: lap(130) }] }],
    ));
    assert.equal(diep.length, 0, zeg(diep));
  });

  test('een dossierveld met een lange waarde loopt het blad niet af', () => {
    const diep = teDiep(werkbonPdf(
      { ...basis, regels: [{ omschrijving: 'Werk', aantal: 1, vastExclCent: 50000 }] },
      { bron: lap(150), bijzonderheden: lap(150) },
    ));
    assert.equal(diep.length, 0, zeg(diep));
  });

  test('veertig regels op een offerte blijven alle veertig op het papier', () => {
    const doc = offertePdf({
      ...basis,
      regels: Array.from({ length: 40 }, (_, i) => ({
        omschrijving: `Onderdeel ${i + 1}`,
        toelichting: 'Inclusief montage en afstemming.',
        aantal: 1,
        vastExclCent: 12345,
      })),
    }, INST);
    const diep = teDiep(doc);
    assert.equal(diep.length, 0, zeg(diep));
    /* En ze staan er ook echt alle veertig op. */
    const pdf = Buffer.from(doc.naarBytes()).toString('latin1');
    assert.match(pdf, /Onderdeel 1\)/);
    assert.match(pdf, /Onderdeel 40\)/);
  });

  test('boven een vervolgblad zonder tabel staat geen kolomkop', () => {
    /* "Omschrijving · Aantal · Bedrag" boven een blad met alleen de afspraken
       wijst naar een tabel die daar niet staat. */
    const doc = offertePdf({
      ...basis,
      regels: Array.from({ length: 14 }, (_, i) => ({
        omschrijving: `Onderdeel ${i + 1}`,
        toelichting: 'Inclusief montage en afstemming, met meetrapport erbij.',
        aantal: 1,
        vastExclCent: 24900,
      })),
    }, INST);
    const koppen = schrijflijnen(doc).filter((r) => r.tekst === 'Omschrijving');
    const afspraken = schrijflijnen(doc).find((r) => r.tekst === 'GOED OM TE WETEN');
    assert.ok(afspraken, 'het blok met de afspraken staat er niet op');
    assert.ok(
      !koppen.some((k) => k.blad === afspraken.blad),
      `op blad ${afspraken.blad} staat een kolomkop boven de afspraken`
    );
  });
});

/**
 * HET BEDRAG BLIJFT BIJ HET WERK WAAR HET BIJ HOORT.
 *
 * Op een offerte staat links wat er gebeurt en rechts wat het kost, op
 * dezelfde regel. Dat is de hele afspraak die een klant leest.
 *
 * Het aantal en het bedrag werden geschreven met de hoogte van vóór de
 * omschrijving, terwijl de omschrijving intussen naar een volgend blad kon
 * springen — bij een toelichting die langer is dan een hele bladzijde, zoals
 * een lijst met onderdelen die erin geplakt wordt. Het bedrag kwam dan op het
 * volgende blad terecht, op de hoogte van het vorige: EUR 1.493,82 in zijn
 * eentje op een blad, zonder dat erbij staat waarvoor.
 *
 * Nagemeten op 600 willekeurige offertes: 309 van de 3028 bedragen stonden
 * op een ander blad dan hun omschrijving.
 */
describe('het bedrag staat bij zijn omschrijving op de offerte', () => {
  const datum = new Date(2026, 11, 21);

  /* Per stuk tekst: op welk blad, op welke hoogte en hoe ver van links. */
  const tekstdelen = (doc) => {
    const pdf = Buffer.from(doc.naarBytes()).toString('latin1');
    return [...pdf.matchAll(/stream\n([\s\S]*?)\nendstream/g)].flatMap((blad, nr) =>
      [...blad[1].matchAll(/1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm \((.*?)\) Tj/g)].map((t) => ({
        blad: nr + 1,
        x: Number(t[1]),
        vanBoven: Number((A4.hoogte - Number(t[2])).toFixed(1)),
        tekst: t[3],
      })));
  };

  /**
   * Zoekt per regel van de offerte waar de omschrijving staat en waar het
   * bedrag staat, en geeft de regels terug waar die twee uit elkaar liggen.
   * Elke regel krijgt een eigen merkteken in de omschrijving en een eigen
   * bedrag, anders weet je niet welk bedrag bij welke regel hoort.
   */
  const losgeraakt = (toelichtingen) => {
    const regels = toelichtingen.map((toelichting, i) => ({
      omschrijving: `R${i}X Volledige DSP-tuning met nameting`,
      toelichting,
      aantal: 1,
      vastExclCent: 100000 + i * 11111,
      inkoopCent: 30000,
    }));

    const doc = offertePdf({
      nummer: '2026-099',
      datum,
      geldigTot: geldigTot(datum, 30),
      zakelijk: true,
      klant: { naam: 'Mark de Vries' },
      auto: { kenteken: 'XX99XX' },
      regels,
    }, INST);

    const delen = tekstdelen(doc);
    const uit = [];

    regels.forEach((_, i) => {
      const cent = 100000 + i * 11111;
      const bedrag = (cent / 100).toFixed(2).replace('.', ',')
        .replace(/\B(?=(\d{3})+(?!\d))/g, '.');

      const oms = delen.find((d) => d.x < 200 && d.tekst.startsWith(`R${i}X`));
      const bed = delen.find((d) => d.x > 380 && d.tekst.includes(bedrag));
      if (!oms || !bed) return;

      if (oms.blad !== bed.blad || Math.abs(oms.vanBoven - bed.vanBoven) > 1.5) {
        uit.push(
          `regel ${i + 1}: omschrijving op blad ${oms.blad} (y=${oms.vanBoven}), ` +
          `bedrag ${bedrag} op blad ${bed.blad} (y=${bed.vanBoven})`
        );
      }
    });

    return uit;
  };

  const zin = 'Deze toelichting legt uit wat er gebeurt en waarom dat nodig is. ';

  test('ook als de toelichting langer is dan een hele bladzijde', () => {
    const fout = losgeraakt([zin.repeat(110)]);
    assert.deepEqual(fout, [], fout.join(' | '));
  });

  test('ook bij meerdere regels die allemaal over een blad heen lopen', () => {
    const fout = losgeraakt([zin.repeat(95), zin.repeat(120), zin.repeat(100)]);
    assert.deepEqual(fout, [], fout.join(' | '));
  });

  test('ook bij een toelichting van één woord zonder spaties', () => {
    const fout = losgeraakt(['EenHeelLangWoordZonderSpatiesEnDusZonderAfbreekpunt'.repeat(20)]);
    assert.deepEqual(fout, [], fout.join(' | '));
  });

  /* De tegenhanger: bij gewone offertes hoort hetzelfde te gelden, anders
     meet bovenstaande test iets wat toch al nooit voorkwam. */
  test('en bij een gewone offerte zonder lange tekst', () => {
    const fout = losgeraakt([undefined, 'Kort.', zin, zin.repeat(8)]);
    assert.deepEqual(fout, [], fout.join(' | '));
  });
});

/**
 * GOOGLE AGENDA.
 *
 * Justus werkt met Google Agenda. De app kan een afspraak daar rechtstreeks
 * in zetten zonder koppeling: een link met de afspraak er al in, hij drukt op
 * Opslaan. Gaat er in die link iets mis met de tijd, dan staat de klant een
 * uur te vroeg of te laat voor de deur.
 */
describe('een afspraak rechtstreeks in Google Agenda', () => {
  const velden = (url) => Object.fromEntries(new URL(url).searchParams);

  test('de link wijst naar Google en maakt een nieuwe afspraak', () => {
    const v = velden(googleAgendaLink({ titel: 'Proef', datum: '2026-10-07', tijd: '09:00' }));
    assert.equal(v.action, 'TEMPLATE');
    assert.equal(v.text, 'Proef');
  });

  test('de tijdzone staat erbij', () => {
    // Zonder ctz leest Google de tijd in de tijdzone van het account. Staat
    // die op iets anders, dan schuift de afspraak een uur op.
    const v = velden(googleAgendaLink({ titel: 'x', datum: '2026-10-07', tijd: '09:00' }));
    assert.equal(v.ctz, 'Europe/Amsterdam');
  });

  test('begin en eind staan er goed in', () => {
    const v = velden(googleAgendaLink({
      titel: 'x', datum: '2026-10-07', tijd: '09:00', eindTijd: '17:00',
    }));
    assert.equal(v.dates, '20261007T090000/20261007T170000');
  });

  test('het telefoonnummer blijft heel', () => {
    // De plus van +31 is in een webadres een spatie. Raakt hij kwijt, dan
    // staat er een nummer in de afspraak waarmee je niet kunt bellen.
    const v = velden(googleAgendaLink({
      titel: 'x', datum: '2026-10-07', uitleg: 'Bel +31 6 44 37 98 44.',
    }));
    assert.match(v.details, /\+31 6 44 37 98 44/);
  });

  test('regeleindes in de uitleg blijven regeleindes', () => {
    const v = velden(googleAgendaLink({
      titel: 'x', datum: '2026-10-07', uitleg: 'Eerste regel\nTweede regel',
    }));
    assert.equal(v.details, 'Eerste regel\nTweede regel');
  });

  test('een klus levert twee afspraken: de inbouw en het bestellen', () => {
    const item = agendaItem({
      nummer: '2026-014',
      klant: { naam: 'Mark de Vries', telefoon: '0612345678' },
      auto: { merk: 'Volkswagen', model: 'Golf VII', kenteken: 'XX99XX' },
      inbouwdatum: '2026-10-07', inbouwtijd: '09:00', status: 'aanbetaald',
    }, { bestelDagen: 14 }, new Date(2026, 8, 18));
    const g = googleLinksVoorKlus(item, { voorbereiding: { dag: ['Onderdelen uitpakken'] } });

    const inbouw = velden(g.inbouw.url);
    assert.match(inbouw.text, /^Inbouw Mark de Vries/);
    assert.equal(inbouw.dates, '20261007T090000/20261007T170000');
    assert.match(inbouw.location, /Charles Darwinstraat 35/);
    assert.match(inbouw.details, /Onderdelen uitpakken/);

    const bestellen = velden(g.bestellen.url);
    assert.match(bestellen.text, /Onderdelen bestellen/);
    assert.equal(bestellen.dates, '20260923T080000/20260923T083000');
  });

  test('een luistersessie krijgt het adres en het hek mee', () => {
    const v = velden(googleLinkLuistersessie({
      voornaam: 'Mark', kenteken: 'XX99XX', datum: '2026-10-07', tijd: '14:00', duurMinuten: 45,
    }));
    assert.match(v.text, /Luistersessie/);
    assert.equal(v.dates, '20261007T140000/20261007T144500');
    assert.match(v.location, /Charles Darwinstraat 35/);
    assert.match(v.details, /hek/);
    assert.match(v.details, /XX-99-XX/);
  });
});

/**
 * HET VENSTER MET ZIJN EIGEN AGENDA.
 *
 * Kijken, geen koppeling. Wat hij plakt komt in een venstertje op zijn eigen
 * scherm, dus dat mag alleen van Google komen.
 */
describe('je Google-agenda in beeld', () => {
  test('een e-mailadres wordt een venster van Google', () => {
    const url = new URL(googleEmbedUrl('justus@audioupgradeemmen.nl'));
    assert.equal(url.hostname, 'calendar.google.com');
    assert.equal(url.searchParams.get('src'), 'justus@audioupgradeemmen.nl');
    assert.equal(url.searchParams.get('ctz'), 'Europe/Amsterdam');
    // Maandag vooraan, zoals de kalender aan de muur.
    assert.equal(url.searchParams.get('wkst'), '2');
  });

  test('een hele link uit Google mag ook', () => {
    const uit = googleEmbedUrl('https://calendar.google.com/calendar/embed?src=abc');
    assert.match(uit, /^https:\/\/calendar\.google\.com\/calendar\/embed/);
  });

  test('een adres dat niet van Google is komt er niet in', () => {
    // Een willekeurige site in een venster op je eigen scherm zetten is
    // nergens voor nodig.
    assert.equal(googleEmbedUrl('https://kwaadaardig.example/iets'), '');
    assert.equal(googleEmbedUrl('http://calendar.google.com.kwaadaardig.example/x'), '');
    assert.equal(googleEmbedUrl('javascript:alert(1)'), '');
  });

  test('niets ingevuld levert ook niets op', () => {
    assert.equal(googleEmbedUrl(''), '');
    assert.equal(googleEmbedUrl('   '), '');
    assert.equal(googleEmbedUrl(undefined), '');
  });

  test('de achtergrondkleur komt uit het merk en niet uit een losse code', () => {
    const url = new URL(googleEmbedUrl('x@y.nl', { achtergrond: BRAND.bg }));
    assert.equal(url.searchParams.get('bgcolor'), BRAND.bg);
  });
});

/**
 * HET RAPPORT.
 *
 * Twee dingen moeten hier kloppen. De omzet, want daar kijkt Justus naar om te
 * weten hoe hij draait. En vooral: wat er nog moet binnenkomen — een factuur
 * die is verstuurd en nooit betaald valt in een lijst van veertig offertes
 * niet op, en hier hoort hij eruit te springen.
 */
/**
 * WAT EEN TARIEFWIJZIGING DOET MET OFFERTES DIE AL DE DEUR UIT ZIJN.
 *
 * Een offerteregel bewaart de inkoopprijs, de marge en de montage-uren — niet
 * het bedrag. Het bedrag wordt elke keer opnieuw uitgerekend met het uurtarief
 * en de marge van dat moment. Nagespeeld in de app: een offerte van € 1.661,84
 * met drie montage-uren, al verstuurd. Uurtarief van € 116,00 naar € 135,00,
 * dezelfde offerte opnieuw als pdf: € 1.730,81.
 *
 * Zijn eigen voorwaarden zeggen het tegenovergestelde: "Voor een aanvaarde
 * offerte geldt de prijs uit die offerte, ook als de prijzen op de website
 * daarna wijzigen" (artikel 4). De app hoort dat dus niet stil te doen.
 */
/**
 * WAT DE KLANT GEKREGEN HEEFT, NAAST WAT DE OFFERTE NU KOST.
 *
 * Een offerte bewaart de inkoopprijs, de marge en de uren — niet het bedrag.
 * Nagerekend: offerte aanvaard voor € 1.661,84, 30% aanbetaald (€ 498,55),
 * daarna het uurtarief van € 116,00 naar € 135,00. De eindfactuur werd
 * € 1.232,26, samen met de aanbetaling € 1.730,81 — € 68,97 meer dan de klant
 * heeft aanvaard. Zijn voorwaarden zeggen in artikel 4 dat een aanvaarde
 * offerte zijn prijs houdt.
 */
describe('wat de klant geoffreerd kreeg', () => {
  const oud = { ...INST, uurtariefCent: 11600, margePct: 58, btwPct: 21 };
  const regels = [{ id: 'r1', soort: 'carplay', omschrijving: 'Alpine', aantal: 1, inkoopCent: 64900, margePct: 58, uren: 3, toebehoren: [] }];
  const verstuurd = { regels, geoffreerdInclCent: 166184, geoffreerdOp: '2026-12-01T10:00:00.000Z' };

  test('zonder wijziging komt er niets uit', () => {
    assert.equal(geoffreerdVerschil(verstuurd, oud), null);
  });

  test('een hoger uurtarief levert het verschil op', () => {
    const v = geoffreerdVerschil(verstuurd, { ...oud, uurtariefCent: 13500 });
    assert.equal(v.geoffreerdInclCent, 166184);
    assert.equal(v.nuInclCent, 173081);
    assert.equal(v.verschilCent, 6897);
    assert.equal(v.geoffreerdOp, '2026-12-01T10:00:00.000Z');
  });

  test('een lager uurtarief ook, met een min ervoor', () => {
    const v = geoffreerdVerschil(verstuurd, { ...oud, uurtariefCent: 10000 });
    assert.ok(v.verschilCent < 0, 'een lager tarief hoort een lager bedrag te geven');
  });

  /* Een offerte die nooit verstuurd is heeft geen bedrag bij de klant liggen,
     dus valt er niets te vergelijken. */
  test('een offerte die nooit verstuurd is geeft niets', () => {
    assert.equal(geoffreerdVerschil({ regels }, oud), null);
    assert.equal(geoffreerdVerschil({ regels, geoffreerdInclCent: 0 }, oud), null);
  });

  test('een regel erbij telt ook als verschil', () => {
    const groter = {
      ...verstuurd,
      regels: [...regels, { id: 'r2', soort: 'demping', omschrijving: 'Deurdemping', aantal: 1, inkoopCent: 12000, margePct: 50, uren: 2, toebehoren: [] }],
    };
    const v = geoffreerdVerschil(groter, oud);
    assert.ok(v.verschilCent > 0, 'een regel erbij hoort het bedrag te verhogen');
  });

  test('de korting telt mee', () => {
    const v = geoffreerdVerschil({ ...verstuurd, kortingExclCent: 10000 }, oud);
    assert.equal(v.nuInclCent, 166184 - Math.round(10000 * 1.21));
  });

  test('rare invoer maakt het niet stuk', () => {
    for (const raar of [null, {}, { regels: null, geoffreerdInclCent: 'veel' },
      { regels, geoffreerdInclCent: Infinity }, { regels, geoffreerdInclCent: {} }]) {
      const v = geoffreerdVerschil(raar, oud);
      if (v) {
        assert.ok(Number.isFinite(v.nuInclCent), `nuInclCent is ${v.nuInclCent}`);
        assert.ok(Number.isFinite(v.verschilCent), `verschilCent is ${v.verschilCent}`);
      }
    }
  });

  /* De som uit de melding: dit is wat de klant in totaal zou betalen. */
  test('de eindfactuur na een tariefwijziging brengt meer in rekening', () => {
    const geoffreerd = totalen(regels, oud).inclCent;
    const aanbetaald = Math.round(geoffreerd * 0.3);
    const eind = eindafrekening(regels, { ...oud, uurtariefCent: 13500 }, 0, aanbetaald);
    assert.equal(geoffreerd, 166184);
    assert.equal(aanbetaald + eind.teBetalenInclCent, 173081,
      'samen hoort dit het nieuwe totaal te zijn');
    assert.equal(aanbetaald + eind.teBetalenInclCent - geoffreerd, 6897);
  });
});

describe('offertes die verschuiven door een tariefwijziging', () => {
  const oud = { ...INST, uurtariefCent: 11600, margePct: 58 };
  const klus = (nummer, status, uren, extra = {}) => ({
    id: nummer, nummer, status,
    klant: { naam: `Klant ${nummer}` },
    regels: [{ id: 'r1', soort: 'carplay', omschrijving: 'Alpine', aantal: 1, inkoopCent: 64900, margePct: 58, uren, toebehoren: [] }],
    ...extra,
  });

  test('een hoger uurtarief verschuift een verstuurde offerte', () => {
    const lijst = verschovenOffertes([klus('2026-900', 'verstuurd', 3)], oud, { ...oud, uurtariefCent: 13500 });
    assert.equal(lijst.length, 1);
    assert.equal(lijst[0].voorCent, 166184);
    assert.equal(lijst[0].naCent, 173081);
    assert.equal(lijst[0].verschilCent, 6897);
    assert.equal(lijst[0].nummer, '2026-900');
  });

  test('een concept telt niet mee — dat is nog van jou', () => {
    assert.deepEqual(verschovenOffertes([klus('2026-901', 'concept', 3)], oud, { ...oud, uurtariefCent: 13500 }), []);
  });

  test('een afgewezen offerte ook niet', () => {
    assert.deepEqual(verschovenOffertes([klus('2026-902', 'afgewezen', 3)], oud, { ...oud, uurtariefCent: 13500 }), []);
  });

  /* Zonder montage-uren hangt de prijs niet aan het uurtarief. Die hoort dus
     niet in de melding, anders waarschuw je over iets wat niet gebeurt. */
  test('zonder montage-uren verschuift er niets van het uurtarief', () => {
    assert.deepEqual(verschovenOffertes([klus('2026-903', 'gegund', 0)], oud, { ...oud, uurtariefCent: 13500 }), []);
  });

  test('een hogere standaardmarge verschuift alleen regels zonder eigen marge', () => {
    const eigen = klus('2026-904', 'verstuurd', 1);
    const zonder = klus('2026-905', 'verstuurd', 1);
    zonder.regels[0].margePct = undefined;
    const lijst = verschovenOffertes([eigen, zonder], oud, { ...oud, margePct: 70 });
    assert.deepEqual(lijst.map((v) => v.nummer), ['2026-905']);
  });

  test('ook een btw-wijziging telt mee', () => {
    const lijst = verschovenOffertes([klus('2026-906', 'betaald', 2)], oud, { ...oud, btwPct: 9 });
    assert.equal(lijst.length, 1);
    assert.ok(lijst[0].naCent < lijst[0].voorCent, 'minder btw hoort lager uit te komen');
  });

  test('de grootste verschuiving staat bovenaan', () => {
    const lijst = verschovenOffertes(
      [klus('2026-907', 'verstuurd', 1), klus('2026-908', 'verstuurd', 9), klus('2026-909', 'verstuurd', 4)],
      oud, { ...oud, uurtariefCent: 13500 },
    );
    assert.deepEqual(lijst.map((v) => v.nummer), ['2026-908', '2026-909', '2026-907']);
  });

  test('verandert er niets aan de instellingen, dan is de lijst leeg', () => {
    assert.deepEqual(verschovenOffertes([klus('2026-910', 'verstuurd', 3)], oud, { ...oud }), []);
  });

  test('het bedrijf staat er als het er is, anders de naam', () => {
    const metBedrijf = klus('2026-911', 'verstuurd', 3);
    metBedrijf.klant = { naam: 'Jan Jansen', bedrijf: 'Garage Jansen B.V.' };
    const naamloos = klus('2026-912', 'verstuurd', 3);
    naamloos.klant = {};
    const lijst = verschovenOffertes([metBedrijf, naamloos], oud, { ...oud, uurtariefCent: 13500 });
    const wie = Object.fromEntries(lijst.map((v) => [v.nummer, v.wie]));
    assert.equal(wie['2026-911'], 'Garage Jansen B.V.');
    assert.equal(wie['2026-912'], 'zonder naam');
  });

  test('rare invoer levert geen rommel op', () => {
    const lijst = verschovenOffertes(
      [null, {}, { status: 'verstuurd' }, { status: 'verstuurd', nummer: {}, klant: { naam: [] }, regels: [] }],
      oud, { ...oud, uurtariefCent: 13500 },
    );
    for (const v of lijst) {
      assert.doesNotMatch(`${v.nummer} ${v.wie}`, /undefined|NaN|\[object/);
    }
  });

  /* De korting telt mee: die zit in het bedrag dat de klant heeft gekregen. */
  test('een offerte met korting wordt met korting vergeleken', () => {
    const metKorting = klus('2026-913', 'verstuurd', 3, { kortingExclCent: 10000 });
    const lijst = verschovenOffertes([metKorting], oud, { ...oud, uurtariefCent: 13500 });
    assert.equal(lijst[0].voorCent, 166184 - Math.round(10000 * 1.21));
  });
});

describe('het rapport', () => {
  const inst = { ...INST, uurtariefCent: 7500, margePct: 60 };
  const vandaag = new Date(2026, 8, 20);   // 20 september 2026
  const carplay = [{ omschrijving: 'CarPlay', soort: 'carplay', aantal: 1, vastExclCent: 57438, inkoopCent: 22222 }];
  const speakers = [{ omschrijving: 'Composet', soort: 'speakers-voor', aantal: 1, inkoopCent: 24444, margePct: 60, uren: 3 }];
  const klus = (nummer, status, inbouwdatum, regels, factuur) => ({
    nummer, status, regels, factuur,
    datum: '2026-09-01T10:00:00.000Z',
    inbouwdatum,
  });
  const offertes = [
    klus('2026-001', 'betaald', '2026-09-05', carplay),
    klus('2026-002', 'gefactureerd', '2026-09-12', speakers, { nummer: 'F1', inclCent: 20000 }),
    klus('2026-003', 'aanbetaald', '2026-09-20', [...carplay, ...speakers], { nummer: 'F2', inclCent: 40000 }),
    klus('2026-004', 'verstuurd', '2026-09-28', carplay),
    klus('2026-005', 'concept', '', speakers),
    klus('2026-006', 'betaald', '2026-08-14', carplay),
  ];
  const deze = () => periodes(vandaag)[0];
  const maak = (periode = deze()) => rapport(offertes, inst, periode);

  test('de periodes lopen tot de eerste dag van de volgende', () => {
    // Niet rekenen met "de laatste dag van de maand": dat gaat bij februari en
    // bij een schrikkeljaar mis, en dat zie je pas een jaar later.
    const [maand] = periodes(new Date(2026, 1, 15));
    assert.equal(maand.van.getDate(), 1);
    assert.equal(maand.tot.getMonth(), 2, 'de maand loopt niet door tot maart');
    assert.equal(maand.tot.getDate(), 1);
  });

  test('vorige maand klopt ook in januari', () => {
    const [, vorige] = periodes(new Date(2026, 0, 10));
    assert.equal(vorige.van.getFullYear(), 2025);
    assert.equal(vorige.van.getMonth(), 11, 'december van het jaar ervoor');
    assert.match(vorige.kop, /december 2025/);
  });

  test('een klus telt op zijn inbouwdatum, anders op de offertedatum', () => {
    assert.equal(telDatum({ inbouwdatum: '2026-10-07', datum: '2026-09-01' }).getMonth(), 9);
    assert.equal(telDatum({ datum: '2026-09-01T10:00:00.000Z' }).getMonth(), 8);
    assert.equal(telDatum({}), null);
  });

  test('alleen klussen die zijn doorgegaan tellen mee in de omzet', () => {
    // Een offerte die nog niet is aanbetaald is geen omzet. Zou hij meetellen,
    // dan lijkt de maand beter dan hij is.
    const r = maak();
    assert.equal(r.omzet.aantal, 3);
    const eigen = [offertes[0], offertes[1], offertes[2]]
      .reduce((som, o) => som + totalen(o.regels, inst, 0).exclCent, 0);
    assert.equal(r.omzet.exclCent, eigen);
  });

  test('de maandgrens houdt augustus buiten september', () => {
    const r = maak();
    assert.ok(!r.omzet.exclCent.toString().includes('NaN'));
    const augustus = rapport(offertes, inst, periodes(vandaag)[1]);
    assert.equal(augustus.omzet.aantal, 1, 'augustus hoort één klus te hebben');
  });

  test('marge en btw tellen op tot de omzet', () => {
    const r = maak();
    assert.equal(r.omzet.exclCent + r.omzet.btwCent, r.omzet.inclCent);
    assert.equal(r.omzet.inkoopCent + r.omzet.margeCent, r.omzet.exclCent);
  });

  test('wat nog moet binnenkomen kijkt naar ALLE offertes', () => {
    /**
     * Met opzet niet alleen naar de gekozen periode: een factuur van twee
     * maanden geleden die nooit betaald is, is juist dan het belangrijkste
     * getal op dit scherm.
     */
    const smal = rapport(offertes, inst, {
      id: 'niks', kop: 'niks', van: new Date(2020, 0, 1), tot: new Date(2020, 0, 2),
    });
    assert.equal(smal.omzet.aantal, 0, 'in die periode is niets gedaan');
    assert.ok(smal.openstaand.gefactureerd.inclCent > 0, 'maar er staat wel geld open');
    assert.equal(smal.openstaand.verstuurd.aantal, 1);
  });

  test('bij een aanbetaling telt alleen het restant als openstaand', () => {
    // Het aanbetaalde deel is al binnen; dat nog een keer meetellen zou je
    // laten denken dat je meer tegoed hebt dan waar is.
    const r = maak();
    const t = totalen(offertes[2].regels, inst, 0);
    assert.equal(r.openstaand.aanbetaald.inclCent, t.inclCent - 40000);
  });

  test('een concept telt nergens in mee', () => {
    const r = maak();
    const statussen = ['verstuurd', 'aanbetaald', 'gefactureerd'];
    const totaalOpen = statussen.reduce((s, k) => s + r.openstaand[k].aantal, 0);
    assert.equal(totaalOpen, 3, 'het concept hoort er niet bij te staan');
  });

  test('de conversie telt alleen wat de deur uit ging', () => {
    const r = maak();
    assert.equal(r.conversie.gemaakt, 5, 'vijf in september, inclusief het concept');
    assert.equal(r.conversie.verstuurd, 4, 'het concept ging de deur niet uit');
    assert.equal(r.conversie.doorgegaan, 3);
    assert.equal(Math.round(r.conversie.pct), 75);
  });

  test('per soort werk staat de marge erbij', () => {
    const r = maak();
    const soorten = r.perSoort.map((s) => s.soort);
    assert.ok(soorten.includes('carplay'));
    assert.ok(soorten.includes('speakers-voor'));
    // Op volgorde van marge: waar het meeste aan verdiend is bovenaan.
    assert.ok(r.perSoort[0].margeCent >= r.perSoort[1].margeCent);
    assert.equal(soortNaam('carplay'), 'CarPlay / bron');
  });

  test('zonder offertes blijft alles netjes op nul', () => {
    // Een lege app mag geen NaN of een deling door nul laten zien.
    const leeg = rapport([], inst, deze());
    assert.equal(leeg.omzet.aantal, 0);
    assert.equal(leeg.omzet.margePct, 0);
    assert.equal(leeg.omzet.gemiddeldInclCent, 0);
    assert.equal(leeg.conversie.pct, 0);
    assert.deepEqual(leeg.perSoort, []);
  });
});

/**
 * HET PERCENTAGE OP HET PAPIER IS HET PERCENTAGE DAT GEREKEND IS.
 *
 * De offerte, de factuur en het rapport zetten het btw-tarief ook op papier.
 * Dat deden ze met `inst.btwPct` rechtstreeks, terwijl er gerekend wordt met
 * btwVan() — dat is een tweede bron, en daarmee kon er een ander getal op het
 * blad staan dan er gerekend was.
 *
 * Nagespeeld met instellingen zoals ze uit een oudere reservekopie kunnen
 * komen; het bedrag was elke keer netjes 21% maar erboven stond:
 *
 *   btwPct: null    ->  "Btw null%: EUR 210,00"
 *   btwPct: ""      ->  "Btw %: EUR 210,00"
 *   btwPct: "NaN"   ->  "Btw NaN%: EUR 210,00"
 *   btwPct: "21%"   ->  "Btw 21%%: EUR 210,00"
 *
 * De woorden null en NaN op de factuur van een klant. Via het
 * instellingenscherm komt zo'n waarde er niet in — dat maakt er een net getal
 * van — maar via een reservekopie of opslag van een oudere versie wel: die
 * worden over de standaard heen gelegd zoals ze zijn. Nagemeten in de app:
 * zet je `{"instellingen":{"btwPct":null}}` in de opslag, dan staat er null in
 * de instellingen en is het veld leeg.
 */
/**
 * NUL BESTELDAGEN IS EEN KEUZE, GEEN LEEG VELD.
 *
 * De instelling "uiterlijk bestellen" werd gelezen met
 * `Math.round(Number(inst.bestelDagen)) || 14`. Die `||` kijkt niet of er een
 * getal staat maar of het getal waar is, en 0 is dat niet. Zet je de
 * instelling dus op 0 — "ik bestel op de dag zelf", wat kan als je het op
 * voorraad hebt — dan werd dat stil 14.
 *
 * Nagemeten in de app met een inbouw op 6 december en de instelling op 0: de
 * agenda zette "uiterlijk bestellen" op 22 november en meldde "nu bestellen",
 * precies hetzelfde als bij 14 dagen. Dat is twee weken te vroeg, en zodra
 * die dag voorbij is zet de agenda de klus op "te laat" terwijl er niets te
 * laat is.
 */
/**
 * DE DATUM VAN VANDAAG IS DE DATUM HIER, NIET DIE IN GREENWICH.
 *
 * `datum.toISOString().slice(0, 10)` lijkt de datum te geven en doet dat
 * niet: toISOString() rekent in Greenwich, en hier is het een uur later (in
 * de zomer twee). Tussen middernacht en dat uur geeft die truc dus de dag
 * ervóór.
 *
 * In deze map ging dat al twee keer eerder mis, allebei met een bestandsnaam:
 * een reservekopie die een dag ouder heette dan hij was, en een
 * agendabestand voor een luistersessie op 7 oktober dat
 * "luistersessie-2026-10-06" heette. Op de derde plek stond het nog, en daar
 * was het erger: een nieuw meetrapport begon ermee als datum, en die datum
 * staat op het blad dat de klant meekrijgt.
 *
 * Nagerekend over een etmaal in Amsterdam met een vaste klok: om 00:30 zette
 * het rapport 26 november terwijl het hier 27 november was. In de zomer is
 * dat venster twee uur.
 */
describe('vandaag is vandaag, ook net na middernacht', () => {
  const twee = (n) => String(n).padStart(2, '0');
  const lokaal = (d) => `${d.getFullYear()}-${twee(d.getMonth() + 1)}-${twee(d.getDate())}`;

  test('datumVeld geeft de plaatselijke dag, elk uur van het etmaal', () => {
    /* Dit geldt in elke tijdzone, dus ook op de machine die de tests draait. */
    for (let u = 0; u < 24; u += 1) {
      const d = new Date(2026, 10, 27, u, 30, 0);
      assert.equal(datumVeld(d), lokaal(d), `om ${twee(u)}:30 klopt de dag niet`);
    }
    /* En over een maandgrens en een schrikkeldag heen. */
    assert.equal(datumVeld(new Date(2026, 11, 31, 23, 30)), '2026-12-31');
    assert.equal(datumVeld(new Date(2028, 1, 29, 0, 30)), '2028-02-29');
    assert.equal(datumVeld('geen datum'), '', 'onleesbaar hoort leeg te zijn, niet NaN-NaN-NaN');
  });

  test('een nieuw meetrapport krijgt de dag van hier, ook om half één \'s nachts', () => {
    /**
     * Deze test draait in een eigen node met de klok op 00:30 Amsterdamse tijd
     * gezet. Dat moet in een apart proces: de tijdzone van een draaiend
     * proces is niet betrouwbaar te wijzigen, en zonder die tijdzone zou de
     * test op een machine die in Greenwich staat groen blijven terwijl de
     * fout er nog in zit.
     */
    const script = `
      const EchteDate = Date;
      const vast = new EchteDate('2026-11-26T23:30:00Z');   // 00:30 in Amsterdam
      class Vaste extends EchteDate {
        constructor(...a) { return a.length ? new EchteDate(...a) : new EchteDate(vast); }
        static now() { return vast.getTime(); }
      }
      globalThis.Date = Vaste;
      const { leegRapport } = await import('${new URL('../src/lib/headroom/meetrapport.js', import.meta.url).href}');
      process.stdout.write(leegRapport('geluid').datum);
    `;
    const uit = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, TZ: 'Europe/Amsterdam' },
      encoding: 'utf8',
    });
    assert.equal(uit, '2026-11-27',
      `om 00:30 Amsterdamse tijd begint het rapport met ${uit} in plaats van 2026-11-27`);
  });

  test('en de meting zelf gebruikt diezelfde dag', () => {
    /* Niet alleen het veld: ook wat er in het bestand en op het blad staat. */
    const r = leegRapport('geluid');
    assert.equal(r.datum, datumVeld(), 'het rapport begint met een andere dag dan vandaag');
    assert.match(r.datum, /^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('de besteldagen uit de instellingen', () => {
  const INBOUW = '2026-12-06';
  const VANDAAG = new Date(2026, 10, 26);
  const klus = {
    nummer: '2026-001', status: 'aanbetaald', inbouwdatum: INBOUW,
    klant: { naam: 'Jan Jansen' }, regels: [],
  };
  const besteldagVan = (bestelDagen) => agendaItem(klus, { bestelDagen }, VANDAAG)
    .besteldag.toISOString().slice(0, 10);

  test('nul dagen betekent de inbouwdag zelf', () => {
    assert.equal(besteldagVan(0), INBOUW,
      'met 0 besteldagen hoort de besteldag de inbouwdag te zijn');
    /* En dan is er niets dringend: de melding "nu bestellen" hoort pas als
       die dag in zicht is. */
    assert.equal(agendaItem(klus, { bestelDagen: 0 }, VANDAAG).bestellen, 'straks');
  });

  test('een gewoon aantal werkt zoals het altijd deed', () => {
    assert.equal(besteldagVan(3), '2026-12-03');
    assert.equal(besteldagVan(7), '2026-11-29');
    assert.equal(besteldagVan(14), '2026-11-22');
    assert.equal(besteldagVan('7'), '2026-11-29', 'een getal als tekst hoort ook te werken');
  });

  test('en zonder leesbaar getal valt hij terug op veertien dagen', () => {
    for (const leeg of [undefined, null, '', '   ', 'x']) {
      assert.equal(besteldagVan(leeg), '2026-11-22',
        `bij ${JSON.stringify(leeg)} hoort de gebruikelijke termijn te gelden`);
    }
  });

  test('een negatief getal of een halve dag wordt netjes rechtgetrokken', () => {
    assert.equal(besteldagVan(-5), INBOUW, 'bestellen ná de inbouw bestaat niet');
    assert.equal(besteldagVan(2.6), '2026-12-03', 'een halve dag rondt naar een hele');
  });
});

describe('het btw-tarief op papier', () => {
  const ROMMEL = ['', null, undefined, 'NaN', '21%', 'eenentwintig', ' 21 ', {}, []];
  const ECHT = [0, 9, 21, '9', '21'];

  const offerte = {
    nummer: '2026-042', datum: new Date(2026, 8, 18), geldigTot: new Date(2026, 9, 18),
    klant: { naam: 'Jan Jansen', adres: 'Hoofdstraat 1' },
    auto: { kenteken: 'XX99XX', merk: 'BMW', model: '320i' },
    regels: [{ id: 'r1', omschrijving: 'Werk', aantal: 1, vastExclCent: 100000 }],
    voorwaardenBijlage: false,
  };

  const lopend = (bytes) => [...Buffer.from(bytes).toString('latin1')
    .matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)]
    .map((m) => m[1].replace(/\\(.)/g, '$1'))
    .join(' ')
    .replace(/\s+/g, ' ');

  const papieren = (btwPct) => {
    const inst = { ...STANDAARD_INSTELLINGEN, btwPct, iban: 'NL00BANK0123456789' };
    const vandaag = new Date(2026, 8, 20);
    return {
      inst,
      offerte: lopend(offertePdf({ ...offerte, zakelijk: true }, inst).naarBytes()),
      factuur: lopend(factuurPdf(offerte, inst, {
        soort: 'aanbetaling', nummer: '2026-F001', datum: offerte.datum, percentage: 30,
      }).naarBytes()),
      rapport: lopend(rapportPdf(rapport([{
        nummer: '2026-001', status: 'betaald', inbouwdatum: '2026-09-05',
        datum: '2026-09-01T10:00:00.000Z',
        regels: [{ omschrijving: 'Werk', soort: 'carplay', aantal: 1, vastExclCent: 100000, inkoopCent: 20000 }],
      }], inst, periodes(vandaag)[0]), inst, vandaag).naarBytes()),
    };
  };

  test('btwVan leest een echt tarief, en valt alleen terug op rommel', () => {
    for (const goed of ECHT) {
      assert.equal(btwVan({ btwPct: goed }), Number(goed),
        `btwPct ${JSON.stringify(goed)} hoort ${goed} te blijven`);
    }
    for (const fout of ROMMEL) {
      assert.equal(btwVan({ btwPct: fout }), BTW_PCT,
        `btwPct ${JSON.stringify(fout)} hoort op het standaardtarief terug te vallen`);
    }
    assert.equal(btwVan(undefined), BTW_PCT);
    assert.equal(btwVan({}), BTW_PCT);
  });

  test('geen enkel document zet rommel als percentage op papier', () => {
    for (const fout of ROMMEL) {
      const p = papieren(fout);
      for (const [waar, tekst] of [['offerte', p.offerte], ['factuur', p.factuur], ['rapport', p.rapport]]) {
        assert.match(tekst, /Btw 21%/,
          `de ${waar} noemt het tarief niet als 21% bij btwPct ${JSON.stringify(fout)}`);
        assert.doesNotMatch(tekst, /Btw (null|undefined|NaN|%|21%%| 21 %)/,
          `de ${waar} zet "${(tekst.match(/Btw [^:,. ]*/) || [''])[0]}" op papier bij btwPct ${JSON.stringify(fout)}`);
      }
    }
  });

  test('en een tarief dat er bewust staat komt er wél op', () => {
    /* Anders zou "altijd 21% afdrukken" ook groen staan. 9% bestaat (lage
       tarief) en 0% ook, bij levering over de grens. */
    for (const tarief of [9, 0]) {
      const p = papieren(tarief);
      for (const [waar, tekst] of [['offerte', p.offerte], ['factuur', p.factuur], ['rapport', p.rapport]]) {
        assert.match(tekst, new RegExp(`Btw ${tarief}%`),
          `de ${waar} zet ${tarief}% niet op papier`);
      }
    }
  });

  test('het bedrag op het papier hoort bij dat percentage', () => {
    /* De sterkste: lees het percentage én het bedrag van de offerte en kijk
       of ze bij elkaar passen. Een blad dat 9% zegt en 21% rekent is erger
       dan een blad met "null" erop. */
    for (const btwPct of [...ECHT, ...ROMMEL]) {
      const inst = { ...STANDAARD_INSTELLINGEN, btwPct };
      const t = totalen(offerte.regels, inst, 0);
      const tekst = lopend(offertePdf({ ...offerte, zakelijk: true }, inst).naarBytes());
      const m = tekst.match(/Btw (\d+)%/);
      assert.ok(m, `geen leesbaar percentage op de offerte bij btwPct ${JSON.stringify(btwPct)}`);
      const gezegd = Number(m[1]);
      assert.equal(t.btwCent, Math.round((t.exclCent * gezegd) / 100),
        `de offerte zegt ${gezegd}% maar rekent ${euro(t.btwCent)} over ${euro(t.exclCent)}`);
    }
  });
});

/**
 * WELKE FACTUREN ER NOG MOETEN BINNENKOMEN.
 *
 * Het blok "Moet nog binnenkomen" zei hoeveel facturen er openstonden en voor
 * welk bedrag samen, maar niet wélke — terwijl de uitleg erboven juist zegt
 * dat een onbetaalde factuur in een lijst van veertig offertes niet opvalt.
 * Met alleen "4 facturen, € 4.840,00" kon je niemand bellen.
 *
 * En het bedrag klopte niet bij twee aanbetalingen: dat werd uit het losse
 * veld gehaald waarin alleen de laatste staat. Nagerekend op een klus van
 * € 1.210,00 met € 363,00 en € 242,00 aanbetaald: er stond € 968,00 open in
 * plaats van € 605,00.
 */
describe('welke facturen er nog moeten binnenkomen', () => {
  const inst = { ...INST, betaaltermijnDagen: 14 };
  const vandaag = new Date(2026, 11, 27);  // 27 december 2026
  const F = (nummer, soort, inclCent, datum) => ({ nummer, soort, inclCent, datum });
  const klus = (nummer, naam, facturen, status = 'gefactureerd', extra = {}) => ({
    id: nummer, nummer, datum: '2026-10-01T10:00:00.000Z', status,
    klant: { naam }, auto: { kenteken: 'XX99XX' },
    regels: [{ id: 'r1', soort: 'carplay', omschrijving: 'Alpine', aantal: 1, vastExclCent: 100000, uren: 0 }],
    factuur: facturen.find((f) => f.soort === 'aanbetaling') || null,
    facturen,
    ...extra,
  });

  const OUD = klus('2026-011', 'Garage Jansen', [F('2026-F002', 'eind', 121000, '2026-11-01T10:00:00.000Z')]);
  const VERS = klus('2026-010', 'Mark de Vries', [F('2026-F001', 'eind', 121000, '2026-12-20T10:00:00.000Z')]);

  test('noemt de factuur, de klant en het bedrag', () => {
    const lijst = openstaandeFacturen([VERS], inst, vandaag);
    assert.equal(lijst.length, 1);
    assert.equal(lijst[0].factuurnummer, '2026-F001');
    assert.equal(lijst[0].wie, 'Mark de Vries');
    assert.equal(lijst[0].inclCent, 121000);
    assert.equal(lijst[0].dagen, 7);
    assert.equal(lijst[0].teLaat, false, '7 dagen is binnen een termijn van 14');
  });

  test('de oudste staat bovenaan', () => {
    const lijst = openstaandeFacturen([VERS, OUD], inst, vandaag);
    assert.deepEqual(lijst.map((f) => f.factuurnummer), ['2026-F002', '2026-F001']);
  });

  test('over de betaaltermijn heen wordt gemeld', () => {
    const lijst = openstaandeFacturen([OUD], inst, vandaag);
    assert.equal(lijst[0].dagen, 56);
    assert.equal(lijst[0].teLaat, true);
  });

  /* Zonder factuurdatum tellen we vanaf de offerte, maar dan zeggen we niet
     dat de termijn verlopen is: dan bel je iemand die niets fout doet. */
  test('zonder factuurdatum wordt niet beweerd dat hij te laat is', () => {
    const zonder = klus('2026-012', 'Sanne Jansen', [F('2026-F003', 'eind', 121000, '')]);
    const lijst = openstaandeFacturen([zonder], inst, vandaag);
    assert.equal(lijst[0].datumVanFactuur, false);
    assert.equal(lijst[0].teLaat, false, 'hij is te laat genoemd op een geschatte datum');
    assert.ok(lijst[0].dagen > 14, 'de dagen worden wél geteld');
  });

  test('een klus die alleen is aanbetaald staat er niet bij', () => {
    const aanbetaald = klus('2026-013', 'Nog bezig',
      [F('2026-F004', 'aanbetaling', 36300, '2026-12-01T10:00:00.000Z')], 'aanbetaald');
    assert.deepEqual(openstaandeFacturen([aanbetaald], inst, vandaag), []);
  });

  test('en een betaalde klus ook niet', () => {
    const betaald = klus('2026-014', 'Klaar', [F('2026-F005', 'eind', 121000, '2026-11-01T10:00:00.000Z')], 'betaald');
    assert.deepEqual(openstaandeFacturen([betaald], inst, vandaag), []);
  });

  test('de lijst telt op tot hetzelfde bedrag als de samenvatting', () => {
    const r = rapport([VERS, OUD], inst, null, vandaag);
    const som = r.openstaand.facturen.reduce((s, f) => s + f.inclCent, 0);
    assert.equal(som, r.openstaand.gefactureerd.inclCent);
    assert.equal(r.openstaand.facturen.length, r.openstaand.gefactureerd.aantal);
  });

  test('met twee aanbetalingen staat het juiste bedrag open', () => {
    const twee = klus('2026-015', 'Mark de Vries', [
      F('2026-F001', 'aanbetaling', 36300, '2026-11-01T10:00:00.000Z'),
      F('2026-F002', 'aanbetaling', 24200, '2026-11-10T10:00:00.000Z'),
      F('2026-F003', 'eind', 60500, '2026-11-20T10:00:00.000Z'),
    ]);
    const lijst = openstaandeFacturen([twee], inst, vandaag);
    assert.equal(lijst[0].inclCent, 60500,
      'hier werd alleen de laatste aanbetaling afgetrokken, dus stond er € 968,00 open');
  });

  test('het rapport rekent de aanbetalingen ook allemaal mee', () => {
    const aanbetaald = {
      ...klus('2026-016', 'Mark de Vries', [
        F('2026-F001', 'aanbetaling', 36300, '2026-11-01T10:00:00.000Z'),
        F('2026-F002', 'aanbetaling', 24200, '2026-11-10T10:00:00.000Z'),
      ], 'aanbetaald'),
    };
    const r = rapport([aanbetaald], inst, null, vandaag);
    assert.equal(r.openstaand.aanbetaald.inclCent, 60500,
      'hier stond € 968,00: alleen de laatste aanbetaling werd afgetrokken');
  });

  test('de facturen staan ook op de pdf, met naam en bedrag', () => {
    const r = rapport([VERS, OUD], inst, null, vandaag);
    const pdf = Buffer.from(rapportPdf(r, inst, vandaag).naarBytes()).toString('latin1');
    const tekst = [...pdf.matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]).join(' ');
    assert.match(tekst, /WELKE FACTUREN DAT ZIJN/i, 'het blok staat niet op de pdf');
    assert.match(tekst, /2026-F002/);
    assert.match(tekst, /Garage Jansen/);
    assert.match(tekst, /over de betaaltermijn/i, 'de te late factuur wordt niet gemeld');
    assert.match(tekst, /XX-99-XX/, 'het kenteken staat er zonder streepjes op');
  });

  /* De tegenhanger: staat er niets open, dan hoort dat blok er niet te zijn. */
  test('zonder openstaande facturen staat het blok er niet op', () => {
    const r = rapport([], inst, null, vandaag);
    assert.deepEqual(r.openstaand.facturen, []);
    const pdf = Buffer.from(rapportPdf(r, inst, vandaag).naarBytes()).toString('latin1');
    const tekst = [...pdf.matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]).join(' ');
    assert.doesNotMatch(tekst, /WELKE FACTUREN DAT ZIJN/i);
  });

  test('een offerte zonder regels of zonder klant maakt het niet stuk', () => {
    const raar = [
      klus('2026-017', '', [F('2026-F006', 'eind', 0, '2026-11-01T10:00:00.000Z')], 'gefactureerd', { regels: [] }),
      klus('2026-018', 'Zonder facturen', [], 'gefactureerd', { klant: {} }),
      null,
    ];
    const lijst = openstaandeFacturen(raar, inst, vandaag);
    for (const f of lijst) {
      assert.doesNotMatch(`${f.wie} ${f.factuurnummer} ${f.offertenummer}`, /undefined|NaN|\[object/);
    }
  });
});

describe('het rapport als pdf', () => {
  const inst = { ...INST, uurtariefCent: 7500, margePct: 60 };
  const vandaag = new Date(2026, 8, 20);
  const offertes = [{
    nummer: '2026-001', status: 'betaald', inbouwdatum: '2026-09-05',
    datum: '2026-09-01T10:00:00.000Z',
    regels: [{ omschrijving: 'CarPlay', soort: 'carplay', aantal: 1, vastExclCent: 57438, inkoopCent: 22222 }],
  }];
  const maak = () => rapportPdf(rapport(offertes, inst, periodes(vandaag)[0]), inst, vandaag);
  const lees = () => Buffer.from(maak().naarBytes()).toString('latin1');

  test('de cijfers staan erop', () => {
    const pdf = lees();
    // De kopbalk zet het woord in hoofdletters, net als op de offerte.
    assert.match(pdf, /RAPPORT/);
    assert.match(pdf, /september 2026/);
    assert.match(pdf, /Marge/);
    assert.match(pdf, /Inkoop/);
  });

  test('er staat op dat dit stuk niet naar een klant gaat', () => {
    // Hier staan inkoopprijzen en marges op. Een pdf die per ongeluk in de
    // verkeerde WhatsApp belandt is precies de fout die je één keer maakt.
    assert.match(lees(), /Alleen voor jezelf/);
  });

  test('en dat het geen boekhouding is', () => {
    assert.match(lees(), /geen boekhouding/);
  });

  test('de bestandsnaam zegt over welke periode het gaat', () => {
    const r = rapport(offertes, inst, periodes(vandaag)[0]);
    assert.equal(rapportBestandsnaam(r), 'rapport-september-2026.pdf');
    assert.equal(rapportBestandsnaam({ periode: null }), 'rapport-alles.pdf');
  });

  test('een leeg rapport levert ook een nette pdf op', () => {
    const doc = rapportPdf(rapport([], inst, periodes(vandaag)[0]), inst, vandaag);
    const pdf = Buffer.from(doc.naarBytes()).toString('latin1');
    assert.match(pdf, /Geen klus doorgegaan/);
  });
});

/**
 * DE SLEUTEL VAN EEN AUTODOSSIER.
 *
 * Dit was stuk, en het brak precies de belofte van het tabblad Auto's: "de
 * volgende keer staat het al op je werkbon". Legde Justus een model vast vanaf
 * een offerte, dan kreeg het dossier de slug van de modelpagina
 * ("volkswagen-golf"). Tikte hij op het tabblad Auto's zelf "Volkswagen Golf
 * VII" in, dan werd de sleutel van die letters gemaakt
 * ("volkswagen-golf-vii"). Die twee kwamen nooit bij elkaar, dus zei de app
 * bij de volgende Golf dat er niets was vastgelegd — terwijl het er stond.
 */
describe('een zelf getikte modelnaam vindt hetzelfde dossier', () => {
  test('een getikte naam levert dezelfde sleutel als een echte auto', () => {
    const viaAuto = autoSleutel({ merk: 'Volkswagen', handelsbenaming: 'Golf VII' }, MODELS);
    assert.equal(sleutelUitNaam('Volkswagen Golf VII', MODELS), viaAuto);
    assert.equal(sleutelUitNaam('Volkswagen Golf', MODELS), viaAuto);
  });

  test('ook als de RDW het model heel anders schrijft', () => {
    // De RDW noemt een C-klasse "C 180". Allebei horen bij hetzelfde dossier.
    const viaAuto = autoSleutel({ merk: 'Mercedes-Benz', handelsbenaming: 'C 180' }, MODELS);
    assert.equal(sleutelUitNaam('Mercedes-Benz C 180', MODELS), viaAuto);
  });

  test('een merk met een spatie erin gaat ook goed', () => {
    // Land Rover en Alfa Romeo hebben twee woorden nodig voor het merk.
    for (const naam of ['Land Rover Discovery', 'Alfa Romeo Giulia']) {
      const sleutel = sleutelUitNaam(naam, MODELS);
      assert.ok(sleutel && sleutel !== 'onbekend', `geen sleutel voor ${naam}`);
      assert.doesNotMatch(sleutel, /\s/, 'een sleutel hoort geen spaties te hebben');
    }
  });

  test('een model dat de site niet kent werkt gewoon door', () => {
    assert.equal(sleutelUitNaam('Zomaar Een Auto', MODELS), 'zomaar-een-auto');
    assert.equal(sleutelUitNaam('  ', MODELS), 'onbekend');
    assert.equal(sleutelUitNaam(undefined, MODELS), 'onbekend');
  });

  test('een dossier onder de oude noemer wordt nog steeds gevonden', () => {
    /**
     * Wat er vóór deze versie met de hand is ingetikt staat onder de verkeerde
     * sleutel. Dat mag niet stilletjes onvindbaar worden: dan is Justus zijn
     * eigen metingen kwijt zonder dat iemand het merkt.
     */
    const oud = [{ sleutel: 'volkswagen-golf-vii', naam: 'Volkswagen Golf VII', speakerVoor: '165 mm' }];
    const sleutels = sleutelsVoor({ merk: 'Volkswagen', handelsbenaming: 'Golf VII' }, MODELS);
    assert.ok(sleutels.length >= 2, 'er hoort een tweede noemer bij te staan');
    assert.equal(zoekDossier(oud, sleutels)?.speakerVoor, '165 mm');
  });

  test('de nieuwe noemer gaat voor op de oude', () => {
    // Staan ze er allebei, dan telt het dossier onder de goede sleutel.
    const beide = [
      { sleutel: 'volkswagen-golf-vii', naam: 'oud', speakerVoor: 'oud' },
      { sleutel: 'volkswagen-golf', naam: 'nieuw', speakerVoor: 'nieuw' },
    ];
    const sleutels = sleutelsVoor({ merk: 'Volkswagen', handelsbenaming: 'Golf VII' }, MODELS);
    assert.equal(zoekDossier(beide, sleutels)?.speakerVoor, 'nieuw');
  });

  test('zoeken met één sleutel blijft werken zoals het was', () => {
    const lijst = [{ sleutel: 'volkswagen-golf', vanJaar: '2013', totJaar: '2020', speakerVoor: '165' }];
    assert.equal(zoekDossier(lijst, 'volkswagen-golf', '2016')?.speakerVoor, '165');
    assert.equal(zoekDossier(lijst, 'volkswagen-golf', '2004'), null);
    assert.equal(zoekDossier(lijst, 'bestaat-niet'), null);
  });
});


/* ================= HET MEETRAPPORT ================= */
describe('het maximum van vijf systeemregels staat op één plek', () => {
  /**
   * De app laat je er vijf invullen en het rapport drukt er vijf af. Dat
   * getal stond op twee plekken, en als die uiteenlopen kap je geruisloos af:
   * de app laat zes regels zien, het rapport toont vijf, en je ziet pas op
   * papier dat er een mist. Nu komt het uit één constante.
   */
  test('het rapport drukt nooit meer regels af dan het maximum', () => {
    const regels = (n) => Array.from({ length: n }, (_, i) => ({
      onderdeel: `Onderdeel ${i + 1}`, merktype: 'Gladen RS 165', plaats: 'voordeuren',
    }));
    const maak = (n) => meetrapportHtml({
      soort: 'geluid', nummer: '26-007', datum: '2026-10-23', klant: 'Jan Jansen',
      kenteken: '92DJHG', auto: 'BMW 320i', bouwjaar: '2019',
      systeem: regels(n), kort: [], voorBeeld: 'x', naBeeld: 'y',
      accu: { type: '', metingen: {} }, nazorg: {},
    });
    const opHetRapport = (html) => (html.match(/Onderdeel \d+/g) || []).length;

    /* Tot het maximum komt elke regel erop. */
    assert.equal(opHetRapport(maak(SYSTEEM_MAX)), SYSTEEM_MAX);
    assert.equal(opHetRapport(maak(3)), 3);
    /* En erboven kapt hij af — maar dat kan de app niet laten gebeuren. */
    assert.equal(opHetRapport(maak(SYSTEEM_MAX + 4)), SYSTEEM_MAX);
  });

  test('de app staat er niet meer toe dan er op het rapport passen', alsGebouwd, () => {
    /* Het getal in de app komt uit hetzelfde bestand als dat van het rapport,
       dus er is niets meer om uit elkaar te laten lopen. Deze test leest de
       gebouwde app na om te zien dat er geen tweede vijf is ingeslopen. */
    const bron = readFileSync(
      fileURLToPath(new URL('../src/pages/headroom.astro', import.meta.url)), 'utf8'
    );
    assert.match(bron, /SYSTEEM_MAX,?\n?\s*\} from '\.\.\/lib\/headroom\/meetrapport\.js'/);
    assert.doesNotMatch(bron, /const SYSTEEM_MAX\s*=/, 'de app bepaalt het maximum weer zelf');
  });
});

/**
 * DE QR-CODE IS EEN GEMAK, HET RAPPORT IS HET WERK.
 *
 * Op het laatste blad staat een QR-code die een WhatsApp opent met het
 * kenteken er al in. Die code wordt hier zelf getekend, en qrSvg() gooit een
 * fout zodra de tekst niet meer in de grootste code past die deze app maakt —
 * dat is bij 213 tekens. Het berichtje zelf is er 113, dus er is honderd
 * tekens ruimte, en in die ruimte staat het kenteken.
 *
 * Nagemeten: vanaf ongeveer 150 tekens kenteken klapte meetrapportHtml()
 * eruit. En die wordt in de app aangeroepen zonder iets eromheen, in dezelfde
 * regel die het blad vult — dus geen rapport, geen melding, niets.
 *
 * Zo'n kenteken typt niemand; dat is het punt niet. Het nummer, het
 * e-mailadres en het adres staan er in letters naast, dus zonder vierkantje is
 * het rapport nog volledig. Een gemak mag het werk niet meenemen.
 */
describe('het rapport blijft heel als de QR-code niet lukt', () => {
  const rapportMet = (kenteken) => ({
    ...leegRapport('geluid'), nummer: '26-001', klant: 'Jan Jansen', kenteken,
  });
  const bladen = (html) => (html.match(/class="mr-blad"/g) || []).length;
  const koppen = (html) => [...html.matchAll(/<h2 class="mr-h">(.*?)<\/h2>/g)].map((m) => m[1]);

  test('bij een gewoon kenteken staat de code er gewoon', () => {
    const html = meetrapportHtml(rapportMet('XX99XX'), { qr: '' });
    assert.match(html, /class="mr-qr"/, 'het vierkantje staat niet op het rapport');
    assert.match(html, /<svg/, 'er is geen tekening van een code');
    assert.match(html, /Scan met je camera/);
  });

  test('bij een kenteken dat niet in de code past komt het rapport er nog uit', () => {
    const lang = 'X'.repeat(150);
    const gewoon = meetrapportHtml(rapportMet('XX99XX'), { qr: '' });
    let html;
    assert.doesNotThrow(() => { html = meetrapportHtml(rapportMet(lang), { qr: '' }); },
      'het hele rapport klapt eruit op een kenteken dat te lang is voor de QR-code');
    assert.equal(bladen(html), bladen(gewoon), 'er ontbreken bladen');
    assert.deepEqual(koppen(html), koppen(gewoon), 'er ontbreken koppen');
    /* Geen vierkantje, en dan ook niet het bijschrift erbij: "scan met je
       camera" zonder code is onzin. */
    assert.doesNotMatch(html, /class="mr-qr"/);
    assert.doesNotMatch(html, /Scan met je camera/);
    /* En de gegevens om contact op te nemen staan er nog wel, in letters. */
    assert.match(html, /WhatsApp en telefoon/);
    assert.match(html, /E-mail/);
  });

  test('qrSvg zelf blijft wel zeggen dat het niet past', () => {
    /* De code mag niet stil een onleesbaar vierkantje maken: wie hem
       rechtstreeks aanroept hoort de fout te krijgen. */
    assert.doesNotThrow(() => qrSvg('a'.repeat(213)));
    assert.throws(() => qrSvg('a'.repeat(214)), /te lang/i);
  });
});

describe('het meetrapport', () => {
  /** Een compleet geluidsrapport, zoals het uit het formulier komt. */
  const geluid = () => ({
    ...leegRapport('geluid'),
    nummer: '26-007',
    datum: '2026-09-23',
    klant: 'Sanne de Vries',
    kenteken: '92DJHG',
    auto: 'Saab 9-3',
    bouwjaar: '1999',
    systeem: [{ onderdeel: 'Speakers voor', merktype: 'Gladen RS 165', plaats: 'voordeuren' }],
    voorBeeld: 'data:image/png;base64,AAAA',
    naBeeld: 'data:image/png;base64,BBBB',
  });

  const accu = () => ({
    ...leegRapport('accu'),
    nummer: '26-008',
    klant: 'Sanne de Vries',
    kenteken: '92DJHG',
    accu: {
      type: 'AGM 80 Ah',
      metingen: {
        rustVoor: '12,1', rustNa: '12,7',
        belastVoor: '11,4', belastNa: '12,3',
        laadVoor: '14,1', laadNa: '14,4',
      },
    },
  });

  test('een klus met een DSP krijgt allebei de rapporten', () => {
    const ids = rapportenVoor(['speakers-voor', 'dsp']).map((r) => r.id);
    assert.deepEqual(ids, ['geluid', 'accu']);
  });

  test('een klus met alleen speakers krijgt er geen', () => {
    assert.deepEqual(rapportenVoor(['speakers-voor', 'demping']), []);
  });

  test('een subwoofer zonder DSP krijgt wel het accurapport, niet het geluidsrapport', () => {
    // De site belooft de accumeting bij elke klus die stroom trekt. Zonder DSP
    // is er niets afgestemd, dus ook niets om voor en na te laten zien.
    const ids = rapportenVoor(['subwoofer']).map((r) => r.id);
    assert.deepEqual(ids, ['accu']);
  });

  test('het rapportnummer is jj-nnn', () => {
    assert.equal(rapportnummer(1, '2026-03-04'), '26-001');
    assert.equal(rapportnummer(42, '2026-12-31'), '26-042');
    // Voorbij de duizend groeit het nummer mee in plaats van terug te springen:
    // twee rapporten met hetzelfde nummer is erger dan een cijfer extra.
    assert.equal(rapportnummer(1000, '2026-01-01'), '26-1000');
  });

  test('ZONDER VOORMETING GEEN RAPPORT', () => {
    /**
     * De belangrijkste test van dit blok. De voormeting is de enige stap die
     * je niet kunt inhalen: staat de auto eenmaal goed, dan is er niets meer
     * om mee te vergelijken. De app moet dat tegenhouden, niet er omheen
     * werken.
     */
    const zonder = { ...geluid(), voorBeeld: '' };
    const gemist = ontbreekt(zonder);
    assert.ok(gemist.length > 0, 'dit rapport hoort geweigerd te worden');
    assert.match(gemist[0], /voormeting/i);
    // En het moet zeggen waaróm het niet later goedkomt.
    assert.match(gemist[0], /niet alsnog/i);
  });

  test('zonder nameting ook niet', () => {
    assert.match(ontbreekt({ ...geluid(), naBeeld: '' }).join(' '), /nameting/i);
  });

  test('een compleet geluidsrapport mist niets', () => {
    assert.deepEqual(ontbreekt(geluid()), []);
  });

  test('een accurapport zonder de meting vooraf wordt geweigerd', () => {
    const zonder = accu();
    zonder.accu.metingen.rustVoor = '';
    const gemist = ontbreekt(zonder).join(' ');
    assert.match(gemist, /voor het werk/i);
    assert.match(gemist, /rustspanning/i);
  });

  test('een compleet accurapport mist niets', () => {
    assert.deepEqual(ontbreekt(accu()), []);
  });

  test('klant en kenteken zijn verplicht', () => {
    assert.match(ontbreekt({ ...geluid(), klant: '' }).join(' '), /naam van de klant/i);
    assert.match(ontbreekt({ ...geluid(), kenteken: '' }).join(' '), /kenteken/i);
  });

  test('het geluidsrapport telt drie bladen, met de fasepagina vier', () => {
    const drie = meetrapportHtml(geluid());
    assert.equal((drie.match(/class="mr-blad"/g) || []).length, 3);
    assert.ok(drie.includes('1 / 3'), 'de bladen horen genummerd te zijn');
    assert.ok(drie.includes('3 / 3'));

    const vier = meetrapportHtml({ ...geluid(), faseVoor: 'data:image/png;base64,CCCC' });
    assert.equal((vier.match(/class="mr-blad"/g) || []).length, 4);
    assert.ok(vier.includes('4 / 4'));
    // En de nummering telt mee: geen "1 / 3" meer op een rapport van vier.
    assert.ok(!vier.includes('/ 3'));
  });

  test('het accurapport telt twee bladen', () => {
    const html = meetrapportHtml(accu());
    assert.equal((html.match(/class="mr-blad"/g) || []).length, 2);
  });

  test('DE INSTELLINGEN PER KANAAL STAAN ER NIET OP', () => {
    /**
     * Dit is het rapport dat de auto uit gaat. Staan de vertragingen, niveaus,
     * fases en filters erop, dan leest de volgende inbouwer de afstemming
     * waar de klant voor betaald heeft zo over. Ze horen in de app bij de
     * auto, niet op dit papier.
     */
    const html = meetrapportHtml({
      ...geluid(),
      /* Ook als iemand ze er per ongeluk zelf in typt: dan staan ze er wél,
         en daarom kijkt deze test naar wat de app zélf neerzet. */
    }).toLowerCase();
    for (const woord of ['looptijdcorrectie', 'ms vertraging', 'crossover', 'scheidingsfilter', 'db/oct']) {
      assert.ok(!html.includes(woord), `"${woord}" hoort niet op het rapport van de klant`);
    }
  });

  test('er staan geen verzonnen cijfers in de standaardteksten', () => {
    // "Twee keer zo stil" en "6 dB winst" zijn beloftes die je niet waarmaakt.
    const tekst = [...KORTE_PUNTEN.map((p) => p.tekst), ...NAZORG_TIPS].join(' ');
    assert.ok(!/\d+\s*(db|dB|hz|Hz|procent|%)/.test(tekst), tekst);
  });

  test('de naam en de rol van de eigenaar staan eronder', () => {
    const html = meetrapportHtml(geluid());
    assert.ok(html.includes(SITE.eigenaar));
    assert.ok(html.includes(SITE.eigenaarRol));
    assert.ok(html.includes(MEETKOP), 'er hoort te staan waarmee gemeten is');
  });

  test('een klantnaam met een & of een < breekt de pagina niet', () => {
    const html = meetrapportHtml({ ...geluid(), klant: 'Jansen & Zn. <auto>' });
    assert.ok(html.includes('Jansen &amp; Zn. &lt;auto&gt;'));
    assert.ok(!html.includes('<auto>'));
  });

  test('een ontbrekende schermafbeelding wordt een leeg vak, geen kapotte foto', () => {
    // Alleen als iemand het rapport tóch bekijkt voordat het compleet is.
    const html = meetrapportHtml({ ...geluid(), naBeeld: '' });
    assert.ok(html.includes('mr-beeld-leeg'));
    assert.ok(!html.includes('<img src=""'));
  });

  test('de accuwaarden komen met hun eenheid op het blad', () => {
    const html = meetrapportHtml(accu());
    assert.ok(html.includes('12,1 V'), 'de rustspanning voor');
    assert.ok(html.includes('12,7 V'), 'de rustspanning na');
    assert.ok(html.includes('14,4 V'), 'de laadspanning na');
  });

  test('een accumeting die niet gedaan is wordt een streepje, geen nul', () => {
    // Een 0 V zou betekenen dat de accu leeg was. Een streepje betekent: niet
    // gemeten. Dat verschil moet op papier te zien zijn.
    const half = accu();
    half.accu.metingen.belastNa = '';
    const html = meetrapportHtml(half);
    assert.ok(html.includes('—'));
    assert.ok(!html.includes('0 V'));
  });

  test('het kenteken staat er als kentekenplaat op', () => {
    const html = meetrapportHtml(geluid());
    assert.ok(html.includes('mr-plaat'));
    // Netjes gegroepeerd, zoals op de offerte.
    assert.ok(html.includes('92-DJ-HG') || html.includes('92DJHG'), html.slice(0, 400));
  });

  test('de bestandsnaam zegt waar het over gaat', () => {
    assert.equal(meetrapportBestandsnaam(geluid()), 'Meetrapport-geluid-26-007-92DJHG.pdf');
    assert.equal(meetrapportBestandsnaam(accu()), 'Meetrapport-accu-26-008-92DJHG.pdf');
  });

  test('de nazorgtips staan erop, en bij de accu alleen de tips die gelden', () => {
    const html = meetrapportHtml(geluid());
    NAZORG_TIPS.forEach((t) => assert.ok(html.includes(t.slice(0, 40)), t));
    // Een accurapport gaat niet over de klankregeling van de radio.
    const accuHtml = meetrapportHtml(accu());
    assert.ok(!accuHtml.includes(NAZORG_TIPS[0].slice(0, 40)));
    assert.ok(accuHtml.includes(NAZORG_TIPS[3].slice(0, 40)));
  });

  test('er staan geen prijzen op het meetrapport', () => {
    const html = meetrapportHtml({ ...geluid(), klant: 'Sanne' });
    assert.ok(!html.includes('€'), 'een meetrapport gaat niet over geld');
  });

  test('de systeemtabel houdt het bij vijf regels', () => {
    const veel = { ...geluid(), systeem: Array.from({ length: 9 }, (_, i) => ({
      onderdeel: `Onderdeel ${i}`, merktype: `Type ${i}`, plaats: 'ergens',
    })) };
    const html = meetrapportHtml(veel);
    assert.ok(html.includes('Onderdeel 4'));
    assert.ok(!html.includes('Onderdeel 5'), 'meer dan vijf past niet op het blad');
  });
});

/* ================= DE MEETSTAPPEN OP DE WERKBON ================= */
describe('de meetstappen op de werkbon', () => {
  const alles = ['dsp', 'versterker', 'speakers-voor'];

  test('de voormeting staat vóór het afstemmen en de nameting erna', () => {
    const namen = blokkenVoor(alles).map((b) => b.id);
    const voor = namen.indexOf('voormeting');
    const stel = namen.indexOf('dsp');
    const na = namen.indexOf('nameting');
    assert.ok(voor > -1 && stel > -1 && na > -1, namen.join(', '));
    assert.ok(voor < stel, 'eerst meten, dan pas afstellen');
    assert.ok(stel < na, 'de nameting komt na het afstellen');
  });

  test('de accu wordt voor én na gemeten, en de voormeting staat vooraan', () => {
    const namen = blokkenVoor(['versterker']).map((b) => b.id);
    assert.ok(namen.includes('accu-voor'));
    assert.ok(namen.includes('accu-na'));
    assert.ok(namen.indexOf('accu-voor') < namen.indexOf('accu-na'));
    // Vóór het werk begint, want na het afkoppelen is de waarde weg.
    assert.ok(namen.indexOf('accu-voor') < namen.indexOf('afronden'));
  });

  test('een klus zonder DSP en zonder versterker krijgt geen meetstappen', () => {
    const namen = blokkenVoor(['demping']).map((b) => b.id);
    assert.ok(!namen.includes('voormeting'));
    assert.ok(!namen.includes('accu-voor'));
  });

  test('de werkbon waarschuwt dat je de voormeting niet kunt inhalen', () => {
    const lijst = stappenlijst(['dsp'], {});
    const blok = lijst.find((b) => b.naam === 'Voormeting');
    const waarschuwing = blok.stappen.map((s) => s.let).join(' ');
    assert.match(waarschuwing, /zonder voormeting is er geen meetrapport/i);
  });

  test('een accumeting krijgt altijd een lege regel op de werkbon', () => {
    /**
     * Een spanning hoort bij DEZE accu op DEZE dag. Zou hij uit het dossier
     * van het model komen, dan stond de waarde van de vorige Golf op de bon
     * van deze — en die schrijf je over in het rapport van de klant.
     */
    const lijst = stappenlijst(['versterker'], { stroom: 'rubber doorvoer links' });
    const blok = lijst.find((b) => b.naam === 'Accu meten (vooraf)');
    const rust = blok.stappen[0];
    assert.equal(rust.invullen, true);
    assert.equal(rust.invulLabel, 'Rustspanning voor:');
    assert.equal(rust.waarde, '', 'een meting komt nooit uit het dossier');
  });

  test('een stap uit het dossier houdt zijn eigen woorden', () => {
    // De invulregel bestond al voor de dossiervelden; die moet blijven werken.
    const lijst = stappenlijst(['speakers-voor'], {});
    const blok = lijst.find((b) => b.naam === 'Nameten en vastleggen');
    assert.equal(blok.stappen[0].invulLabel, 'Meet na en noteer:');
  });

  test('de stappen blijven doorlopend genummerd', () => {
    const lijst = stappenlijst(alles, {});
    const nummers = lijst.flatMap((b) => b.stappen.map((s) => s.nummer));
    assert.deepEqual(nummers, nummers.map((_, i) => i + 1));
  });
});


describe('de naam van een auto', () => {
  /**
   * De RDW zet het merk vaak ook al in de handelsbenaming. Zonder deze
   * controle stond er "hierbij de offerte voor je Saab Saab 9-3" in het
   * bericht dat de klant leest.
   */
  test('het merk staat er niet twee keer in', () => {
    assert.equal(autoNaam('Saab', 'Saab 9-3'), 'Saab 9-3');
    assert.equal(autoNaam('Audi', 'Audi A3'), 'Audi A3');
    assert.equal(autoNaam('Tesla', 'Model 3'), 'Tesla Model 3');
  });

  test('een model zonder het merk erin krijgt het merk ervoor', () => {
    assert.equal(autoNaam('BMW', '3ER REIHE'), 'BMW 3ER REIHE');
    assert.equal(autoNaam('Mercedes-Benz', 'C 180'), 'Mercedes-Benz C 180');
    assert.equal(autoNaam('Volkswagen', 'Golf VII'), 'Volkswagen Golf VII');
  });

  test('een streepje of een spatie meer of minder maakt niet uit', () => {
    assert.equal(autoNaam('Mercedes-Benz', 'MERCEDES BENZ C 180'), 'MERCEDES BENZ C 180');
  });

  test('één van de twee leeg levert de ander op', () => {
    assert.equal(autoNaam('Saab', ''), 'Saab');
    assert.equal(autoNaam('', 'Saab 9-3'), 'Saab 9-3');
    assert.equal(autoNaam('', ''), '');
    assert.equal(autoNaam(null, undefined), '');
  });
});

/* ================= NIETS LOOPT HET PAPIER AF ================= */
describe('niets loopt het papier af', () => {
  /**
   * WAAROM DEZE TEST BESTAAT
   * "Autobedrijf Gebroeders Van Der Molen & Zonen Emmen B.V." is een naam die
   * een klant gewoon kan hebben. Hij was zestig punten breder dan het papier,
   * en de werkbon rolde er doodleuk uit met het eind eraf gesneden. Zoiets zie
   * je niet: er komt geen foutmelding, er staat alleen minder.
   *
   * Deze test leest elke tekstplaatsing terug uit de gemaakte pdf en rekent na
   * waar hij eindigt. Dat staat los van hoe de opmaak in elkaar zit —
   * verschuift er ooit een kolom, dan valt dit om.
   */
  const MARGE = 46;
  const RECHTS = A4.breedte - MARGE;

  /** Elke regel tekst uit een pdf, met de plek waar hij begint en eindigt. */
  function tekstplaatsingen(doc) {
    const rauw = Buffer.from(doc.naarBytes()).toString('latin1');
    const patroon =
      /BT [^\n]*?\/(F1|F2) ([\d.]+) Tf[^\n]*?1 0 0 1 ([-\d.]+) ([-\d.]+) Tm \((.*?)\) Tj ET/g;
    const uit = [];
    let m;
    while ((m = patroon.exec(rauw))) {
      const inhoud = m[5].replace(/\\([\\()])/g, '$1');
      const links = Number(m[3]);
      uit.push({
        inhoud,
        links,
        rechts: links + breedteVan(inhoud, Number(m[2]), m[1] === 'F2'),
      });
    }
    return uit;
  }

  const buitenDeKantlijn = (doc) => {
    const alles = tekstplaatsingen(doc);
    /* Zonder deze regel zou de test ook slagen als het teruglezen stuk is en
       er niets gevonden wordt. Dan controleer je niets en merk je dat niet. */
    assert.ok(alles.length > 20, `maar ${alles.length} regels teruggelezen uit de pdf`);
    return alles
      /* Twee punten speling: het totaal staat rechts uitgelijnd precies op de
         kantlijn en mag daar door afronding een haartje overheen. */
      .filter((r) => r.rechts > RECHTS + 2 || r.links < MARGE - 2)
      .map((r) => `${r.inhoud.slice(0, 50)} (tot ${r.rechts.toFixed(0)})`);
  };

  /* Namen en teksten die in het echt voorkomen, maar lang zijn. */
  const ZWAAR = {
    nummer: '2026-014',
    datum: new Date('2026-09-24'),
    zakelijk: true,
    klant: {
      bedrijf: 'Autobedrijf Gebroeders Van Der Molen & Zonen Emmen B.V.',
      naam: 'Christiaan-Bernhard van der Heijden-Oosterhuis',
      adres: 'Burgemeester Lambooijstraat 245A-bis, 7825 AB Emmen-Zuidbarge',
      telefoon: '+31 6 44 37 98 44',
      email: 'christiaan.bernhard.vanderheijden@zeerlangbedrijfsdomein.nl',
    },
    auto: {
      kenteken: '92DJHG',
      merk: 'Mercedes-Benz',
      model: 'C 180 Kompressor Avantgarde Sport Edition Limited',
      bouwjaar: '2008',
      kleur: 'Obsidiaanzwart metallic met glansafwerking',
    },
    regels: [{
      id: 'a',
      omschrijving: 'Voertuigspecifieke high-end luidsprekerset met CNC-gefreesde adapterringen',
      leverancier: 'Gladen Audio Nederland B.V.',
      artikelnummer: 'GL-MB-165-QL-2W-V2',
      aantal: 1, inkoopCent: 48000, marge: 60, uren: 4, soort: 'speakers-voor',
      toebehoren: [{
        omschrijving: 'Adapterkabel Quadlock naar ISO met vaste plusdraad',
        artikelnummer: 'AD-QL-ISO-0042', aantal: 2, inkoopCent: 2500,
      }],
    }],
    opmerking: 'De auto wordt om negen uur verwacht; reken op een volledige werkdag.',
    voorwaardenBijlage: true,
  };

  /* En hetzelfde met woorden waar geen spatie in zit om op af te breken. */
  const EENWOORD = 'x'.repeat(90);
  const ONMOGELIJK = {
    ...ZWAAR,
    klant: {
      bedrijf: EENWOORD, naam: EENWOORD, adres: EENWOORD,
      telefoon: EENWOORD, email: `${EENWOORD}@${EENWOORD}.nl`,
    },
    auto: { kenteken: '92DJHG', merk: EENWOORD, model: EENWOORD, bouwjaar: '2008', kleur: EENWOORD },
    regels: [{
      ...ZWAAR.regels[0],
      omschrijving: EENWOORD, leverancier: EENWOORD, artikelnummer: EENWOORD,
      toebehoren: [{ omschrijving: EENWOORD, artikelnummer: EENWOORD, aantal: 1, inkoopCent: 100 }],
    }],
    opmerking: EENWOORD,
  };

  const DOSSIER = {
    sleutel: 'mercedes-benz-c-klasse',
    naam: 'Mercedes-Benz C-klasse',
    speakerVoor: '165 mm met 20 mm opbouwring, boutgatpatroon 3 x 120 graden',
    stekker: 'Quadlock 40-polig, adapter Gladen MB-165-QL nodig',
    stroom: 'Rubberen doorvoer linksonder in het schutbord, achter de zekeringkast',
    radio: 'NTG 2.5 Comand met losse schermbediening',
    let: 'Glasvezelring (MOST) om het audiosysteem; nooit doorknippen.',
  };

  const INST = { ...STANDAARD_INSTELLINGEN, uurtarief: 7500, rekeningnummer: 'NL00BANK0123456789' };

  for (const [naam, offerte] of [['lange namen', ZWAAR], ['woorden zonder spaties', ONMOGELIJK]]) {
    test(`de offerte blijft binnen de kantlijn bij ${naam}`, () => {
      assert.deepEqual(buitenDeKantlijn(offertePdf(offerte, INST)), []);
    });

    test(`de werkbon blijft binnen de kantlijn bij ${naam}`, () => {
      assert.deepEqual(buitenDeKantlijn(werkbonPdf(offerte, DOSSIER)), []);
    });

    test(`de factuur blijft binnen de kantlijn bij ${naam}`, () => {
      const doc = factuurPdf(offerte, INST, { soort: 'volledig', nummer: 'F2026-001' });
      assert.deepEqual(buitenDeKantlijn(doc), []);
    });
  }

  test('DE HELE ARTIKELNAAM KOMT OP DE WERKBON', () => {
    /**
     * Hier stond eerst alleen de eerste regel van de omschrijving. Bij een
     * ingelezen leveranciersprijslijst zijn die lang, en dan kon je twee
     * artikelen die met dezelfde woorden beginnen niet uit elkaar houden.
     */
    const alles = tekstplaatsingen(werkbonPdf(ZWAAR, DOSSIER)).map((r) => r.inhoud).join(' ');
    assert.ok(alles.includes('CNC-gefreesde adapterringen'), 'het eind van de naam ontbreekt');
    assert.ok(alles.includes('vaste plusdraad'), 'het eind van het toebehoren ontbreekt');
  });
});

describe('tekst afbreken', () => {
  test('een woord dat zelf te breed is wordt hard afgeknipt', () => {
    /* Een e-mailadres heeft geen spaties. Zonder dit bleef het in zijn geheel
       staan en liep het het papier af. */
    const adres = 'christiaan.bernhard.vanderheijden@zeerlangbedrijfsdomein.nl';
    const regels = breekAf(adres, 120, 9);
    assert.ok(regels.length > 1, 'hier hoort afgebroken te worden');
    regels.forEach((r) => assert.ok(breedteVan(r, 9) <= 120, `"${r}" is te breed`));
    assert.equal(regels.join(''), adres, 'er mag geen letter zoekraken');
  });

  test('ook als er maar één letter per regel past loopt hij niet vast', () => {
    const regels = breekAf('abcdef', 1, 9);
    assert.equal(regels.join(''), 'abcdef');
    assert.equal(regels.length, 6);
  });

  test('gewone tekst breekt nog steeds netjes tussen de woorden', () => {
    const regels = breekAf('De deur gaat open en de speaker gaat erin', 120, 9);
    regels.forEach((r) => {
      assert.ok(!r.startsWith(' ') && !r.endsWith(' '));
      assert.ok(breedteVan(r, 9) <= 120);
    });
    assert.equal(regels.join(' '), 'De deur gaat open en de speaker gaat erin');
  });
});

describe('het merk staat niet twee keer op de papieren', () => {
  /**
   * De RDW geeft bij dit kenteken merk "SAAB" en handelsbenaming "SAAB 9-3".
   * Op de offerte die de klant leest stond daardoor "Saab Saab 9-3". In de app
   * was dat al opgelost, in de documenten nog niet.
   */
  const offerte = {
    nummer: '2026-014', datum: new Date('2026-09-24'), zakelijk: false,
    klant: { naam: 'Jan de Vries' },
    auto: { kenteken: '92DJHG', merk: 'Saab', model: 'Saab 9-3', bouwjaar: '1999' },
    regels: [{
      id: 'a', omschrijving: 'Speakers', aantal: 1,
      inkoopCent: 10000, marge: 60, uren: 2, soort: 'speakers-voor', toebehoren: [],
    }],
    inbouwdatum: '2026-10-08', inbouwtijd: '09:00', voorwaardenBijlage: false,
  };
  const INST = { ...STANDAARD_INSTELLINGEN, uurtarief: 7500, rekeningnummer: 'NL00BANK0123456789' };

  const tekstIn = (doc) => {
    const rauw = Buffer.from(doc.naarBytes()).toString('latin1');
    return [...rauw.matchAll(/\((.*?)\) Tj/g)].map((m) => m[1]).join(' | ');
  };

  test('niet op de offerte', () => {
    const t = tekstIn(offertePdf(offerte, INST));
    assert.ok(t.includes('Saab 9-3'));
    assert.ok(!t.includes('Saab Saab'));
  });

  test('niet op de werkbon', () => {
    const t = tekstIn(werkbonPdf(offerte, null));
    assert.ok(t.includes('Saab 9-3'));
    assert.ok(!t.includes('Saab Saab'));
  });

  test('niet op de factuur', () => {
    const t = tekstIn(factuurPdf(offerte, INST, { soort: 'volledig', nummer: 'F2026-001' }));
    assert.ok(t.includes('Saab 9-3'));
    assert.ok(!t.includes('Saab Saab'));
  });

  test('en niet in de afspraak die in je agenda komt', () => {
    assert.equal(agendaItem(offerte).auto, 'Saab 9-3');
  });
});

/* ================= HET AGENDABESTAND ================= */
describe('het agendabestand', () => {
  /**
   * WAAROM DIT ZO NAUW LUISTERT
   * Een .ics gaat rechtstreeks de agenda van Justus of de klant in. Klopt er
   * iets niet aan de opmaak, dan komt er geen foutmelding: de agenda slikt het
   * bestand half of weigert het stilletjes, en de afspraak staat er gewoon
   * niet. Dat merk je op de dag zelf.
   */
  const octetten = (tekst) => new TextEncoder().encode(tekst).length;

  const KLUS = {
    nummer: '2026-014',
    datum: new Date('2026-09-26'),
    klant: { naam: 'Jan de Vries' },
    auto: { kenteken: '92DJHG', merk: 'Saab', model: '9-3' },
    regels: [{
      id: 'a', omschrijving: 'Speakers', aantal: 1,
      inkoopCent: 10000, margePct: 60, uren: 4, soort: 'speakers-voor', toebehoren: [],
    }],
    inbouwdatum: '2026-10-25', inbouwtijd: '09:00', status: 'verstuurd',
  };

  /** Elke regel van het bestand nakijken zoals een agenda dat doet. */
  function keur(tekst) {
    const klachten = [];
    const stapel = [];
    for (const regel of tekst.split('\r\n')) {
      if (regel === '') continue;
      if (octetten(regel) > 75) {
        klachten.push(`te lang (${octetten(regel)} octetten): ${regel.slice(0, 40)}`);
      }
      if (regel.startsWith(' ')) continue;
      if (!/^[A-Z-]+[;:]/.test(regel)) klachten.push(`rare regel: ${regel.slice(0, 40)}`);
      if (regel.startsWith('BEGIN:')) stapel.push(regel.slice(6));
      if (regel.startsWith('END:') && stapel.pop() !== regel.slice(4)) {
        klachten.push(`BEGIN en END lopen niet gelijk bij ${regel}`);
      }
      const tijd = regel.match(/^(DTSTART|DTEND|DTSTAMP):(\d{8}T\d{6}Z?)?$/);
      if (tijd && !tijd[2]) klachten.push(`${tijd[1]} zonder geldige tijd: ${regel}`);
    }
    if (stapel.length) klachten.push('een blok is niet afgesloten');
    return klachten;
  }

  test('EEN NAAM MET EEN ACCENT MAAKT DE REGELS NIET TE LANG', () => {
    /**
     * Hier ging het mis: het opvouwen telde TEKENS, terwijl de norm OCTETTEN
     * telt. Een é telt voor twee en de lange streep — voor drie, en die streep
     * zet de app zelf in elke samenvatting: "Inbouw Jan — Saab 9-3 · 92DJHG".
     * Bij Renée met een Citroën werd een regel van 73 tekens dus 79 octetten.
     */
    const ics = icsVoorKlus(agendaItem({
      ...KLUS,
      klant: { naam: 'Renée Müller-Oosterhuis' },
      auto: { kenteken: '92DJHG', merk: 'Citroën', model: 'C4 Picasso Exclusive' },
    }));
    assert.deepEqual(keur(ics), []);
  });

  test('opvouwen knipt nooit midden in een teken', () => {
    /* Knip je een é doormidden, dan staat er in de agenda van de klant een
       vraagteken in zijn eigen naam. */
    for (const proef of [`SUMMARY:${'é'.repeat(80)}`, `X:${'😀'.repeat(40)}`, `A:${'ü'.repeat(37)}`]) {
      const stukken = vouwOp(proef);
      stukken.forEach((s) => assert.ok(octetten(s) <= 75, `${octetten(s)} octetten`));
      assert.ok(!stukken.join('').includes('�'), 'er is een teken doormidden geknipt');
      assert.equal(ontvouw(stukken.join('\r\n')), proef, 'er mag niets zoekraken');
    }
  });

  test('gewone tekst vouwt nog precies zoals hij deed', () => {
    // Voor letters zonder accent is een teken één octet; daar verandert niets.
    assert.deepEqual(vouwOp('A'.repeat(73)), ['A'.repeat(73)]);
    assert.deepEqual(vouwOp('A'.repeat(74)), ['A'.repeat(73), ' A']);
    assert.deepEqual(vouwOp(''), ['']);
    assert.deepEqual(vouwOp('SUMMARY:kort'), ['SUMMARY:kort']);
  });

  test('een bestand met rare invoer blijft geldig', () => {
    const gevallen = [
      ['zonder tijd', { inbouwtijd: '' }],
      ['met een rare tijd', { inbouwtijd: 'kwart over negen' }],
      ['met leestekens in de naam', { klant: { naam: 'Jansen; & Zn, "de Vries"' } }],
      ['zonder klantnaam', { klant: {} }],
      ['met een heel lange naam', {
        klant: { naam: 'Christiaan-Bernhard van der Heijden-Oosterhuis uit Emmen-Zuidbarge' },
      }],
    ];
    for (const [wat, extra] of gevallen) {
      const ics = icsVoorKlus(agendaItem({ ...KLUS, ...extra }));
      assert.deepEqual(keur(ics), [], wat);
    }
  });

  test('zonder dag komt er geen bestand, en geen foutmelding', () => {
    /* De app vraagt al om een datum voordat je op de knop kunt drukken. Dit is
       het vangnet: liever niets dan een bestand met een lege datum erin, want
       dat laatste slikt een agenda wél en zet er dan iets raars in. */
    assert.equal(icsVoorKlus(agendaItem({ ...KLUS, inbouwdatum: '' })), '');
    assert.equal(icsVoorKlus(agendaItem({ ...KLUS, inbouwdatum: 'geen datum' })), '');
    assert.equal(icsVoorKlus(null), '');
    assert.equal(icsLuistersessie({ voornaam: 'Jan', datum: '' }), '');
    assert.equal(icsLuistersessie({}), '');
  });

  test('de luistersessie blijft ook met accenten geldig', () => {
    const ics = icsLuistersessie({
      voornaam: 'Renée Müller-Oosterhuis', kenteken: '92DJHG',
      datum: '2026-10-25', tijd: '14:00', duurMinuten: 45,
    });
    assert.deepEqual(keur(ics), []);
  });
});

/**
 * DE REKENSOM, GETOETST MET TWINTIGDUIZEND WILLEKEURIGE OFFERTES.
 *
 * De tests hierboven rekenen elk één geval na. Deze gooit er willekeurige
 * offertes in — van nul tot negen regels, met en zonder vaste prijs, met
 * kortingen in euro's en in procenten, bij 0, 9 en 21 procent btw — en kijkt
 * alleen of de regels die altijd moeten gelden ook altijd gelden. Dat vindt
 * randgevallen die je met de hand niet bedenkt.
 *
 * De helft van de rondes krijgt expres rommel mee: tekst waar een bedrag
 * hoort, null, een vakje, een min. Zo komt het namelijk echt uit een
 * teruggezette reservekopie of een bestand dat met de hand is aangepast.
 * Alles gaat eerst door JSON heen en weer, precies zoals de opslag het ook
 * doet — dan kan er geen Infinity of NaN in zitten, want die overleven JSON
 * niet, en meet je geen fouten die nooit kunnen gebeuren.
 *
 * Wat deze proef vond toen hij voor het eerst draaide:
 *
 *   toebehoren: "ja"        de rekensom gooide `.reduce is not a function`
 *   vastExclCent: "abc"     de regel werd NaN, en euro() maakt daar € 0,00
 *                           van — dus een gratis regel op de offerte
 *
 * Eén ding toetst hij met opzet niet: bedragen in de orde van tien miljard
 * euro. Dan loopt de centenrekening buiten het bereik waarin JavaScript nog
 * met hele getallen werkt. Dat is geen fout om op te lossen maar een grens
 * om te kennen; een offerte van een werkplaats komt er niet in de buurt.
 */
describe('de rekensom met willekeurige offertes', () => {
  /* Een eigen dobbelsteen met een vast zaad: valt er iets om, dan valt het
     morgen op precies dezelfde manier om. */
  function dobbel(zaad) {
    let n = zaad;
    const rnd = () => { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; };
    const tussen = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    return { rnd, tussen, kies: (l) => l[tussen(0, l.length - 1)] };
  }

  /* Waarden die uit een bestand kunnen komen. Geen Infinity of NaN: die
     overleven JSON niet. */
  const ROMMEL = [undefined, null, '', 'abc', '12,50', '  ', -1, -2500, '1e3', true, false, {}, [], 0.5];

  test('de bedragen kloppen in zichzelf en bij elkaar op', () => {
    const { rnd, tussen, kies } = dobbel(20261207);
    const fouten = [];
    const meld = (wat, extra) => { if (fouten.length < 5) fouten.push(`${wat} — ${JSON.stringify(extra)}`); };

    for (let i = 0; i < 20000; i += 1) {
      const rommelig = i % 2 === 1;
      const misschien = (gewoon) => (rommelig && rnd() < 0.35 ? kies(ROMMEL) : gewoon);
      const inst = {
        ...STANDAARD_INSTELLINGEN,
        btwPct: kies([21, 21, 21, 9, 0]),
        uurtariefCent: tussen(0, 15000),
        margePct: tussen(0, 200),
      };
      const regels = JSON.parse(JSON.stringify(
        Array.from({ length: tussen(0, 9) }, () => ({
          id: `r${tussen(1, 9999)}`,
          omschrijving: 'Iets',
          aantal: misschien(kies([1, 1, 1, 2, 3, 4, 7, 12])),
          inkoopCent: misschien(tussen(0, 250000)),
          uren: misschien(kies([0, 0, 0.5, 1, 1.5, 2, 3.25, 8])),
          margePct: rnd() < 0.4 ? misschien(tussen(0, 300)) : undefined,
          vastExclCent: rnd() < 0.3 ? misschien(tussen(0, 400000)) : undefined,
          toebehoren: rommelig && rnd() < 0.2 ? kies(ROMMEL)
            : Array.from({ length: tussen(0, 3) }, () => ({
              inkoopCent: misschien(tussen(0, 20000)), aantal: misschien(tussen(1, 4)),
            })),
        }))
      ));
      const zakelijk = rnd() < 0.3;
      const t0 = totalen(regels, inst, 0);
      const kortingTekst = kies(['', '', '10%', '100%', '5', '50,00', '1000000', '0', '-20', '33,33%']);
      const korting = kortingNaarExcl(kortingTekst, t0.exclCent, zakelijk, btwVan(inst));
      const t = totalen(regels, inst, korting);
      const pct = kies([0, 1, 30, 50, 99, 100, 33.33]);
      const a = aanbetaling(regels, inst, pct, korting);
      const e = eindafrekening(regels, inst, korting, a.inclCent);
      const wat = { ronde: i, btwPct: inst.btwPct, kortingTekst, pct, regels: regels.length };

      const stukken = [
        ['totaal', t.exclCent, t.btwCent, t.inclCent],
        ['aanbetaling', a.exclCent, a.btwCent, a.inclCent],
        ['eindfactuur', e.teBetalenExclCent, e.teBetalenBtwCent, e.teBetalenInclCent],
        ['al betaald', e.reedsBetaaldExclCent, e.reedsBetaaldBtwCent, e.reedsBetaaldInclCent],
      ];
      for (const [naam, excl, btw, incl] of stukken) {
        if (excl + btw !== incl) meld(`${naam}: ${excl} + ${btw} is niet ${incl}`, wat);
        if (excl < 0 || btw < 0 || incl < 0) meld(`${naam} is negatief`, wat);
        if (![excl, btw, incl].every(Number.isSafeInteger)) meld(`${naam} is geen heel aantal centen`, wat);
      }
      /* Aanbetaling plus eindfactuur is precies het totaal, tot de cent. */
      if (a.inclCent + e.teBetalenInclCent !== t.inclCent) meld('aanbetaling + eindfactuur is niet het totaal', wat);
      if (a.exclCent + e.teBetalenExclCent !== t.exclCent) meld('zonder btw klopt de optelling niet', wat);
      if (a.btwCent + e.teBetalenBtwCent !== t.btwCent) meld('de btw klopt niet op', wat);
      if (a.restInclCent !== e.teBetalenInclCent) meld('het restant is niet de eindfactuur', wat);
      /* 0% vraagt niets, 100% vraagt alles, alles betaald laat niets over. */
      if (aanbetaling(regels, inst, 0, korting).inclCent !== 0) meld('0% aanbetaling vraagt toch geld', wat);
      if (aanbetaling(regels, inst, 100, korting).inclCent !== t.inclCent) meld('100% aanbetaling is niet het totaal', wat);
      const alles = eindafrekening(regels, inst, korting, t.inclCent);
      if (alles.teBetalenInclCent !== 0 || alles.teBetalenExclCent !== 0 || alles.teBetalenBtwCent !== 0) {
        meld('alles betaald en er blijft toch iets staan', wat);
      }
      /* De regels bij elkaar, min de korting, is het totaal. */
      const som = regels.reduce((x, r) => x + regelPrijs(r, inst).exclCent, 0);
      if (som - Math.min(som, korting) !== t.exclCent) meld('regels min korting is niet het totaal', wat);
    }
    assert.deepEqual(fouten, [], `\n${fouten.join('\n')}`);
  });
});

/**
 * TOEBEHOREN DIE GEEN LIJST ZIJN.
 *
 * `(regel.toebehoren || []).reduce(...)` vangt alleen null en undefined op.
 * Staat er een stuk tekst, een vakje of een getal, dan gooit het
 * `.reduce is not a function` en valt de hele rekensom om. Gemeten in de app
 * met één bewaarde offerte waarvan de regel `toebehoren: "ja"` heeft: in de
 * lijst stond "Eerder bewaard (1):" en daaronder niets.
 *
 * Een ingelezen prijslijst is met de hand gemaakt, en
 * `"toebehoren": "ringen en kabels"` is precies wat iemand erin typt.
 */
describe('toebehoren die geen lijst zijn', () => {
  test('alles wat geen lijst is telt als geen toebehoren', () => {
    for (const waarde of ['ja', 'ringen en kabels', {}, 3, true, null, undefined, '']) {
      assert.deepEqual(toebehorenVan({ toebehoren: waarde }), [],
        `${JSON.stringify(waarde)} levert geen lege lijst op`);
    }
    assert.deepEqual(toebehorenVan(null), []);
    assert.deepEqual(toebehorenVan(undefined), []);
  });

  test('en binnen de lijst tellen alleen de echte vakjes mee', () => {
    const lijst = [{ inkoopCent: 100, aantal: 1 }, 'kabel', null, 7, ['nee'], { inkoopCent: 200, aantal: 2 }];
    assert.equal(toebehorenVan({ toebehoren: lijst }).length, 2);
  });

  test('een echte lijst blijft gewoon staan en telt mee in de prijs', () => {
    /* Tegenhanger: zou alles als leeg gelden, dan verdwijnen de ringen en
       kabels uit je inkoop en lijkt je marge hoger dan hij is. */
    const regel = {
      id: 'r1', aantal: 1, inkoopCent: 20000, uren: 0,
      toebehoren: [{ inkoopCent: 5000, aantal: 2 }],
    };
    assert.equal(toebehorenVan(regel).length, 1);
    const metToebehoren = regelPrijs(regel, { ...STANDAARD_INSTELLINGEN, margePct: 0 });
    const zonder = regelPrijs({ ...regel, toebehoren: [] }, { ...STANDAARD_INSTELLINGEN, margePct: 0 });
    assert.equal(metToebehoren.exclCent - zonder.exclCent, 10000, 'de toebehoren tellen niet mee');
  });

  test('de rekensom valt er niet over om', () => {
    for (const waarde of ['ja', {}, 3, true]) {
      const regels = [{ id: 'r1', aantal: 1, vastExclCent: 50000, toebehoren: waarde }];
      assert.doesNotThrow(() => totalen(regels, STANDAARD_INSTELLINGEN, 0),
        `${JSON.stringify(waarde)} laat de rekensom omvallen`);
      assert.equal(totalen(regels, STANDAARD_INSTELLINGEN, 0).exclCent, 50000);
    }
  });
});

/**
 * EEN VASTE PRIJS DIE GEEN GETAL IS.
 *
 * Dit was de enige lezing in regelPrijs() zonder vangnet: `Math.max(0,
 * Math.round(Number(regel.vastExclCent)))`. Number() geeft NaN, Math.max(0,
 * NaN) is óók NaN, en euro() maakt daar € 0,00 van. Je ziet dus geen
 * foutmelding maar een regel die gratis is, en die gaat zo de deur uit.
 * Nagerekend met een regel van € 200 inkoop en 2 uur:
 *
 *   vastExclCent    regel        totaal van de offerte
 *   50000           € 500,00     € 605,00
 *   "abc"           € 0,00       € 0,00
 *   "1095,00"       € 0,00       € 0,00
 *   null            € 470,00     € 568,70   (gewoon uitgerekend, 60% marge)
 *
 * Zo'n waarde komt niet uit de app zelf — die stuurt altijd centen — maar
 * wel uit een teruggezette reservekopie of een bestand dat met de hand is
 * aangepast.
 */
describe('een vaste prijs die geen getal is', () => {
  const INST = { ...STANDAARD_INSTELLINGEN, margePct: 100, uurtariefCent: 7500, btwPct: 21 };
  const regel = (vast) => ({ id: 'r1', aantal: 1, inkoopCent: 20000, uren: 2, vastExclCent: vast, toebehoren: [] });

  test('onleesbaar betekent: gewoon uitrekenen, niet nul', () => {
    const uitgerekend = regelPrijs(regel(null), INST).exclCent;
    /* € 200 inkoop met 100% marge is € 400, plus 2 uur à € 75 is € 550. */
    assert.equal(uitgerekend, 55000, 'de gewone rekensom klopt niet meer');
    for (const vast of ['abc', '', '   ', true, {}, [], 'geen prijs']) {
      assert.equal(regelPrijs(regel(vast), INST).exclCent, uitgerekend,
        `${JSON.stringify(vast)} levert iets anders op dan de gewone rekensom`);
    }
  });

  test('een echte vaste prijs overrulet de rekensom nog steeds', () => {
    /* Tegenhanger: zou alles als "onleesbaar" gelden, dan is elke vaste
       prijs op elke offerte opeens weg. */
    assert.equal(regelPrijs(regel(50000), INST).exclCent, 50000);
    assert.equal(regelPrijs(regel('50000'), INST).exclCent, 50000);
    assert.equal(regelPrijs(regel(0), INST).exclCent, 0, 'een vaste prijs van nul is een keuze');
    assert.equal(regelPrijs(regel(-500), INST).exclCent, 0, 'een min wordt nul, niet negatief');
  });
});

/**
 * ELK DOCUMENT MOET TE MAKEN ZIJN VAN ELKE OFFERTE DIE ECHT KAN BESTAAN.
 *
 * Losse tests kijken naar één document met één offerte. Deze gooit er
 * driehonderd willekeurige offertes in en maakt er álles van: de offerte, de
 * drie soorten facturen, de werkbon, het modelformulier voor herroeping, het
 * kwartaalrapport, het bedradingsplan, de agendabestanden, de stuklijst en de
 * werkinstructie. Er mag niets omvallen, en er moet een bruikbare pdf
 * uitkomen: begint met %PDF, eindigt op %%EOF, minstens één bladzijde.
 *
 * WAT HIER WEL EN NIET IN GAAT
 * De velden zijn van de juiste soort — lijsten zijn lijsten, bedragen zijn
 * getallen — maar de wáárden staan aan de randen: leeg, vierhonderd tekens
 * lang, nul euro, een miljoen, een min, een datum op 29 februari, een tijd
 * van "7:5", twintig stuks van hetzelfde, vijfhonderd uur werk.
 *
 * Dat is met opzet. Rommel van de verkeerde soort komt niet tot hier: laden()
 * gooit er bij het inlezen alles uit wat geen vak of geen lijst is, en zet
 * een kapotte regellijst terug op leeg. Een proef die zulke rommel toch door
 * deze functies duwt, meet fouten die in de app nooit kunnen gebeuren — en
 * dan ga je iets repareren wat niet stuk is.
 *
 * De dobbelsteen heeft een vast zaad: valt er iets om, dan valt het morgen op
 * precies dezelfde manier om.
 */
describe('alle documenten van willekeurige offertes', () => {
  const TEKSTEN = ['', 'Mark de Vries', 'Jürgen Müller-Oosterbroek', 'x'.repeat(400),
    'MOSCONI-PICO-6-8-DSP-ACHTKANAALS-PROCESSOR-MET-BLUETOOTH', '   ', '<script>&"\'', 'é—°€'];
  const DATUMS = ['', '2026-11-20T00:00:00.000Z', '2026-01-01T00:00:00.000Z',
    '2026-12-31T23:59:59.000Z', '1999-02-28T00:00:00.000Z', '2026-03-29T01:30:00.000Z', 'geen datum'];
  const DAGEN = ['', '2026-12-20', '2026-02-29', '2027-01-01', '2026-10-25', 'geen dag'];
  const TIJDEN = ['09:00', '', '00:00', '23:59', '7:5', 'abc'];
  const BEDRAGEN = [0, 1, 99, 100000, 999999999, -5000];
  const UREN = [0, 0.25, 1, 8, 40, 500, -2];
  const SOORTEN_WERK = ['dsp', 'speakers-voor', 'speakers-achter', 'subwoofer',
    'versterker', 'demping', 'kabels', 'overig', 'carplay'];

  const INST = {
    ...STANDAARD_INSTELLINGEN,
    bedrijf: 'Audio Upgrade Emmen', iban: 'NL91 KNAB 0417 1643 00',
    kvk: '96356723', btwNummer: 'NL005205204B66',
  };
  const VANDAAG = new Date('2026-12-08T12:00:00.000Z');

  test('er komt altijd een bruikbaar document uit', () => {
    let zaad = 20261208;
    const rnd = () => { zaad = (zaad * 1103515245 + 12345) % 2147483648; return zaad / 2147483648; };
    const tussen = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    const kies = (l) => l[tussen(0, l.length - 1)];

    const fouten = new Map();
    const meld = (waar, boodschap, offerte) => {
      const sleutel = `${waar}: ${boodschap}`.slice(0, 120);
      if (!fouten.has(sleutel)) fouten.set(sleutel, JSON.stringify(offerte).slice(0, 260));
    };
    const keurPdf = (naam, bytes, offerte) => {
      const rauw = Buffer.from(bytes).toString('latin1');
      if (!rauw.startsWith('%PDF-')) meld(naam, 'begint niet met %PDF-', offerte);
      if (!rauw.trimEnd().endsWith('%%EOF')) meld(naam, 'eindigt niet op %%EOF', offerte);
      if (!/\/Type\s*\/Page[^s]/.test(rauw)) meld(naam, 'geen enkele bladzijde', offerte);
      if (bytes.length < 800) meld(naam, `maar ${bytes.length} bytes`, offerte);
    };

    const maakOfferte = () => ({
      id: `o${tussen(1, 999)}`,
      nummer: kies(['2026-001', `2026-${String(tussen(1, 999)).padStart(3, '0')}`, '']),
      status: kies(['concept', 'verstuurd', 'aanbetaald', 'gefactureerd', 'betaald']),
      datum: kies(DATUMS), geldigTot: kies(DATUMS),
      zakelijk: rnd() < 0.3,
      opAfstand: rnd() < 0.7, startDirect: rnd() < 0.2, alleenWerk: rnd() < 0.2,
      voorwaardenBijlage: rnd() < 0.8,
      inbouwdatum: kies(DAGEN), inbouwtijd: kies(TIJDEN), besteld: rnd() < 0.5,
      opmerking: kies(TEKSTEN), afgevinkt: [],
      kortingExclCent: kies(BEDRAGEN),
      klant: {
        naam: kies(TEKSTEN), bedrijf: kies(TEKSTEN),
        telefoon: kies(['', '0612345678', '+49 171 1234567']),
        email: kies(['', 'mark@example.nl', `${'x'.repeat(80)}@example.nl`]),
        adres: kies(TEKSTEN), postcode: kies(['', '7811 AA']), plaats: kies(TEKSTEN),
      },
      auto: {
        merk: kies(TEKSTEN), model: kies(TEKSTEN),
        kenteken: kies(['', 'XX99XX', '12-ABC-3', 'XXXXXXXXXXXX']),
        bouwjaar: kies(['', '2018', '1899']),
      },
      regels: Array.from({ length: tussen(0, 9) }, () => ({
        id: `r${tussen(1, 9999)}`,
        omschrijving: kies(TEKSTEN), toelichting: kies(TEKSTEN),
        soort: kies(SOORTEN_WERK), aantal: tussen(1, 20),
        inkoopCent: kies(BEDRAGEN), uren: kies(UREN),
        margePct: rnd() < 0.4 ? kies([0, 60, 300, -10]) : undefined,
        vastExclCent: rnd() < 0.3 ? kies(BEDRAGEN) : undefined,
        toebehoren: Array.from({ length: tussen(0, 3) }, () => ({
          omschrijving: kies(TEKSTEN), inkoopCent: kies(BEDRAGEN), aantal: tussen(1, 5),
        })),
        vermogen: tussen(0, 2000), impedantie: kies([1, 2, 4, 8]), spoelen: kies([1, 2]),
      })),
      facturen: Array.from({ length: tussen(0, 2) }, (x, i) => ({
        nummer: `2026-F00${i + 1}`, soort: kies(['aanbetaling', 'eind']),
        inclCent: kies(BEDRAGEN), datum: kies(DATUMS),
      })),
    });

    for (let i = 0; i < 300; i += 1) {
      /* Door JSON heen, want zo komt een offerte ook echt uit de opslag. */
      const offerte = JSON.parse(JSON.stringify(maakOfferte()));
      const soortFactuur = kies(['aanbetaling', 'eind', 'volledig']);
      const stappen = [
        ['offertePdf', () => keurPdf('offertePdf', offertePdf(offerte, INST).naarBytes(), offerte)],
        ['pdfBestandsnaam', () => pdfBestandsnaam(offerte)],
        ['factuurPdf', () => keurPdf('factuurPdf', factuurPdf(offerte, INST, {
          soort: soortFactuur, nummer: '2026-F001', datum: VANDAAG, percentage: 30,
        }).naarBytes(), offerte)],
        ['factuurBestandsnaam', () => factuurBestandsnaam('2026-F001', offerte)],
        ['werkbonPdf', () => keurPdf('werkbonPdf', werkbonPdf(offerte, null, []).naarBytes(), offerte)],
        ['werkbonBestandsnaam', () => werkbonBestandsnaam(offerte)],
        ['hoortErBij', () => hoortErBij(offerte)],
        ['herroepingPdf', () => keurPdf('herroepingPdf', herroepingPdf(offerte).naarBytes(), offerte)],
        ['herroepingBestandsnaam', () => herroepingBestandsnaam(offerte)],
        ['stuklijst', () => stuklijst(offerte.regels, INST)],
        ['totalen', () => totalen(offerte.regels, INST, offerte.kortingExclCent)],
        ['stappenlijst', () => stappenlijst(soortenIn(offerte.regels), {}, [])],
        ['voorbereiding', () => voorbereidingMetWaarom(offerte)],
        ['klantenUit', () => klantenUit([offerte], INST)],
        ['rapportPdf', () => {
          const r = rapport([offerte], INST, periodes(VANDAAG)[0]);
          keurPdf('rapportPdf', rapportPdf(r, INST, VANDAAG).naarBytes(), offerte);
          rapportBestandsnaam(r);
        }],
        ['agenda', () => {
          for (const item of agenda([offerte], INST, [], VANDAAG)) {
            icsVoorKlus(item, { voorbereiding: voorbereidingMetWaarom(offerte) });
            googleLinksVoorKlus(item, { voorbereiding: voorbereidingMetWaarom(offerte) });
            icsBestandsnaam(item);
          }
        }],
        ['bedradingsplan', () => {
          const plan = planUitOfferte(offerte);
          bedradingHtml(bouwPlan(plan, { auto: offerte.auto }), plan, offerte);
        }],
      ];
      for (const [naam, doen] of stappen) {
        try { doen(); } catch (err) { meld(naam, `gooit "${err.message}"`, offerte); }
      }
    }
    assert.deepEqual([...fouten].map(([k, v]) => `${k}\n      ${v}`), [],
      `\n${[...fouten].map(([k, v]) => `${k}\n      ${v}`).join('\n')}`);
  });
});

/**
 * HET KENTEKEN LEEST OVERAL ZOALS HET OP DE PLAAT STAAT.
 *
 * In de opslag staat een kenteken zonder streepjes: XX99XX. Elk document dat
 * de deur uit gaat zet ze er wél in — de offerte, de factuur, de werkbon, het
 * meetrapport en de bevestiging van een luistersessie. Op het scherm van de
 * app gebeurde dat maar op één plek. Gemeten met één klus en één
 * luistersessie op dezelfde auto, allebei in de agenda:
 *
 *   de klus            XX99XX
 *   de luistersessie   XX-99-XX
 *
 * Twee spellingen onder elkaar in dezelfde lijst, voor dezelfde auto. Ook de
 * lijst met bewaarde offertes en de klantenlijst lieten hem zonder streepjes
 * zien. Het kenteken is juist het ding waaraan Justus en de klant de auto
 * herkennen, en op de plaat staan die streepjes.
 *
 * In de opslag verandert er niets: het zoeken werkt op de kale letters, dus
 * dat blijft werken zoals het was. Dit gaat alleen over wat je ziet.
 */
describe('het kenteken op het scherm', () => {
  const klus = (over = {}) => ({
    id: 'o1', nummer: '2026-010', status: 'verstuurd', datum: '2026-12-01T00:00:00.000Z',
    klant: { naam: 'Mark de Vries', telefoon: '0612345678' },
    auto: { merk: 'Volkswagen', model: 'Golf', kenteken: 'XX99XX', bouwjaar: '2018', ...over },
    regels: [{ id: 'r1', omschrijving: 'DSP', soort: 'dsp', aantal: 1, inkoopCent: 50000, uren: 4, toebehoren: [] }],
    inbouwdatum: '2026-12-22', inbouwtijd: '09:00',
  });

  test('een klus in de agenda toont het kenteken met streepjes', () => {
    const item = agendaItem(klus(), STANDAARD_INSTELLINGEN);
    assert.equal(item.kenteken, 'XX-99-XX', `er staat ${item.kenteken}`);
  });

  test('net als de luistersessie ernaast', () => {
    /* Die deed het al goed; het gaat erom dat ze gelijk zijn. */
    const [sessie] = luistersessieItems([
      { id: 's1', voornaam: 'Mark', kenteken: 'XX99XX', datum: '2026-12-18', tijd: '10:00' },
    ], new Date('2026-12-14'));
    assert.equal(agendaItem(klus(), STANDAARD_INSTELLINGEN).kenteken, sessie.kenteken);
  });

  test('zonder kenteken blijft het gewoon leeg', () => {
    for (const leeg of ['', null, undefined]) {
      assert.equal(agendaItem(klus({ kenteken: leeg }), STANDAARD_INSTELLINGEN).kenteken, '');
    }
  });

  test('een kenteken dat niet Nederlands is wordt niet verminkt', () => {
    /* Tegenhanger: er mogen geen streepjes bij verzonnen worden op iets wat
       geen Nederlands kenteken is. Dan blijft het staan zoals het is. */
    for (const vreemd of ['ABC123XYZ', 'B MW 1234', '12345']) {
      const uit = agendaItem(klus({ kenteken: vreemd }), STANDAARD_INSTELLINGEN).kenteken;
      assert.equal(uit.replace(/-/g, ''), vreemd.replace(/[^A-Za-z0-9]/g, '').toUpperCase(),
        `${vreemd} werd ${uit}`);
    }
  });

  test('het agendabestand houdt een bestandsnaam zonder streepjes', () => {
    /* De bestandsnaam strippen we zelf; zou dat meeveranderen, dan krijg je
       streepjes in een bestandsnaam waar ze niet horen. */
    const naam = icsBestandsnaam(agendaItem(klus(), STANDAARD_INSTELLINGEN));
    assert.match(naam, /^inbouw-2026-010-XX99XX\.ics$/, `de bestandsnaam is ${naam}`);
  });
});
