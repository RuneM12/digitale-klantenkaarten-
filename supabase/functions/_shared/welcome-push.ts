// Welkomstmelding: één melding via de Wallet-kaart, zodra een nieuwe klant ze bewaarde (zie 0015).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { addMessage, ISSUER_ID } from "./google-wallet.ts";
import { loadConfig, pushUpdate } from "./apple-wallet.ts";
import { offerText } from "./offer.ts";

type Platform = "google" | "apple";

/**
 * Klant-id uit een callback van Google Wallet, of null als er niets te doen is.
 *
 * We controleren de handtekening niet: een valse oproep kan hoogstens de ene melding uitlokken
 * die de klant toch al kreeg, en enkel als hij de kaart echt bewaarde (anders weigert Google ze).
 */
export function savedCustomer(callback: unknown): string | null {
  try {
    const event = JSON.parse((callback as { signedMessage: string }).signedMessage);
    if (event.eventType !== "save") return null;
    const prefix = `${ISSUER_ID}.klant-`;
    const id = String(event.objectId);
    return id.startsWith(prefix) && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id.slice(prefix.length))
      ? id.slice(prefix.length)
      : null;
  } catch {
    return null;
  }
}

/** Veilig om vaker aan te roepen: claim_welcome_push geeft elke klant maar één keer vrij. */
export async function sendWelcomePush(admin: SupabaseClient, customerId: string, platform: Platform): Promise<boolean> {
  const { data, error } = await admin.rpc("claim_welcome_push", { p_customer_id: customerId, p_platform: platform });
  if (error) throw error;
  if (!data) return false;
  const { title, body, object_id } = data as { title: string; body: string; object_id: string };

  let sent = false;
  try {
    if (platform === "google") {
      sent = await addMessage(object_id, title, body);
    } else {
      // De iPhone haalt de kaart opnieuw op en meldt het gewijzigde bericht.
      const now = new Date().toISOString();
      const { error: passError } = await admin.from("wallet_passes")
        .update({ last_message: offerText(title, body), last_message_at: now, synced_at: now })
        .eq("customer_id", customerId).eq("platform", "apple");
      if (passError) throw passError;
      sent = await pushUpdate(admin, await loadConfig(admin), customerId) > 0;
    }
  } finally {
    // Mislukt? Vrijgeven, zodat een volgende oproep het opnieuw mag proberen.
    if (!sent) await admin.from("welcome_pushes").delete().eq("customer_id", customerId);
  }
  return sent;
}
