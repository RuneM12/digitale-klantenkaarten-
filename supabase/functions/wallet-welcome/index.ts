// Google Wallet roept dit aan wanneer een klant zijn kaart bewaart of verwijdert (callbackOptions
// op de kaartsoort). Na het bewaren vertrekt de welkomstmelding van de zaak.
// Bij Apple gebeurt dit in apple-wallet, zodra de iPhone zich registreert.
//
// Draait zonder Supabase-JWT-controle: Google stuurt er geen mee.
import { json } from "../_shared/cors.ts";
import { asAdmin } from "../_shared/admin.ts";
import { savedCustomer, sendWelcomePush } from "../_shared/welcome-push.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Enkel POST" }, 405);
  let callback: unknown = null;
  try { callback = await req.json(); } catch { /* leeg */ }
  const customerId = savedCustomer(callback);
  // Ook dan 200: Google hoeft dit niet opnieuw te sturen.
  if (!customerId) return json({ ok: true, sent: false });
  try {
    return json({ ok: true, sent: await sendWelcomePush(asAdmin(), customerId, "google") });
  } catch (e) {
    console.error(e);
    return json({ error: "welkomstmelding mislukt" }, 500);
  }
});
