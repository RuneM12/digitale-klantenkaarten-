// Rooktest tegen een lokaal draaiende Supabase (supabase start + db reset).
// Controleert dat de logins uit seed.sql werken en dat de afscherming klopt
// via de echte API, zoals de webapp ze gebruikt.
//
// Gebruik: SUPABASE_URL=... SUPABASE_ANON_KEY=... node scripts/smoke-logins.mjs
import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

// TOTP-code berekenen zoals een authenticator-app (RFC 6238)
function totp(base32Secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of base32Secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

const url = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const key = process.env.SUPABASE_ANON_KEY;
assert.ok(key, "SUPABASE_ANON_KEY ontbreekt");

const client = () => createClient(url, key, { auth: { persistSession: false } });
let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok   - ${name}`);
  } catch (e) {
    failures++;
    console.log(`FOUT - ${name}\n       ${e.message}`);
  }
}

await check("niet ingelogd: geen klanten zichtbaar", async () => {
  const { data, error } = await client().from("customers").select("id");
  assert.ok(error || (data ?? []).length === 0, "anon zag klanten");
});

await check("verkeerd wachtwoord wordt geweigerd", async () => {
  const { error } = await client().auth.signInWithPassword({ email: "bakkerij@demo.test", password: "fout-wachtwoord1" });
  assert.ok(error, "inloggen lukte met fout wachtwoord");
});

await check("een buitenstaander die zich registreert krijgt geen sessie en geen toegang", async () => {
  const vreemde = client();
  const { data } = await vreemde.auth.signUp({ email: "nieuw@demo.test", password: "Willekeurig123" });
  assert.equal(data?.session ?? null, null, "kreeg meteen een sessie zonder e-mailbevestiging");
  const { data: rows } = await vreemde.from("merchants").select("id");
  assert.equal((rows ?? []).length, 0);
});

const bakker = client();
await check("Bakkerij Moriau kan inloggen", async () => {
  const { error } = await bakker.auth.signInWithPassword({ email: "bakkerij@demo.test", password: "Demo-wachtwoord1" });
  assert.ifError(error);
});

await check("Bakkerij Moriau ziet enkel zijn eigen zaak", async () => {
  const { data, error } = await bakker.rpc("my_merchants");
  assert.ifError(error);
  assert.deepEqual(data.map((m) => m.name), ["Bakkerij Moriau"]);
});

await check("Bakkerij Moriau ziet zijn 5 demoklanten", async () => {
  const { data, error } = await bakker.from("customers").select("id");
  assert.ifError(error);
  assert.equal(data.length, 5);
});

await check("Bakkerij Moriau kan saldo niet rechtstreeks wijzigen", async () => {
  const { error } = await bakker.from("customers").update({ stamp_balance: 99 }).eq("first_name", "Sofie");
  assert.ok(error, "saldo-wijziging werd aanvaard");
});

await check("Bakkerij Moriau is geen beheerder", async () => {
  const { data, error } = await bakker.rpc("am_i_platform_admin");
  assert.ifError(error);
  assert.equal(data.is_admin, false);
});

await check("Bakkerij Moriau kan geen handelaar aanmaken via de serverfunctie", async () => {
  const { error } = await bakker.functions.invoke("admin-create-merchant", {
    body: { name: "Indringer", slug: "indringer", owner_email: "x@demo.test" },
  });
  assert.ok(error, "serverfunctie aanvaardde een gewone handelaar");
  assert.equal(error.context?.status, 403);
});

const beheer = client();
await check("beheerder kan inloggen", async () => {
  const { error } = await beheer.auth.signInWithPassword({ email: "beheerder@demo.test", password: "Demo-wachtwoord1" });
  assert.ifError(error);
});

await check("beheerder zonder tweestapsverificatie ziet nog geen handelaars", async () => {
  const { data: who } = await beheer.rpc("am_i_platform_admin");
  assert.deepEqual(who, { is_admin: true, mfa_ok: false });
  const { data } = await beheer.from("merchants").select("id");
  assert.equal(data.length, 0);
});

await check("serverfunctie weigert beheerder zonder tweestapsverificatie", async () => {
  const { error } = await beheer.functions.invoke("admin-create-merchant", {
    body: { name: "Test", slug: "test-zaak", owner_email: "x@demo.test" },
  });
  assert.equal(error?.context?.status, 403);
});

await check("beheerder koppelt een authenticator-app en ziet daarna alle handelaars", async () => {
  const { data: enrolled, error } = await beheer.auth.mfa.enroll({ factorType: "totp" });
  assert.ifError(error);
  const { error: verifyError } = await beheer.auth.mfa.challengeAndVerify({
    factorId: enrolled.id,
    code: totp(enrolled.totp.secret),
  });
  assert.ifError(verifyError);
  const { data } = await beheer.from("merchants").select("name");
  assert.ok(data.some((m) => m.name === "Bakkerij Moriau"));
});

await check("beheerder maakt een nieuwe handelaar aan en nodigt de eigenaar uit", async () => {
  const { data, error } = await beheer.functions.invoke("admin-create-merchant", {
    body: { name: "Rooktest Koffiebar", slug: "rooktest-koffiebar", loyalty_mode: "points", owner_email: "koffiebar@demo.test" },
  });
  if (error) assert.fail(`status ${error.context?.status}: ${JSON.stringify(await error.context?.json?.())}`);
  assert.equal(data.merchant.slug, "rooktest-koffiebar");
});

await check("dezelfde link een tweede keer aanmaken wordt geweigerd", async () => {
  const { error } = await beheer.functions.invoke("admin-create-merchant", {
    body: { name: "Dubbel", slug: "rooktest-koffiebar", owner_email: "ander@demo.test" },
  });
  assert.equal(error?.context?.status, 409);
});

await check("Bakkerij Moriau ziet de nieuwe handelaar niet", async () => {
  const { data } = await bakker.from("merchants").select("slug");
  assert.deepEqual(data.map((m) => m.slug), ["bakkerij-moriau"]);
});

// ---------------------------------------------------------------------
// Stap 2: klant scant, vraagt aan, kassa keurt goed (met live update)
// ---------------------------------------------------------------------
const klant = client();
let requestId;
await check("klant krijgt een anonieme sessie op de klantenpagina", async () => {
  const { error } = await klant.auth.signInAnonymously();
  assert.ifError(error);
  const { data } = await klant.rpc("public_merchant", { p_slug: "bakkerij-moriau" });
  assert.equal(data.name, "Bakkerij Moriau");
});

await check("klant registreert en krijgt 1 welkomststempel", async () => {
  const { data, error } = await klant.rpc("customer_register", {
    p_slug: "bakkerij-moriau", p_first_name: "Rooktest", p_email: "rooktest@demo.test", p_accept_privacy: true,
  });
  assert.ifError(error);
  assert.equal(data.stamp_balance, 1);
});

await check("klant vraagt een stempel aan en de kassa krijgt dat live binnen", async () => {
  const statuses = [];
  const received = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`geen live melding op de kassa (status: ${statuses.join(" > ")})`)), 15000);
    const channel = bakker
      .channel("rooktest-kassa")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "scan_requests" },
        (payload) => { clearTimeout(timer); bakker.removeChannel(channel); resolve(payload.new); })
      .subscribe(async (status, err) => {
        statuses.push(err ? `${status}(${err.message})` : status);
        if (status !== "SUBSCRIBED") return;
        await new Promise((r) => setTimeout(r, 1500));
        const { data, error } = await klant.rpc("request_stamp", { p_slug: "bakkerij-moriau" });
        if (error) reject(error);
        requestId = data;
      });
  });
  const row = await received;
  assert.equal(row.id, requestId);
});

await check("kassa ziet de aanvraag, keurt 3 broden goed en de gsm krijgt dat live binnen", async () => {
  const { data: queue } = await bakker.from("scan_requests").select("id").eq("status", "pending");
  assert.ok(queue.some((r) => r.id === requestId), "aanvraag niet in de wachtrij");

  const statuses = [];
  let approved = false;
  const received = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(
      `geen live update binnen 15 seconden (status: ${statuses.join(" > ")}; goedgekeurd: ${approved})`)), 15000);
    const channel = klant
      .channel("rooktest")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "scan_requests", filter: `id=eq.${requestId}` },
        (payload) => { clearTimeout(timer); klant.removeChannel(channel); resolve(payload.new); })
      .subscribe(async (status, err) => {
        statuses.push(err ? `${status}(${err.message})` : status);
        if (status !== "SUBSCRIBED") return;
        await new Promise((r) => setTimeout(r, 1500));
        const { error } = await bakker.rpc("approve_request", { p_request_id: requestId, p_count: 3 });
        if (error) reject(error);
        approved = true;
      });
  });
  const row = await received;
  assert.equal(row.status, "approved");
  assert.equal(row.stamps_awarded, 3);
  const { data: card } = await klant.rpc("customer_card", { p_slug: "bakkerij-moriau" });
  assert.equal(card.stamp_balance, 4);
});

await check("klant kan geen klantgegevens van anderen lezen", async () => {
  const { data } = await klant.from("customers").select("id");
  assert.equal((data ?? []).length, 0);
});

if (failures) {
  console.log(`\n${failures} controle(s) mislukt`);
  process.exit(1);
}
console.log("\nAlle controles geslaagd");
