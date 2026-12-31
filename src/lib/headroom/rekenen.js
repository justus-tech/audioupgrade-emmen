/**
 * REKENEN AAN EEN OFFERTE — van inkoop naar de prijs die de klant betaalt.
 *
 * ALLES IN HELE CENTEN
 * Geld en kommagetallen gaan in een computer niet samen: 0.1 + 0.2 wordt
 * 0.30000000000000004. Bij één regel zie je dat niet, bij een offerte van
 * twaalf regels staat er ineens een cent verschil tussen de regels en het
 * totaal — en dat is precies het soort fout waar een klant over belt.
 * Daarom rekenen we in hele centen en zetten we pas op het laatste moment
 * om naar een bedrag met een komma.
 *
 * DE REKENSOM, ZOALS JUSTUS HEM MAAKT
 * Per regel: het onderdeel met zijn eigen marge, plus de montagetijd tegen
 * het uurtarief. Die twee bij elkaar is de prijs exclusief btw.
 *
 *     onderdeel   inkoop × (1 + marge%)
 *     arbeid      uren × uurtarief
 *     regel       (onderdeel + arbeid) × aantal
 *
 * De klant ziet die opsplitsing NIET. Op de offerte staat één bedrag per
 * regel waar montage en (bij particulieren) btw al in zitten — precies wat
 * de site belooft: de prijs die je ziet is de prijs die je betaalt.
 *
 * WAAROM DE MARGE HIER WEL UITGEREKEND WORDT
 * Justus moet vóór het versturen kunnen zien wat er onder de streep
 * overblijft. Die cijfers blijven in de app; ze komen nooit op de pdf.
 */

/** Het btw-tarief in Nederland. Staat apart, want tarieven veranderen. */
export const BTW_PCT = 21;

/**
 * De soorten onderdelen. De volgorde is de volgorde waarin ze in de app
 * staan, en die loopt gelijk met de volgorde van een inbouw: eerst de bron,
 * dan de speakers, dan wat eromheen zit.
 */
export const SOORTEN = [
  { id: 'carplay', naam: 'CarPlay / bron' },
  { id: 'speakers-voor', naam: 'Speakers voor' },
  { id: 'speakers-achter', naam: 'Speakers achter' },
  { id: 'subwoofer', naam: 'Subwoofer' },
  { id: 'versterker', naam: 'Versterker' },
  { id: 'dsp', naam: 'DSP & tuning' },
  { id: 'demping', naam: 'Deurdemping' },
  { id: 'kabels', naam: 'Kabels & montage' },
  { id: 'overig', naam: 'Overig' },
];

/**
 * Cent → euro als tekst: 69500 wordt "€ 695,00".
 *
 * WAT ER UIT EEN BEDRAG KAN KOMEN DAT GEEN BEDRAG IS
 *
 * Deze functie zette alles om wat erin kwam, ook wat geen getal meer was.
 * Twee dingen kwamen er dan uit, en allebei op papier:
 *
 *   • Is het bedrag oneindig geworden — bijvoorbeeld doordat er in het
 *     urenveld per ongeluk een IBAN of een telefoonnummer is geplakt en dat
 *     maal het uurtarief gaat — dan stond er "€ Infinity,NaN".
 *   • Blijft het eindig maar wordt het gigantisch, dan schrijft een computer
 *     het als 1.5595555555555554e+21. De punten voor de duizendtallen gingen
 *     daar dwars doorheen: "€ 1.5.595.555.555.555.554e+21,76".
 *
 * Nagerekend met wat je in het urenveld kunt typen: een geplakte IBAN gaf een
 * regel van € 127.786.153.181.148,00, en twintig cijfers gaven die tweede
 * tekst — geen bedrag meer, maar wel wat er op de offerte kwam te staan.
 *
 * Voorbij wat een computer in hele centen kan tellen (ruim 90 biljoen euro)
 * klopt de cent sowieso niet meer. Daar doen we dus niet alsof: dan staat er
 * een streepje. Dat is geen bedrag, en dat is precies de bedoeling — je ziet
 * meteen dat er iets niet klopt in plaats van een getal dat echt lijkt.
 */
export function euro(cent) {
  /* Een leeg veld blijft € 0,00, net als altijd: een regel van nul euro
     bestaat. Alleen wat géén bedrag meer is, krijgt hieronder een streepje. */
  const n = Math.round(Number(cent) || 0);
  if (!Number.isFinite(n) || Math.abs(n) > Number.MAX_SAFE_INTEGER) return '€ —';

  const teken = n < 0 ? '-' : '';
  const heel = Math.floor(Math.abs(n) / 100);
  const rest = String(Math.abs(n) % 100).padStart(2, '0');
  // Duizendtallen met een punt, zoals het in Nederland hoort: € 1.234,56.
  const metPunten = String(heel).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${teken}€ ${metPunten},${rest}`;
}

/**
 * Een getal uit wat iemand op een telefoon intypt, of `null` als er niets
 * leesbaars staat.
 *
 * WAAROM DIT APART STAAT VAN naarCent()
 * naarCent() geeft 0 bij een leeg veld, en dat hoort ook: een offerteregel
 * van nul euro bestaat. Maar bij een instélling is 0 juist het gevaarlijkste
 * antwoord dat er is. Een leeg btw-veld dat 0% gaat betekenen levert
 * facturen zonder btw op, en een leeg margeveld verkoopt alles voor de
 * inkoopprijs. Daarom zegt deze functie "ik kon er geen getal in lezen", en
 * kiest de aanroeper zelf wat er dan moet gebeuren.
 *
 * Slikt "1.234,56", "1234.56", "1.095", "€ 89,-", "21%" en "60 %".
 */
export function getalOfNiets(invoer) {
  if (typeof invoer === 'number') return Number.isFinite(invoer) ? invoer : null;
  let t = String(invoer ?? '').replace(/[^0-9,.-]/g, '').trim();
  if (!t || !/[0-9]/.test(t)) return null;
  /* Een minteken telt alleen vooraan. Het streepje in "€ 89,-" betekent
     "en nul cent" en is geen aftrekking; zonder deze regel leest de rest
     van deze functie er NaN in en wordt het bedrag stilletjes 0. */
  const negatief = t.startsWith('-');
  t = t.replace(/-/g, '');
  if (negatief) t = `-${t}`;
  const laatsteKomma = t.lastIndexOf(',');
  const laatstePunt = t.lastIndexOf('.');
  if (laatsteKomma > laatstePunt) {
    // De komma staat achteraan, dus die is het decimaalteken. De punten
    // scheiden duizendtallen en mogen weg: "1.234,56" wordt 1234.56.
    t = t.replace(/\./g, '').replace(',', '.');
  } else if (laatsteKomma > -1) {
    // Beide tekens staan erin en de punt staat achteraan: Engelse notatie.
    // Dan zijn de komma's de duizendtallen. "1,234.56" wordt 1234.56.
    t = t.replace(/,/g, '');
  } else if (/^-?\d{1,3}(?:\.\d{3})+$/.test(t)) {
    /**
     * ALLEEN PUNTEN, IN GROEPJES VAN DRIE: DAT ZIJN DUIZENDTALLEN.
     *
     * Zonder deze regel werd de punt als decimaalteken gelezen, en dat gaat
     * mis bij de Nederlandse schrijfwijze zonder centen. Een bedrag dat je
     * van de site van een leverancier plakt, wordt dan duizend keer te laag.
     * Nagemeten in de app, met het bedrag in het prijsveld van een regel:
     *
     *   getypt          werd         hoort te zijn
     *   1.095           EUR 1,10     EUR 1.095,00
     *   EUR 1.095       EUR 1,10     EUR 1.095,00
     *   2.500           EUR 2,50     EUR 2.500,00
     *   1.234.567       EUR 0,00     EUR 1.234.567,00   (Number() las NaN)
     *
     * In een ingelezen prijslijst is dat erger dan in een veld: daar zie je
     * het bedrag niet staan. "1.095" als inkoopprijs werd 110 cent, zonder
     * melding, want er was wél een getal gelezen. Met die inkoop erbij
     * stelt de app een verkoopprijs van een paar euro voor, en dan gaat er
     * een offerte de deur uit die honderden euro's te laag is.
     *
     * Waarom dit veilig te onderscheiden is: een punt met precies drie
     * cijfers erachter en geen komma in het hele bedrag is nooit een
     * decimaalteken. Geld heeft twee cijfers achter de komma, dus "12.50"
     * en "0.75" blijven gewoon € 12,50 en € 0,75. Pas vanaf vier cijfers in
     * totaal valt er iets te scheiden, en dan is het een duizendtal.
     */
    t = t.replace(/\./g, '');
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/**
 * DE TOEBEHOREN VAN EEN REGEL, ALTIJD ALS LIJST.
 *
 * Hier stond overal `(regel.toebehoren || []).reduce(...)`, en dat vangt
 * alleen `null` en `undefined` op. Staat er iets anders — een stuk tekst, een
 * vakje, een getal — dan gooit `.reduce is not a function`, en daar valt de
 * hele rekensom over om.
 *
 * Dat is geen verzonnen geval. Een ingelezen prijslijst is met de hand
 * gemaakt, en `"toebehoren": "ringen en kabels"` is precies wat iemand erin
 * typt. Nagemeten: zo'n waarde komt ongewijzigd in de catalogus terecht. En
 * in een bewaarde offerte uit een reservekopie net zo goed. Gemeten in de
 * app, met één bewaarde offerte waarvan de regel `toebehoren: "ja"` heeft:
 *
 *   in de lijst stond "Eerder bewaard (1):" en daaronder niets
 *
 * Je offerte is dus van het scherm verdwenen terwijl hij gewoon in de opslag
 * staat. JSON kan geen Infinity of NaN dragen, dus die hoeven we hier niet
 * te vangen; tekst, vakjes en getallen wél.
 *
 * Binnen de lijst kijken we ook nog: een los getal tussen de toebehoren
 * heeft geen inkoopprijs en geen aantal, en hoort er dus niet in mee te
 * tellen.
 */
export function toebehorenVan(regel) {
  const lijst = regel?.toebehoren;
  if (!Array.isArray(lijst)) return [];
  return lijst.filter((stuk) => stuk && typeof stuk === 'object' && !Array.isArray(stuk));
}

/**
 * Euro als tekst → centen. Slikt wat iemand op een telefoon intypt:
 * "1.234,56", "1234.56", "€ 89,-" en "89" leveren allemaal het juiste getal.
 * Staat er niets leesbaars, dan is het 0 — bij een bedrag mag dat.
 */
export function naarCent(invoer) {
  const n = getalOfNiets(invoer);
  return n === null ? 0 : Math.round(n * 100);
}

/**
 * Het btw-tarief uit de instellingen, of het standaardtarief.
 *
 * Hier stond `Number(inst.btwPct) ?? BTW_PCT`, en die terugval kon nooit
 * werken: `??` vangt alleen null en undefined, en `Number()` geeft NaN. Bij
 * instellingen zonder btw-tarief werd elk bedrag dus NaN, en stond er op de
 * factuur "NaN" in plaats van een bedrag. Nagespeeld met
 * `totalen(regels, { uurtariefCent: 7500 })`.
 *
 * Een 0 die er bewust staat blijft 0: 0% btw bestaat, bijvoorbeeld bij
 * levering over de grens.
 *
 * WAAROM DIT NAAR BUITEN GAAT
 * De offerte, de factuur en het rapport zetten het tarief ook op papier, en
 * die deden dat met `inst.btwPct` rechtstreeks. Dat is een tweede bron, en
 * daarmee kon er een ander getal op het blad staan dan er gerekend was.
 * Nagespeeld met instellingen uit een oudere reservekopie:
 *
 *   btwPct: null    ->  "Btw null%: EUR 210,00"      gerekend met 21%
 *   btwPct: ""      ->  "Btw %: EUR 210,00"          gerekend met 21%
 *   btwPct: "NaN"   ->  "Btw NaN%: EUR 210,00"       gerekend met 21%
 *   btwPct: "21%"   ->  "Btw 21%%: EUR 210,00"       gerekend met 21%
 *
 * De woorden null, NaN en undefined op de factuur van een klant, met een
 * bedrag ernaast dat wél klopt. Zulke instellingen komen er niet via het
 * instellingenscherm in — dat maakt er een net getal van — maar wel via een
 * reservekopie of opslag van een oudere versie: die worden over de standaard
 * heen gelegd zoals ze zijn.
 *
 * Eén bron dus: wat hier uitkomt is wat er gerekend wordt én wat er op het
 * papier staat.
 */
export function btwVan(inst) {
  const n = getalOfNiets(inst?.btwPct);
  return n === null ? BTW_PCT : n;
}

/** De instellingen zoals ze staan als Justus nog niets heeft aangepast. */
export const STANDAARD_INSTELLINGEN = {
  /** Wat een uur montage kost. Hij zet dit zelf goed bij het eerste gebruik. */
  uurtariefCent: 7500,
  /** De marge die een nieuw onderdeel meekrijgt zolang er niets anders staat. */
  margePct: 60,
  btwPct: BTW_PCT,
  /** Hoe lang een offerte geldig blijft, in dagen. */
  geldigDagen: 30,
  /** Het nummer dat de eerstvolgende offerte krijgt. */
  volgnummer: 1,

  /* ---- voor de aanbetalingsfactuur ---- */
  /**
   * Het nummer dat de eerstvolgende factuur krijgt.
   *
   * Bewust een EIGEN reeks, los van de offertes. De Belastingdienst wil dat
   * factuurnummers doorlopen en niet dubbel voorkomen; deel je één teller met
   * je offertes, dan zitten er gaten in je factuurreeks zodra een offerte
   * niet doorgaat. Een offerte heet 2026-014, een factuur 2026-F014.
   */
  factuurVolgnummer: 1,
  /* De teller van het meetrapport: 26-001, 26-002. Loopt los van de
     offertes, want niet elke klus krijgt een meetrapport. */
  rapportVolgnummer: 1,
  /** Welk deel je vooraf vraagt. Justus kan dit per factuur aanpassen. */
  aanbetalingPct: 30,
  /** Binnen hoeveel dagen de factuur betaald moet zijn. */
  betaaltermijnDagen: 14,

  /* ---- voor de agenda ---- */
  /**
   * Hoeveel dagen voor de inbouwdag de onderdelen besteld moeten zijn.
   *
   * Hier zit de levertijd van de leverancier in én de speling voor als er
   * iets verkeerd is geleverd en opnieuw moet. Twee weken is een veilig
   * begin; loopt een leverancier structureel sneller of trager, dan zet
   * Justus het zelf bij Instellingen om.
   */
  bestelDagen: 14,
  /**
   * Rekeningnummer en tenaamstelling.
   *
   * Leeg bij het begin, en met opzet: dit staat nergens in deze code. De map
   * staat openbaar op GitHub. Justus vult ze één keer in bij Instellingen,
   * en dan blijven ze in zijn telefoon.
   */
  iban: '',
  tenaamstelling: '',
};

/**
 * Eén regel doorrekenen.
 *
 * Een regel is óf een onderdeel uit de catalogus (inkoop + marge + uren),
 * óf een vaste prijs — dat laatste zijn de vijf pakketten van de site, die
 * hebben hun prijs al en daar mag niets aan gerekend worden.
 */
export function regelPrijs(regel, inst = STANDAARD_INSTELLINGEN) {
  const aantal = Math.max(1, Math.round(Number(regel.aantal) || 1));
  /**
   * De inkoop is het onderdeel zélf plus alles wat er verplicht bij hoort:
   * adapterringen, stekkerkabels, butyl, zekeringhouder.
   *
   * Waarom dat hier bij elkaar geteld wordt en niet als losse regels op de
   * offerte staat: de klant koopt "speakers voorin", geen zes artikelen. Maar
   * die zes artikelen kosten wél geld, en tellen ze niet mee, dan lijkt de
   * marge hoger dan hij is en loop je elke klus een paar tientjes mis.
   *
   * Op de werkbon staan ze wél allemaal apart — daar moet elk kabeltje
   * kloppen, want daar werk je mee.
   */
  const toebehorenCent = toebehorenVan(regel).reduce(
    (som, t) => som + Math.max(0, Math.round(Number(t.inkoopCent) || 0)) * Math.max(1, Math.round(Number(t.aantal) || 1)),
    0
  );
  const inkoopCent = Math.max(0, Math.round(Number(regel.inkoopCent) || 0)) + toebehorenCent;
  const uren = Math.max(0, Number(regel.uren) || 0);
  const margePct = Number.isFinite(Number(regel.margePct))
    ? Number(regel.margePct)
    : Number(inst.margePct) || 0;
  const uurtariefCent = Math.max(0, Math.round(Number(inst.uurtariefCent) || 0));
  const btwPct = btwVan(inst);

  const onderdeelCent = Math.round(inkoopCent * (1 + margePct / 100));
  const arbeidCent = Math.round(uren * uurtariefCent);

  /**
   * EEN VASTE PRIJS OVERRULET DE REKENSOM.
   *
   * De inkoop blijft wél staan, anders lijkt een pakket in het
   * marge-overzicht gratis ingekocht.
   *
   * Hier stond `regel.vastExclCent != null ? Math.max(0, Math.round(Number(
   * regel.vastExclCent))) : ...`, en dat is de enige lezing in deze functie
   * zonder vangnet. Staat er iets wat geen getal is, dan geeft Number() NaN,
   * en Math.max(0, NaN) is óók NaN. euro() maakt daar € 0,00 van, dus je ziet
   * geen foutmelding — je ziet een regel die gratis is. Nagerekend met een
   * regel van € 200 inkoop en 2 uur:
   *
   *   vastExclCent    regel        totaal van de offerte
   *   50000           € 500,00     € 605,00
   *   "abc"           € 0,00       € 0,00
   *   "1095,00"       € 0,00       € 0,00
   *   null            € 470,00     € 568,70   (gewoon uitgerekend)
   *
   * Zo'n waarde komt niet uit de app zelf — die stuurt altijd centen — maar
   * wel uit een teruggezette reservekopie of een bestand dat met de hand is
   * aangepast. En dan gaat er een offerte de deur uit met een regel van nul
   * euro erop.
   *
   * Is de vaste prijs niet te lezen, dan rekenen we de regel gewoon uit. Dat
   * geeft een bedrag dat mogelijk niet klopt; nul is gegarandeerd fout.
   */
  const vast = getalOfNiets(regel.vastExclCent);
  const perStukExcl = vast === null
    ? onderdeelCent + arbeidCent
    : Math.max(0, Math.round(vast));

  const exclCent = perStukExcl * aantal;
  const btwCent = Math.round((exclCent * btwPct) / 100);

  return {
    aantal,
    perStukExcl,
    exclCent,
    btwCent,
    inclCent: exclCent + btwCent,
    /* Voor het marge-overzicht: wat deze regel Justus zelf kost. */
    kostprijsCent: inkoopCent * aantal,
    arbeidCent: arbeidCent * aantal,
    urenTotaal: uren * aantal,
  };
}

/**
 * Alle regels bij elkaar: wat er onder de offerte komt te staan.
 *
 * `kortingExclCent` is een korting op het bedrag exclusief btw. Die komt er
 * hier af en niet ergens later, want alles wat hierna komt — de btw, de
 * marge, de aanbetaling, de facturen — rekent met deze uitkomst. Zou je de
 * korting pas op de offerte aftrekken, dan klopt je marge niet meer en vraag
 * je een aanbetaling over een bedrag dat de klant nooit gaat betalen.
 *
 * De korting wordt nooit groter dan het bedrag zelf: een offerte met een
 * negatief totaal bestaat niet.
 */
export function totalen(regels = [], inst = STANDAARD_INSTELLINGEN, kortingExclCent = 0) {
  const uit = {
    exclCent: 0, btwCent: 0, inclCent: 0,
    kostprijsCent: 0, arbeidCent: 0, urenTotaal: 0,
    kortingExclCent: 0, kortingInclCent: 0,
  };
  for (const regel of regels) {
    const p = regelPrijs(regel, inst);
    uit.exclCent += p.exclCent;
    uit.btwCent += p.btwCent;
    uit.kostprijsCent += p.kostprijsCent;
    uit.arbeidCent += p.arbeidCent;
    uit.urenTotaal += p.urenTotaal;
  }

  /**
   * De btw is de som van de btw per regel, en niet de btw over het totaal.
   *
   * Dat is geen detail. Op de offerte staat per regel een bedrag inclusief
   * btw, en de klant telt die op. Rondt de app de btw over het totaal af, dan
   * scheelt dat bij een stuk of tien regels zomaar een paar cent met wat er
   * onderaan staat — en dan zit je die aan de telefoon uit te leggen.
   *
   * De korting krijgt om dezelfde reden zijn eigen btw. Zo blijft gelden:
   * regels bij elkaar, min de korting, is precies het totaal.
   */
  const btwPct = btwVan(inst);
  const korting = Math.min(uit.exclCent, Math.max(0, Math.round(Number(kortingExclCent) || 0)));
  if (korting) {
    /**
     * JE KUNT NOOIT MEER BTW WEGGEVEN DAN JE HEBT GEREKEND.
     *
     * De btw op de regels is de som van de btw per regel; de btw op de korting
     * werd over het hele kortingbedrag in één keer gerekend. Die twee rondden
     * verschillend af, en bij een korting die (bijna) gelijk was aan het
     * subtotaal bleef er dan negatieve btw over.
     *
     * Nagerekend met gewone bedragen: € 59,07 + € 62,38 + € 65,69 is € 187,14,
     * met € 187,14 korting. Het totaal werd dan:
     *
     *   totaal zonder btw   € 0,00
     *   btw                 € -0,01
     *   totaal              € -0,01
     *
     * Dus een offerte waarop je alles weggeeft — een coulanceklus, iets
     * opnieuw doen onder garantie — kwam uit op min één cent. Van de 9600
     * doorgerekende offertes met een korting ter grootte van het subtotaal
     * deed 14% dat.
     *
     * De grens hieronder lost het bij de bron op: de korting kan nooit meer
     * btw terugnemen dan er op de regels staat. Daarmee is de btw nooit
     * negatief en het totaal dus ook niet, en blijft gelden dat de regels bij
     * elkaar min de korting precies het totaal is.
     */
    const kortingBtw = Math.min(uit.btwCent, Math.round((korting * btwPct) / 100));
    uit.kortingExclCent = korting;
    uit.kortingInclCent = korting + kortingBtw;
    uit.exclCent -= korting;
    uit.btwCent -= kortingBtw;
  }

  uit.inclCent = uit.exclCent + uit.btwCent;
  return uit;
}

/**
 * Het marge-overzicht — alleen voor Justus, nooit op de pdf.
 *
 * `margePct` is de marge op de vérkoopprijs, niet de opslag op de inkoop.
 * Dat verschil is groot en wordt vaak door elkaar gehaald: koop je voor 100
 * en verkoop je voor 200, dan is de opslag 100% maar de marge 50%. De bank
 * en de boekhouder rekenen met dat tweede getal, dus dat tonen we.
 */
export function marge(regels = [], inst = STANDAARD_INSTELLINGEN, kortingExclCent = 0) {
  const t = totalen(regels, inst, kortingExclCent);
  const margeCent = t.exclCent - t.kostprijsCent;
  return {
    omzetCent: t.exclCent,
    kostprijsCent: t.kostprijsCent,
    margeCent,
    margePct: t.exclCent > 0 ? (margeCent / t.exclCent) * 100 : 0,
    arbeidCent: t.arbeidCent,
    urenTotaal: t.urenTotaal,
  };
}

/**
 * DE STUKLIJST — elk artikel apart, voor de werkbon.
 *
 * Waar de offerte één regel toont ("Premium composet voor"), moet de werkbon
 * elk artikel noemen: de speakers, de ringen, de adapterkabels, de rol butyl.
 * Anders sta je bij de auto en mis je één kabeltje.
 *
 * Elke regel levert dus het hoofdartikel plus zijn toebehoren op, met het
 * aantal al vermenigvuldigd met het aantal van de regel: twee composets
 * betekent vier ringen.
 */
export function stuklijst(regels = []) {
  const uit = [];
  for (const regel of regels) {
    const aantal = Math.max(1, Math.round(Number(regel.aantal) || 1));
    uit.push({
      omschrijving: tekstOfNiets(regel.omschrijving) || 'Onbenoemd artikel',
      artikelnummer: regel.artikelnummer || '',
      leverancier: regel.leverancier || '',
      aantal,
      hoofd: true,
    });
    for (const toebehoren of toebehorenVan(regel)) {
      uit.push({
        omschrijving: tekstOfNiets(toebehoren.omschrijving) || 'Onbenoemd artikel',
        artikelnummer: toebehoren.artikelnummer || '',
        leverancier: toebehoren.leverancier || '',
        aantal: Math.max(1, Math.round(Number(toebehoren.aantal) || 1)) * aantal,
        hoofd: false,
      });
    }
  }
  return uit;
}

/**
 * Welke soorten werk zitten er in deze offerte? Bepaalt de werkinstructie.
 *
 * Een los onderdeel heeft één soort ("speakers-voor"). Een pakket van de site
 * raakt er meerdere tegelijk: bij de Akoestische Basis gaan de deuren open,
 * komt er demping in én komen er speakers. Daarom mag een regel ook een lijst
 * `soorten` hebben; dan verschijnen alle bijbehorende blokken op de werkbon.
 */
export function soortenIn(regels = []) {
  const uit = new Set();
  for (const regel of regels) {
    if (regel.soort) uit.add(regel.soort);
    for (const soort of regel.soorten || []) if (soort) uit.add(soort);
  }
  return [...uit];
}

/**
 * Het offertenummer: 2026-014.
 *
 * Het jaartal erin scheelt zoeken zodra er een tweede jaar bij komt, en een
 * doorlopend nummer is wat de Belastingdienst van een factuur verlangt —
 * offertes worden vaak één op één facturen, dus we beginnen goed.
 */
export function offertenummer(volgnummer, datum = new Date()) {
  const n = Math.max(1, Math.round(Number(volgnummer) || 1));
  return `${datum.getFullYear()}-${String(n).padStart(3, '0')}`;
}

/**
 * DE AANBETALING UITREKENEN.
 *
 * Het percentage gaat over het bedrag INCLUSIEF btw, want dat is het bedrag
 * dat de klant overmaakt. Zegt Justus 30% van € 1.488,63, dan komt er
 * € 446,59 op zijn rekening — niet 30% van een bedrag zonder btw dat de klant
 * nergens ziet staan.
 *
 * TWEE DINGEN MOETEN TOT DE CENT KLOPPEN
 *
 * 1. Aanbetaling plus restant is precies het totaal. Daarom trekken we het
 *    restant af in plaats van het apart uit te rekenen: twee keer afronden
 *    laat er anders een cent tussen vallen, en dan klopt de eindfactuur niet
 *    met de aanbetaling die al betaald is.
 *
 * 2. Bedrag zonder btw plus btw is precies de aanbetaling. Ook hier: eerst
 *    het bedrag zonder btw afronden, dan de btw als het verschil nemen.
 *    Andersom kan er een cent verschil ontstaan tussen de regel en het
 *    totaal op de factuur, en dat is precies waar een boekhouder over belt.
 *
 * 3. Het bedrag zonder btw is hetzelfde déél van het offertebedrag zonder
 *    btw. Hier werd het teruggerekend uit het bedrag inclusief btw, met
 *    x100/121. Dat lijkt hetzelfde, maar dat is het niet: de btw op de
 *    offerte wordt per regel afgerond en dan opgeteld, en die optelling kun
 *    je niet met één deling terugdraaien.
 *
 *    Wat dat kostte, nagespeeld met een offerte van € 1.911,83 (€ 1.580,03
 *    plus € 331,80 btw) en een aanbetaling van 100%:
 *
 *      op de offerte            zonder btw € 1.580,03   btw € 331,80
 *      op de aanbetaling 100%   zonder btw € 1.580,02   btw € 331,81
 *
 *    Een rekening voor precies dezelfde klus met een andere btw dan de
 *    offerte. En op de eindfactuur bleef er dan dit over:
 *
 *      Bedrag zonder btw  € 0,01     Btw 21%  -€ 0,01     Te betalen € 0,00
 *
 *    Een eindfactuur met een negatieve btw erop. Dat gebeurde bij ruim een op
 *    de vijf offertes met een aanbetaling van 100%.
 *
 * Over de btw zelf: bij een vooruitbetaling is de btw verschuldigd op het
 * moment dat het geld binnenkomt. De aanbetalingsfactuur vermeldt hem dus,
 * en de eindfactuur rekent alleen nog over het restant.
 */
/**
 * Van een bedrag inclusief btw: welk deel daarvan is het bedrag zonder btw?
 *
 * Niet terugrekenen met x100/121, maar hetzelfde deel nemen van het
 * offertebedrag zonder btw. Zo komt er bij het hele bedrag precies het hele
 * offertebedrag uit, en bij een deel een deel dat daarmee klopt. Zowel de
 * aanbetaling als de eindafrekening gebruikt deze regel, want anders kunnen
 * die twee onderling een cent gaan schelen.
 */
function deelZonderBtw(t, inclDeelCent) {
  if (t.inclCent <= 0) return 0;
  return Math.round((t.exclCent * inclDeelCent) / t.inclCent);
}

export function aanbetaling(regels = [], inst = STANDAARD_INSTELLINGEN, percentage, kortingExclCent = 0) {
  const t = totalen(regels, inst, kortingExclCent);
  const pct = Math.min(100, Math.max(0, Number(
    percentage ?? inst.aanbetalingPct ?? STANDAARD_INSTELLINGEN.aanbetalingPct
  ) || 0));

  const inclCent = Math.round((t.inclCent * pct) / 100);
  /* Hetzelfde deel van het offertebedrag zonder btw — zie punt 3 hierboven.
     Bij 100% komt er dan precies het offertebedrag uit, met precies de btw
     die op de offerte staat. eindafrekening() rekent met dezelfde regel,
     zodat de twee facturen onderling ook kloppen. */
  const exclCent = deelZonderBtw(t, inclCent);

  return {
    pct,
    inclCent,
    exclCent,
    btwCent: inclCent - exclCent,
    restInclCent: t.inclCent - inclCent,
    totaalInclCent: t.inclCent,
    totaalExclCent: t.exclCent,
  };
}

/**
 * EEN KORTING LEZEN ZOALS JUSTUS HEM INTIKT.
 *
 *   "50"     vijftig euro korting
 *   "50,-"   ook vijftig euro
 *   "10%"    tien procent van het offertebedrag
 *
 * Een bedrag typt hij in de maat die de klant op de offerte ziet: inclusief
 * btw bij een particulier, exclusief bij een bedrijf. Binnen de app rekent
 * alles exclusief btw, dus daar zetten we het hier naartoe om. Zou je dat
 * niet doen, dan geeft "50 euro korting" een particulier € 60,50 korting en
 * loop je 21% mis op elke korting die je geeft.
 *
 * Een percentage gaat altijd over het bedrag zonder btw — dat maakt niet uit,
 * want een percentage van het geheel is hetzelfde percentage van elk deel.
 */
export function kortingNaarExcl(invoer, exclCent, zakelijk = false, btwPct = BTW_PCT) {
  const tekst = String(invoer ?? '').trim();
  if (!tekst) return 0;

  if (tekst.includes('%')) {
    const pct = Number(tekst.replace('%', '').replace(',', '.').trim());
    if (!Number.isFinite(pct) || pct <= 0) return 0;
    return Math.min(exclCent, Math.round((exclCent * Math.min(100, pct)) / 100));
  }

  const bedrag = naarCent(tekst);
  if (bedrag <= 0) return 0;
  const excl = zakelijk ? bedrag : Math.round((bedrag * 100) / (100 + btwPct));
  return Math.min(exclCent, excl);
}

/**
 * WAT DE KLANT GEOFFREERD KREEG, NAAST WAT DE OFFERTE NU KOST.
 *
 * WAAROM DIT BESTAAT
 * Een offerte bewaart de inkoopprijs, de marge en de uren — niet het bedrag.
 * Dat wordt elke keer opnieuw uitgerekend. Gaat het uurtarief daarna omhoog,
 * of pas je een regel aan, dan verandert daarmee het bedrag van een offerte
 * die de klant al aanvaard heeft.
 *
 * Nagerekend: offerte aanvaard voor € 1.661,84, 30% aanbetaald (€ 498,55),
 * daarna het uurtarief van € 116,00 naar € 135,00. De eindfactuur werd
 * € 1.232,26, samen met de aanbetaling € 1.730,81 — € 68,97 meer dan de klant
 * heeft aanvaard, zonder dat iets er iets over zei.
 *
 * Zijn eigen voorwaarden zeggen het tegenovergestelde, bij Prijzen en betaling:
 * "Voor een aanvaarde offerte geldt de prijs uit die offerte, ook als de prijzen
 * op de website daarna wijzigen."
 *
 * HOE
 * Bij het versturen legt de app vast welk bedrag er op de pdf stond. Deze
 * functie zet dat naast het bedrag van nu. Komt er niets uit, dan is er niets
 * aan de hand: de offerte is nooit verstuurd, of hij kost nog hetzelfde.
 *
 * Blokkeren doet de app niet. Is de klus gróter geworden, dan hoort het
 * bedrag juist te verschillen — maar dan weet je het, en niet pas als de klant
 * belt.
 */
export function geoffreerdVerschil(offerte, inst = STANDAARD_INSTELLINGEN) {
  const geoffreerd = Math.round(Number(offerte?.geoffreerdInclCent) || 0);
  if (!Number.isFinite(geoffreerd) || geoffreerd <= 0) return null;
  const nu = totalen(offerte?.regels || [], inst, offerte?.kortingExclCent || 0).inclCent;
  if (nu === geoffreerd) return null;
  return {
    geoffreerdInclCent: geoffreerd,
    nuInclCent: nu,
    verschilCent: nu - geoffreerd,
    geoffreerdOp: typeof offerte?.geoffreerdOp === 'string' ? offerte.geoffreerdOp : '',
  };
}

/**
 * WELKE OFFERTES VAN BEDRAG VERANDEREN ALS JE EEN INSTELLING AANPAST.
 *
 * WAAROM DIT BESTAAT
 * Een offerteregel bewaart de inkoopprijs, de marge en de montage-uren — niet
 * het bedrag. Het bedrag wordt elke keer opnieuw uitgerekend met het uurtarief
 * en de marge die op dat moment in Instellingen staan. Verander je die, dan
 * verandert het bedrag van álle offertes mee, ook die al bij een klant liggen.
 *
 * Nagespeeld in de app zelf: een offerte van € 1.661,84 met drie montage-uren,
 * al verstuurd. Uurtarief van € 116,00 naar € 135,00 gezet, dezelfde offerte
 * opnieuw als pdf gemaakt: € 1.730,81. Hetzelfde offertenummer, een ander
 * bedrag dan de klant heeft gekregen.
 *
 * Dat is precies wat er op 1 januari gebeurt als het uurtarief omhoog gaat.
 *
 * WAT DEZE FUNCTIE DOET — EN WAT NIET
 * Hij rekent uit welke offertes verschuiven en met hoeveel, zodat de app het
 * kan zéggen voordat je het pas merkt als de offerte al opnieuw de deur uit
 * is. Hij verandert niets aan de offertes zelf: of een verstuurde offerte zijn
 * oude prijs moet houden is een beslissing over de boekhouding, en die is aan
 * Justus.
 *
 * Alleen offertes die al de deur uit zijn tellen mee. Een concept is nog van
 * jou; daar hoort een nieuw tarief gewoon in te gelden.
 */
export function verschovenOffertes(offertes = [], oudeInst = {}, nieuweInst = {}) {
  const uit = [];
  for (const o of Array.isArray(offertes) ? offertes : []) {
    if (!o || !o.status || o.status === 'concept' || o.status === 'afgewezen') continue;
    const korting = o.kortingExclCent || 0;
    const voor = totalen(o.regels || [], oudeInst, korting).inclCent;
    const na = totalen(o.regels || [], nieuweInst, korting).inclCent;
    if (voor === na) continue;
    uit.push({
      nummer: nummerOfNiets(o.nummer),
      wie: tekstOfNiets(o.klant?.bedrijf) || tekstOfNiets(o.klant?.naam) || 'zonder naam',
      status: o.status,
      voorCent: voor,
      naCent: na,
      verschilCent: na - voor,
    });
  }
  /* Het grootste verschil bovenaan: dat is degene waar je iets van merkt. */
  return uit.sort((a, b) => Math.abs(b.verschilCent) - Math.abs(a.verschilCent));
}

/**
 * WAT ER OP DEZE OFFERTE AL AAN AANBETALINGEN IS GEFACTUREERD.
 *
 * WAAROM DIT NIET UIT offerte.factuur KOMT
 * Daar staat maar één aanbetaling in, en wel de laatste: een tweede
 * aanbetalingsfactuur overschrijft de eerste. De eindfactuur trok daardoor
 * alleen die laatste eraf.
 *
 * Nagespeeld in de app zelf, met een offerte van € 1.210,00: eerst 30%
 * gefactureerd (€ 363,00, factuur 2026-F001), daarna 20% (€ 242,00, factuur
 * 2026-F002). In de opslag stonden allebei die facturen netjes in
 * offerte.facturen, maar offerte.factuur hield alleen F002 over. De eindfactuur
 * zou dus € 1.210,00 min € 242,00 = € 968,00 vragen, terwijl de klant al
 * € 605,00 had overgemaakt en er nog € 605,00 openstond. De klant kreeg
 * € 363,00 te veel in rekening gebracht — precies de eerste aanbetaling — en
 * nergens stond een waarschuwing.
 *
 * Dus: optellen wat er in offerte.facturen aan aanbetalingen staat. Opslag van
 * vóór die lijst heeft alleen offerte.factuur; die blijft het vangnet.
 */
export function alBetaaldVan(offerte) {
  const lijst = Array.isArray(offerte?.facturen) ? offerte.facturen : [];
  const aanbetalingen = lijst.filter((f) => f && f.soort === 'aanbetaling');

  if (aanbetalingen.length) {
    return {
      inclCent: aanbetalingen.reduce((som, f) => som + (Math.round(Number(f.inclCent) || 0)), 0),
      nummers: aanbetalingen.map((f) => nummerOfNiets(f.nummer)).filter(Boolean),
    };
  }

  /* Oudere opslag: daar stond alleen de laatste aanbetaling los bewaard. */
  const los = offerte?.factuur;
  if (los) {
    return {
      inclCent: Math.round(Number(los.inclCent) || 0),
      nummers: [nummerOfNiets(los.nummer)].filter(Boolean),
    };
  }
  return { inclCent: 0, nummers: [] };
}

/**
 * WELKE EINDFACTUREN ER VOOR DEZE OFFERTE AL DE DEUR UIT ZIJN.
 *
 * Een aanbetaling mag twee keer: eerst voor de onderdelen, later nog eens.
 * Een eindfactuur hoort maar één keer te gaan. Toch kon dat, en niets zei er
 * iets over.
 *
 * Nagespeeld in de app zelf, op een offerte van € 1.210,00: 30% aanbetaald
 * (€ 363,00) en daarna twee keer op Eindfactuur getikt. Er gingen twee
 * facturen de deur uit, 2026-F002 en 2026-F003, allebei van € 847,00. Samen
 * met de aanbetaling was er € 2.057,00 gefactureerd op een klus van
 * € 1.210,00. Op het scherm stond allebei de keren hetzelfde bedrag; de app
 * wist niet dat de eerste al weg was.
 *
 * Dat gebeurt makkelijk: het deelvenster gaat dicht zonder te versturen, de
 * klant zegt dat hij niets heeft gekregen, of je tikt hem weken later uit
 * gewoonte nog eens aan.
 *
 * Blokkeren doen we niet — is de klus na de eindfactuur groter geworden, dan
 * is een tweede factuur juist terecht. Maar de app zegt nu wél wat er al weg
 * is, met de nummers en de bedragen erbij, zodat je het ziet voordat hij
 * gaat. Dezelfde keuze als bij een factuur zonder adres.
 */
export function alGefactureerdVan(offerte) {
  const lijst = Array.isArray(offerte?.facturen) ? offerte.facturen : [];
  const eindfacturen = lijst.filter((f) => f && (f.soort === 'eind' || f.soort === 'volledig'));
  return {
    inclCent: eindfacturen.reduce((som, f) => som + Math.round(Number(f.inclCent) || 0), 0),
    nummers: eindfacturen.map((f) => nummerOfNiets(f.nummer)).filter(Boolean),
  };
}

/**
 * DE EINDAFREKENING — wat er na de aanbetaling nog open staat.
 *
 * Op de aanbetalingsfactuur staat met zoveel woorden: "het restant wordt
 * gefactureerd bij oplevering". Dat restant moet dan wel kloppen met wat er
 * al betaald is, tot de cent, anders krijg je een klant aan de lijn met twee
 * papieren naast elkaar.
 *
 * Daarom trekken we ook hier af in plaats van opnieuw uit te rekenen: het
 * reeds betaalde bedrag gaat er in zijn geheel af, en de btw over het restant
 * is de totale btw min de btw die al op de aanbetalingsfactuur stond.
 *
 * `reedsBetaaldInclCent` is nul bij een klus zonder aanbetaling. Dan is dit
 * gewoon de hele factuur.
 */
export function eindafrekening(
  regels = [], inst = STANDAARD_INSTELLINGEN, kortingExclCent = 0, reedsBetaaldInclCent = 0
) {
  const t = totalen(regels, inst, kortingExclCent);

  /**
   * WAT ER AL BETAALD IS, EN WAT ERVAN AFGETROKKEN KAN WORDEN.
   *
   * Dat zijn niet altijd dezelfde twee bedragen. Wordt de klus na de
   * aanbetaling kleiner — de klant ziet af van de subwoofer, of er gaat een
   * goedkopere speaker in omdat de bestelde niet leverbaar is — dan is er meer
   * aanbetaald dan de klus nu kost.
   *
   * Aftrekken doen we dan tot nul en niet verder: een negatieve eindfactuur
   * bestaat niet. Maar het bedrag dat de klant écht heeft overgemaakt blijft
   * apart staan. Hier werd alleen het afgeknipte bedrag teruggegeven, en dat
   * zette de eindfactuur op papier naast het nummer van de aanbetalingsfactuur:
   * "Al betaald (factuur 2026-F001)  -€ 363,00", terwijl die factuur € 450,00
   * was. Dat is een onjuiste mededeling over een factuur die de klant al heeft
   * liggen, en het verzweeg dat hij € 87,00 terugkrijgt.
   *
   * Nagespeeld met een offerte die van € 450,00 naar € 363,00 ging.
   */
  const betaaldEchtIncl = Math.max(0, Math.round(Number(reedsBetaaldInclCent) || 0));
  const betaaldIncl = Math.min(t.inclCent, betaaldEchtIncl);
  const terugIncl = betaaldEchtIncl - betaaldIncl;
  /* Dezelfde regel als in aanbetaling(): hetzelfde deel van het bedrag zonder
     btw. Hier stond x100/121, en daardoor hield de eindfactuur bij een
     aanbetaling van 100% een cent zonder btw over met -€ 0,01 btw erbij. */
  const betaaldExcl = deelZonderBtw(t, betaaldIncl);

  const teBetalenIncl = t.inclCent - betaaldIncl;
  const teBetalenExcl = t.exclCent - betaaldExcl;

  return {
    totaalExclCent: t.exclCent,
    totaalBtwCent: t.btwCent,
    totaalInclCent: t.inclCent,
    kortingExclCent: t.kortingExclCent,
    kortingInclCent: t.kortingInclCent,
    reedsBetaaldInclCent: betaaldIncl,
    reedsBetaaldExclCent: betaaldExcl,
    reedsBetaaldBtwCent: betaaldIncl - betaaldExcl,
    /* Wat de klant werkelijk heeft overgemaakt, en wat daarvan te veel was.
       Bij een gewone eindfactuur is dat hetzelfde bedrag en nul terug. */
    betaaldInclCent: betaaldEchtIncl,
    terugTeBetalenInclCent: terugIncl,
    teBetalenExclCent: teBetalenExcl,
    teBetalenBtwCent: teBetalenIncl - teBetalenExcl,
    teBetalenInclCent: teBetalenIncl,
  };
}

/**
 * Het factuurnummer: 2026-F014.
 *
 * De F zit ertussen zodat een factuur nooit te verwarren is met een offerte
 * van hetzelfde nummer — op papier niet, en in je boekhouding niet.
 */
export function factuurnummer(volgnummer, datum = new Date()) {
  const n = Math.max(1, Math.round(Number(volgnummer) || 1));
  return `${datum.getFullYear()}-F${String(n).padStart(3, '0')}`;
}

/**
 * IS HET JAAR OMGEGAAN SINDS HET LAATSTE NUMMER DAT DE DEUR UIT GING?
 *
 * WAAROM DIT ER IS
 *
 * Het nummer begint met het jaartal, maar de teller loopt gewoon door. Was de
 * laatste offerte van 2026 dus 2026-014, dan wordt de eerste van 2027 niet
 * 2027-001 maar 2027-015. Dat is niet fout — een doorlopende reeks mag — maar
 * het is wel een keuze, en die keuze werd nergens zichtbaar gemaakt. Je zag
 * het pas als de offerte al bij de klant lag, met een reeks 2027-001 tot en
 * met 2027-014 die nooit heeft bestaan.
 *
 * De teller met de hand op 1 zetten werkt gewoon: het vangnet dat dubbele
 * nummers overslaat kijkt naar de nummers die al vergeven zijn, en die staan
 * allemaal nog in het vorige jaar. Deze functie zegt alleen DÁT er iets te
 * kiezen valt en wat de uitkomst van allebei is. Hij kiest niets zelf: hoe
 * Justus zijn boekhouding nummert is niet aan de app.
 *
 * Geeft null zodra er niets te melden is — geen nummers vergeven, of het
 * laatste nummer is gewoon van dit jaar.
 */
export function jaarwissel(staat = {}, vandaag = new Date()) {
  const jaarNu = new Date(vandaag).getFullYear();
  if (!Number.isFinite(jaarNu)) return null;

  const offertes = Array.isArray(staat.offertes) ? staat.offertes : [];
  let laatsteOfferte = null;
  let laatsteFactuur = null;

  /* Het hoogste nummer per soort, op jaar en dan op volgnummer. */
  const hoger = (a, b) => (!a || b.jaar > a.jaar || (b.jaar === a.jaar && b.nr > a.nr) ? b : a);

  for (const o of offertes) {
    const m = /^(\d{4})-(\d{3})$/.exec(String(o?.nummer ?? ''));
    if (m) laatsteOfferte = hoger(laatsteOfferte, { jaar: +m[1], nr: +m[2], nummer: m[0] });

    /* Facturen staan in een lijst; in oudere opslag stond er één los veld. */
    const facturen = [...(Array.isArray(o?.facturen) ? o.facturen : []), o?.factuur];
    for (const f of facturen) {
      const mf = /^(\d{4})-F(\d{3})$/.exec(String(f?.nummer ?? ''));
      if (mf) laatsteFactuur = hoger(laatsteFactuur, { jaar: +mf[1], nr: +mf[2], nummer: mf[0] });
    }
  }

  const jaren = [laatsteOfferte?.jaar, laatsteFactuur?.jaar].filter(Number.isFinite);
  if (!jaren.length) return null;

  const vorigJaar = Math.max(...jaren);
  if (vorigJaar >= jaarNu) return null;

  const tellerOfferte = Math.max(1, Math.round(Number(staat.instellingen?.volgnummer) || 1));
  const tellerFactuur = Math.max(1, Math.round(Number(staat.instellingen?.factuurVolgnummer) || 1));

  return {
    vorigJaar,
    jaarNu,
    laatsteOfferte: laatsteOfferte?.nummer ?? null,
    laatsteFactuur: laatsteFactuur?.nummer ?? null,
    /* Wat eruit komt als je niets doet, en wat eruit komt als je 1 invult. */
    volgendeOfferte: offertenummer(tellerOfferte, vandaag),
    volgendeFactuur: factuurnummer(tellerFactuur, vandaag),
    bijTellerEen: {
      offerte: offertenummer(1, vandaag),
      factuur: factuurnummer(1, vandaag),
    },
  };
}

/**
 * Tekst uit de opslag, of niets.
 *
 * WAAROM DIT NODIG IS NAAST `|| 'iets anders'`
 * De documenten vangen een leeg veld al netjes op: `regel.omschrijving ||
 * 'Werkzaamheden'`, en de klantgegevens gaan door `.filter(Boolean)` zodat een
 * lege regel wegvalt. Maar allebei die vangnetten kijken alleen of er íéts
 * staat, en een object is íéts. Staat er door een met de hand aangepast of
 * teruggezet bestand een object in zo'n veld, dan slaat het vangnet over en
 * maakt String() er "[object Object]" van — op de offerte, de werkbon, de
 * factuur en het herroepingsformulier.
 *
 * Nagemeten: van 68 documenten uit zeventien soorten rare invoer kwamen er
 * acht met "[object Object]" op papier. Met deze functie ervoor valt het veld
 * leeg, en doet het vangnet dat er al was gewoon zijn werk: er staat weer
 * "Werkzaamheden" in plaats van "[object Object]".
 *
 * Een getal mag wel: dat is leesbare tekst (een jaartal, een aantal).
 */
export function tekstOfNiets(waarde) {
  if (typeof waarde === 'string') return waarde;
  if (typeof waarde === 'number') return Number.isFinite(waarde) ? String(waarde) : '';
  return '';
}

/**
 * HET NUMMER VAN EEN OFFERTE OF FACTUUR, OF NIETS.
 *
 * Hier stond overal gewoon `Nr. ${nummer}` in de documenten. Ontbreekt het
 * nummer, dan maakt JavaScript daar de letterlijke tekst "Nr. undefined" van,
 * en die kwam zo op papier terecht — boven aan de offerte, op de werkbon, en
 * in de regel "Aanbetaling 30% op offerte undefined" op de factuur.
 *
 * Uit de app zelf komt altijd een nummer: elke nieuwe offerte krijgt er een
 * voordat je hem kunt openen. Maar het opschonen bij het laden garandeert het
 * niet, dus een teruggezette reservekopie of een bestand dat met de hand is
 * aangepast kan een offerte zonder nummer bevatten. En dan gaat er een
 * document de deur uit met "undefined" erop.
 *
 * Dat de datum dit al wel had (datumNl geeft niets terug bij een kapotte
 * datum, geen "Invalid Date") en het nummer niet, is precies waarom dit hier
 * nu staat: één regel, op één plek, voor allebei.
 *
 * Liever niets dan rommel: een document zonder nummer is al een probleem,
 * maar "Nr. undefined" is er een dat de klant ziet.
 */
export function nummerOfNiets(nummer) {
  /* Een object of een lijst wordt met String() "[object Object]", en dát
     stond dan boven aan de offerte. Alleen tekst en getallen zijn nummers. */
  if (nummer !== null && nummer !== undefined
      && typeof nummer !== 'string' && typeof nummer !== 'number') return '';
  const tekst = String(nummer ?? '').trim();
  /* De tekst "undefined" kan ook écht in de opslag staan, als hij ooit ergens
     met String() is vastgelegd. Die telt hier dus ook als geen nummer. */
  if (!tekst || tekst === 'undefined' || tekst === 'null') return '';
  return tekst;
}

/** Datum als 15-09-2026 — hoe iedereen in Nederland hem leest. */
export function datumNl(datum = new Date()) {
  const d = new Date(datum);
  /* Liever niets dan "NaN-NaN-NaN" op een offerte die naar een klant gaat.
     Dat gebeurt zodra er ergens een datum ontbreekt of verkeerd doorkomt. */
  if (Number.isNaN(d.getTime())) return '';
  return [
    String(d.getDate()).padStart(2, '0'),
    String(d.getMonth() + 1).padStart(2, '0'),
    d.getFullYear(),
  ].join('-');
}

/**
 * DATUM ALS 2026-09-15 — ZOALS EEN DATUMVELD EN EEN BESTANDSNAAM HEM WILLEN.
 *
 * Dit lijkt hetzelfde als `datum.toISOString().slice(0, 10)`, en dat is het
 * niet. toISOString() rekent in Greenwich, en hier is het een of twee uur
 * later. Tussen middernacht en één uur 's nachts (in de zomer twee) geeft die
 * truc dus de dag ervóór.
 *
 * In deze map is dat al twee keer eerder misgegaan, allebei met een
 * bestandsnaam: een reservekopie die een dag ouder heette dan hij was, en een
 * agendabestand voor een luistersessie op 7 oktober dat
 * "luistersessie-2026-10-06" heette. Op de derde plek stond het nog, en daar
 * was het erger dan een bestandsnaam: een nieuw meetrapport begon met
 * `new Date().toISOString().slice(0, 10)` als datum, en die datum staat op het
 * blad dat de klant meekrijgt. Nagerekend over een etmaal in Amsterdam: één
 * uur van de 24 zette de verkeerde dag op het rapport, in de zomer twee.
 *
 * Daarom staat het nu één keer hier, uit de plaatselijke onderdelen.
 */
export function datumVeld(datum = new Date()) {
  const d = new Date(datum);
  if (Number.isNaN(d.getTime())) return '';
  const twee = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${twee(d.getMonth() + 1)}-${twee(d.getDate())}`;
}

/** De datum waarop de offerte verloopt. */
export function geldigTot(datum, dagen) {
  const d = new Date(datum);
  d.setDate(d.getDate() + (Math.round(Number(dagen)) || 0));
  return d;
}
