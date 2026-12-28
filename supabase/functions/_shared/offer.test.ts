// deno test supabase/functions/_shared/offer.test.ts
import { bodyOf, endOfDay, noticeText, offerText, shortDate, showUntil } from "./offer.ts";
import { type AppleConfig, type ApplePass, passJson } from "./apple-wallet.ts";

function check(ok: boolean, what: string) {
  if (!ok) throw new Error(what);
}

const merchant = { id: "m", slug: "test", name: "Testzaak", stamp_goal: 10, near_reward_threshold: 2, branding: {},
  tiers: [{ threshold: 10, title: "Gratis brood" }] };
const customer = { id: "c", first_name: "Sofie", stamp_balance: 3, reward_credits: 0 };
const cfg = { team_id: "AB12CD34EF", pass_type_id: "pass.test" } as AppleConfig;
const card = (extra: Partial<ApplePass>) =>
  passJson(cfg, merchant, customer, { customer_id: "c", auth_token: "t", last_message: null, synced_at: null, ...extra }).storeCard;

Deno.test("titel en bericht worden één leesbare tekst", () => {
  check(offerText("Kerstbrood nieuw", "Vanaf vrijdag.") === "Kerstbrood nieuw: Vanaf vrijdag.", "dubbelpunt");
  check(offerText("Kerstbrood is er!", "Vanaf vrijdag.") === "Kerstbrood is er! Vanaf vrijdag.", "dubbel leesteken");
});

Deno.test("de einddatum volgt de Belgische dag", () => {
  const laat = new Date("2026-12-30T23:30:00Z"); // 31 december in België
  check(showUntil(1, laat) === "2026-12-31", "enkel vandaag");
  check(showUntil(3, laat) === "2027-01-02", "over de jaargrens");
  check(endOfDay("2026-12-31") === "2027-01-01T00:00:00+01:00", "einde van de dag");
  check(shortDate("2027-01-02") === "2 jan", "korte datum");
});

Deno.test("Apple-kaart: lopende aanbieding vooraan, volledige tekst eerst op de achterkant", () => {
  const text = "Kerstbrood nieuw: Vanaf vrijdag.";
  const c = card({ last_message: text, offer_title: "Kerstbrood nieuw", offer_text: text, offer_until: showUntil(1) });
  check(c.auxiliaryFields[0].value === "Kerstbrood nieuw", "titel ontbreekt op de voorkant");
  check(c.backFields[0].key === "bericht" && c.backFields[0].value === text, "tekst niet bovenaan");
  const meldingen = [...c.auxiliaryFields, ...c.secondaryFields, ...c.backFields].filter((f) => "changeMessage" in f);
  check(meldingen.length === 1, "er mag maar één veld een melding geven");
});

Deno.test("Apple-kaart: de aanbieding blijft leesbaar na een persoonlijk bericht", () => {
  const c = card({ last_message: "Bijna aan uw beloning", offer_title: "Kerstbrood", offer_text: "Kerstbrood: nu", offer_until: showUntil(3) });
  check(c.backFields[0].value === "Kerstbrood: nu" && c.backFields[1].key === "bericht", "aanbieding verdwenen");
});

Deno.test("Apple-kaart: een verlopen aanbieding staat er niet meer op", () => {
  const c = card({ last_message: "Kerstbrood: nu", offer_title: "Kerstbrood", offer_text: "Kerstbrood: nu", offer_until: "2020-01-01" });
  check(c.auxiliaryFields[0].value === "Gratis brood", "beloning ontbreekt");
});

Deno.test("melding met einddatum, en het bericht er weer uit", () => {
  const text = noticeText("20 % korting", "Kom vandaag nog langs.", "2026-12-28");
  check(text === "T/m 28 december: 20 % korting: Kom vandaag nog langs.", text);
  check(bodyOf(text, "20 % korting") === "Kom vandaag nog langs.", "bericht");
  check(bodyOf(`${text} (28 dec)`, "20 % korting") === "Kom vandaag nog langs.", "herhaald bericht");
  check(bodyOf("Kerstbrood is er! Vanaf vrijdag.", "Kerstbrood is er!") === "Vanaf vrijdag.", "oude tekst");
});

Deno.test("Apple-kaart: staat de aanbieding op de afbeelding, dan blijft de beloning leesbaar", () => {
  const c = passJson(cfg, merchant, customer, { customer_id: "c", auth_token: "t", last_message: "x", synced_at: null,
    offer_title: "Kerstbrood", offer_text: "Kerstbrood: nu", offer_until: showUntil(1) }, true).storeCard;
  check(c.auxiliaryFields[0].value === "Gratis brood", "beloning verdwenen");
  check(c.backFields[0].value === "Kerstbrood: nu", "tekst niet op de achterkant");
});

Deno.test("Apple-kaart: tegel naar de klantenpagina zolang de aanbieding loopt", () => {
  const tiles = (until: string) => {
    const pass = passJson(cfg, { ...merchant, branding: { website_url: "https://zaak.be/" } }, customer, {
      customer_id: "c", auth_token: "t", last_message: null, synced_at: null,
      offer_title: "Kerstbrood", offer_text: "Kerstbrood: Vanaf vrijdag.", offer_until: until,
    });
    return ((pass as { featuredActions?: { type: string; url: string }[] }).featuredActions ?? []);
  };
  const open = tiles("2999-01-01");
  check(open.map((t) => t.type).join() === "viewOffersRewards,shop", "aanbieding eerst, dan website");
  check(open[0].url.endsWith("/s/test"), "naar de klantenpagina");
  check(tiles("2000-01-01").map((t) => t.type).join() === "shop", "voorbij: enkel de website");
});
