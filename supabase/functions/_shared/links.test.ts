// deno test supabase/functions/_shared/links.test.ts
import { type AppleConfig, passJson } from "./apple-wallet.ts";
import { loyaltyObject, type Merchant } from "./google-wallet.ts";

function check(ok: boolean, what: string) {
  if (!ok) throw new Error(what);
}

const zaak = (branding: Merchant["branding"]): Merchant =>
  ({ id: "m", slug: "test", name: "Testzaak", stamp_goal: 10, near_reward_threshold: 2, branding });
const customer = { id: "c", first_name: "Sofie", stamp_balance: 3, reward_credits: 0 };
const cfg = { team_id: "AB12CD34EF", pass_type_id: "pass.test" } as AppleConfig;
const apple = (m: Merchant) =>
  JSON.parse(JSON.stringify(passJson(cfg, m, customer, { customer_id: "c", auth_token: "t", last_message: null, synced_at: null }, false)));
const google = (m: Merchant) => JSON.parse(JSON.stringify(loyaltyObject(m, customer)));

Deno.test("met website: tegel onder de Apple-kaart en knop op de Google-kaart", () => {
  const m = zaak({ website_url: "https://zaak.test/", review_url: "https://g.page/r/abc/review" });
  const actions = apple(m).featuredActions;
  check(actions.length === 1 && actions[0].type === "shop" && actions[0].url === "https://zaak.test/", "tegel ontbreekt");
  check(google(m).appLinkData.webAppLinkInfo.appTarget.targetUri.uri === "https://zaak.test/", "knop ontbreekt");
  const back = apple(m).storeCard.backFields.map((f: { key: string }) => f.key);
  check(back.includes("website") && back.includes("reviews"), "links op de achterkant ontbreken");
});

Deno.test("zonder website: geen tegel en geen knop", () => {
  check(!("featuredActions" in apple(zaak({}))), "lege tegel");
  check(!("appLinkData" in google(zaak({}))), "lege knop");
});
