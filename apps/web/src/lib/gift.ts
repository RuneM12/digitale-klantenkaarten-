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

export type OpenReward = { id: string; title: string };

/** Verdiende beloningen die nog openstaan, per klant, oudste eerst. */
export async function loadRewards(customerIds: string[]): Promise<Map<string, OpenReward[]>> {
  const map = new Map<string, OpenReward[]>();
  if (!customerIds.length) return map;
  const { data } = await supabase
    .from("customer_rewards").select("id, title, customer_id").in("customer_id", customerIds)
    .is("redeemed_at", null).order("earned_at");
  for (const r of data ?? []) map.set(r.customer_id, [...(map.get(r.customer_id) ?? []), { id: r.id, title: r.title }]);
  return map;
}

export type Tier = { threshold: number; title: string };

/** Bij welke stempels deze zaak een beloning geeft, van laag naar hoog. */
export async function loadTiers(slug: string): Promise<Tier[]> {
  const { data } = await supabase.rpc("public_merchant", { p_slug: slug });
  return (data as { rewards?: Tier[] } | null)?.rewards ?? [];
}
