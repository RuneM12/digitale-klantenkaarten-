// Supabase-clients voor serverfuncties: als de aanvrager (RLS geldt) en als beheerder (service role).
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { Customer, Merchant } from "./google-wallet.ts";

const url = () => Deno.env.get("SUPABASE_URL")!;
const anonKey = () => (Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY"))!;
const serviceKey = () => (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY"))!;

export function asCaller(req: Request): SupabaseClient {
  return createClient(url(), anonKey(), {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false },
  });
}

export function asAdmin(): SupabaseClient {
  return createClient(url(), serviceKey(), { auth: { persistSession: false } });
}

export async function loadMerchant(admin: SupabaseClient, id: string): Promise<Merchant> {
  const { data, error } = await admin.from("merchants")
    .select("id, slug, name, stamp_goal, near_reward_threshold, branding").eq("id", id).single();
  if (error) throw new Error("Zaak niet gevonden");
  return data as Merchant;
}

export async function loadCustomer(admin: SupabaseClient, id: string): Promise<Customer & { merchant_id: string }> {
  const { data, error } = await admin.from("customers")
    .select("id, merchant_id, first_name, stamp_balance, reward_credits").eq("id", id).single();
  if (error) throw new Error("Klant niet gevonden");
  return data as Customer & { merchant_id: string };
}
