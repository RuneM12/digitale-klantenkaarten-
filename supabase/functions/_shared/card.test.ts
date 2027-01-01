// Draaien: deno test -A supabase/functions/_shared/card.test.ts
import { cardQr, stampRow } from "./card.ts";
import { cardState, loyaltyClass, type Merchant } from "./google-wallet.ts";
import { type AppleConfig, type ApplePass, passJson } from "./apple-wallet.ts";
import * as web from "../../../apps/web/src/lib/cardQr.ts";

const eq = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is niet ${JSON.stringify(b)}`);
};
const ID = "3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90";
const plain: Merchant = {
  id: "z", slug: "zaak", name: "Zaak", stamp_goal: 10, near_reward_threshold: 2, branding: { stamp_emoji: "🍔" },
  tiers: [{ threshold: 5, title: "5 % korting" }, { threshold: 10, title: "10 % korting" }],
};
const photo: Merchant = { ...plain, branding: { ...plain.branding, card_photo_url: "https://x.test/kaart.jpg" } };
const customer = { id: ID, first_name: "Sofie", stamp_balance: 3, reward_credits: 0, rewards: [] };
const pass = { customer_id: ID, auth_token: "t", last_message: null, synced_at: null } as ApplePass;
const cfg = { team_id: "T", pass_type_id: "pass.x" } as AppleConfig;

Deno.test("de webapp leest de QR-code en tekent dezelfde stempelrij als de kaart", () => {
  eq(web.readScan(cardQr(ID)), { kind: "customer", id: ID });
  eq(web.readScan("https://x.test/s/lucky-meat"), { kind: "sign" });
  eq(web.readScan(`https://x.test/k/${ID}/meer`), { kind: "other" });
  eq(web.readScan("zomaar tekst"), { kind: "other" });
  for (const [goal, balance] of [[10, 3], [6, 6], [12, 0], [20, 14], [5, 9]]) {
    eq(stampRow({ stamp_goal: goal, branding: { stamp_emoji: "🍔" } }, balance), web.stampRow("🍔", balance, goal));
  }
  eq(stampRow(plain, 3), "🍔🍔🍔○○○○○○○");
});

Deno.test("een eigen emoji: de laatst getypte, ook samengestelde, geen letters", () => {
  eq(web.lastEmoji("🍔❤️"), "❤️");
  eq(web.lastEmoji("👨‍🍳"), "👨‍🍳");
  eq(web.lastEmoji("🇧🇪"), "🇧🇪");
  eq(web.lastEmoji("abc 12"), undefined);
});

Deno.test("Apple: elke kaart heeft een QR-code, enkel de kaart met foto heeft emoji-stempels", () => {
  const a = passJson(cfg, plain, customer, pass), b = passJson(cfg, photo, customer, pass, false, false, true);
  eq([a.barcodes?.[0].message, a.barcodes?.[0].altText], [cardQr(ID), "Powered by Loyaal"]);
  eq(b.barcodes, a.barcodes);
  eq(a.storeCard.secondaryFields?.[0].key, "naam");
  eq(b.storeCard.secondaryFields, [{ key: "rij", label: "NOG 2 STEMPELS TOT 5 % KORTING", value: "🍔🍔🍔○○○○○○○" }]);
  const ready = passJson(cfg, photo, { ...customer, reward_credits: 1, rewards: ["5 % korting"] }, pass, false, false, true);
  eq(ready.storeCard.secondaryFields?.[0].label, "KLAAR VOOR U: 5 % KORTING");
});

Deno.test("Google: QR-code altijd, foto en stempelrij enkel met een kaartfoto", () => {
  eq(cardState(plain, customer).barcode?.value, cardQr(ID));
  eq(cardState(plain, customer).textModulesData.some((t) => t.id === "stempels"), false);
  eq(cardState(photo, customer).textModulesData[0], { id: "stempels", header: "3 van 10 stempels", body: "🍔🍔🍔○○○○○○○" });
  eq("heroImage" in loyaltyClass(plain, "https://x.test"), false);
  eq("heroImage" in loyaltyClass(photo, "https://x.test"), true);
});

Deno.test("QR-code enkel als de zaak ze scant", () => {
  for (const [stamp_method, qr] of [["request", false], ["scan", true], ["both", true]] as const) {
    for (const m of [{ ...plain, stamp_method }, { ...photo, stamp_method }]) {
      eq("barcodes" in passJson(cfg, m, customer, pass), qr);
      eq("barcode" in cardState(m, customer), qr);
    }
  }
});
