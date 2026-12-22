// De zaak stuurt een bericht naar al zijn klanten met een Wallet-kaart of webmeldingen.
// Rechten en de limiet van 1 bericht per dag controleert de database (create_merchant_message).
import { corsHeaders, json } from "../_shared/cors.ts";
import { asAdmin, asCaller, loadMerchant } from "../_shared/admin.ts";
import { addMessage, APP_URL } from "../_shared/google-wallet.ts";
import { sendPush } from "../_shared/push.ts";
import { loadConfig, pushUpdate } from "../_shared/apple-wallet.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Enkel POST" }, 405);

  let body: { merchant_id?: string; title?: string; body?: string; staff_token?: string | null };
  try { body = await req.json(); } catch { return json({ error: "Ongeldige aanvraag" }, 400); }

  const { data: messageId, error } = await asCaller(req).rpc("create_merchant_message", {
    p_merchant_id: body.merchant_id, p_title: body.title, p_body: body.body, p_staff_token: body.staff_token ?? null,
  });
  if (error) return json({ error: error.message, hint: error.hint }, 400);

  const admin = asAdmin();
  try {
    const merchant = await loadMerchant(admin, body.merchant_id!);
    const { data: msg } = await admin.from("merchant_messages").select("title, body").eq("id", messageId).single();

    const { data: passes } = await admin.from("wallet_passes").select("object_id")
      .eq("merchant_id", merchant.id).eq("platform", "google");
    let wallet = 0;
    for (const p of passes ?? []) if (await addMessage(p.object_id, msg!.title, msg!.body)) wallet++;

    // Apple Wallet: nieuw bericht op de achterkant (geeft een melding), daarna de iPhones verwittigen
    const { data: applePasses } = await admin.from("wallet_passes").select("customer_id")
      .eq("merchant_id", merchant.id).eq("platform", "apple");
    if (applePasses?.length) {
      const now = new Date().toISOString();
      await admin.from("wallet_passes").update({ last_message: `${msg!.title}: ${msg!.body}`, last_message_at: now, synced_at: now })
        .eq("merchant_id", merchant.id).eq("platform", "apple");
      const cfg = await loadConfig(admin);
      for (const p of applePasses) if (await pushUpdate(admin, cfg, p.customer_id)) wallet++;
    }

    const { data: subs } = await admin.from("push_subscriptions").select("id, endpoint, p256dh, auth")
      .eq("merchant_id", merchant.id);
    const push = await sendPush(admin, subs ?? [], { title: msg!.title, body: msg!.body, url: `${APP_URL}/s/${merchant.slug}` });

    await admin.from("merchant_messages").update({ sent_wallet: wallet, sent_push: push, sent_at: new Date().toISOString() })
      .eq("id", messageId);
    return json({ ok: true, wallet, push });
  } catch (e) {
    console.error(e);
    return json({ error: "Versturen mislukt. Probeer het later opnieuw." }, 500);
  }
});
