// Webmeldingen (Web Push). Het sleutelpaar (VAPID) wordt de eerste keer door deze
// functie zelf gemaakt en in de tabel push_vapid bewaard. Het komt nooit in de browser
// (enkel het publieke deel) en nooit in de code of de chat.
import * as webpush from "jsr:@negrel/webpush@0.5.0";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { APP_URL } from "./google-wallet.ts";

let cached: { keys: CryptoKeyPair; publicKey: string } | null = null;

export async function vapid(admin: SupabaseClient): Promise<{ keys: CryptoKeyPair; publicKey: string }> {
  if (cached) return cached;
  const { data } = await admin.from("push_vapid").select("public_key, private_key").eq("id", 1).maybeSingle();
  let keys: CryptoKeyPair;
  if (data) {
    keys = await webpush.importVapidKeys({ publicKey: data.public_key, privateKey: data.private_key });
  } else {
    const fresh = await webpush.generateVapidKeys({ extractable: true });
    const exported = await webpush.exportVapidKeys(fresh);
    // Bij twee gelijktijdige eerste aanvragen wint de eerste; daarna lezen we opnieuw.
    await admin.from("push_vapid").insert({ id: 1, public_key: exported.publicKey, private_key: exported.privateKey });
    const { data: again } = await admin.from("push_vapid").select("public_key, private_key").eq("id", 1).single();
    keys = await webpush.importVapidKeys({ publicKey: again!.public_key, privateKey: again!.private_key });
  }
  cached = { keys, publicKey: await webpush.exportApplicationServerKey(keys) };
  return cached;
}

type Sub = { id: string; endpoint: string; p256dh: string; auth: string };

/** Stuurt één melding naar een lijst gsm's. Verlopen abonnementen worden opgeruimd. */
export async function sendPush(
  admin: SupabaseClient,
  subs: Sub[],
  message: { title: string; body: string; url?: string },
): Promise<number> {
  if (!subs.length) return 0;
  const { keys } = await vapid(admin);
  const server = await webpush.ApplicationServer.new({ contactInformation: APP_URL, vapidKeys: keys });
  const payload = JSON.stringify(message);
  let ok = 0;
  for (const s of subs) {
    try {
      await server.subscribe({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } })
        .pushTextMessage(payload, { ttl: 60 * 60 * 24 });
      ok++;
    } catch (e) {
      if (e instanceof webpush.PushMessageError && (e.isGone() || e.response.status === 404)) {
        await admin.from("push_subscriptions").delete().eq("id", s.id);
      } else {
        await admin.from("push_subscriptions").update({ last_error: String(e).slice(0, 200) }).eq("id", s.id);
      }
    }
  }
  return ok;
}
