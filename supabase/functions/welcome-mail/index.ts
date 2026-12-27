// Wordt door de database aangeroepen (trigger) wanneer een klant zijn Wallet-kaart aanmaakt.
// Stuurt de welkomstmail van de zaak via Resend.
//
// Veilig om vaker aan te roepen: claim_welcome_mail geeft elke klant maar één keer vrij.
//
// Nodig als secrets: RESEND_API_KEY en MAIL_FROM (adres op een domein dat in Resend bevestigd is).
import { json } from "../_shared/cors.ts";
import { asAdmin } from "../_shared/admin.ts";
import { renderWelcomeMail, type WelcomeMail } from "../_shared/welcome-mail.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RESEND_URL = Deno.env.get("RESEND_URL") ?? "https://api.resend.com/emails";

async function send(key: string, from: string, customerId: string, mail: WelcomeMail): Promise<string> {
  const { subject, html, text } = renderWelcomeMail(mail);
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(RESEND_URL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${key}`,
        "Content-Type": "application/json",
        // Resend verstuurt dezelfde sleutel geen tweede keer
        "Idempotency-Key": `welkomstmail-${customerId}`,
      },
      body: JSON.stringify({
        from: `"${mail.merchant_name.replace(/["\\\r\n]/g, "")}" <${from}>`,
        to: [mail.email], subject, html, text,
        ...(mail.reply_to ? { reply_to: mail.reply_to } : {}),
      }),
    });
    if (res.ok) return (await res.json()).id;
    const problem = `Resend ${res.status}: ${(await res.text()).slice(0, 300)}`;
    if (attempt === 3 || (res.status !== 429 && res.status < 500)) throw new Error(problem);
    await new Promise((r) => setTimeout(r, attempt * 1500));
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Enkel POST" }, 405);
  let customerId = "";
  try { customerId = (await req.json()).customer_id ?? ""; } catch { /* leeg */ }
  if (!UUID_RE.test(customerId)) return json({ error: "Ongeldige aanvraag" }, 400);

  const key = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("MAIL_FROM");
  if (!key || !from) {
    console.error("RESEND_API_KEY of MAIL_FROM ontbreekt");
    return json({ error: "e-mail is nog niet ingesteld" }, 503);
  }

  const admin = asAdmin();
  try {
    const { data: mail, error } = await admin.rpc("claim_welcome_mail", { p_customer_id: customerId });
    if (error) throw error;
    if (!mail) return json({ ok: true, sent: false });

    const result = await send(key, from, customerId, mail as WelcomeMail).then(
      (id) => ({ sent_at: new Date().toISOString(), resend_id: id, last_error: null }),
      (e) => ({ last_error: String(e?.message ?? e) }),
    );
    const { error: saveError } = await admin.from("welcome_mails").update(result).eq("customer_id", customerId);
    if (saveError) throw saveError;
    if (result.last_error) throw new Error(result.last_error);
    return json({ ok: true, sent: true });
  } catch (e) {
    console.error(e);
    return json({ error: "welkomstmail mislukt" }, 500);
  }
});
