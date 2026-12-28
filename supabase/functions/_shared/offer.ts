// Een bericht of aanbieding van de zaak: de tekst in de melding en hoelang ze zichtbaar blijft.
import { belgianDate } from "./quotes.ts";

export const SHOW_DAYS = [1, 3, 7, 14];
const FULL_MONTHS = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
const MONTHS = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

/** Titel en bericht als één tekst, zonder dubbele leestekens ("Kerstbrood is er! Vanaf vrijdag…"). */
export function offerText(title: string, body: string): string {
  return `${title}${/[.!?:…]$/.test(title) ? " " : ": "}${body}`;
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Laatste dag (Belgische tijd) waarop het bericht getoond wordt; 1 dag = enkel vandaag. */
export function showUntil(days: number, now: Date = new Date()): string {
  return addDays(belgianDate(now), days - 1);
}

/** Einde van die dag, voor Google. In de zomer is dat een uur later; dat is niet erg. */
export const endOfDay = (until: string) => `${addDays(until, 1)}T00:00:00+01:00`;

/** De tekst van de melding op iPhone, met de einddatum vooraan: "T/m 28 december: 20 % korting: Kom langs". */
export const noticeText = (title: string, body: string, until: string) => withDate(offerText(title, body), until);

/** Einddatum vóór een tekst (Google en webmeldingen tonen de titel al apart). */
export const withDate = (text: string, until: string) => `T/m ${fullDate(until)}: ${text}`;

/** Enkel het bericht uit een tekst van noticeText (of van vóór de einddatum erbij kwam). */
export function bodyOf(text: string, title: string): string {
  const at = text.indexOf(title);
  return (at < 0 ? text : text.slice(at + title.length)).replace(/^:?\s+/, "").replace(/ \(\d{1,2} [a-z]{3}\)$/, "");
}

/** "2026-12-24" wordt "24 dec". */
export function shortDate(date: string): string {
  const [, month, day] = date.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]}`;
}

/** "2026-12-24" wordt "24 december". */
export function fullDate(date: string): string {
  const [, month, day] = date.split("-").map(Number);
  return `${day} ${FULL_MONTHS[month - 1]}`;
}
