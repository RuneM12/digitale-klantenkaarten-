// Serverfunctie: de platformbeheerder maakt een nieuwe handelaar aan
// en nodigt de eigenaar uit per e-mail (die kiest zelf zijn wachtwoord).
//
// Waarom een serverfunctie? Een login aanmaken voor iemand anders vraagt
// de service-sleutel van Supabase. Die mag nooit in de browser staan.
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MODES = ["stamps", "points", "both"] as const;

type Body = {
  name?: string;
  slug?: string;
  loyalty_mode?: string;
  owner_email?: string;
  is_demo?: boolean;
};

// Zoveel stempels heeft de kaart van een nieuwe zaak (later aan te passen in het Huisstijl-scherm).
const STAMP_GOAL = 6;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Enkel POST" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anonKey = (Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY"))!;
  const serviceKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY"))!;
  const authHeader = req.headers.get("Authorization") ?? "";

  // 1. Is de aanvrager een platformbeheerder mét tweestapsverificatie?
  const asCaller = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: who, error: whoError } = await asCaller.rpc("am_i_platform_admin");
  if (whoError) return json({ error: "Niet ingelogd" }, 401);
  if (!who?.is_admin) return json({ error: "Enkel voor de platformbeheerder" }, 403);
  if (!who?.mfa_ok) return json({ error: "Bevestig eerst met uw tweestapsverificatie" }, 403);

  // 2. Invoer controleren
  let body: Body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Ongeldige invoer" }, 400);
  }
  const name = (body.name ?? "").trim();
  const slug = (body.slug ?? "").trim().toLowerCase();
  const mode = body.loyalty_mode ?? "stamps";
  const ownerEmail = (body.owner_email ?? "").trim().toLowerCase();

  if (name.length < 2 || name.length > 80) return json({ error: "Naam moet 2 tot 80 tekens lang zijn" }, 400);
  if (!SLUG_RE.test(slug) || slug.length < 3 || slug.length > 40) {
    return json({ error: "Link mag enkel kleine letters, cijfers en koppeltekens bevatten (3 tot 40 tekens)" }, 400);
  }
  if (!MODES.includes(mode as (typeof MODES)[number])) return json({ error: "Onbekend spaarsysteem" }, 400);
  if (!EMAIL_RE.test(ownerEmail)) return json({ error: "Ongeldig e-mailadres" }, 400);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // 3. Handelaar aanmaken
  const { data: merchant, error: merchantError } = await admin
    .from("merchants")
    .insert({ name, slug, loyalty_mode: mode, stamp_goal: STAMP_GOAL, is_demo: body.is_demo === true })
    .select("id, slug, name")
    .single();
  if (merchantError) {
    const taken = merchantError.code === "23505";
    return json({ error: taken ? "Deze link is al in gebruik" : "Aanmaken mislukt" }, taken ? 409 : 500);
  }

  // 4. Eigenaar uitnodigen (krijgt een e-mail om een wachtwoord te kiezen)
  const appUrl = Deno.env.get("APP_URL") ?? req.headers.get("origin") ?? "";
  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(ownerEmail, {
    redirectTo: `${appUrl}/wachtwoord`,
    data: { merchant_name: name },
  });
  if (inviteError || !invited?.user) {
    await admin.from("merchants").delete().eq("id", merchant.id); // terugdraaien
    const exists = /already|registered|exists/i.test(inviteError?.message ?? "");
    return json(
      { error: exists ? "Er bestaat al een login met dit e-mailadres" : "Uitnodiging versturen mislukt" },
      exists ? 409 : 500,
    );
  }

  const { error: memberError } = await admin
    .from("merchant_members")
    .insert({ merchant_id: merchant.id, user_id: invited.user.id, role: "owner" });
  if (memberError) {
    await admin.from("merchants").delete().eq("id", merchant.id);
    await admin.auth.admin.deleteUser(invited.user.id);
    return json({ error: "Koppelen van de eigenaar mislukt" }, 500);
  }

  // 5. Standaardbeloning bij een volle kaart (naam aan te passen in het Huisstijl-scherm)
  await admin.from("rewards").insert({ merchant_id: merchant.id, kind: "stamps", threshold: STAMP_GOAL, title: "Uw beloning" });

  return json({ merchant, owner_email: ownerEmail }, 201);
});
