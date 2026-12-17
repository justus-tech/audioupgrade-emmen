/**
 * HET BEDRADINGSPLAN — kabeldiktes, zekeringen en impedanties narekenen.
 *
 * Dit gaat over brandveiligheid, niet over smaak. Een zekering die groter is
 * dan de kabel aankan, of een massa die dunner is dan de plus, ziet er op
 * een tekening prima uit en smelt in de auto. Elke test hieronder legt een
 * regel vast die zo'n fout tegenhoudt.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  VOEDING, ZEKERINGEN, kiesZekering, kiesVoeding, kiesLuidspreker, verlies,
  subImpedantie, eindImpedantie, versterkerStroom, leesVermogen, leesSpoelen,
  leegPlan, nieuwComponent, planUitOfferte, bouwPlan, stroomSchema, audioSchema,
  zoekDing, bedradingHtml, kabellijst, autoMaten, routeTussen, inbouwSchema, inbouwLijst,
  plekkenVan, GEMIDDELDE_AUTO, waaromGeenKabel, MAX_VERLIES, KOPER, zekeringType,
  SPANNING, RENDEMENT,
} from '../src/lib/headroom/bedrading.js';

/** Een plan met een 4-kanaals versterker, een monoblok en een sub. */
function standaardPlan() {
  const plan = planUitOfferte({
    regels: [
      { id: 'r1', soort: 'carplay', omschrijving: 'Alpine iLX-705D', aantal: 1 },
      { id: 'r2', soort: 'versterker', omschrijving: 'Musway M4 4x100W', aantal: 1 },
      { id: 'r3', soort: 'versterker', omschrijving: 'JL Audio monoblok', aantal: 1 },
      { id: 'r4', soort: 'subwoofer', omschrijving: 'JL 12W3v3-D4', aantal: 1 },
      { id: 'r5', soort: 'speakers-voor', omschrijving: 'Gladen composet', aantal: 1 },
    ],
  });
  plan.componenten.find((c) => c.regelId === 'r3').wattPerKanaal = '800';
  return plan;
}

describe('de zekering beschermt de kabel', () => {
  test('een zekering is altijd een waarde die je kunt kopen', () => {
    assert.equal(kiesZekering(54.3), 60);
    assert.equal(kiesZekering(60), 60);
    assert.equal(kiesZekering(108.7), 125);
    assert.equal(kiesZekering(301), null, 'boven 300 A bestaat er geen enkele zekering meer voor');
  });

  test('geen enkele kabel krijgt een zekering die groter is dan hij aankan', () => {
    const u = bouwPlan(standaardPlan());
    for (const k of u.kabels.filter((x) => x.soort === 'plus' && x.maat)) {
      const zek = k.zekeringA ?? u.zekeringen.find((z) => z.id === 'hoofdzekering').waardeA;
      assert.ok(zek <= k.maat.maxA, `${k.id}: ${zek} A op een kabel van ${k.maat.maxA} A`);
    }
  });

  test('een dikkere kabel draagt altijd meer', () => {
    for (let i = 1; i < VOEDING.length; i += 1) {
      assert.ok(VOEDING[i].mm2 > VOEDING[i - 1].mm2);
      assert.ok(VOEDING[i].maxA > VOEDING[i - 1].maxA);
    }
  });

  test('de zekeringen staan op volgorde, zonder dubbele', () => {
    assert.deepEqual([...ZEKERINGEN].sort((a, b) => a - b), ZEKERINGEN);
    assert.equal(new Set(ZEKERINGEN).size, ZEKERINGEN.length);
  });

  test('CCA moet dikker dan OFC voor dezelfde klus', () => {
    const ofc = kiesVoeding({ zekeringA: 100, stroomA: 100, lengteM: 5, maxVerlies: 0.4, koper: 'ofc' });
    const cca = kiesVoeding({ zekeringA: 100, stroomA: 100, lengteM: 5, maxVerlies: 0.4, koper: 'cca' });
    assert.ok(cca.mm2 > ofc.mm2);
  });

  test('een langere kabel moet dikker', () => {
    const kort = kiesVoeding({ zekeringA: 80, stroomA: 80, lengteM: 1.5, maxVerlies: 0.4 });
    const lang = kiesVoeding({ zekeringA: 80, stroomA: 80, lengteM: 6, maxVerlies: 0.4 });
    assert.ok(lang.mm2 > kort.mm2, `${kort.awg} AWG kort, ${lang.awg} AWG lang`);
  });

  test('spanningsverlies volgt de wet van Ohm', () => {
    // 100 A over 5 m koper van 21,2 mm²: 100 × 0,0175 × 5 / 21,2 = 0,41 V.
    assert.equal(Math.round(verlies(100, 5, 21.2) * 100) / 100, 0.41);
  });
});

/**
 * PAST ER GEEN KABEL, DAN MOET HET PLAN ZEGGEN WAAROM.
 *
 * Er zijn twee redenen waarom geen enkele maat voldoet, en ze hebben
 * tegenovergestelde oplossingen:
 *
 *   te veel stroom   de dikste kabel mag de zekering niet dragen → tweede
 *                    kabel of tweede accu
 *   te lang          hij mag hem wel dragen, maar verliest te veel spanning
 *                    → kortere route, massapunt dichterbij, OFC in plaats
 *                      van CCA
 *
 * Het plan noemde allebei "meer dan één 0 AWG-kabel veilig draagt". Nagemeten:
 * 181 A over CCA van 4,5 m kreeg die melding, terwijl 0 AWG in CCA daar 240 A
 * mag — het ging om het verlies (0,426 V waar 0,4 V mag). Op die melding koop
 * je een tweede accu die je niet nodig hebt.
 *
 * En bij een tak stond er helemaal niets: alleen een streepje bij "Dikte",
 * met de zekering er wél bij. Dan sta je bij de auto te gokken.
 */
/**
 * EEN VERSTERKER WAAR GEEN ZEKERING VOOR BESTAAT.
 *
 * Boven de 300 A houdt de lijst op: zo'n zekering kun je niet kopen.
 * kiesZekering() geeft dan niets terug, en dat werd verderop niet
 * opgevangen. De soort werd wél ingevuld, en omdat er geen getal was kwam de
 * kleinste soort eruit.
 *
 * Nagespeeld met een monoblok van 3400 W, dat is 308 A. In de
 * zekeringenlijst stond: waarde "—", soort "ATC-steekzekering". Een
 * steekzekering uit het zekeringkastje, op een tak die driehonderd ampère
 * trekt. Op de hoofdplek stond "mini-ANL", de kleinste van de twee die daar
 * kunnen. En bij de kabel stond letterlijk "Zekering op het blok: null A
 * ATC-steekzekering".
 *
 * Wie de onderdelenlijst naloopt leest dus een soort die te koop is, en
 * koopt hem. Dit is precies het soort fout waar deze hele testbak voor is:
 * op papier ziet het er goed uit en in de auto smelt het.
 */
describe('een versterker waar geen zekering voor bestaat', () => {
  function planMetMonoblok(watt) {
    const plan = leegPlan();
    nieuwComponent(plan, 'versterker', {
      naam: 'Monoblok', kanalen: '1', wattPerKanaal: String(watt), klasse: 'D',
    });
    nieuwComponent(plan, 'versterker', {
      naam: 'Vierkanaals', kanalen: '4', wattPerKanaal: '80', klasse: 'D',
    });
    return plan;
  }

  test('zonder waarde noemt de zekering ook geen soort', () => {
    assert.equal(zekeringType(null), '—');
    assert.equal(zekeringType(null, 'hoofd'), '—');
    assert.equal(zekeringType(0, 'hoofd'), '—');
    assert.equal(zekeringType(undefined), '—');
    /* En met een waarde gewoon als vanouds. */
    assert.equal(zekeringType(30), 'ATC-steekzekering');
    assert.equal(zekeringType(60), 'mini-ANL');
    assert.equal(zekeringType(60, 'hoofd'), 'mini-ANL');
    assert.equal(zekeringType(150, 'hoofd'), 'ANL');
  });

  test('de zekeringenlijst noemt geen soort die je kunt kopen', () => {
    const u = bouwPlan(planMetMonoblok(3400));
    const zonderWaarde = u.zekeringen.filter((z) => z.waardeA == null);
    assert.ok(zonderWaarde.length >= 2,
      'dit plan hoort zekeringen te hebben die niet te berekenen zijn');
    for (const z of zonderWaarde) {
      assert.equal(z.type, '—',
        `zekering zonder waarde heet "${z.type}" bij "${z.beschermt}"`);
    }
  });

  test('nergens staat het woord null op de tekening', () => {
    const leesbaar = [];
    const loop = (o) => {
      if (Array.isArray(o)) return o.forEach(loop);
      if (o && typeof o === 'object') return Object.values(o).forEach(loop);
      if (typeof o === 'string') leesbaar.push(o);
    };
    for (const watt of [3400, 5000]) {
      const u = bouwPlan(planMetMonoblok(watt));
      loop({ k: u.knopen, c: u.kabels, z: u.zekeringen, w: u.waarschuwingen });
    }
    const raar = leesbaar.filter((r) => /\bnull\b|\bundefined\b|\bNaN\b/.test(r));
    assert.deepEqual(raar, [], `op de tekening staat: "${raar[0] || ''}"`);
  });

  test('en er staat bij dat deze versterker zijn eigen voeding vraagt', () => {
    const u = bouwPlan(planMetMonoblok(5000));
    const fouten = u.waarschuwingen.filter((w) => w.ernst === 'fout').map((w) => w.tekst);
    assert.ok(fouten.length, 'geen enkele foutmelding bij een versterker van 450 A');
    assert.ok(fouten.some((t) => /geen enkele zekering|eigen ontwerp|eigen voeding/i.test(t)),
      `de meldingen zeggen niet wat er aan de hand is: ${fouten.join(' | ')}`);
  });

  test('over het hele veld geen zekering zonder waarde met een soort erbij', () => {
    /* Niet één plan maar alle combinaties die een werkplaats tegenkomt:
       twee soorten koper, drie plekken voor de versterkers, een tot drie
       versterkers, van vijftig tot tweeduizend watt per kanaal. */
    let geteld = 0;
    let grensgevallen = 0;
    for (const koper of ['ofc', 'cca']) {
      for (const versterkerPlek of ['kofferbak', 'interieur', 'motorruimte']) {
        for (const aantal of [1, 2, 3]) {
          for (const watt of [50, 100, 300, 500, 1000, 2000]) {
            const plan = leegPlan();
            plan.koper = koper;
            plan.versterkerPlek = versterkerPlek;
            for (let i = 0; i < aantal; i++) {
              nieuwComponent(plan, 'versterker', {
                naam: `Versterker ${i + 1}`, kanalen: i === 0 ? '4' : '1',
                wattPerKanaal: String(watt), klasse: 'D',
              });
            }
            geteld += 1;
            const u = bouwPlan(plan);
            const waar = `${koper}, ${versterkerPlek}, ${aantal}x ${watt}W`;
            if (u.zekeringen.some((z) => z.waardeA == null)) grensgevallen += 1;
            for (const z of u.zekeringen) {
              if (z.waardeA == null) {
                assert.equal(z.type, '—', `zekering zonder waarde heet "${z.type}" — ${waar}`);
              } else {
                assert.ok(ZEKERINGEN.includes(z.waardeA),
                  `zekering van ${z.waardeA} A bestaat niet — ${waar}`);
                assert.notEqual(z.type, '—', `zekering van ${z.waardeA} A zonder soort — ${waar}`);
              }
            }
            for (const k of u.kabels) {
              if (!k.maat || !k.zekeringA) continue;
              const mag = k.maat.maxA * KOPER[koper].belast;
              assert.ok(mag >= k.zekeringA,
                `zekering ${k.zekeringA} A op een kabel die ${Math.round(mag)} A mag ("${k.naam}") — ${waar}`);
            }
          }
        }
      }
    }
    assert.ok(geteld >= 100, `te weinig plannen doorgerekend (${geteld})`);
    /* Zonder plannen die boven de grootste zekering uitkomen meet de test
       hierboven niets. */
    assert.ok(grensgevallen > 5,
      `maar ${grensgevallen} plannen komen boven de grootste zekering uit; de test meet te weinig`);
  });
});

describe('waarom er geen kabel past', () => {
  test('te veel stroom heet stroom, te lang heet lengte', () => {
    const dikste = VOEDING[VOEDING.length - 1];

    // 400 A: geen kabel mag dat dragen, hoe kort je hem ook legt.
    assert.equal(
      waaromGeenKabel({ zekeringA: 400, stroomA: 400, lengteM: 0.5, maxVerlies: 0.4 }),
      'stroom'
    );
    // 200 A over CCA van 4,5 m: de kabel mag 240 A, dus het is de lengte.
    assert.ok(dikste.maxA * KOPER.cca.belast >= 200, 'de aanname van deze test klopt niet meer');
    assert.equal(
      waaromGeenKabel({ zekeringA: 200, stroomA: 181, lengteM: 4.5, maxVerlies: 0.4, koper: 'cca' }),
      'lengte'
    );
    // En past er wél een maat, dan is er niets aan de hand.
    assert.equal(
      waaromGeenKabel({ zekeringA: 200, stroomA: 181, lengteM: 4.5, maxVerlies: 0.4, koper: 'ofc' }),
      null
    );
  });

  test('een hoofdkabel die te lang is krijgt niet de melding over te veel stroom', () => {
    const plan = standaardPlan();
    plan.koper = 'cca';
    const uit = bouwPlan(plan);
    const fouten = uit.waarschuwingen.filter((w) => w.ernst === 'fout' && w.bij === 'hoofdzekering');
    for (const f of fouten) {
      if (/verliest zelfs/.test(f.tekst)) {
        assert.match(f.tekst, /De stroom is niet het probleem/);
        assert.ok(
          !/tweede accu/.test(f.tekst),
          'een te lange kabel hoort geen tweede accu voor te stellen'
        );
      }
    }
  });

  test('een tak zonder passende kabel zegt waarom, en noemt de lengte', () => {
    const plan = standaardPlan();
    /* De zwaarste versterker nemen, niet de eerste: een lichte haalt die
       lengte wél. Plus en massa allebei 4 m, samen 8 m, en dan haalt geen
       enkele maat de 0,15 V die over een tak mag. */
    const amp = plan.componenten
      .filter((c) => c.soort === 'versterker')
      .sort((a, b) => (versterkerStroom(b) || 0) - (versterkerStroom(a) || 0))[0];
    plan.lengtes[`plus-${amp.id}`] = '4';
    plan.lengtes[`massa-${amp.id}`] = '4';
    const uit = bouwPlan(plan);

    const tak = uit.kabels.find((k) => k.id === `plus-${amp.id}`);
    assert.ok(tak, 'de tak staat niet in de kabellijst');
    assert.equal(tak.maat, null, 'deze test gaat uit van een tak waar niets op past');

    const fout = uit.waarschuwingen.find(
      (w) => w.ernst === 'fout' && w.bij === amp.id && /verliest zelfs/.test(w.tekst)
    );
    assert.ok(fout, 'er staat een zekering zonder kabel, zonder uitleg waarom');
    assert.match(fout.tekst, /samen 8 m/, 'de melding noemt de lengte niet');
    assert.match(fout.tekst, /verdeelblok dichter/, 'de melding zegt niet wat je eraan doet');
  });

  test('bij gewone lengtes komt die melding niet', () => {
    // Anders staat er bij elke klus een foutmelding die er niet hoort.
    const uit = bouwPlan(standaardPlan());
    const onnodig = uit.waarschuwingen.filter(
      (w) => w.ernst === 'fout' && /verliest zelfs|veilig draagt/.test(w.tekst)
    );
    assert.deepEqual(onnodig, [], 'een gewoon plan geeft een foutmelding over de kabels');
  });

  test('de grens van een tak is strenger dan die van de hoofdkabel', () => {
    assert.ok(MAX_VERLIES.tak < MAX_VERLIES.hoofd);
    assert.ok(MAX_VERLIES.hoofd < MAX_VERLIES.enkel);
  });
});

describe('de massa', () => {
  test('is overal precies even dik als de plus ernaast', () => {
    // De fout uit het schema op internet: 4 AWG massa naast 8 AWG plus.
    const u = bouwPlan(standaardPlan());
    for (const massa of u.kabels.filter((k) => k.soort === 'massa' && k.van !== 'accu')) {
      const plus = u.kabels.find((k) => k.id === `plus-${massa.van}`);
      assert.equal(massa.maat.mm2, plus.maat.mm2, massa.id);
    }
  });

  test('een lange massa krijgt een waarschuwing', () => {
    const plan = standaardPlan();
    const amp = plan.componenten.find((c) => c.soort === 'versterker');
    plan.lengtes[`massa-${amp.id}`] = 2;
    const u = bouwPlan(plan);
    assert.ok(u.waarschuwingen.some((w) => w.bij === `massa-${amp.id}`));
  });
});

describe('de stroom van een versterker', () => {
  test('rekent met rendement en de spanning bij draaiende motor', () => {
    // 4 × 100 W in klasse D: 400 / 0,8 / 13,8 = 36 A.
    assert.equal(Math.round(versterkerStroom({ kanalen: 4, wattPerKanaal: 100, klasse: 'D' })), 36);
    // Klasse A/B verstookt meer: zelfde vermogen, meer stroom.
    assert.ok(versterkerStroom({ kanalen: 4, wattPerKanaal: 100, klasse: 'AB' }) > 36);
  });

  test('de zekering in de versterker gaat voor op de rekensom', () => {
    const plan = standaardPlan();
    const amp = plan.componenten.find((c) => c.regelId === 'r2');
    amp.zekeringIntern = '50';
    const u = bouwPlan(plan);
    assert.equal(u.zekeringen.find((z) => z.id === `zek-${amp.id}`).waardeA, 50);
  });

  test('zonder vermogen geen getal, maar een melding', () => {
    // Een gok tekenen is erger dan niets tekenen: een te kleine kabel ziet
    // er op papier net zo netjes uit.
    const plan = standaardPlan();
    plan.componenten.find((c) => c.regelId === 'r3').wattPerKanaal = '';
    const u = bouwPlan(plan);
    assert.equal(u.zekeringen.find((z) => z.id === 'hoofdzekering').waardeA, null);
    assert.equal(u.kabels.find((k) => k.id === 'plus-voeding').maat, null);
    assert.ok(u.waarschuwingen.some((w) => w.ernst === 'fout' && /vermogen niet/.test(w.tekst)));
  });

  test('hoofdzekering bij de accu en verdeelblok bij meer dan één versterker', () => {
    const u = bouwPlan(standaardPlan());
    const hoofd = u.zekeringen.find((z) => z.id === 'hoofdzekering');
    assert.equal(hoofd.waardeA, 125);
    assert.match(hoofd.plek, /45 cm/);
    assert.ok(u.knopen.some((k) => k.id === 'verdeelblok'));
    assert.equal(u.zekeringen.filter((z) => z.id.startsWith('zek-')).length, 2);
  });

  test('één versterker: geen verdeelblok, de hoofdzekering beschermt hem', () => {
    const plan = leegPlan();
    nieuwComponent(plan, 'versterker', { kanalen: '4', wattPerKanaal: '75' });
    const u = bouwPlan(plan);
    assert.equal(u.knopen.some((k) => k.id === 'verdeelblok'), false);
    assert.equal(u.zekeringen.length, 1);
  });

  test('alleen speakers en CarPlay: niets aan de voeding', () => {
    const plan = planUitOfferte({ regels: [{ id: 'a', soort: 'carplay', omschrijving: 'CarPlay' }, { id: 'b', soort: 'speakers-voor', omschrijving: 'Composet' }] });
    const u = bouwPlan(plan);
    assert.equal(u.zekeringen.length, 0);
    assert.equal(u.kabels.filter((k) => k.soort === 'plus').length, 0);
  });

  test('boven de 100 A komt de Big 3 op tafel', () => {
    const u = bouwPlan(standaardPlan());
    assert.ok(u.kabels.find((k) => k.id === 'massa-accu').advies);
  });
});

describe('de subwoofer', () => {
  test('spoelen parallel halveren, in serie verdubbelen', () => {
    assert.equal(subImpedantie({ spoelen: 2, ohmPerSpoel: 4, schakeling: 'parallel' }), 2);
    assert.equal(subImpedantie({ spoelen: 2, ohmPerSpoel: 4, schakeling: 'serie' }), 8);
    assert.equal(subImpedantie({ spoelen: 1, ohmPerSpoel: 4 }), 4);
    // Twee dual-2Ω subs parallel: 1 Ω per sub, samen 0,5 Ω.
    assert.equal(eindImpedantie({ aantal: 2, spoelen: 2, ohmPerSpoel: 2, schakeling: 'parallel' }), 0.5);
  });

  test('onder de impedantie van de versterker is een fout', () => {
    const plan = standaardPlan();
    const sub = plan.componenten.find((c) => c.soort === 'subwoofer');
    Object.assign(sub, { aantal: '2', spoelen: '2', ohmPerSpoel: '2', schakeling: 'parallel' });
    const u = bouwPlan(plan);
    assert.ok(u.waarschuwingen.some((w) => w.bij === sub.id && w.ernst === 'fout'));
    // In serie komen ze op 2 Ω: dat kan de monoblok (1 Ω) gewoon aan.
    sub.schakeling = 'serie';
    assert.equal(bouwPlan(plan).waarschuwingen.some((w) => w.bij === sub.id && w.ernst === 'fout'), false);
  });

  test('zonder spoelen geen impedantie, en dat staat erbij', () => {
    const plan = standaardPlan();
    Object.assign(plan.componenten.find((c) => c.soort === 'subwoofer'), { spoelen: '', ohmPerSpoel: '' });
    assert.ok(bouwPlan(plan).waarschuwingen.some((w) => /spoelen niet/.test(w.tekst)));
  });
});

describe('kanalen en luidsprekerkabel', () => {
  test('een monoblok stuurt geen speakers aan', () => {
    const plan = standaardPlan();
    const mono = plan.componenten.find((c) => c.regelId === 'r3');
    plan.componenten.find((c) => c.soort === 'speakers').door = mono.id;
    assert.ok(bouwPlan(plan).waarschuwingen.some((w) => w.bij === mono.id && /monoblok/.test(w.tekst)));
  });

  test('te weinig kanalen is een fout', () => {
    const plan = standaardPlan();
    const vier = plan.componenten.find((c) => c.regelId === 'r2');
    nieuwComponent(plan, 'speakers', { positie: 'achter', door: vier.id });
    nieuwComponent(plan, 'speakers', { positie: 'center', door: vier.id });
    assert.ok(bouwPlan(plan).waarschuwingen.some((w) => w.bij === vier.id && /kanalen/.test(w.tekst)));
  });

  test('meer vermogen en lagere impedantie vragen dikkere kabel', () => {
    const dun = kiesLuidspreker({ watt: 75, ohm: 4, lengteM: 4 });
    const dik = kiesLuidspreker({ watt: 800, ohm: 1, lengteM: 1.5 });
    assert.ok(dik.mm2 > dun.mm2);
    assert.ok(dun.mm2 >= 1.5, 'nooit dunner dan 1,5 mm² achter een versterker');
  });

  test('speakers op de fabrieksradio houden hun fabrieksbedrading', () => {
    const plan = planUitOfferte({ regels: [{ id: 'b', soort: 'speakers-voor', omschrijving: 'Composet' }] });
    const kabel = bouwPlan(plan).kabels.find((k) => k.soort === 'speaker');
    assert.equal(kabel.status, 'bestaand');
    assert.equal(kabel.maat, null);
  });
});

describe('uit de offerte', () => {
  test('vermogen en spoelen uit de naam, en verder niets verzonnen', () => {
    assert.deepEqual(leesVermogen('Musway M4 4x100W'), { kanalen: 4, watt: 100 });
    assert.deepEqual(leesVermogen('Monoblok 800 W'), { kanalen: 1, watt: 800 });
    assert.equal(leesVermogen('Versterker'), null);
    assert.deepEqual(leesSpoelen('JL 12W3v3-D4'), { spoelen: 2, ohmPerSpoel: 4 });
    assert.deepEqual(leesSpoelen('Alpine S2'), { spoelen: 1, ohmPerSpoel: 2 });
    assert.equal(leesSpoelen('Subwoofer 30 cm'), null);
  });

  test('CarPlay vervangt de radio, speakers voor worden vervangen, de rest is nieuw', () => {
    const plan = standaardPlan();
    const bron = plan.componenten.find((c) => c.soort === 'bron');
    assert.equal(bron.status, 'vervangen');
    assert.equal(plan.componenten.find((c) => c.soort === 'speakers').status, 'vervangen');
    assert.ok(plan.componenten.filter((c) => c.soort === 'versterker').every((c) => c.status === 'nieuw'));
  });

  test('de sub gaat naar de monoblok, de speakers naar de 4-kanaals', () => {
    const plan = standaardPlan();
    const mono = plan.componenten.find((c) => c.regelId === 'r3');
    const vier = plan.componenten.find((c) => c.regelId === 'r2');
    assert.equal(plan.componenten.find((c) => c.soort === 'subwoofer').door, mono.id);
    assert.equal(plan.componenten.find((c) => c.soort === 'speakers').door, vier.id);
  });

  test('het autodossier vult de fabrieksversterker en de speakers achter', () => {
    const plan = planUitOfferte({ regels: [] }, { versterker: 'Dynaudio', speakerAchter: '165 mm' });
    assert.ok(plan.componenten.some((c) => c.soort === 'fabrieksversterker' && c.status === 'bestaand'));
    assert.ok(plan.componenten.some((c) => c.soort === 'speakers' && c.positie === 'achter' && c.status === 'bestaand'));
    // "nee" is geen versterker.
    assert.equal(planUitOfferte({ regels: [] }, { versterker: 'nee' }).componenten.length, 1);
  });
});

describe('de tekening', () => {
  test('elke kabel, zekering en elk onderdeel is aan te tikken en heeft een popup', () => {
    const plan = standaardPlan();
    const u = bouwPlan(plan);
    const svg = stroomSchema(u, plan) + audioSchema(u);
    const dingen = [...svg.matchAll(/data-ding="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(dingen.length > 15);
    for (const ding of dingen) {
      const gevonden = zoekDing(u, ding);
      assert.ok(gevonden, `geen popup voor ${ding}`);
      assert.ok(gevonden.rijen.length, `${ding} heeft geen waarden`);
    }
    assert.ok(dingen.includes('zekering:hoofdzekering') || dingen.includes('knoop:hoofdzekering'));
    assert.ok(dingen.some((d) => d.startsWith('zekering:zek-')), 'de takzekeringen staan in de tekening');
  });

  test('tekst van de gebruiker komt nooit rauw in de tekening', () => {
    const plan = leegPlan();
    nieuwComponent(plan, 'versterker', { naam: '<img src=x onerror=alert(1)>', kanalen: '4', wattPerKanaal: '50' });
    const u = bouwPlan(plan);
    const html = stroomSchema(u, plan) + audioSchema(u) + bedradingHtml(u, plan, { klant: { naam: '<b>' } });
    assert.equal(html.includes('<img'), false);
    assert.equal(html.includes('<b>'), false);
  });

  test('de tekening past op een telefoon: 360 breed', () => {
    const u = bouwPlan(standaardPlan());
    assert.match(audioSchema(u), /viewBox="0 0 360 /);
  });

  test('geen losse kleuren: alles via de stijl', () => {
    const plan = standaardPlan();
    const u = bouwPlan(plan);
    assert.equal(/#[0-9a-f]{3,6}\b/i.test(stroomSchema(u, plan) + audioSchema(u)), false);
  });
});

describe('de kabellijst', () => {
  test('telt alleen wat er nieuw bij komt, met speling', () => {
    const lijst = kabellijst([
      { soort: 'plus', status: 'nieuw', maat: VOEDING[6], lengteM: 5, aantal: 1 },
      { soort: 'plus', status: 'nieuw', maat: VOEDING[6], lengteM: 0.3, aantal: 1 },
      { soort: 'massa', status: 'bestaand', maat: VOEDING[6], lengteM: 0.5, aantal: 1 },
    ]);
    assert.equal(lijst.length, 1);
    assert.equal(lijst[0].klaarleggen, 8, '5,3 m plus een meter per stuk, naar boven afgerond');
  });
});

describe('de inbouw in deze auto', () => {
  const GOLF = { lengte: 426, breedte: 179, wielbasis: 262 };

  test('de maten: eigen invoer, dan de RDW, dan een gemiddelde (en dat staat erbij)', () => {
    assert.deepEqual(
      { ...autoMaten(GOLF, {}), inrichting: undefined },
      { ...GOLF, geschat: false, inrichting: undefined },
    );
    assert.equal(autoMaten(GOLF, { maten: { lengte: 500 } }).lengte, 500);
    const leeg = autoMaten({}, {});
    assert.equal(leeg.lengte, GEMIDDELDE_AUTO.lengte);
    assert.equal(leeg.geschat, true);
  });

  test('een langere auto geeft een langere voedingskabel', () => {
    const kort = routeTussen('motorruimte-links', 'kofferbak-vloer', 'links', { lengte: 380, breedte: 170 });
    const lang = routeTussen('motorruimte-links', 'kofferbak-vloer', 'links', { lengte: 500, breedte: 190 });
    assert.ok(lang.lengteM > kort.lengteM);
  });

  test('door het schutbord kost extra kabel', () => {
    const maten = { lengte: 430, breedte: 180 };
    const door = routeTussen('motorruimte-links', 'dashboard', 'links', maten).lengteM;
    const binnen = routeTussen('handschoenenkastje', 'dashboard', 'links', maten).lengteM;
    assert.ok(door > binnen);
  });

  test('speakers in twee deuren: elk een eigen route, de langste telt', () => {
    const r = routeTussen('kofferbak-achterwand', 'deuren-voor', 'rechts', { lengte: 430, breedte: 180 });
    assert.equal(r.routes.length, 2);
  });

  test('de lengte in het plan komt uit de auto, tenzij je hem zelf invult', () => {
    const plan = standaardPlan();
    const kort = bouwPlan(plan, { auto: { lengte: 380, breedte: 170, wielbasis: 240 } });
    const lang = bouwPlan(plan, { auto: { lengte: 510, breedte: 195, wielbasis: 300 } });
    const voeding = (u) => u.kabels.find((k) => k.id === 'plus-voeding').lengteM;
    assert.ok(voeding(lang) > voeding(kort));
    plan.lengtes['plus-voeding'] = 3;
    assert.equal(voeding(bouwPlan(plan, { auto: GOLF })), 3);
  });

  test('accu in de kofferbak: de voedingskabel wordt kort', () => {
    const plan = standaardPlan();
    const voor = bouwPlan(plan, { auto: GOLF }).kabels.find((k) => k.id === 'plus-voeding').lengteM;
    plan.accu.plek = 'kofferbak';
    const achter = bouwPlan(plan, { auto: GOLF }).kabels.find((k) => k.id === 'plus-voeding').lengteM;
    assert.ok(achter < voor, `${achter} m achterin tegen ${voor} m voorin`);
  });

  test('de verdeler en het massapunt komen bij de versterkers', () => {
    const plan = standaardPlan();
    const plek = plekkenVan(plan);
    const amp = plan.componenten.find((c) => c.soort === 'versterker');
    assert.equal(plek('verdeelblok'), plek(amp.id));
    assert.equal(plek('massapunt'), plek(amp.id));
  });

  test('elk onderdeel staat genummerd in de auto en is aan te tikken', () => {
    const plan = standaardPlan();
    const u = bouwPlan(plan, { auto: GOLF });
    const svg = inbouwSchema(u, plan);
    for (const item of inbouwLijst(u)) {
      assert.ok(svg.includes(`data-ding="knoop:${item.id}"`), `${item.naam} staat niet in de auto`);
    }
    for (const ding of [...svg.matchAll(/data-ding="([^"]+)"/g)].map((m) => m[1])) {
      assert.ok(zoekDing(u, ding), `geen popup voor ${ding}`);
    }
    // Op de verhouding van de auto: een Golf is ongeveer 2,4 keer zo lang als breed.
    const romp = svg.match(/class="bd-romp" x="[^"]+" y="[^"]+" width="([^"]+)" height="([^"]+)"/);
    assert.ok(Math.abs(Number(romp[2]) / Number(romp[1]) - 426 / 179) < 0.05);
  });

  test('plek en afmetingen komen in de popup', () => {
    const plan = standaardPlan();
    const amp = plan.componenten.find((c) => c.soort === 'versterker');
    Object.assign(amp, { plek: 'onder-stoel-passagier', notitie: 'op twee rubbers', afmeting: '250 × 180 × 50' });
    const knoop = bouwPlan(plan, { auto: GOLF }).knopen.find((k) => k.id === amp.id);
    const tekst = knoop.rijen.flat().join(' ');
    assert.match(tekst, /passagiersstoel/);
    assert.match(tekst, /op twee rubbers/);
    assert.match(tekst, /250 × 180 × 50 mm/);
  });
});

/**
 * DE STROOMBEREKENING, GETOETST OVER HET HELE SPEELVELD.
 *
 * De tests hierboven rekenen elk één situatie na. Deze gooit er
 * tweehonderdduizend willekeurige doorheen — van een halve ampère tot ruim
 * driehonderd, kabels van dertig centimeter tot dertig meter, OFC en CCA, en
 * alle drie de verliesbudgetten — en kijkt alleen of de regels die altijd
 * moeten gelden ook altijd gelden.
 *
 * WAAROM JUIST HIER
 * Dit is het enige deel van de app waar een fout gevaarlijk is in plaats van
 * vervelend. Een te dunne kabel achter een te zware zekering wordt warm
 * zonder dat de zekering ooit doorslaat, en dat is hoe een auto in brand
 * vliegt. De getallen die hier uitkomen zijn de getallen die Justus
 * daadwerkelijk inbouwt.
 *
 * De dobbelsteen heeft een vast zaad: valt er iets om, dan valt het morgen op
 * precies dezelfde manier om.
 */
describe('de stroomberekening met willekeurige situaties', () => {
  const dikte = (maat) => (maat ? VOEDING.findIndex((m) => m.awg === maat.awg) : Infinity);

  test('elke regel houdt stand, van een halve tot driehonderd ampère', () => {
    let zaad = 20261217;
    const rnd = () => { zaad = (zaad * 1103515245 + 12345) % 2147483648; return zaad / 2147483648; };
    const tussen = (a, b) => a + (b - a) * rnd();
    const kies = (l) => l[Math.floor(rnd() * l.length)];

    const fouten = new Map();
    const meld = (wat, gegevens) => { if (!fouten.has(wat)) fouten.set(wat, JSON.stringify(gegevens)); };
    const BUDGET = [MAX_VERLIES.hoofd, MAX_VERLIES.tak, MAX_VERLIES.enkel];

    for (let i = 0; i < 200000; i += 1) {
      const stroomA = Math.round(tussen(0.5, 320) * 10) / 10;
      const lengteM = Math.round(tussen(0.3, 30) * 10) / 10;
      const koper = kies(['ofc', 'cca']);
      const maxVerlies = kies(BUDGET);
      const belast = KOPER[koper].belast;

      /* De zekering is nooit kleiner dan de stroom die eroverheen gaat. */
      const zekering = kiesZekering(stroomA);
      if (zekering !== null && zekering < stroomA) meld('zekering kleiner dan de stroom', { stroomA, zekering });
      if (zekering === null && stroomA <= ZEKERINGEN[ZEKERINGEN.length - 1]) {
        meld('geen zekering terwijl er een past', { stroomA });
      }
      const meer = kiesZekering(stroomA + 1);
      if (zekering !== null && meer !== null && meer < zekering) {
        meld('meer stroom gaf een kleinere zekering', { stroomA, zekering, meer });
      }
      if (zekering === null) continue;
      if (!zekeringType(zekering)) meld('een zekeringwaarde zonder soort', { zekering });

      const maat = kiesVoeding({ zekeringA: zekering, stroomA, lengteM, maxVerlies, koper });
      if (!maat) {
        /* Niets teruggeven mag alleen als er echt geen maat voldoet, en dan
           hoort er een reden bij die je kunt uitleggen. */
        const bestaat = VOEDING.some((m) => m.maxA * belast >= zekering
          && verlies(stroomA, lengteM, m.mm2, koper) <= maxVerlies);
        if (bestaat) meld('geen kabel terwijl er een past', { stroomA, lengteM, koper, maxVerlies, zekering });
        if (!waaromGeenKabel({ zekeringA: zekering, stroomA, lengteM, maxVerlies, koper })) {
          meld('geen kabel en geen reden erbij', { stroomA, lengteM, koper, maxVerlies, zekering });
        }
        continue;
      }

      /* DE BELANGRIJKSTE: de kabel moet de zekering kunnen dragen. */
      if (maat.maxA * belast < zekering) {
        meld('kabel te dun voor de zekering', { zekering, awg: maat.awg, maxA: maat.maxA, koper });
      }
      /* En het spanningsverlies blijft binnen wat er is afgesproken. */
      const v = verlies(stroomA, lengteM, maat.mm2, koper);
      if (v > maxVerlies + 1e-9) meld('te veel spanningsverlies', { stroomA, lengteM, awg: maat.awg, v, maxVerlies, koper });

      /* Dikker worden mag, dunner nooit: meer stroom, meer lengte, een
         zwaardere zekering of slechter koper geven nooit een dunnere kabel. */
      const zwaarder = kiesVoeding({ zekeringA: zekering, stroomA: stroomA * 1.5, lengteM, maxVerlies, koper });
      if (zwaarder && dikte(zwaarder) < dikte(maat)) meld('meer stroom gaf een dunnere kabel', { stroomA, was: maat.awg, nu: zwaarder.awg });
      const langer = kiesVoeding({ zekeringA: zekering, stroomA, lengteM: lengteM * 1.5, maxVerlies, koper });
      if (langer && dikte(langer) < dikte(maat)) meld('een langere kabel werd dunner', { lengteM, was: maat.awg, nu: langer.awg });
      const grotere = ZEKERINGEN.find((z) => z > zekering);
      if (grotere) {
        const bij = kiesVoeding({ zekeringA: grotere, stroomA, lengteM, maxVerlies, koper });
        if (bij && dikte(bij) < dikte(maat)) meld('een grotere zekering gaf een dunnere kabel', { zekering, grotere, was: maat.awg, nu: bij.awg });
      }
      if (koper === 'ofc') {
        const cca = kiesVoeding({ zekeringA: zekering, stroomA, lengteM, maxVerlies, koper: 'cca' });
        if (cca && dikte(cca) < dikte(maat)) meld('CCA dunner dan OFC', { stroomA, lengteM, ofc: maat.awg, cca: cca.awg });
      }
      /* Een opgegeven ondergrens wordt nooit onderschreden. */
      const grens = kies(VOEDING);
      const metGrens = kiesVoeding({ zekeringA: zekering, stroomA, lengteM, maxVerlies, koper, minimaal: grens });
      if (metGrens && dikte(metGrens) < dikte(grens)) meld('dunner dan de opgegeven ondergrens', { grens: grens.awg, uit: metGrens.awg });
    }
    assert.deepEqual([...fouten].map(([w, g]) => `${w} — ${g}`), []);
  });

  test('de impedantie van een subwoofer klopt bij elke schakeling', () => {
    for (const ohm of [1, 2, 4, 8]) {
      assert.equal(subImpedantie({ spoelen: 1, ohmPerSpoel: ohm }), ohm);
      assert.equal(subImpedantie({ spoelen: 2, ohmPerSpoel: ohm, schakeling: 'serie' }), ohm * 2,
        'twee spoelen in serie is het dubbele');
      assert.equal(subImpedantie({ spoelen: 2, ohmPerSpoel: ohm, schakeling: 'parallel' }), ohm / 2,
        'twee spoelen parallel is de helft');
      for (const aantal of [1, 2, 3, 4]) {
        const eind = eindImpedantie({ spoelen: 1, ohmPerSpoel: ohm, aantal });
        assert.equal(eind, ohm / aantal, `${aantal} subs parallel klopt niet`);
        assert.ok(eind <= ohm, 'meer subs mag de impedantie nooit omhoog doen');
      }
    }
  });

  test('de stroom van een versterker loopt op met vermogen en kanalen', () => {
    for (const klasse of ['D', 'AB']) {
      for (const watt of [50, 100, 250, 500, 1000]) {
        for (const kanalen of [1, 2, 4, 6]) {
          const a = versterkerStroom({ wattPerKanaal: watt, kanalen, klasse });
          assert.ok(Math.abs(a - (watt * kanalen) / RENDEMENT[klasse] / SPANNING) < 1e-9);
          assert.ok(versterkerStroom({ wattPerKanaal: watt, kanalen: kanalen + 1, klasse }) >= a,
            'een kanaal erbij mag nooit minder stroom geven');
          assert.ok(versterkerStroom({ wattPerKanaal: watt * 2, kanalen, klasse }) >= a,
            'meer watt mag nooit minder stroom geven');
        }
      }
      /* Klasse AB haalt minder rendement, dus die trekt meer stroom. */
      assert.ok(versterkerStroom({ wattPerKanaal: 500, kanalen: 2, klasse: 'AB' })
        > versterkerStroom({ wattPerKanaal: 500, kanalen: 2, klasse: 'D' }));
    }
  });
});
