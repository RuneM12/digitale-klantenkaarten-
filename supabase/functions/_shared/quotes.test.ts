// deno test supabase/functions/_shared/quotes.test.ts
import { belgianDate, quoteOfTheDay, QUOTES } from "./quotes.ts";
import { cardState, type Merchant } from "./google-wallet.ts";
import { type AppleConfig, passJson } from "./apple-wallet.ts";

function check(ok: boolean, what: string) {
  if (!ok) throw new Error(what);
}

const merchant = (daily_quote?: boolean): Merchant => ({
  id: "m", slug: "test", name: "Testzaak", stamp_goal: 10, near_reward_threshold: 2, branding: { daily_quote },
});
const customer = { id: "c", first_name: "Sofie", stamp_balance: 3, reward_credits: 0 };
const cfg = { team_id: "AB12CD34EF", pass_type_id: "pass.test" } as AppleConfig;
const applePass = { customer_id: "c", auth_token: "t", last_message: null, synced_at: null };

Deno.test("de dag wisselt om middernacht Belgische tijd, zomer en winter", () => {
  check(belgianDate(new Date("2026-12-22T22:59:00Z")) === "2026-12-22", "winter, voor middernacht");
  check(belgianDate(new Date("2026-12-22T23:00:00Z")) === "2026-12-23", "winter, na middernacht");
  check(belgianDate(new Date("2026-07-01T22:00:00Z")) === "2026-07-02", "zomer, na middernacht");
});

Deno.test("elke dag een andere quote, tot de hele lijst getoond is", () => {
  const seen = new Set<string>();
  for (let i = 0; i < QUOTES.length; i++) seen.add(quoteOfTheDay(new Date(Date.UTC(2026, 11, 22 + i, 12))));
  check(seen.size === QUOTES.length, `${seen.size} verschillende quotes in plaats van ${QUOTES.length}`);
});

Deno.test("Google-kaart: enkel een quote als de zaak dat wil", () => {
  const ids = (m: Merchant) => cardState(m, customer).textModulesData.map((t) => t.id).join();
  check(ids(merchant()) === "status", "standaard geen quote");
  check(ids(merchant(true)) === "status,quote", "quote ontbreekt");
});

Deno.test("Apple-kaart: enkel een quote als de zaak dat wil, en zonder melding", () => {
  const field = (m: Merchant) => passJson(cfg, m, customer, applePass, false).storeCard.backFields.find((f) => f.key === "quote");
  check(field(merchant()) === undefined, "standaard geen quote");
  const quote = field(merchant(true));
  check(quote?.value === quoteOfTheDay(), "quote ontbreekt");
  check(!("changeMessage" in quote!), "de quote mag geen melding geven");
});
