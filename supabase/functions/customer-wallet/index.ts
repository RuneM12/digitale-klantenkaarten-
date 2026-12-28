// Serverfunctie voor de klantenpagina:
//  - "push-key": het publieke deel van de sleutel voor webmeldingen
//  - "google-save-link": de link "Toevoegen aan Google Wallet" voor de klant op deze gsm
//  - "google-saved": staat de kaart van deze klant in Google Wallet?
//  - "admin-sync-class": na een wijziging van de huisstijl de Google-kaartsoort bijwerken (enkel beheerder)
import { corsHeaders, json } from "../_shared/cors.ts";
import { asAdmin, asCaller, loadCustomer, loadMerchant } from "../_shared/admin.ts";
import { APP_URL, ensureClass, isSaved, objectId, saveUrl } from "../_shared/google-wallet.ts";
import { belgianDate } from "../_shared/quotes.ts";
import { vapid } from "../_shared/push.ts";

// Testversies van de webapp (Cloudflare-voorbeelden) mogen ook een kaart maken.
const ORIGIN_RE = /^https:\/\/([a-z0-9-]+\.)?digitale-klantenkaarten\.pages\.dev$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Enkel POST" }, 405);

  let body: { action?: string; slug?: string; merchant_id?: string };
  try { body = await req.json(); } catch { return json({ error: "Ongeldige aanvraag" }, 400); }
  const admin = asAdmin();

  try {
    if (body.action === "push-key") {
      return json({ publicKey: (await vapid(admin)).publicKey });
    }

    if (body.action === "google-save-link") {
      const { data: info, error } = await asCaller(req).rpc("customer_wallet_info", { p_slug: body.slug ?? "" });
      if (error) return json({ error: error.message }, 403);
      const merchant = await loadMerchant(admin, info.merchant_id);
      const customer = await loadCustomer(admin, info.customer_id);

      const origin = req.headers.get("Origin") ?? "";
      const assetBase = ORIGIN_RE.test(origin) ? origin : APP_URL;
      await ensureClass(merchant, assetBase);

      await admin.from("wallet_passes").upsert({
        customer_id: customer.id, merchant_id: merchant.id, platform: "google", object_id: objectId(customer),
        last_balance: customer.stamp_balance, last_credits: customer.reward_credits,
        quote_date: merchant.branding.daily_quote ? belgianDate() : null,
      }, { onConflict: "customer_id,platform" });
      await admin.from("customer_notify_state").upsert({
        customer_id: customer.id, last_balance: customer.stamp_balance, last_credits: customer.reward_credits,
      }, { onConflict: "customer_id", ignoreDuplicates: true });

      // Opnieuw laden: met de eerste kaart kent de database ook het welkomstcadeau toe.
      return json({ url: await saveUrl(merchant, await loadCustomer(admin, customer.id), ORIGIN_RE.test(origin) ? origin : APP_URL) });
    }

    if (body.action === "google-saved") {
      const { data: info, error } = await asCaller(req).rpc("customer_wallet_info", { p_slug: body.slug ?? "" });
      if (error) return json({ error: error.message }, 403);
      const saved = await isSaved(await loadCustomer(admin, info.customer_id));
      // Bewaren, zodat ook de kassa het ziet.
      await admin.from("wallet_passes").update({ saved }).eq("customer_id", info.customer_id).eq("platform", "google");
      return json({ saved });
    }

    if (body.action === "admin-sync-class") {
      const { data: who } = await asCaller(req).rpc("am_i_platform_admin");
      if (!who?.is_admin || !who?.mfa_ok) return json({ error: "Enkel voor de platformbeheerder" }, 403);
      const merchant = await loadMerchant(admin, body.merchant_id ?? "");
      await ensureClass(merchant, APP_URL);
      return json({ ok: true });
    }

    return json({ error: "Onbekende actie" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Er ging iets mis. Probeer het later opnieuw." }, 500);
  }
});
