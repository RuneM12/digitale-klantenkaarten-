// Wordt door de database aangeroepen (trigger) bij een nieuwe stempelaanvraag.
// Stuurt een melding naar de toestellen van de zaak die dat aangezet hebben.
//
// Veilig om vaker aan te roepen: claim_request_push geeft elke aanvraag maar één keer vrij.
import { json } from "../_shared/cors.ts";
import { asAdmin } from "../_shared/admin.ts";
import { APP_URL } from "../_shared/google-wallet.ts";
import { sendPush } from "../_shared/push.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Enkel POST" }, 405);
  let requestId = "";
  try { requestId = (await req.json()).request_id ?? ""; } catch { /* leeg */ }
  if (!UUID_RE.test(requestId)) return json({ error: "Ongeldige aanvraag" }, 400);

  const admin = asAdmin();
  try {
    const { data: info, error } = await admin.rpc("claim_request_push", { p_request_id: requestId });
    if (error) throw error;
    if (!info) return json({ ok: true, notified: false });

    await sendPush(admin, info.subscriptions, {
      title: `Nieuwe aanvraag: ${info.number ? `nr. ${info.number}, ` : ""}${info.first_name}`,
      body: `${info.merchant_name}: tik om de stempel goed te keuren.`,
      url: `${APP_URL}/app?zaak=${info.merchant_slug}`,
      tag: `aanvraag-${requestId}`,
    }, { table: "merchant_push_subscriptions", ttl: 60 * 10, urgent: true }); // na 10 minuten vervalt de aanvraag
    return json({ ok: true, notified: true });
  } catch (e) {
    console.error(e);
    return json({ error: "melding mislukt" }, 500);
  }
});
