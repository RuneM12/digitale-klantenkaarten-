import { supabase } from "./supabase";

/**
 * Welkomstcadeaus die deze klanten nog tegoed hebben (klant-id -> naam van het cadeau).
 * Aparte vraag, zodat de kassa blijft werken als dit onderdeel nog niet online staat.
 */
export async function loadGifts(customerIds: string[]): Promise<Map<string, string>> {
  if (!customerIds.length) return new Map();
  const { data, error } = await supabase
    .from("customers").select("id, welcome_gift").in("id", customerIds).not("welcome_gift", "is", null);
  return new Map(error ? [] : data.map((c) => [c.id as string, c.welcome_gift as string]));
}
