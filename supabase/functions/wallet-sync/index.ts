// Wordt door de database aangeroepen (trigger) als het saldo van een klant verandert.
// Werkt de Wallet-kaart bij en stuurt meteen één melding bij nieuwe stempels of een nieuwe beloning,
// ook als er meerdere stempels tegelijk bijkomen (zie 0027).
// "Bijna aan uw beloning" vertrekt pas 24 uur na de laatste stempel: de database roept deze
// functie dan opnieuw aan (private.queue_near_rewards, zie 0018).
//
// Veilig om vaker aan te roepen: de functie leest altijd de echte stand uit de database
// en onthoudt wat al gemeld is (customer_notify_state). Een melding vertrekt dus nooit twee keer.
import { json } from "../_shared/cors.ts";
import { asAdmin, loadCustomer, loadMerchant } from "../_shared/admin.ts";
import { addMessage, APP_URL, removeRewardMessages, updateObject } from "../_shared/google-wallet.ts";
import { isRewardMessage, rewardMessageOutdated, syncPlan } from "../_shared/rewards.ts";
import { sendPush } from "../_shared/push.ts";
import { loadConfig, pushUpdate } from "../_shared/apple-wallet.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Enkel POST" }, 405);
  let customerId = "";
  try { customerId = (await req.json()).customer_id ?? ""; } catch { /* leeg */ }
  if (!UUID_RE.test(customerId)) return json({ error: "Ongeldige klant" }, 400);

  const admin = asAdmin();
  try {
    // Twee wijzigingen vlak na elkaar: wie de stand als eerste bijwerkt, meldt. De andere kijkt opnieuw.
    for (let attempt = 0; attempt < 4; attempt++) {
      const result = await sync(admin, customerId);
      if (result) return json(result);
    }
    throw new Error("stand blijft veranderen");
  } catch (e) {
    console.error(e);
    return json({ error: "sync mislukt" }, 500);
  }
});

/** Null als een andere aanroep intussen de stand bijwerkte. */
async function sync(admin: ReturnType<typeof asAdmin>, customerId: string) {
  const customer = await loadCustomer(admin, customerId);
  const merchant = await loadMerchant(admin, customer.merchant_id);

  // 1. Kaart bijwerken
  const { data: pass } = await admin.from("wallet_passes").select("object_id")
    .eq("customer_id", customerId).eq("platform", "google").maybeSingle();
  let onCard = false;
  if (pass) {
    onCard = await updateObject(merchant, customer);
    await admin.from("wallet_passes").update({
      last_balance: customer.stamp_balance, last_credits: customer.reward_credits,
      synced_at: new Date().toISOString(),
    }).eq("customer_id", customerId).eq("platform", "google");
  }

  // 1b. Apple Wallet-kaart: markeren als gewijzigd (de iPhone haalt ze opnieuw op)
  const { data: applePass } = await admin.from("wallet_passes").select("last_message")
    .eq("customer_id", customerId).eq("platform", "apple").maybeSingle();
  const appleUpdate = async (message?: string) => {
    if (!applePass) return 0;
    await admin.from("wallet_passes").update({
      last_balance: customer.stamp_balance, last_credits: customer.reward_credits, synced_at: new Date().toISOString(),
      ...(message ? { last_message: message, last_message_at: new Date().toISOString() } : {}),
    }).eq("customer_id", customerId).eq("platform", "apple");
    return pushUpdate(admin, await loadConfig(admin), customerId);
  };

  // 2. Is er iets nieuws om te melden?
  const { data: state } = await admin.from("customer_notify_state").select("last_balance, last_credits, near_due_at")
    .eq("customer_id", customerId).maybeSingle();
  const plan = state ? syncPlan(merchant, customer, state, new Date()) : { message: null, near_due_at: null };
  const next = {
    last_balance: customer.stamp_balance, last_credits: customer.reward_credits,
    near_due_at: plan.near_due_at, updated_at: new Date().toISOString(),
  };
  if (state) {
    // Enkel bijwerken als de stand nog dezelfde is als hierboven gelezen: zo vertrekt een melding nooit twee keer.
    const claim = admin.from("customer_notify_state").update(next).eq("customer_id", customerId)
      .eq("last_balance", state.last_balance).eq("last_credits", state.last_credits);
    const { data: claimed, error } = await (state.near_due_at ? claim.eq("near_due_at", state.near_due_at) : claim.is("near_due_at", null))
      .select("customer_id");
    if (error) throw error;
    if (!claimed.length) return null;
  } else {
    const { error } = await admin.from("customer_notify_state").upsert({ customer_id: customerId, ...next }, { onConflict: "customer_id" });
    if (error) throw error;
  }
  const message = plan.message;

  // 3. Beloning gegeven: ook het oude bericht "U verdiende …" van de kaart halen, zonder melding.
  if (rewardMessageOutdated(customer, state)) {
    if (onCard && pass) await removeRewardMessages(pass.object_id);
    const old = applePass?.last_message;
    if (old && !message && isRewardMessage(old, old)) {
      // Enkel als het bericht intussen niet vervangen is (bv. door een aanbieding).
      await admin.from("wallet_passes").update({ last_message: "" })
        .eq("customer_id", customerId).eq("platform", "apple").eq("last_message", old);
    }
  }
  if (!message) return { ok: true, card: onCard, apple: await appleUpdate(), notified: false };

  if (onCard && pass) await addMessage(pass.object_id, message.title, message.body);
  const apple = await appleUpdate(`${message.title} ${message.body}`);
  const { data: subs } = await admin.from("push_subscriptions").select("id, endpoint, p256dh, auth")
    .eq("customer_id", customerId);
  const pushed = await sendPush(admin, subs ?? [], { ...message, url: `${APP_URL}/s/${merchant.slug}` });
  return { ok: true, card: onCard, apple, notified: true, pushed };
}
