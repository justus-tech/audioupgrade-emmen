/**
 * DE AGENDA — wanneer staat wat, en wanneer moet er besteld zijn.
 *
 * WAAROM DIT BESTAAT
 * Een inbouw gaat niet mis op de dag zelf. Hij gaat mis twee weken eerder,
 * toen de onderdelen nog niet besteld waren. Deze module rekent per klus drie
 * datums uit en zet ze op een rij:
 *
 *   de inbouwdatum        wanneer de auto op de brug staat
 *   bestel uiterlijk      de laatste dag dat je de onderdelen kunt bestellen
 *                         en ze op tijd binnen zijn
 *   de herinneringen      een week en een dag van tevoren
 *
 * OVER DE MELDINGEN — LEES DIT
 * Deze app kan je géén melding sturen als hij dichtstaat. Daar is een server
 * voor nodig en die is er niet: dit is een website zonder achterkant. Wat wél
 * werkt, en beter werkt, is de agenda die al op je telefoon staat. De app
 * maakt een agendabestand (.ics) met de afspraak én de wekkers erin. Dat zet
 * je één keer in je eigen agenda, en dan piept je telefoon een week en een
 * dag van tevoren — ook als Headroom dicht staat, ook zonder internet.
 *
 * Open je Headroom zelf, dan zie je bovenaan de agenda wat eraan komt.
 */
import { datumNl, totalen, getalOfNiets, nummerOfNiets} from './rekenen.js';
import { ADRES } from '../../data/site.js';
import { autoNaam } from './autos.js';
import { formatteerKenteken } from '../match.js';

/** Statussen waarbij de aanbetaling binnen is en je dus mag bestellen. */
const BETAALD = ['aanbetaald', 'gefactureerd', 'betaald'];

/**
 * Een datum zonder tijd, zodat "hoeveel dagen nog" op hele dagen uitkomt.
 *
 * "2026-10-05" wordt met opzet stuk voor stuk uit elkaar gehaald in plaats
 * van aan new Date() gegeven. Die leest zo'n datum namelijk als middernacht
 * in Greenwich, en dan wordt het in een tijdzone links van ons de dag ervóór.
 * Een inbouwdatum die een dag verschuift omdat je op vakantie bent is precies
 * het soort fout dat je pas merkt als de klant voor een dichte deur staat.
 */
export function opMiddernacht(waarde) {
  if (waarde instanceof Date) {
    const d = new Date(waarde);
    if (Number.isNaN(d.getTime())) return null;
    d.setHours(0, 0, 0, 0);
    return d;
  }
  const tekst = String(waarde || '').trim();
  const m = tekst.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
  const d = new Date(tekst);
  if (Number.isNaN(d.getTime())) return null;
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * Hoeveel hele dagen er tussen twee datums zitten.
 *
 * Via middernacht en niet via het aantal milliseconden gedeeld door een dag:
 * twee keer per jaar duurt een dag 23 of 25 uur, en dan komt zo'n deling er
 * een dag naast te zitten.
 */
export function dagenTussen(van, tot) {
  const a = opMiddernacht(van);
  const b = opMiddernacht(tot);
  if (!a || !b) return null;
  return Math.round((b - a) / 86400000);
}

/** De dag waarop de onderdelen uiterlijk besteld moeten zijn. */
export function bestelUiterlijk(inbouwdatum, bestelDagen = 14) {
  const d = opMiddernacht(inbouwdatum);
  if (!d) return null;
  d.setDate(d.getDate() - (Math.round(Number(bestelDagen)) || 0));
  return d;
}

/** 'over 3 dagen', 'morgen', 'vandaag', '2 dagen geleden'. */
export function hoeLangNog(dagen) {
  if (dagen === null) return '';
  if (dagen === 0) return 'vandaag';
  if (dagen === 1) return 'morgen';
  if (dagen === -1) return 'gisteren';
  if (dagen > 0) return `over ${dagen} dagen`;
  return `${-dagen} dagen geleden`;
}

/**
 * Eén klus met alles erbij gerekend.
 *
 * `bestellen` is het enige veld waar iets in zit dat geen datum is, en dat
 * met opzet: dit is het veld waar Justus op moet kijken.
 *
 *   'wacht'     de aanbetaling is nog niet binnen — nog niet bestellen
 *   'nu'        besteld moet worden, vandaag of eerder had gemoeten
 *   'straks'    de aanbetaling is binnen, bestellen kan nog even wachten
 *   'te-laat'   de besteldag is voorbij en er is nog niet betaald
 *   'gedaan'    de inbouwdag is geweest
 */
export function agendaItem(offerte, inst = {}, vandaag = new Date()) {
  const datum = opMiddernacht(offerte.inbouwdatum);
  if (!datum) return null;

  /**
   * NUL BESTELDAGEN IS EEN KEUZE, GEEN LEEG VELD.
   *
   * Hier stond `Math.round(Number(inst.bestelDagen)) || 14`. Die `||` kijkt
   * niet of er een getal staat maar of het getal waar is, en 0 is dat niet.
   * Zet je de instelling dus op 0 — "ik bestel op de dag zelf", wat kan als je
   * het op voorraad hebt — dan werd dat stil 14.
   *
   * Nagespeeld met een inbouw op 6 december en de instelling op 0: de agenda
   * zette "uiterlijk bestellen" op 22 november en meldde "nu bestellen", net
   * als bij 14 dagen. Dat is twee weken te vroeg, en zodra die dag voorbij is
   * zet de agenda de klus op "te laat" terwijl er niets te laat is.
   *
   * getalOfNiets() is hier het juiste gereedschap: dat zegt "ik kon er geen
   * getal in lezen" en laat een 0 die er bewust staat staan. Dezelfde keuze
   * als bij het btw-tarief in rekenen.js.
   */
  const gelezen = getalOfNiets(inst.bestelDagen);
  const bestelDagen = gelezen === null ? 14 : Math.max(0, Math.round(gelezen));
  const besteldag = bestelUiterlijk(datum, bestelDagen);
  const dagen = dagenTussen(vandaag, datum);
  const bestelDagenTot = dagenTussen(vandaag, besteldag);
  const aanbetaald = BETAALD.includes(offerte.status);

  let bestellen;
  if (dagen < 0) bestellen = 'gedaan';
  else if (offerte.besteld) bestellen = 'gedaan';
  else if (!aanbetaald && bestelDagenTot <= 0) bestellen = 'te-laat';
  else if (!aanbetaald) bestellen = 'wacht';
  else if (bestelDagenTot <= 0) bestellen = 'nu';
  else bestellen = 'straks';

  return {
    nummer: offerte.nummer,
    /* Het kenmerk dat nergens anders voorkomt. Dat is nodig voor de UID van
       een agenda-afspraak als het offertenummer ontbreekt — zie icsVoorKlus. */
    id: offerte.id,
    wie: offerte.klant?.bedrijf || offerte.klant?.naam || 'zonder naam',
    telefoon: offerte.klant?.telefoon || '',
    auto: autoNaam(offerte.auto?.merk, offerte.auto?.model),
    /* Met streepjes, zoals het op de plaat staat. In de agenda staan klussen
       en luistersessies door elkaar, en de luistersessie deed dit al: zonder
       deze regel stond er in dezelfde lijst XX99XX onder XX-99-XX. */
    kenteken: formatteerKenteken(offerte.auto?.kenteken || '', offerte.auto?.bouwjaar),
    status: offerte.status || 'concept',
    datum,
    tijd: offerte.inbouwtijd || '09:00',
    /* Hoeveel uur werk er in de offerte staat. De agenda-afspraak rekent
       hiermee uit hoe lang de auto er staat. */
    uren: totalen(offerte.regels || [], inst).urenTotaal,
    dagen,
    hoeLang: hoeLangNog(dagen),
    besteldag,
    bestelDagenTot,
    aanbetaald,
    bestellen,
  };
}

/** Alle klussen met een datum, de eerstvolgende bovenaan. */
export function agenda(offertes = [], inst = {}, vandaag = new Date()) {
  return offertes
    .map((o) => agendaItem(o, inst, vandaag))
    .filter(Boolean)
    .sort((a, b) => a.datum - b.datum);
}

/**
 * DAGEN WAAROP ER MEER STAAT DAN ERIN PAST.
 *
 * De app plande twee klussen op dezelfde dag zonder er iets van te zeggen.
 * Nagespeeld met vier offertes: een klus van zestien uur op vrijdag (die loopt
 * door tot zaterdag) met daarnaast een klus van vier uur op diezelfde
 * zaterdag, en op dinsdag een klus van acht uur naast een van twee uur. Twee
 * echte botsingen, en in de agenda stond alleen netjes onder elkaar wanneer
 * elke klus begint.
 *
 * Dat tweede geval — acht en twee uur op een dag — kon al voordat klussen
 * meerdere dagen gingen beslaan. Het eerste is er sindsdien bij gekomen.
 *
 * WAAROM UREN EN NIET "ZELFDE DAG"
 * Twee klussen van twee uur op een dag is geen probleem maar een goed
 * ingedeelde ochtend en middag. Een melding bij elke tweede klus zou dus
 * zeuren zijn, en een melding waar je overheen leest is geen melding meer.
 * Daarom telt deze functie de uren per dag en zegt hij alleen iets als het
 * niet past.
 *
 * Een werkdag is hier acht uur, dezelfde aanname als werkBlok(). De
 * openingstijden zijn er bewust niet in verwerkt: die gaan over wanneer een
 * klant langs kan komen, niet over hoe lang Justus in de werkplaats staat.
 */
export function urenVanItem(item = {}, dagUren = 8) {
  /**
   * EEN LUISTERSESSIE IS GEEN WERKDAG.
   *
   * Dit ging mis zodra de melding er stond. Een inbouw weet zijn duur in uren,
   * een luistersessie in minuten — en die laatste heeft dus geen `uren`-veld.
   * De terugval "weet ik niet, reken een werkdag" pakte dat op, en dan telde
   * een gesprek van drie kwartier voor acht uur mee.
   *
   * Nagespeeld: twee luistersessies op een dag zijn samen anderhalf uur, maar
   * de app meldde zestien uur. En een klus van vier uur met een luistersessie
   * erbij is vier uur drie kwartier; de app maakte er twaalf uur van en zette
   * er een waarschuwing bij. Precies het zeuren dat deze melding niet mag
   * doen.
   *
   * Nu geldt de terugval alleen waar de duur echt onbekend is: een inbouw
   * zonder uren in de offerte.
   */
  if (Number(item.duurMinuten) > 0) return Number(item.duurMinuten) / 60;
  const uren = Math.max(0, Number(item.uren) || 0);
  return uren > 0 ? uren : Math.max(1, Number(dagUren) || 8);
}

export function drukkeDagen(klussen = [], { dagUren = 8 } = {}) {
  const perDag = Math.max(1, Number(dagUren) || 8);
  /* Per dag: hoeveel uur erop staat en welke klussen dat zijn. */
  const dagen = new Map();

  for (const klus of klussen) {
    if (!klus || !klus.datum) continue;
    const totaal = urenVanItem(klus, perDag);
    const blok = werkBlok(klus.datum, klus.tijd, totaal, { dagUren: perDag });

    const dag = opMiddernacht(klus.datum);
    let over = totaal;
    let eerste = true;
    while (dag && over > 0 && dag <= blok.eindDatum) {
      /**
       * Zondag slaat hij over, want dan is de werkplaats dicht — behalve als
       * de klus zelf op een zondag begint. Dat laat werkBlok() ook staan: die
       * dag heeft Justus zelf gekozen, en dan is het niet aan deze rekensom om
       * te zeggen dat hij niet bestaat.
       *
       * Zonder die uitzondering verdwenen de uren van een zondagklus uit de
       * telling. Dat kwam aan het licht doordat een test omviel zodra de datum
       * erin op een weekend viel: de ene dag meldde hij de botsing, de andere
       * dag niet.
       */
      if (eerste || dag.getDay() !== 0) {
        const sleutel = dag.toISOString().slice(0, 10);
        const bestaand = dagen.get(sleutel) || { datum: new Date(dag), uren: 0, klussen: [] };
        const vandaag = Math.min(perDag, over);
        bestaand.uren += vandaag;
        bestaand.klussen.push({ nummer: klus.nummer, wie: klus.wie, uren: vandaag });
        dagen.set(sleutel, bestaand);
        over -= vandaag;
      }
      eerste = false;
      dag.setDate(dag.getDate() + 1);
    }
  }

  /* Afronden op twee decimalen: optellen van kwartieren geeft anders
     8.749999999999998, en dat wil je nergens zien staan. */
  const rond = (n) => Math.round(n * 100) / 100;
  return [...dagen.values()]
    .map((d) => ({ ...d, uren: rond(d.uren), klussen: d.klussen.map((k) => ({ ...k, uren: rond(k.uren) })) }))
    .filter((d) => d.uren > perDag && d.klussen.length > 1)
    .sort((a, b) => a.datum - b.datum);
}

/* ================= HET AGENDABESTAND ================= */

/**
 * Tekst zoals een agendabestand hem wil hebben.
 *
 * Een komma, een puntkomma en een schuine streep naar links hebben in zo'n
 * bestand een eigen betekenis. Staat er een komma in een klantnaam en
 * ontsnapt die niet, dan houdt de agenda de helft van de regel over.
 */
export function icsTekst(tekst) {
  return String(tekst ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/**
 * Het moment waarop de afspraak is gemaakt, in de tijd van Greenwich.
 * Elk agendabestand moet dat veld hebben.
 */
export function icsNu(nu = new Date()) {
  const twee = (n) => String(n).padStart(2, '0');
  return (
    `${nu.getUTCFullYear()}${twee(nu.getUTCMonth() + 1)}${twee(nu.getUTCDate())}` +
    `T${twee(nu.getUTCHours())}${twee(nu.getUTCMinutes())}${twee(nu.getUTCSeconds())}Z`
  );
}

/**
 * Afspraken tot één agendabestand maken: met de omslag eromheen die elke
 * agenda verwacht, opgevouwen, en met wagenretouren aan het eind van de regel.
 */
export function icsBestand(afspraken) {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Audio Upgrade Emmen//Headroom//NL',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...afspraken,
    'END:VCALENDAR',
  ].flatMap(vouwOp).join('\r\n') + '\r\n';
}

/** Hoeveel octetten een teken inneemt. Beschikbaar in de browser én in node. */
const NAAR_OCTETTEN = new TextEncoder();
const octetten = (teken) => NAAR_OCTETTEN.encode(teken).length;

/**
 * Lange regels opvouwen.
 *
 * Een regel in een agendabestand mag niet langer zijn dan 75 OCTETTEN. Wat
 * eroverheen gaat komt op de volgende regel, met een spatie ervoor. Doe je
 * dat niet, dan weigeren sommige agenda's het hele bestand.
 *
 * OCTETTEN, NIET TEKENS — DAAR GING HET MIS
 * Hier werd op tekens geteld. Voor gewone letters is dat hetzelfde, maar een
 * é telt voor twee en de lange streep — voor drie. En juist die streep zet de
 * app zélf in elke samenvatting: "Inbouw Jan — Saab 9-3 · 92DJHG". Bij een
 * klant die Renée heet met een Citroën werd een regel van 73 tekens dus 79
 * octetten, en bij een regel vol accenten liep het op tot 138 — bijna het
 * dubbele van wat mag.
 *
 * Er wordt ook nooit midden in een teken geknipt: de lus loopt per teken, dus
 * een é of een emoji blijft heel. Knip je er wél doorheen, dan staat er in de
 * agenda van de klant een vraagteken in zijn eigen naam.
 */
export function vouwOp(regel) {
  const uit = [];
  /* 73 en niet 75: dat is de marge die deze app altijd al aanhield, en hij
     kost niets. Een vervolgregel begint met een spatie, dus daar blijft 72
     over voor de inhoud. */
  const RUIMTE = 73;
  let stuk = '';
  let breed = 0;
  for (const teken of String(regel)) {
    const n = octetten(teken);
    if (breed + n > RUIMTE) {
      uit.push(stuk);
      stuk = ' ';
      breed = 1;
    }
    stuk += teken;
    breed += n;
  }
  uit.push(stuk);
  return uit;
}

/**
 * Opgevouwen regels weer aan elkaar plakken.
 *
 * Precies wat een agenda-app zelf doet bij het inlezen. Staat hier zodat je
 * kunt controleren dat er na het opvouwen nog hetzelfde staat als ervoor.
 */
export function ontvouw(tekst) {
  return String(tekst).replace(/\r\n[ \t]/g, '');
}

/** 20260920T090000 — de tijd zoals hij op de klok staat, zonder tijdzone. */
export function icsStempel(datum, tijd = '09:00') {
  const [uur, min] = String(tijd).split(':');
  const d = opMiddernacht(datum);
  const twee = (n) => String(n).padStart(2, '0');
  return (
    `${d.getFullYear()}${twee(d.getMonth() + 1)}${twee(d.getDate())}` +
    `T${twee(Number(uur) || 0)}${twee(Number(min) || 0)}00`
  );
}

/**
 * RECHTSTREEKS IN GOOGLE AGENDA — zonder koppeling, zonder inloggen.
 *
 * WAAROM DIT NAAST HET AGENDABESTAND STAAT
 * Een .ics-bestand moet je downloaden en openen; op Android is dat een paar
 * tikken en soms landt hij in de verkeerde agenda. Deze link opent Google
 * Agenda met de afspraak al ingevuld — je controleert hem en drukt op
 * Opslaan. Eén tik, en het staat in dezelfde agenda die je al gebruikt.
 *
 * `ctz` is het belangrijkste veld hier. Zonder dat leest Google de tijd als
 * de tijdzone van het account, en dat is niet altijd de onze; met Europe/
 * Amsterdam staat negen uur ook echt om negen uur in zijn agenda.
 *
 * Dit werkt vandaag al. Om een afspraak later automatisch te laten meeschuiven
 * als je hem verzet, is een echte koppeling met Google nodig.
 */
export function googleAgendaLink({
  titel = '',
  datum,
  tijd = '09:00',
  eindDatum,
  eindTijd,
  uitleg = '',
  plaats = '',
} = {}) {
  const begin = icsStempel(datum, tijd);
  const eind = icsStempel(eindDatum || datum, eindTijd || tijd);
  const velden = new URLSearchParams({
    action: 'TEMPLATE',
    text: titel,
    dates: `${begin}/${eind}`,
    ctz: 'Europe/Amsterdam',
  });
  if (uitleg) velden.set('details', uitleg);
  if (plaats) velden.set('location', plaats);
  return `https://calendar.google.com/calendar/render?${velden.toString()}`;
}

/** De inbouw en de besteldag als twee links naar Google Agenda. */
export function googleLinksVoorKlus(item, { duurUren = null, voorbereiding = {} } = {}) {
  const wat = [item.auto, item.kenteken].filter(Boolean).join(' · ');
  const titel = `Inbouw ${item.wie}${wat ? ` — ${wat}` : ''}`;
  const blok = werkBlok(item.datum, item.tijd, duurUren ?? item.uren);
  const regels = (lijst) => [
    nummerOfNiets(item.nummer) ? `Offerte ${nummerOfNiets(item.nummer)}` : false,
    item.telefoon && `Tel. ${item.telefoon}`,
    '',
    ...lijst,
  ].filter((r) => r !== false && r !== undefined).join('\n');

  return {
    inbouw: {
      naam: 'Inbouw',
      url: googleAgendaLink({
        titel,
        datum: item.datum,
        tijd: item.tijd,
        eindDatum: blok.eindDatum,
        eindTijd: blok.eindTijd,
        uitleg: regels(voorbereiding.dag || []),
        plaats: ADRES,
      }),
    },
    bestellen: {
      naam: 'Bestellen',
      url: googleAgendaLink({
        titel: `Onderdelen bestellen — ${item.wie}`,
        datum: item.besteldag,
        tijd: '08:00',
        eindTijd: '08:30',
        uitleg: regels([
          `Uiterlijk vandaag bestellen voor de inbouw op ${datumNl(item.datum)}.`,
          'Bestel pas als de aanbetaling binnen is.',
        ]),
      }),
    },
  };
}

/**
 * JE GOOGLE-AGENDA IN BEELD IN DE APP.
 *
 * Google laat een agenda zien in een venstertje binnen je eigen pagina. Dat
 * is kijken, geen koppeling: de app kan niet lézen wat erin staat, want de
 * browser houdt de twee sites uit elkaar. Voor het inplannen is dat genoeg —
 * je ziet in één scherm of een dag al vol staat.
 *
 * Je plakt bij Instellingen je agenda-adres. Dat is meestal het e-mailadres
 * van je Google-account, of het lange adres dat onder "Agenda integreren"
 * staat. Een volledige link uit Google mag ook.
 *
 * WAT ER NIET IN DE CODE KOMT
 * Dat adres blijft in je telefoon staan, net als je rekeningnummer. Deze map
 * staat openbaar op GitHub.
 */
export function googleEmbedUrl(invoer, { achtergrond = '', weergave = 'AGENDA' } = {}) {
  const tekst = String(invoer || '').trim();
  if (!tekst) return '';

  /* Plakt hij een hele link uit Google, dan die gebruiken — maar alleen als
     hij ook echt van Google komt. Een willekeurig adres in een venstertje op
     je eigen scherm zetten is nergens voor nodig. */
  if (/^https?:\/\//i.test(tekst)) {
    try {
      const url = new URL(tekst);
      if (url.hostname !== 'calendar.google.com') return '';
      return url.toString();
    } catch (e) {
      return '';
    }
  }

  /**
   * Een agenda-adres van Google ziet er altijd uit als een e-mailadres: je
   * eigen adres, of zoiets als abc123@group.calendar.google.com. Plakt hij
   * iets anders, dan levert Google een leeg venster op en snapt niemand
   * waarom. Beter meteen zeggen dat het niet klopt.
   */
  if (!/^[^\s:@]+@[^\s:@]+\.[^\s:@]+$/.test(tekst)) return '';

  const velden = new URLSearchParams({
    src: tekst,
    ctz: 'Europe/Amsterdam',
    mode: weergave,
    showTitle: '0',
    showPrint: '0',
    showCalendars: '0',
    showTz: '0',
    /* Maandag vooraan, zoals de kalender aan de muur. */
    wkst: '2',
  });
  if (achtergrond) velden.set('bgcolor', achtergrond);
  return `https://calendar.google.com/calendar/embed?${velden.toString()}`;
}

/** De tijd een aantal uren later, voor het einde van de afspraak. */
/**
 * HOE LANG DE AUTO ER ECHT STAAT.
 *
 * Elke afspraak in de agenda liep van 09:00 tot 17:00, of de klus nu twee uur
 * was of vier dagen. De app wist het wel — bij elk onderdeel staat hoeveel uur
 * het kost, en de offerte telt dat op — maar gaf het nooit door.
 *
 * Dat kost op twee manieren werk. Bij een korte klus staat je hele dag vol
 * terwijl er nog een halve dag in past, dus zeg je nee tegen iemand die je had
 * kunnen helpen. Bij een lange klus staat er één dag in je agenda terwijl de
 * auto er twee of drie staat, en dan boek je iemand anders op een dag waarop
 * je al bezet bent. Dat tweede is sinds The OEM+ Executive op twee werkdagen
 * staat geen uitzondering meer maar de regel.
 *
 * Een werkdag is hier acht uur. Past het niet op één dag, dan loopt de
 * afspraak door naar de volgende dag, en slaat hij zondag over — dan is de
 * werkplaats dicht (zie OPENINGSTIJDEN in site.js). Begint de klus zelf op een
 * zondag, dan laten we die dag staan: dat is een keuze die Justus dan zelf
 * heeft gemaakt, en daar gaat deze rekensom niet over.
 *
 * Staan er geen uren in de offerte, dan houden we de werkdag aan die er
 * altijd al stond. Liever de oude aanname dan een afspraak van nul minuten.
 */
export function werkBlok(datum, tijd = '09:00', uren = 0, { dagUren = 8 } = {}) {
  const start = opMiddernacht(datum);
  const perDag = Math.max(1, Number(dagUren) || 8);
  const gevraagd = Math.max(0, Number(uren) || 0);
  const totaal = gevraagd > 0 ? gevraagd : perDag;

  const dagen = Math.max(1, Math.ceil(totaal / perDag));
  const restant = totaal - (dagen - 1) * perDag;

  const eind = start ? new Date(start) : null;
  let teGaan = dagen - 1;
  while (eind && teGaan > 0) {
    eind.setDate(eind.getDate() + 1);
    /* 0 is zondag. Een dag waarop de werkplaats dicht is telt niet mee. */
    if (eind.getDay() !== 0) teGaan -= 1;
  }

  const slot = plusUren(tijd, restant);
  /* Loopt het laatste stuk over middernacht heen, dan schuift de einddatum
     mee. Dat gaat buiten de dagentelling om: dit is geen extra werkdag maar
     hetzelfde blok dat doorloopt, dus zondag wordt hier niet overgeslagen. */
  if (eind && slot.dagen) eind.setDate(eind.getDate() + slot.dagen);

  return { dagen, eindDatum: eind, eindTijd: slot.tijd };
}

/**
 * EEN TIJD PLUS EEN AANTAL UREN.
 *
 * TWEE DINGEN GINGEN HIER MIS.
 *
 * 1. Het aantal uren werd niet op hele minuten afgerond.
 *    De app telt de uren van een offerte op als `uren × aantal` per regel.
 *    Dat zijn kommagetallen, en die tellen in een computer niet precies op:
 *    3 uur maal 3 plus 0,2 plus 0,2 wordt 9,399999999999999 in plaats van
 *    9,4. Daarna gaat er een werkdag van acht uur af, en dan blijft er
 *    1,3999999999999995 uur over — maal zestig is dat 83,99999999999997
 *    minuut.
 *
 *    Dat kwam er zo uit rollen: eindtijd "09:6.000000000000114", en in het
 *    agendabestand "DTEND:20261107T096.00000000000011400". Daar kan geen
 *    agenda iets mee: je tikt op het bestand en er gebeurt niets, of de
 *    afspraak komt er verminkt in. Nagerekend over 5184 offertes van drie
 *    regels met gewone uren: in tien ervan was de eindtijd onbruikbaar. Het
 *    treft alleen klussen van meer dan één werkdag — en sinds The OEM+
 *    Executive op twee dagen staat, is dat geen uitzondering meer.
 *
 * 2. Liep de tijd over middernacht, dan bleef hij op 23:59 staan.
 *    Dat was er ooit in gezet om te voorkomen dat de eindtijd vóór de
 *    begintijd zou komen te liggen, want de dag schoof niet mee. Gevolg: een
 *    klus van acht uur die op donderdagavond om 17:00 begint (koopavond,
 *    de werkplaats is open tot 20:00) eindigde volgens de agenda om 23:59 in
 *    plaats van om 01:00 de dag erna. Nu schuift de dag gewoon mee.
 *
 * Levert de tijd én hoeveel dagen hij is opgeschoven.
 */
function plusUren(tijd, uren) {
  const [u, m] = String(tijd).split(':');
  /* Afronden op hele minuten: een halve minuut bestaat niet op een klok, en
     een kommagetal in een tijdstempel maakt het agendabestand onbruikbaar. */
  const totaal = Math.round((Number(u) || 0) * 60 + (Number(m) || 0) + uren * 60);
  const perDag = 24 * 60;
  const dagen = Math.floor(totaal / perDag);
  const rest = ((totaal % perDag) + perDag) % perDag;
  const twee = (n) => String(n).padStart(2, '0');
  return { tijd: `${twee(Math.floor(rest / 60))}:${twee(rest % 60)}`, dagen };
}

/**
 * Het agendabestand voor één klus.
 *
 * Er komen twee afspraken in:
 *
 *   1. de inbouw zelf, met een wekker een week en een dag van tevoren
 *   2. de dag waarop de onderdelen uiterlijk besteld moeten zijn
 *
 * De tijden staan er zonder tijdzone in. Dat heet een zwevende tijd en
 * betekent: negen uur is negen uur op de klok waar je bent. Voor een
 * werkplaats die altijd in Nederland staat is dat precies goed, en het
 * scheelt een hoop gedoe met zomertijd.
 */
export function icsVoorKlus(item, { duurUren = null, voorbereiding = {} } = {}) {
  /* Geen klus of geen dag geprikt: dan is er geen afspraak om te maken. Liever
     niets teruggeven dan een bestand met een lege datum erin — dat laatste
     slikt een agenda wél en zet er dan iets raars in. */
  if (!item || !opMiddernacht(item.datum)) return '';
  const wat = [item.auto, item.kenteken].filter(Boolean).join(' · ');
  const titel = `Inbouw ${item.wie}${wat ? ` — ${wat}` : ''}`;
  const gestempeld = icsNu();
  const blok = werkBlok(item.datum, item.tijd, duurUren ?? item.uren);

  /**
   * HET KENMERK VAN DE AFSPRAAK.
   *
   * Hier stond het offertenummer kaal in de UID. Is dat er niet, dan werd het
   * `UID:inbouw-undefined@...` — en dat is voor twee verschillende klussen
   * hetzelfde. Een agenda herkent een afspraak aan de UID, dus de tweede
   * klus overschreef de eerste: één inbouw verdween uit de agenda zonder
   * melding. Daarom valt hij terug op het eigen kenmerk van de offerte, en
   * daarna op de datum — altijd iets wat per klus verschilt.
   */
  const kenmerk = nummerOfNiets(item.nummer)
    || String(item.id || '').trim()
    || `zonder-nummer-${icsStempel(item.datum, item.tijd) || gestempeld}`;

  const omschrijving = (lijst) =>
    icsTekst([nummerOfNiets(item.nummer) ? `Offerte ${nummerOfNiets(item.nummer)}` : false,
      item.telefoon && `Tel. ${item.telefoon}`, '', ...lijst]
      .filter((r) => r !== false && r !== undefined)
      .join('\n'));

  return icsBestand([
    /* ---- de inbouw ---- */
    'BEGIN:VEVENT',
    `UID:inbouw-${kenmerk}@audioupgradeemmen.nl`,
    `DTSTAMP:${gestempeld}`,
    `DTSTART:${icsStempel(item.datum, item.tijd)}`,
    `DTEND:${icsStempel(blok.eindDatum, blok.eindTijd)}`,
    `SUMMARY:${icsTekst(titel)}`,
    `DESCRIPTION:${omschrijving(voorbereiding.dag || [])}`,
    `LOCATION:${icsTekst(ADRES)}`,
    'BEGIN:VALARM',
    'TRIGGER:-P7D',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsTekst(`Over een week: ${titel}`)}`,
    'END:VALARM',
    'BEGIN:VALARM',
    'TRIGGER:-P1D',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsTekst(`Morgen: ${titel}`)}`,
    'END:VALARM',
    'END:VEVENT',

    /* ---- uiterlijk bestellen ---- */
    'BEGIN:VEVENT',
    `UID:bestellen-${kenmerk}@audioupgradeemmen.nl`,
    `DTSTAMP:${gestempeld}`,
    `DTSTART:${icsStempel(item.besteldag, '08:00')}`,
    `DTEND:${icsStempel(item.besteldag, '08:30')}`,
    `SUMMARY:${icsTekst(`Onderdelen bestellen — ${item.wie}`)}`,
    `DESCRIPTION:${omschrijving([
      `Uiterlijk vandaag bestellen voor de inbouw op ${datumNl(item.datum)}.`,
      'Bestel pas als de aanbetaling binnen is.',
    ])}`,
    'BEGIN:VALARM',
    'TRIGGER:-P1D',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsTekst(`Morgen uiterlijk bestellen voor ${item.wie}`)}`,
    'END:VALARM',
    'END:VEVENT',
  ]);
}

/** inbouw-2026-014-XX99XX.ics */
export function icsBestandsnaam(item) {
  const kenteken = String(item.kenteken || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return ['inbouw', item.nummer, kenteken].filter(Boolean).join('-') + '.ics';
}
