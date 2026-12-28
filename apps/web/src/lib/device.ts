import { customerClient } from "./supabase";

/**
 * Zet of verlengt de cookie waarmee we deze gsm blijven herkennen (apps/web/functions/api/toestel.js).
 * Safari wist de gewone opslag na 7 dagen zonder bezoek; deze cookie blijft staan.
 * Geeft true als er een kaart van een vorige sessie teruggehaald is. Een fout is nooit erg: dan
 * werkt de pagina zoals zonder cookie.
 */
export async function rememberDevice(): Promise<boolean> {
  try {
    const { data } = await customerClient.auth.getSession();
    if (!data.session) return false;
    const res = await fetch("/api/toestel", {
      method: "POST",
      headers: { Authorization: `Bearer ${data.session.access_token}` },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return false;
    return (await res.json()).restored > 0;
  } catch {
    return false;
  }
}
