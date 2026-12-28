// De zaak stuurt een bericht naar al zijn klanten met een Wallet-kaart of webmeldingen.
// Rechten en de limiet van 1 bericht per dag controleert de database (create_merchant_message).
import { corsHeaders, json } from "../_shared/cors.ts";
import { asAdmin, asCaller, loadMerchant } from "../_shared/admin.ts";
import { addMessage, APP_URL } from "../_shared/google-wallet.ts";
import { sendPush } from "../_shared/push.ts";
import { loadConfig, pushUpdate } from "../_shared/apple-wallet.ts";
import { endOfDay, noticeText, SHOW_DAYS, shortDate, showUntil, withDate } from "../_shared/offer.ts";
import { belgianDate } from "../_shared/quotes.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Enkel POST" }, 405);

  let body: { merchant_id?: string; title?: string; body?: string; staff_token?: string | null; show_days?: number };
  try { body = await req.json(); } catch { return json({ error: "Ongeldige aanvraag" }, 400); }
  const showDays = body.show_days ?? 1;
  if (!SHOW_DAYS.includes(showDays)) return json({ error: "Kies hoelang het bericht zichtbaar blijft" }, 400);

  const { data: messageId, error } = await asCaller(req).rpc("create_merchant_message", {
    p_merchant_id: body.merchant_id, p_title: body.title, p_body: body.body, p_staff_token: body.staff_token ?? null,
  });
  if (error) return json({ error: error.message, hint: error.hint }, 400);

  const admin = asAdmin();
  try {
    const merchant = await loadMerchant(admin, body.merchant_id!);
    const until = showUntil(showDays);
    const { data: msg, error: msgError } = await admin.from("merchant_messages").update({ show_until: until })
      .eq("id", messageId).select("title, body").single();
    if (msgError) throw msgError;

    const { data: passes } = await admin.from("wallet_passes").select("object_id")
      .eq("merchant_id", merchant.id).eq("platform", "google");
    let wallet = 0;
    for (const p of passes ?? []) if (await addMessage(p.object_id, msg.title, withDate(msg.body, until), endOfDay(until))) wallet++;

    // Apple Wallet: de volledige tekst in de melding en op de voorkant van de kaart (offerStrips).
    // Daarna de iPhones verwittigen.
    const { data: applePasses } = await admin.from("wallet_passes").select("customer_id, last_message")
      .eq("merchant_id", merchant.id).eq("platform", "apple");
    if (applePasses?.length) {
      const now = new Date().toISOString();
      let text = noticeText(msg.title, msg.body, until);
      // Een iPhone meldt enkel wat verandert: dezelfde tekst opnieuw sturen vraagt een verschil.
      if (applePasses.some((p) => p.last_message === text)) text += ` (${shortDate(belgianDate())})`;
      const { error: passError } = await admin.from("wallet_passes")
        .update({
          last_message: text, last_message_at: now, synced_at: now,
          offer_title: msg.title, offer_text: text, offer_until: until,
        })
        .eq("merchant_id", merchant.id).eq("platform", "apple");
      if (passError) throw passError;
      const cfg = await loadConfig(admin);
      for (const p of applePasses) if (await pushUpdate(admin, cfg, p.customer_id)) wallet++;
    }

    const { data: subs } = await admin.from("push_subscriptions").select("id, endpoint, p256dh, auth")
      .eq("merchant_id", merchant.id);
    // Eigen adres per bericht: zo opent een tik de pagina opnieuw, met de aanbieding bovenaan.
    const push = await sendPush(admin, subs ?? [], {
      title: msg.title, body: withDate(msg.body, until), url: `${APP_URL}/s/${merchant.slug}?bericht=${messageId}`,
    });

    await admin.from("merchant_messages").update({ sent_wallet: wallet, sent_push: push, sent_at: new Date().toISOString() })
      .eq("id", messageId);
    return json({ ok: true, wallet, push });
  } catch (e) {
    console.error(e);
    return json({ error: "Versturen mislukt. Probeer het later opnieuw." }, 500);
  }
});
