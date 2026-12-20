/**
 * De prijs van een pakket, zoals Google hem mag lezen.
 *
 * WAAROM DIT OP ÉÉN PLEK STAAT
 *
 * Een bezoeker leest "Vanaf € 695,00" en begrijpt: dit is een startbedrag.
 * Google leest geen woorden maar velden, en in een `price` staat geen
 * "vanaf" — een `price` is de prijs. Zet je daar een startbedrag in, dan kan
 * er in een zoekresultaat € 695 komen te staan voor een klus die bij deze
 * auto 895 wordt. Dan beloof je iets wat je niet waarmaakt, en de klant staat
 * met dat zoekresultaat op zijn telefoon bij de balie.
 *
 * Datzelfde onderscheid werd eerder al gemaakt in de bedrijfsgegevens, maar
 * stond daar in de pagina zelf. De modelpagina's hadden hun eigen regel, en
 * die was ouder: die zette elk bedrag als `price` neer. Zo kon het gebeuren
 * dat 93 modelpagina's aan Google doorgaven dat draadloze CarPlay € 695 kost,
 * terwijl op diezelfde pagina "Vanaf € 695,00" stond.
 *
 * Daarom staat de regel nu hier, en halen allebei de pagina's hem hier op.
 *
 * DE REGEL
 *
 *   Een gewoon bedrag op de pagina  -> `price`, de prijs die je betaalt.
 *   Een vanafprijs of op aanvraag   -> `minPrice`, eerlijk een ondergrens.
 *   Helemaal geen bedrag            -> geen prijs, alleen "we doen dit".
 *
 * De ondergrens gaat wél mee, want die doet werk: hij houdt het anker
 * overeind waarmee de rij pakketten leesbaar wordt.
 *
 * `priceCurrency` zet de pagina er zelf omheen, op het aanbod als geheel.
 */
export function prijsVoorGoogle(pakket) {
  const vastBedrag =
    pakket.bedrag && /\d/.test(pakket.price) && !/vanaf/i.test(pakket.price);

  if (vastBedrag) return { price: pakket.bedrag };

  if (pakket.bedrag)
    return {
      priceSpecification: {
        '@type': 'PriceSpecification',
        minPrice: pakket.bedrag,
        priceCurrency: 'EUR',
      },
      availability: 'https://schema.org/InStock',
    };

  return { availability: 'https://schema.org/InStock' };
}
