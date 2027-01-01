// Wat de Apple- en Google-kaart delen: de QR-code en de stempelrij met emoji (zie 0028).
import { APP_URL } from "./app-url.ts";

type CardMerchant = { stamp_goal: number; branding: { card_photo_url?: string; stamp_emoji?: string } };

export const POWERED_BY = "Powered by Loyaal";

/**
 * Inhoud van de QR-code: een link met enkel het willekeurige klantnummer uit de database.
 * Klantenbeheer leest ze met "Scan klant" (apps/web/src/lib/cardQr.ts); enkel de zaak zelf kan de klant openen.
 */
export const cardQr = (customerId: string) => `${APP_URL}/k/${customerId}`;

/** Kiest de zaak enkel voor "klant vraagt zelf aan", dan staat er geen QR-code op de kaart (zie 0030). */
export const hasQr = (m: { stamp_method?: string }) => m.stamp_method !== "request";

/** Met een kaartfoto krijgt de zaak de indeling foto, emoji-stempels, QR-code. Zonder foto blijft de getekende stempelrij. */
export const hasPhoto = (m: CardMerchant) => Boolean(m.branding.card_photo_url);

/** Zoveel stempels passen naast elkaar op de kaart; daarboven tonen we het aantal als tekst. */
const MAX_IN_ROW = 12;

/** Bv. "🍔🍔🍔○○○". Dezelfde regel staat in apps/web/src/lib/cardQr.ts. */
export function stampRow(m: CardMerchant, balance: number): string {
  const emoji = m.branding.stamp_emoji || "●";
  const have = Math.min(Math.max(balance, 0), m.stamp_goal);
  if (m.stamp_goal > MAX_IN_ROW) return `${emoji} ${have} van ${m.stamp_goal}`;
  return emoji.repeat(have) + "○".repeat(m.stamp_goal - have);
}
