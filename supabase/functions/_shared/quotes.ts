// Dagelijkse quote op de Wallet-kaart (optie per zaak: branding.daily_quote).
// Alle zinnen zijn zelf geschreven, zodat er geen auteursrechten op rusten.
// Elke dag schuift de lijst één zin op; na de laatste begint ze opnieuw.

export const QUOTES: readonly string[] = [
  "Een goede dag begint met iets kleins dat lukt.",
  "Neem vandaag vijf minuten die van niemand anders zijn.",
  "Wie traag geniet, geniet twee keer.",
  "Een glimlach aan de toog reist de hele straat mee.",
  "Niet alles moet vandaag. Dit moment wel.",
  "Zeg vandaag iets liefs voor u erover nadenkt.",
  "De kortste weg naar een goed humeur is een klein gebaar.",
  "Goede gewoontes groeien stempel per stempel.",
  "Laat de haast vandaag eens voorgaan.",
  "Wat u met zorg doet, smaakt altijd beter.",
  "Een praatje onderweg is ook vooruitgang.",
  "Vier de gewone dagen, daar zijn er het meeste van.",
  "Iets moois hoeft niet groot te zijn.",
  "Begin opnieuw zo vaak als nodig is.",
  "Wie deelt, houdt het beste stuk over.",
  "Kijk vandaag eens omhoog in uw eigen straat.",
  "Rust is geen pauze van het leven, het hoort erbij.",
  "Een vriendelijk woord weegt niets en draagt ver.",
  "Doe één ding tegelijk en doe het graag.",
  "Regen is maar water, gezelschap maakt het warm.",
  "Trakteer uzelf op iets waar u morgen nog aan denkt.",
  "De beste plannen beginnen aan een keukentafel.",
  "Vandaag is een goede dag om iemand te bellen.",
  "Kleine stappen laten ook sporen na.",
  "Wie aandacht geeft, krijgt een beter verhaal terug.",
  "Maak ruimte voor iets wat niet op de lijst staat.",
  "Geduld is ook een ingrediënt.",
  "Een kwartier vroeger opstaan, een hele dag minder lopen.",
  "Bewaar het goede nieuws niet tot morgen.",
  "Soms is goed genoeg precies goed.",
  "Wie lacht om zichzelf, heeft altijd gezelschap.",
  "Dicht bij huis ligt meer dan u denkt.",
  "Stel een vraag waarop u het antwoord nog niet kent.",
  "Een lege agenda is ook een mooi plan.",
  "Zorg goed voor uzelf, u komt uzelf elke dag tegen.",
  "Het weekend begint in het hoofd.",
  "Wat u aandacht geeft, bloeit open.",
  "Loop vandaag eens langs de mooie kant.",
  "Een dankuwel is nooit te laat.",
  "Goed gezelschap maakt van brood een feestmaal.",
  "Laat iemand voor in de rij en win een goed gevoel.",
  "Nieuwsgierig blijven houdt jong.",
  "Elke dag heeft een hoekje zon, soms even zoeken.",
  "Maak het eenvoudig en u houdt tijd over.",
  "De mooiste herinneringen waren ooit een gewone dinsdag.",
  "Probeer vandaag iets wat u altijd overslaat.",
  "Wie vertrouwen geeft, maakt het makkelijk om terug te komen.",
  "Zet de telefoon even weg en de koffie dichterbij.",
  "Een fout is een les met een omweg.",
  "Warmte zit zelden in de verwarming.",
  "Wees vandaag de meevaller in iemands dag.",
  "Kies iets lekkers en eet het zonder schuldgevoel.",
  "Wat met de hand gemaakt is, draagt een verhaal mee.",
  "Morgen begint bij een goede avond.",
  "Goede buren zijn dichterbij dan goede raad.",
  "Tel vandaag drie dingen die meevallen.",
  "Wie even stilstaat, ziet waar hij al geraakt is.",
  "Een feest heeft geen reden nodig, enkel volk.",
  "Blijf doen waar u blij van wordt.",
  "Tot de volgende keer is ook een mooie belofte.",
];

/** De datum in België (JJJJ-MM-DD), ook als de server in een andere tijdzone draait. */
export function belgianDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Europe/Brussels", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** De quote van vandaag, dezelfde voor elke klant. */
export function quoteOfTheDay(now: Date = new Date()): string {
  const day = Math.floor(Date.parse(`${belgianDate(now)}T00:00:00Z`) / 86_400_000);
  return QUOTES[day % QUOTES.length];
}
