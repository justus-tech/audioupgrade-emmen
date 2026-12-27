/**
 * HET RAPPORT — hoe loopt het eigenlijk?
 *
 * WAAROM DIT BESTAAT
 * Per offerte zag Justus al wat hij eraan overhield. Wat hij niet zag: hoe de
 * maand loopt, waar de marge vandaan komt, en — het belangrijkste — wat er nog
 * moet binnenkomen. Een factuur die is verstuurd en nooit betaald valt in een
 * lijst van veertig offertes niet op.
 *
 * WAT DIT NIET IS
 * Geen boekhouding. Hier staat alleen wat er in Headroom is ingevoerd. Werk je
 * iets buiten de app om af, dan staat het hier niet in en klopt het bedrag dus
 * niet met je bankrekening. Het is een hulpmiddel om te zien hoe je draait en
 * om achterstallige betalingen op te sporen, niet iets om een btw-aangifte op
 * te baseren.
 *
 * OP WELKE DATUM
 * Op de inbouwdatum als die is ingevuld, anders op de datum van de offerte.
 * Dat is de dag waarop het werk gebeurde, en dat is wat je bedoelt als je
 * vraagt "wat heb ik in september gedraaid".
 */
import {
  totalen, marge, soortenIn, SOORTEN, STANDAARD_INSTELLINGEN, euro, datumNl, btwVan, alBetaaldVan,} from './rekenen.js';
import { opMiddernacht } from './agenda.js';
import { nieuwPdf, breekAf } from './pdf.js';
import { KLEUR, LINKS, RECHTS, ONDERGRENS, kopbalk, voetregel, blokkop } from './opmaak.js';
import { SITE } from '../../data/site.js';
import { formatteerKenteken } from '../match.js';

/** Statussen waarbij de klus is doorgegaan en er dus omzet is. */
const DOORGEGAAN = ['aanbetaald', 'gefactureerd', 'betaald'];

/** De dag waarop deze klus meetelt. */
export function telDatum(offerte = {}) {
  return opMiddernacht(offerte.inbouwdatum) || opMiddernacht(offerte.datum);
}

const MAANDEN = [
  'januari', 'februari', 'maart', 'april', 'mei', 'juni',
  'juli', 'augustus', 'september', 'oktober', 'november', 'december',
];

/**
 * De periodes die je kunt kiezen, met een begin en een eind.
 *
 * `tot` is de eerste dag ná de periode. Zo hoef je nergens te rekenen met
 * "de laatste dag van de maand", wat bij februari en bij een schrikkeljaar
 * precies het soort fout geeft dat je pas een jaar later ziet.
 */
export function periodes(vandaag = new Date()) {
  const jaar = vandaag.getFullYear();
  const maand = vandaag.getMonth();
  const kwartaal = Math.floor(maand / 3);
  const dag = (j, m, d = 1) => new Date(j, m, d, 0, 0, 0, 0);

  return [
    {
      id: 'maand',
      naam: 'Deze maand',
      kop: `${MAANDEN[maand]} ${jaar}`,
      van: dag(jaar, maand),
      tot: dag(jaar, maand + 1),
    },
    {
      id: 'vorige-maand',
      naam: 'Vorige maand',
      kop: `${MAANDEN[(maand + 11) % 12]} ${maand === 0 ? jaar - 1 : jaar}`,
      van: dag(jaar, maand - 1),
      tot: dag(jaar, maand),
    },
    {
      id: 'kwartaal',
      naam: 'Dit kwartaal',
      kop: `${kwartaal + 1}e kwartaal ${jaar}`,
      van: dag(jaar, kwartaal * 3),
      tot: dag(jaar, kwartaal * 3 + 3),
    },
    {
      id: 'jaar',
      naam: 'Dit jaar',
      kop: `${jaar}`,
      van: dag(jaar, 0),
      tot: dag(jaar + 1, 0),
    },
    { id: 'alles', naam: 'Alles', kop: 'alles bij elkaar', van: null, tot: null },
  ];
}

/** Valt deze klus binnen de periode? */
function binnen(offerte, periode) {
  if (!periode || (!periode.van && !periode.tot)) return true;
  const d = telDatum(offerte);
  if (!d) return false;
  if (periode.van && d < periode.van) return false;
  if (periode.tot && d >= periode.tot) return false;
  return true;
}

/** Eén klus doorrekenen. */
function doorrekenen(offerte, inst) {
  const korting = offerte.kortingExclCent || 0;
  const t = totalen(offerte.regels || [], inst, korting);
  const m = marge(offerte.regels || [], inst, korting);
  return { t, m };
}

/**
 * WELKE FACTUREN ER NOG MOETEN BINNENKOMEN.
 *
 * WAAROM DIT ERBIJ MOEST
 * Het blok "Moet nog binnenkomen" zei hoeveel facturen er openstaan en voor
 * welk bedrag samen, maar niet wélke. En dat is nu juist waar het blok voor
 * bedoeld is: hierboven staat dat een factuur van twee maanden geleden in een
 * lijst van veertig offertes niet opvalt. Met alleen "4 facturen, € 4.840,00"
 * moest je dus alsnog die veertig offertes langs om te zien wie er niet
 * betaald heeft. Nu staan ze er gewoon bij, de oudste bovenaan, want die is
 * het meest aan de beurt.
 *
 * ALLEEN WAT ECHT OPENSTAAT
 * Status "gefactureerd": de factuur is de deur uit en het geld is er niet.
 * Een klus die alleen is aanbetaald staat hier niet bij — dat restant komt bij
 * de oplevering en is geen achterstand. Dat bedrag staat al in het blok
 * erboven.
 *
 * De datum is die van de eindfactuur zelf, niet die van de offerte: de
 * betaaltermijn gaat in op de dag dat de factuur is verstuurd.
 */
export function openstaandeFacturen(offertes = [], inst = STANDAARD_INSTELLINGEN, vandaag = new Date()) {
  const termijn = Math.max(0, Math.round(Number(inst?.betaaltermijnDagen) || 0));
  const nu = opMiddernacht(vandaag);

  const uit = [];
  for (const o of Array.isArray(offertes) ? offertes : []) {
    if (o?.status !== 'gefactureerd') continue;
    const { t } = doorrekenen(o, inst);
    const openCent = Math.max(0, t.inclCent - alBetaaldVan(o).inclCent);
    if (!openCent) continue;

    /* De laatste afrekening: die is het die betaald moet worden. */
    const lijst = Array.isArray(o.facturen) ? o.facturen : [];
    const afrekening = [...lijst].reverse()
      .find((f) => f && (f.soort === 'eind' || f.soort === 'volledig'));
    /**
     * De datum van de factuur zelf. Staat die er niet — oudere opslag, of een
     * bestand dat met de hand is aangepast — dan nemen we de inbouwdatum of
     * de offertedatum, maar dan zeggen we niet dat hij te laat is. Een offerte
     * van oktober die in december gefactureerd is, zou dan "87 dagen te laat"
     * heten terwijl de termijn nog loopt, en dan bel je een klant die niets
     * fout doet.
     */
    const eigenDatum = afrekening?.datum || o.factuur?.datum || '';
    const datum = eigenDatum || o.inbouwdatum || o.datum || '';
    const op = opMiddernacht(datum);
    const dagen = op && nu ? Math.round((nu - op) / 86400000) : null;

    uit.push({
      offertenummer: o.nummer || '',
      factuurnummer: afrekening?.nummer || o.factuur?.nummer || '',
      wie: o.klant?.bedrijf || o.klant?.naam || 'zonder naam',
      kenteken: o.auto?.kenteken || '',
      inclCent: openCent,
      datum,
      dagen,
      /* Weten we de dag niet waarop de factuur is verstuurd, dan weten we ook
         niet of de termijn verlopen is. Zie hierboven. */
      datumVanFactuur: Boolean(eigenDatum),
      teLaat: Boolean(eigenDatum) && dagen !== null && termijn > 0 && dagen > termijn,
    });
  }

  /* De oudste bovenaan: die wacht het langst. Weten we helemaal geen datum,
     dan achteraan, want daar valt niets over te zeggen. */
  return uit.sort((a, b) => {
    if (a.dagen === null) return 1;
    if (b.dagen === null) return -1;
    return b.dagen - a.dagen;
  });
}

/**
 * HET RAPPORT.
 *
 * Levert vier dingen op:
 *
 *   omzet        wat de klussen in deze periode hebben opgebracht
 *   openstaand   wat er nog moet binnenkomen — los van de periode, want geld
 *                dat je nog krijgt houdt zich niet aan een maandgrens
 *   perSoort     waar de marge vandaan komt
 *   conversie    hoeveel van je offertes doorgaan
 */
export function rapport(offertes = [], inst = STANDAARD_INSTELLINGEN, periode = null, vandaag = new Date()) {
  const inPeriode = offertes.filter((o) => binnen(o, periode));
  const gedaan = inPeriode.filter((o) => DOORGEGAAN.includes(o.status));

  const omzet = {
    aantal: gedaan.length,
    exclCent: 0,
    btwCent: 0,
    inclCent: 0,
    inkoopCent: 0,
    margeCent: 0,
    margePct: 0,
    uren: 0,
    gemiddeldInclCent: 0,
  };

  const perSoort = new Map();

  for (const o of gedaan) {
    const { t, m } = doorrekenen(o, inst);
    omzet.exclCent += t.exclCent;
    omzet.btwCent += t.btwCent;
    omzet.inclCent += t.inclCent;
    omzet.inkoopCent += m.kostprijsCent;
    omzet.margeCent += m.margeCent;
    omzet.uren += m.urenTotaal;

    /**
     * Een klus telt mee bij elk soort werk dat erin zit. Twee soorten op één
     * offerte betekent dus dat die omzet bij allebei staat; de kolom telt
     * daarom niet op tot het totaal. Dat staat er ook bij — anders gaat
     * iemand de kolom optellen en klopt er niets van.
     */
    for (const soort of soortenIn(o.regels || [])) {
      const staand = perSoort.get(soort) || { soort, aantal: 0, exclCent: 0, margeCent: 0 };
      staand.aantal += 1;
      staand.exclCent += t.exclCent;
      staand.margeCent += m.margeCent;
      perSoort.set(soort, staand);
    }
  }

  omzet.margePct = omzet.exclCent > 0 ? (omzet.margeCent / omzet.exclCent) * 100 : 0;
  omzet.gemiddeldInclCent = gedaan.length ? Math.round(omzet.inclCent / gedaan.length) : 0;

  /**
   * WAT ER NOG MOET BINNENKOMEN.
   *
   * Bewust over álle offertes en niet alleen over de gekozen periode: een
   * factuur van twee maanden geleden die nooit betaald is, is juist dán het
   * belangrijkste getal op dit scherm.
   */
  const openstaand = {
    verstuurd: { aantal: 0, inclCent: 0 },
    aanbetaald: { aantal: 0, inclCent: 0 },
    gefactureerd: { aantal: 0, inclCent: 0 },
  };

  for (const o of offertes) {
    const { t } = doorrekenen(o, inst);
    if (o.status === 'verstuurd') {
      openstaand.verstuurd.aantal += 1;
      openstaand.verstuurd.inclCent += t.inclCent;
    } else if (o.status === 'aanbetaald') {
      /* Al aanbetaald: alleen het restant moet nog komen. Via alBetaaldVan(),
         want in o.factuur staat alleen de laatste aanbetaling. Hier stond dat
         losse veld, en bij twee aanbetalingen meldde dit blok te veel: op een
         klus van € 1.210,00 met € 363,00 en € 242,00 aanbetaald stond er
         € 968,00 open in plaats van € 605,00. */
      openstaand.aanbetaald.aantal += 1;
      openstaand.aanbetaald.inclCent += Math.max(0, t.inclCent - alBetaaldVan(o).inclCent);
    } else if (o.status === 'gefactureerd') {
      openstaand.gefactureerd.aantal += 1;
      openstaand.gefactureerd.inclCent += Math.max(0, t.inclCent - alBetaaldVan(o).inclCent);
    }
  }

  /* Welke facturen dat precies zijn. Zie openstaandeFacturen(). */
  openstaand.facturen = openstaandeFacturen(offertes, inst, vandaag);

  const verstuurdOfVerder = inPeriode.filter((o) => o.status && o.status !== 'concept');
  const conversie = {
    gemaakt: inPeriode.length,
    verstuurd: verstuurdOfVerder.length,
    doorgegaan: gedaan.length,
    pct: verstuurdOfVerder.length
      ? (gedaan.length / verstuurdOfVerder.length) * 100
      : 0,
  };

  return {
    periode,
    omzet,
    openstaand,
    conversie,
    perSoort: [...perSoort.values()].sort((a, b) => b.margeCent - a.margeCent),
  };
}

/** De nette naam van een soort werk, voor op het scherm. */
export function soortNaam(id) {
  return SOORTEN.find((s) => s.id === id)?.naam || id;
}

/**
 * HET RAPPORT ALS PDF.
 *
 * Voor jezelf, of om aan je boekhouder te laten zien hoe de maand liep. Er
 * staan hier wél inkoopprijzen en marges op — dit stuk gaat nooit naar een
 * klant. Dat staat er ook groot op, want een pdf die per ongeluk in de
 * verkeerde WhatsApp belandt is precies de fout die je één keer maakt.
 */
export function rapportPdf(r, inst = STANDAARD_INSTELLINGEN, vandaag = new Date()) {
  const kop = { soort: 'Rapport', nummer: r.periode?.kop || 'alles', datum: vandaag };
  /* Hier staan inkoopprijzen en marges op. Dit stuk gaat nooit naar een klant,
     en dat moet op elke pagina staan. */
  const voet = { intern: true, waarschuwing: 'Alleen voor jezelf — hier staan je inkoop en je marge op.' };
  const doc = nieuwPdf({ titel: `Rapport ${r.periode?.kop || ''} — ${SITE.name}`, maker: SITE.name });
  let paginaNr = 1;
  let y = kopbalk(doc, kop) + 24;

  const ruimte = (hoogte) => {
    if (y + hoogte <= ONDERGRENS) return;
    voetregel(doc, paginaNr, voet);
    doc.nieuwePagina();
    paginaNr += 1;
    y = kopbalk(doc, { ...kop, vervolg: true }) + 24;
  };

  /** Eén regel: omschrijving links, bedrag rechts, toelichting eronder. */
  const regel = (wat, bedrag, bij = '') => {
    ruimte(bij ? 26 : 16);
    doc.tekst(wat, LINKS, y, { grootte: 9.5, kleur: KLEUR.inkt });
    doc.tekst(bedrag, RECHTS, y, { grootte: 9.5, vet: true, kleur: KLEUR.inkt, uitlijnen: 'rechts' });
    y += 13;
    if (bij) {
      for (const stuk of breekAf(bij, RECHTS - LINKS, 8)) {
        doc.tekst(stuk, LINKS, y, { grootte: 8, kleur: KLEUR.zacht });
        y += 10;
      }
      y += 2;
    }
  };

  const blok = (titel, regels) => {
    if (!regels.length) return;
    ruimte(40);
    blokkop(doc, titel, LINKS, y);
    y += 16;
    doc.lijn(LINKS, y - 4, RECHTS, y - 4, KLEUR.lijn, 0.6);
    y += 6;
    for (const [wat, bedrag, bij] of regels) regel(wat, bedrag, bij);
    y += 12;
  };

  const open = r.openstaand;
  blok('Moet nog binnenkomen', [
    open.gefactureerd.inclCent
      ? ['Gefactureerd, nog niet betaald', euro(open.gefactureerd.inclCent),
        `${open.gefactureerd.aantal} ×${(open.facturen || []).length ? ' — hieronder op naam.' : '.'}`]
      : null,
    open.aanbetaald.inclCent
      ? ['Restant na de aanbetaling', euro(open.aanbetaald.inclCent),
        `${open.aanbetaald.aantal} × in de planning.`]
      : null,
    open.verstuurd.inclCent
      ? ['Offertes waar nog niets op binnen is', euro(open.verstuurd.inclCent),
        `${open.verstuurd.aantal} ×.`]
      : null,
  ].filter(Boolean));

  /**
   * WIE ER NOG MOET BETALEN, OP NAAM.
   *
   * Met alleen een bedrag en een aantal kun je niemand bellen. Dit is de lijst
   * waarmee je dat wél kunt, de oudste bovenaan.
   */
  blok('Welke facturen dat zijn', (open.facturen || []).map((f) => [
    `${f.factuurnummer || f.offertenummer || 'zonder nummer'}  ·  ${f.wie}`,
    euro(f.inclCent),
    [
      /* Alleen "verstuurd" als we die dag ook echt van de factuur hebben.
         Anders is het de offertedatum, en dat is iets anders. */
      f.datumVanFactuur && f.datum ? `Verstuurd ${datumNl(f.datum)}` : 'Factuurdatum onbekend',
      f.dagen === null ? null
        : f.datumVanFactuur
          ? `${f.dagen} dag${f.dagen === 1 ? '' : 'en'} geleden${f.teLaat ? ' — over de betaaltermijn' : ''}`
          : `${f.dagen} dag${f.dagen === 1 ? '' : 'en'} geleden, geteld vanaf de offerte`,
      f.kenteken ? formatteerKenteken(f.kenteken) : null,
    ].filter(Boolean).join('  ·  ') + '.',
  ]));

  const o = r.omzet;
  blok(`Omzet ${r.periode?.kop || ''}`.trim(), o.aantal ? [
    ['Omzet excl. btw', euro(o.exclCent), `Over ${o.aantal} klus${o.aantal === 1 ? '' : 'sen'}.`],
    [`Btw ${btwVan(inst)}%`, euro(o.btwCent)],
    ['Omzet incl. btw', euro(o.inclCent)],
    ['Inkoop', euro(o.inkoopCent)],
    ['Marge', euro(o.margeCent), `${o.margePct.toFixed(1).replace('.', ',')}% van de omzet.`],
    ['Gemiddeld per klus', euro(o.gemiddeldInclCent), 'Inclusief btw.'],
    ['Montage-uren', `${String(o.uren).replace('.', ',')} uur`],
  ] : [['Geen klus doorgegaan in deze periode', '—']]);

  blok('Waar de marge vandaan komt', r.perSoort.map((s) => [
    soortNaam(s.soort),
    euro(s.margeCent),
    `${s.aantal} klus${s.aantal === 1 ? '' : 'sen'} · omzet ${euro(s.exclCent)}.`,
  ]));

  const c = r.conversie;
  if (c.verstuurd) {
    blok('Hoeveel gaat er door', [
      ['Doorgegaan', `${c.doorgegaan} van ${c.verstuurd}`,
        `${c.pct.toFixed(0)}% van wat je verstuurde.`],
      ['Gemaakt in deze periode', String(c.gemaakt), 'Inclusief concepten.'],
    ]);
  }

  ruimte(50);
  doc.lijn(LINKS, y, RECHTS, y, KLEUR.lijn, 0.6);
  y += 14;
  for (const stuk of breekAf(
    'Dit is geen boekhouding. Hier staat alleen wat er in Headroom is ingevoerd; ' +
    'werk dat buiten de app om is afgehandeld staat er niet bij. Een klus telt mee op ' +
    'zijn inbouwdatum, en anders op de datum van de offerte.',
    RECHTS - LINKS, 8
  )) {
    doc.tekst(stuk, LINKS, y, { grootte: 8, kleur: KLEUR.zacht });
    y += 10;
  }

  voetregel(doc, paginaNr, voet);
  return doc;
}

/** rapport-september-2026.pdf */
export function rapportBestandsnaam(r) {
  const stuk = String(r.periode?.kop || 'alles')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `rapport-${stuk}.pdf`;
}
