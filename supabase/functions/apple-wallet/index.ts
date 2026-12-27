// Serverfunctie voor Apple Wallet.
//
// POST (JSON, vanuit de webapp):
//  - admin-status / admin-set-ids / admin-make-csr / admin-upload-cert / admin-upload-apns
//      enkel de platformbeheerder met tweestapsverificatie
//  - pass-link: korte downloadlink voor de kaart van de ingelogde klant
//
// GET /pass/<serie>?e=..&s=..  de kaart zelf (.pkpass), via die korte link
//
// Apple-webservice (Apple roept dit zelf aan, met "ApplePass <token>"):
//  POST/DELETE /v1/devices/<toestel>/registrations/<passType>/<serie>
//  GET         /v1/devices/<toestel>/registrations/<passType>?passesUpdatedSince=..
//  GET         /v1/passes/<passType>/<serie>
//  POST        /v1/log
//
// Draait zonder Supabase-JWT-controle (Apple stuurt er geen mee): elke route
// controleert zelf wie er vraagt.
import { corsHeaders, json } from "../_shared/cors.ts";
import { asAdmin, asCaller, loadCustomer, loadMerchant } from "../_shared/admin.ts";
import {
  type ApplePass, buildPass, checkApnsKey, checkCert, downloadSig, isReady, loadConfig, makeCsr,
  publicStatus, randomToken, UserError,
} from "../_shared/apple-wallet.ts";
import { belgianDate } from "../_shared/quotes.ts";
import { sendWelcomePush } from "../_shared/welcome-push.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function routePath(req: Request): string[] {
  const path = new URL(req.url).pathname;
  const i = path.indexOf("/apple-wallet");
  return (i >= 0 ? path.slice(i + "/apple-wallet".length) : path).split("/").filter(Boolean).map(decodeURIComponent);
}

function pkpass(bytes: Uint8Array, updated: Date): Response {
  return new Response(bytes.slice().buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.apple.pkpass",
      "Content-Disposition": 'attachment; filename="stempelkaart.pkpass"',
      "Last-Modified": updated.toUTCString(),
      "Cache-Control": "no-store",
    },
  });
}

async function passFor(admin: ReturnType<typeof asAdmin>, customerId: string) {
  const { data } = await admin.from("wallet_passes").select("customer_id, auth_token, last_message, offer_title, offer_text, offer_until, synced_at, created_at")
    .eq("customer_id", customerId).eq("platform", "apple").maybeSingle();
  return data as (ApplePass & { created_at: string }) | null;
}

/** Naam van de beloning van de zaak, voor op de kaart. */
async function rewardTitle(admin: ReturnType<typeof asAdmin>, merchantId: string): Promise<string | undefined> {
  const { data } = await admin.from("rewards").select("title").eq("merchant_id", merchantId).eq("active", true)
    .order("threshold").limit(1).maybeSingle();
  return data?.title ?? undefined;
}

/** Na het antwoord aan de iPhone: eerst moet die de kaart helemaal bewaard hebben. */
function welcomeSoon(admin: ReturnType<typeof asAdmin>, customerId: string) {
  const task = new Promise((r) => setTimeout(r, 5000))
    .then(() => sendWelcomePush(admin, customerId, "apple"))
    .catch((e) => console.error("welkomstmelding mislukt", e));
  // @ts-ignore: EdgeRuntime bestaat enkel op Supabase
  EdgeRuntime.waitUntil(task);
}

const updatedAt = (p: { synced_at: string | null; created_at: string }) =>
  new Date(p.synced_at ?? p.created_at);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const route = routePath(req);
  const admin = asAdmin();

  try {
    // ------------------------------------------------------------------ Apple-webservice
    if (route[0] === "v1") {
      if (route[1] === "log" && req.method === "POST") {
        try { console.warn("Apple Wallet log", JSON.stringify(await req.json()).slice(0, 1000)); } catch { /* leeg */ }
        return new Response(null, { status: 200 });
      }
      const cfg = await loadConfig(admin);

      // Lijst van gewijzigde kaarten voor een toestel
      if (route[1] === "devices" && route[3] === "registrations" && route.length === 5 && req.method === "GET") {
        if (route[4] !== cfg.pass_type_id) return new Response(null, { status: 404 });
        const since = Number(new URL(req.url).searchParams.get("passesUpdatedSince") ?? "0") || 0;
        const { data: regs } = await admin.from("apple_registrations").select("customer_id").eq("device_id", route[2]);
        if (!regs?.length) return new Response(null, { status: 404 });
        const { data: passes } = await admin.from("wallet_passes").select("customer_id, synced_at, created_at")
          .eq("platform", "apple").in("customer_id", regs.map((r) => r.customer_id));
        const changed = (passes ?? []).filter((p) => updatedAt(p).getTime() > since);
        if (!changed.length) return new Response(null, { status: 204 });
        const last = Math.max(...changed.map((p) => updatedAt(p).getTime()));
        return json({ serialNumbers: changed.map((p) => p.customer_id), lastUpdated: String(last) });
      }

      // Vanaf hier: altijd met het geheime token van de kaart
      const auth = req.headers.get("Authorization") ?? "";
      const token = auth.startsWith("ApplePass ") ? auth.slice(10) : "";
      const serial = route[1] === "passes" ? route[3] : route[5];
      const passType = route[1] === "passes" ? route[2] : route[4];
      if (!serial || !UUID_RE.test(serial) || passType !== cfg.pass_type_id) return new Response(null, { status: 404 });
      const pass = await passFor(admin, serial);
      if (!pass || !token || pass.auth_token !== token) return new Response(null, { status: 401 });

      // Toestel registreert zich voor updates
      if (route[1] === "devices" && route[3] === "registrations" && route.length === 6) {
        const device = route[2];
        if (req.method === "POST") {
          let pushToken = "";
          try { pushToken = (await req.json()).pushToken ?? ""; } catch { /* leeg */ }
          if (!pushToken || pushToken.length > 400 || device.length > 200) return new Response(null, { status: 400 });
          const { data: existing } = await admin.from("apple_registrations").select("device_id")
            .eq("device_id", device).eq("customer_id", serial).maybeSingle();
          await admin.from("apple_registrations").upsert({ device_id: device, customer_id: serial, push_token: pushToken },
            { onConflict: "device_id,customer_id" });
          if (!existing) welcomeSoon(admin, serial);
          return new Response(null, { status: existing ? 200 : 201 });
        }
        if (req.method === "DELETE") {
          await admin.from("apple_registrations").delete().eq("device_id", device).eq("customer_id", serial);
          return new Response(null, { status: 200 });
        }
      }

      // Nieuwste versie van de kaart
      if (route[1] === "passes" && req.method === "GET") {
        const updated = updatedAt(pass);
        const since = req.headers.get("If-Modified-Since");
        if (since && Math.floor(updated.getTime() / 1000) <= Math.floor(new Date(since).getTime() / 1000)) {
          return new Response(null, { status: 304 });
        }
        const customer = await loadCustomer(admin, serial);
        const merchant = await loadMerchant(admin, customer.merchant_id);
        return pkpass(await buildPass(cfg, merchant, customer, pass, await rewardTitle(admin, merchant.id)), updated);
      }
      return new Response(null, { status: 404 });
    }

    // ------------------------------------------------------------------ Download via korte link
    if (route[0] === "pass" && req.method === "GET") {
      const serial = route[1] ?? "";
      const q = new URL(req.url).searchParams;
      const exp = Number(q.get("e") ?? "0");
      if (!UUID_RE.test(serial) || !exp || exp < Date.now() / 1000) {
        return new Response("Deze link is verlopen. Probeer opnieuw via uw stempelkaart.", { status: 410 });
      }
      const pass = await passFor(admin, serial);
      if (!pass || (await downloadSig(pass.auth_token, serial, exp)) !== q.get("s")) {
        return new Response("Ongeldige link.", { status: 403 });
      }
      const cfg = await loadConfig(admin);
      const customer = await loadCustomer(admin, serial);
      const merchant = await loadMerchant(admin, customer.merchant_id);
      return pkpass(await buildPass(cfg, merchant, customer, pass, await rewardTitle(admin, merchant.id)), updatedAt(pass));
    }

    // ------------------------------------------------------------------ Acties vanuit de webapp
    if (req.method !== "POST") return json({ error: "Onbekende aanvraag" }, 404);
    let body: Record<string, string | undefined>;
    try { body = await req.json(); } catch { return json({ error: "Ongeldige aanvraag" }, 400); }

    if (body.action === "pass-link") {
      const cfg = await loadConfig(admin);
      if (!isReady(cfg)) return json({ error: "Apple Wallet is nog niet beschikbaar" }, 503);
      const { data: info, error } = await asCaller(req).rpc("customer_wallet_info", { p_slug: body.slug ?? "" });
      if (error) return json({ error: error.message }, 403);
      const customer = await loadCustomer(admin, info.customer_id);
      let pass = await passFor(admin, customer.id);
      if (!pass) {
        const merchant = await loadMerchant(admin, info.merchant_id);
        await admin.from("wallet_passes").insert({
          customer_id: customer.id, merchant_id: info.merchant_id, platform: "apple", object_id: customer.id,
          auth_token: randomToken(), last_balance: customer.stamp_balance, last_credits: customer.reward_credits,
          quote_date: merchant.branding.daily_quote ? belgianDate() : null,
        });
        await admin.from("customer_notify_state").upsert({
          customer_id: customer.id, last_balance: customer.stamp_balance, last_credits: customer.reward_credits,
        }, { onConflict: "customer_id", ignoreDuplicates: true });
        pass = await passFor(admin, customer.id);
      }
      const exp = Math.floor(Date.now() / 1000) + 600;
      const sig = await downloadSig(pass!.auth_token, customer.id, exp);
      const base = `${Deno.env.get("SUPABASE_URL")}/functions/v1/apple-wallet`;
      return json({ url: `${base}/pass/${customer.id}?e=${exp}&s=${sig}` });
    }

    if (body.action?.startsWith("admin-")) {
      const { data: who } = await asCaller(req).rpc("am_i_platform_admin");
      if (!who?.is_admin) return json({ error: "Enkel voor de platformbeheerder" }, 403);
      if (!who?.mfa_ok) return json({ error: "Bevestig eerst met uw tweestapsverificatie" }, 403);
      const cfg = await loadConfig(admin);
      const save = async (patch: Record<string, unknown>) => {
        const { error } = await admin.from("apple_wallet_config")
          .upsert({ id: 1, ...patch, updated_at: new Date().toISOString() }, { onConflict: "id" });
        if (error) throw new UserError(error.code === "23514" ? "Controleer het formaat van de gegevens." : "Bewaren mislukt.");
        return publicStatus(await loadConfig(admin));
      };

      switch (body.action) {
        case "admin-status":
          return json(publicStatus(cfg));
        case "admin-set-ids": {
          const team = (body.team_id ?? "").trim().toUpperCase();
          const passType = (body.pass_type_id ?? "").trim();
          if (!/^[A-Z0-9]{10}$/.test(team)) throw new UserError("Het Team ID bestaat uit 10 letters en cijfers.");
          if (!/^pass\.[A-Za-z0-9.-]+$/.test(passType)) throw new UserError("De Pass Type ID begint met pass.");
          return json(await save({ team_id: team, pass_type_id: passType }));
        }
        case "admin-make-csr": {
          // Bestaat er al een aanvraag zonder certificaat? Dan dezelfde teruggeven.
          if (cfg.csr_pem && !cfg.cert_pem && body.renew !== "yes") return json({ csr: cfg.csr_pem });
          const { privateKeyPem, csrPem } = await makeCsr();
          await save({ private_key_pem: privateKeyPem, csr_pem: csrPem, cert_pem: null, cert_expires_at: null });
          return json({ csr: csrPem });
        }
        case "admin-upload-cert": {
          const { certPem, expiresAt, passTypeId } = checkCert(body.cer_base64 ?? "", cfg);
          return json(await save({ cert_pem: certPem, cert_expires_at: expiresAt, pass_type_id: passTypeId }));
        }
        case "admin-upload-apns": {
          const keyId = (body.key_id ?? "").trim().toUpperCase();
          if (!/^[A-Z0-9]{10}$/.test(keyId)) throw new UserError("Het Key ID bestaat uit 10 letters en cijfers.");
          const p8 = await checkApnsKey(body.p8 ?? "");
          return json(await save({ apns_key_id: keyId, apns_key_p8: p8 }));
        }
      }
    }
    return json({ error: "Onbekende actie" }, 400);
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message }, 400);
    console.error(e);
    return json({ error: "Er ging iets mis. Probeer het later opnieuw." }, 500);
  }
});
