/**
 * HOE LANG DE AUTO BLIJFT STAAN — op één plek geregeld.
 *
 * Justus, 29 december 2026: "Alles duurt minimaal 2 dagen. Je klanten moeten
 * dat duidelijk weten zodat ik ze niet achteraf moet teleurstellen met extra
 * tijd." Tot dan toe tikte je de duur met de hand in de opmerking. De ene
 * offerte zei "één werkdag", de andere "een halve dag", en op de meeste stond
 * niets. De klant rekende op het kortste dat hij ergens gelezen had.
 *
 * Nu heeft de duur een eigen veld, `inbouwduur`, en staat hij op elke nieuwe
 * offerte naast het totaal. Vul je niets in, dan staat er de zin hieronder:
 * vergeten levert dus nooit een te korte belofte op.
 *
 * Een offerte die al bewaard was heeft dit veld niet. Die blijft zoals de
 * klant hem heeft gekregen; er komt niet stilletjes iets bij.
 */
export const STANDAARD_INBOUWDUUR = 'Minimaal twee werkdagen';

/** Wat er op de offerte komt, of een lege tekst als er niets op hoort. */
export function inbouwduurVan(offerte) {
  const duur = offerte?.inbouwduur;
  return typeof duur === 'string' ? duur.trim() : '';
}

/**
 * De uitleg eronder. Alleen als de auto echt blijft staan: bij "Een dagdeel"
 * hoeft niemand vervangend vervoer te regelen.
 */
export function inbouwUitleg(duur) {
  if (!/dagen/i.test(duur)) return '';
  return 'Je brengt de auto de eerste dag \'s ochtends. Hij blijft bij ons tot alles is ' +
    'ingebouwd en nagekeken. Loopt het uit, dan hoor je dat meteen. Regel voor die dagen ' +
    'dus ander vervoer.';
}

/** Dezelfde boodschap voor in het bericht dat met de offerte meegaat. */
export function inbouwZin(duur) {
  return duur ? `Reken voor de inbouw op ${duur.charAt(0).toLowerCase()}${duur.slice(1)}.` : '';
}

/**
 * Noemt een vrije tekst zelf ook een duur? Dan staan er twee op één blad, en
 * houdt de klant je aan de kortste. "Inbouw op maandag 4 januari" mag wel.
 */
export function noemtEenDuur(tekst) {
  return /\b(duurt|duren|klaar in|inbouw in|reken\w*|staat|het is)\b[^.;]{0,60}\b(uur|dagdeel|(werk)?dag(en)?)\b/i
    .test(String(tekst || ''));
}
