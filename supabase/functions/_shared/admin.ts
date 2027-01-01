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
    .select("id, slug, name, stamp_goal, near_reward_threshold, euro_per_stamp, stamp_method, branding").eq("id", id).single();
  if (error) throw new Error("Zaak niet gevonden");
  const { data: tiers, error: tiersError } = await admin.rpc("reward_tiers", { p_merchant_id: id });
  if (tiersError) throw tiersError;
  return { ...data, tiers } as Merchant;
}

export async function loadCustomer(admin: SupabaseClient, id: string): Promise<Customer & { merchant_id: string }> {
  const { data, error } = await admin.from("customers")
    .select("id, merchant_id, first_name, stamp_balance, reward_credits, welcome_gift").eq("id", id).single();
  if (error) throw new Error("Klant niet gevonden");
  const { data: rewards, error: rewardsError } = await admin.from("customer_rewards").select("title, threshold")
    .eq("customer_id", id).is("redeemed_at", null).order("earned_at");
  if (rewardsError) throw rewardsError;
  return { ...data, rewards: rewards.map((r) => r.title), gifts: rewards.map((r) => r.threshold === null) } as Customer & { merchant_id: string };
}
