// Zet de quote van de dag op de Wallet-kaarten van één zaak, of haalt ze weg als de zaak
// de optie uitzette. De database roept dit elke ochtend aan (private.queue_daily_quotes),
// het Huisstijl-scherm meteen na het bewaren.
//
// Werkt ook kaarten bij die ouder zijn dan de laatste wijziging aan de zaak (bv. een nieuwe
// websitelink of andere kleuren), zodat klanten hun kaart niet opnieuw moeten toevoegen.
//
// Haalt ook berichten van de zaak weg die niet meer lopen (voorkant van de Apple-kaart).
//
// De klant krijgt hiervan geen melding: de kaart verandert stil.
//
// Veilig om vaker aan te roepen: wallet_passes.quote_date en synced_at onthouden welke kaart al
// bijgewerkt is. Lukt een kaart niet, dan blijft ze staan voor de volgende keer.
import { corsHeaders, json } from "../_shared/cors.ts";
import { asAdmin, loadCustomer, loadMerchant } from "../_shared/admin.ts";
import { APP_URL, ensureClass, updateObject } from "../_shared/google-wallet.ts";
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
    // Eerst het tijdstip, dan de gegevens: een wijziging ertussen wordt zo hoogstens dubbel verwerkt.
    const { data: version, error: versionError } = await admin.from("merchants").select("updated_at").eq("id", merchantId).single();
    if (versionError) throw versionError;
    const changedAt = `"${new Date(version.updated_at).toISOString()}"`; // aanhalingstekens: verplicht in een or-filter
    const merchant = await loadMerchant(admin, merchantId);
    const today = belgianDate();
    const quoteDate = merchant.branding.daily_quote ? today : null;

    const quoteChanged = quoteDate ? `quote_date.is.null,quote_date.neq.${quoteDate}` : "quote_date.not.is.null";
    const outdated = `synced_at.lt.${changedAt},and(synced_at.is.null,created_at.lt.${changedAt})`;
    const { data: passes, error } = await admin.from("wallet_passes").select("customer_id, platform, offer_until")
      .eq("merchant_id", merchant.id).or(`${quoteChanged},offer_until.lt.${today},${outdated}`)
      .order("created_at").limit(MAX_PER_CALL);
    if (error) throw error;

    const cfg = passes.some((p) => p.platform === "apple") ? await loadConfig(admin) : null;
    // Naam, logo en kleur staan op de kaartsoort, niet op de kaart zelf. Lukt dat niet, dan gaan de kaarten toch door.
    if (passes.some((p) => p.platform === "google")) {
      await ensureClass(merchant, APP_URL).catch((e) => console.warn("kaartsoort bijwerken mislukt", merchant.id, e));
    }
    let updated = 0, failed = 0;
    const one = async (p: { customer_id: string; platform: string; offer_until: string | null }) => {
      try {
        if (p.platform === "google") await updateObject(merchant, await loadCustomer(admin, p.customer_id));
        const { error: saveError } = await admin.from("wallet_passes")
          .update({
            quote_date: quoteDate, synced_at: new Date().toISOString(),
            ...(p.offer_until && p.offer_until < today ? { offer_title: null, offer_text: null, offer_until: null } : {}),
          })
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
