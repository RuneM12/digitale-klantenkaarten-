// Zet de quote van de dag op de Wallet-kaarten van één zaak, of haalt ze weg als de zaak
// de optie uitzette. De database roept dit elke ochtend aan (private.queue_daily_quotes),
// het Huisstijl-scherm meteen na het bewaren.
//
// De klant krijgt hiervan geen melding: de kaart verandert stil.
//
// Veilig om vaker aan te roepen: wallet_passes.quote_date onthoudt welke kaart vandaag al
// bijgewerkt is. Lukt een kaart niet, dan blijft ze staan voor de volgende keer.
import { corsHeaders, json } from "../_shared/cors.ts";
import { asAdmin, loadCustomer, loadMerchant } from "../_shared/admin.ts";
import { updateObject } from "../_shared/google-wallet.ts";
import { loadConfig, pushUpdate } from "../_shared/apple-wallet.ts";
import { belgianDate } from "../_shared/quotes.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PER_CALL = 500; // binnen de tijdslimiet van een serverfunctie; de rest volgt bij de volgende ronde
const PARALLEL = 10;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Enkel POST" }, 405);
  let merchantId = "";
  try { merchantId = (await req.json()).merchant_id ?? ""; } catch { /* leeg */ }
  if (!UUID_RE.test(merchantId)) return json({ error: "Ongeldige zaak" }, 400);

  const admin = asAdmin();
  try {
    const merchant = await loadMerchant(admin, merchantId);
    const quoteDate = merchant.branding.daily_quote ? belgianDate() : null;

    let query = admin.from("wallet_passes").select("customer_id, platform").eq("merchant_id", merchant.id);
    query = quoteDate
      ? query.or(`quote_date.is.null,quote_date.neq.${quoteDate}`)
      : query.not("quote_date", "is", null);
    const { data: passes, error } = await query.order("created_at").limit(MAX_PER_CALL);
    if (error) throw error;

    const cfg = passes.some((p) => p.platform === "apple") ? await loadConfig(admin) : null;
    let updated = 0, failed = 0;
    const one = async (p: { customer_id: string; platform: string }) => {
      try {
        if (p.platform === "google") await updateObject(merchant, await loadCustomer(admin, p.customer_id));
        const { error: saveError } = await admin.from("wallet_passes")
          .update({ quote_date: quoteDate, synced_at: new Date().toISOString() })
          .eq("customer_id", p.customer_id).eq("platform", p.platform);
        if (saveError) throw saveError;
        // De iPhone haalt de kaart zelf opnieuw op, daarom pas verwittigen na het bewaren.
        if (p.platform === "apple") await pushUpdate(admin, cfg!, p.customer_id);
        updated++;
      } catch (e) {
        failed++;
        console.warn("quote op kaart mislukt", p.platform, p.customer_id, e);
      }
    };
    for (let i = 0; i < passes.length; i += PARALLEL) await Promise.all(passes.slice(i, i + PARALLEL).map(one));
    return json({ ok: failed === 0, updated, failed });
  } catch (e) {
    console.error(e);
    return json({ error: "quote bijwerken mislukt" }, 500);
  }
});
