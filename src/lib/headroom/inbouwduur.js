/**
 * HOE LANG DE AUTO BLIJFT STAAN — op één plek geregeld.
 *
 * Justus, 29 december 2026: "Je klanten moeten dat duidelijk weten zodat ik ze
 * niet achteraf moet teleurstellen met extra tijd." Grote klussen duren
 * minimaal twee dagen. Later die dag, over CarPlay en ander klein werk: "Nee
 * nee, alleen de grote klussen."
 *
 * Tot dan toe tikte je de duur met de hand in de opmerking. De ene offerte zei
 * "één werkdag", de andere "een halve dag", en op de meeste stond niets. De
 * klant rekende op het kortste dat hij ergens gelezen had.
 *
 * Nu heeft de duur een eigen veld, `inbouwduur`, en staat hij naast het totaal.
 * Hoe lang een pakket duurt en of het een grote klus is staat bij het pakket
 * zelf, in src/data/site.js.
 *
 * Een offerte die al bewaard was heeft dit veld niet. Die blijft zoals de
 * klant hem heeft gekregen; er komt niet stilletjes iets bij.
 */
import { PACKAGES } from '../../data/site.js';

export const GROTE_KLUS = 'Minimaal twee werkdagen';

/** Welk pakket van de site is dit? "OEM+ Executive, Tesla-uitvoering" telt ook. */
function pakketBij(regel) {
  const naam = String(regel?.omschrijving || '').toLowerCase();
  return PACKAGES.find((p) => naam.includes(p.name.toLowerCase().replace(/^the /, '')));
}

/**
 * De inbouwtijd die bij deze regels hoort, of een lege tekst als dat niet uit
 * de regels te halen is.
 *
 *   - Zit er een grote klus tussen, dan geldt de tijd van de grootste.
 *   - Staat er één klein pakket op en verder niets, dan geldt die tijd.
 *   - In alle andere gevallen weten we het niet. Twee kleine klussen samen, of
 *     een pakket met een eigen regel erbij, duren langer dan het pakket alleen.
 *     Dan vult Justus het zelf in: liever een leeg veld dan een te korte belofte.
 */
export function duurVoorRegels(regels) {
  const lijst = Array.isArray(regels) ? regels : [];
  const pakketten = lijst.map(pakketBij);
  const groot = PACKAGES.filter((p) => p.grooteKlus && pakketten.includes(p));
  if (groot.length) return groot[groot.length - 1].inbouwduur;
  return lijst.length === 1 ? pakketten[0]?.inbouwduur ?? '' : '';
}

/** Wat er op de offerte komt, of een lege tekst als er niets op hoort. */
export function inbouwduurVan(offerte) {
  const duur = offerte?.inbouwduur;
  return typeof duur === 'string' ? duur.trim() : '';
}

/**
 * De uitleg eronder. Blijft de auto meer dagen staan, dan moet de klant ander
 * vervoer regelen. Bij "Een dagdeel" hoeft er niets bij.
 */
export function inbouwUitleg(duur) {
  if (/dagen/i.test(duur)) {
    return 'Je brengt de auto de eerste dag \'s ochtends. Hij blijft bij ons tot alles is ' +
      'ingebouwd en nagekeken. Loopt het uit, dan hoor je dat meteen. Regel voor die dagen ' +
      'dus ander vervoer.';
  }
  if (/werkdag|hele dag/i.test(duur)) {
    return 'Je brengt de auto \'s ochtends. Loopt het uit, dan hoor je dat meteen.';
  }
  return '';
}

/** Dezelfde boodschap voor in het bericht dat met de offerte meegaat. */
export function inbouwZin(duur) {
  if (!duur) return '';
  /* "Eén" heeft vooraan maar één streepje; midden in een zin wordt het "één". */
  const klein = duur.replace(/^Eén\b/, 'één').replace(/^./, (l) => l.toLowerCase());
  return `Reken voor de inbouw op ${klein}.`;
}

/**
 * Noemt een vrije tekst zelf ook een duur? Dan staan er twee op één blad, en
 * houdt de klant je aan de kortste. "Inbouw op maandag 4 januari" mag wel.
 */
export function noemtEenDuur(tekst) {
  return /\b(duurt|duren|klaar in|inbouw in|reken\w*|staat|het is)\b[^.;]{0,60}\b(uur|dagdeel|(werk)?dag(en)?)\b/i
    .test(String(tekst || ''));
}
