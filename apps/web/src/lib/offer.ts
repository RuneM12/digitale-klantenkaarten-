// Lopend bericht of aanbieding van een zaak, zoals de klant het ziet.
export type Offer = { title: string; body: string; show_until: string };

/** Zelfde tekst als in de melding op een iPhone (zie supabase/functions/_shared/offer.ts). */
export function offerText(title: string, body: string): string {
  if (!title || !body) return title || body;
  return `${title}${/[.!?:…]$/.test(title) ? " " : ": "}${body}`;
}
