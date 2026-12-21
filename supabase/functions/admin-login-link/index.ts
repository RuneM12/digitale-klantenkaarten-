// Serverfunctie: de platformbeheerder maakt een persoonlijke inloglink voor
// de eigenaar van een zaak. De beheerder stuurt die link zelf door (mail,
// WhatsApp). De eigenaar komt ermee binnen en kiest meteen een (nieuw)
// wachtwoord. Werkt ook als de uitnodigingsmail verlopen of zoek is.
//
// We versturen hier zelf geen e-mail: de ingebouwde mailer van Supabase laat
// op het gratis plan maar enkele mails per uur toe.
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Enkel POST" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anonKey = (Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY"))!;
  const serviceKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY"))!;

  // 1. Enkel de platformbeheerder mét tweestapsverificatie
  const asCaller = createClient(url, anonKey, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false },
  });
  const { data: who, error: whoError } = await asCaller.rpc("am_i_platform_admin");
  if (whoError) return json({ error: "Niet ingelogd" }, 401);
  if (!who?.is_admin) return json({ error: "Enkel voor de platformbeheerder" }, 403);
  if (!who?.mfa_ok) return json({ error: "Bevestig eerst met uw tweestapsverificatie" }, 403);

  let body: { merchant_id?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Ongeldige invoer" }, 400);
  }
  if (!body.merchant_id || !UUID_RE.test(body.merchant_id)) return json({ error: "Onbekende zaak" }, 400);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // 2. Eigenaar van de zaak opzoeken
  const { data: member } = await admin
    .from("merchant_members")
    .select("user_id")
    .eq("merchant_id", body.merchant_id)
    .eq("role", "owner")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!member) return json({ error: "Deze zaak heeft nog geen eigenaar" }, 404);

  const { data: owner, error: ownerError } = await admin.auth.admin.getUserById(member.user_id);
  if (ownerError || !owner?.user?.email) return json({ error: "Eigenaar niet gevonden" }, 404);

  // 3. Eenmalige inloglink die uitkomt op "wachtwoord kiezen"
  const appUrl = Deno.env.get("APP_URL") ?? req.headers.get("origin") ?? "";
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: owner.user.email,
    options: { redirectTo: `${appUrl}/wachtwoord` },
  });
  if (linkError || !link?.properties?.action_link) return json({ error: "Link maken mislukt" }, 500);

  return json({ email: owner.user.email, link: link.properties.action_link });
});
