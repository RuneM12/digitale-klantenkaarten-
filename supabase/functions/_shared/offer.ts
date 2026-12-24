// Een bericht of aanbieding van de zaak: de tekst in de melding en hoelang ze zichtbaar blijft.
import { belgianDate } from "./quotes.ts";

export const SHOW_DAYS = [1, 3, 7, 14];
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

/** "2026-12-24" wordt "24 dec". */
export function shortDate(date: string): string {
  const [, month, day] = date.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]}`;
}
