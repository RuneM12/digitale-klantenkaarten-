// deno test --allow-env supabase/functions/_shared/rewards.test.ts
import { cardState } from "./google-wallet.ts";
import { type AppleConfig, passJson } from "./apple-wallet.ts";
import { howToSave, isRewardMessage, rewardMessageOutdated, syncPlan, toGoText } from "./rewards.ts";

function equal(got: unknown, want: unknown) {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${JSON.stringify(got)} in plaats van ${JSON.stringify(want)}`);
}

const meat = {
  id: "m", slug: "lucky-meat", name: "Lucky Meat", stamp_goal: 10, near_reward_threshold: 2, euro_per_stamp: 25, branding: {},
  tiers: [{ threshold: 5, title: "5 % korting" }, { threshold: 10, title: "10 % korting" }],
};
const klant = (stamp_balance: number, rewards: string[] = [], welcome_gift: string | null = null) =>
  ({ id: "c", first_name: "Sofie", stamp_balance, reward_credits: rewards.length, rewards, welcome_gift });
const BURGER = "Gratis entrecôte burger";

const apple = (c: ReturnType<typeof klant>) => {
  const s = passJson({ team_id: "T", pass_type_id: "pass.test" } as AppleConfig, meat, c,
    { customer_id: "c", auth_token: "t", last_message: null, synced_at: null }).storeCard;
  return [s.headerFields[0].value, s.secondaryFields[1].value, s.auxiliaryFields[0].label, s.auxiliaryFields[0].value];
};

Deno.test("Apple-kaart volgt de drie stappen van Lucky Meat", () => {
  equal(apple(klant(0, [], BURGER)), ["0/10", "1 beloning", "BIJ UW EERSTE AANKOOP", BURGER]);
  equal(apple(klant(3)), ["3/10", "2 stempels", "VOLGENDE BELONING", "5 % korting"]);
  equal(apple(klant(5, ["5 % korting"])), ["5/10", "1 beloning", "KLAAR VOOR U", "5 % korting"]);
  equal(apple(klant(6)), ["6/10", "4 stempels", "VOLGENDE BELONING", "10 % korting"]);
  equal(apple(klant(0, ["5 % korting", "10 % korting"])), ["0/10", "2 beloningen", "KLAAR VOOR U", "5 % korting + 10 % korting"]);
});

Deno.test("Google-kaart toont het welkomstcadeau en de volgende beloning", () => {
  const nieuw = cardState(meat, klant(0, [], BURGER));
  equal(nieuw.secondaryLoyaltyPoints.balance.int, 1);
  equal(nieuw.textModulesData[0].body, "Gratis entrecôte burger. Toon deze kaart aan de kassa bij uw aankoop.");
  const verder = cardState(meat, klant(6)).textModulesData;
  equal(verder[0].body, "Nog 4 stempels tot 10 % korting.");
  equal(verder[1].body, howToSave(meat));
});

Deno.test("uitleg hoe men spaart", () => {
  equal(howToSave(meat), "Per € 25 krijgt u 1 stempel.\n5 stempels = 5 % korting.\n10 stempels = 10 % korting, daarna begint uw kaart opnieuw.");
  equal(howToSave({ ...meat, euro_per_stamp: null, tiers: [{ threshold: 10, title: "Gratis brood" }] }), "10 stempels = Gratis brood.");
});

const NU = new Date("2026-12-27T19:29:00Z");
const MORGEN = "2026-12-28T19:29:00.000Z";
const plan = (balance: number, rewards: string[], last_balance: number, last_credits: number, near_due_at: string | null = null, now = NU) => {
  const p = syncPlan(meat, klant(balance, rewards), { last_balance, last_credits, near_due_at }, now);
  return [p.message?.body ?? null, p.near_due_at];
};

Deno.test("een nieuwe beloning wordt meteen gemeld", () => {
  equal(plan(5, ["5 % korting"], 4, 0), ["U verdiende 5 % korting bij Lucky Meat. Toon uw kaart aan de kassa.", null]);
  equal(plan(1, ["5 % korting", "10 % korting"], 9, 1), ["U verdiende 10 % korting bij Lucky Meat. Toon uw kaart aan de kassa.", null]);
  equal(plan(1, ["5 % korting", "10 % korting"], 4, 0), ["U verdiende 5 % korting en 10 % korting bij Lucky Meat. Toon uw kaart aan de kassa.", null]);
  equal(plan(5, ["5 % korting"], 4, 0, MORGEN)[1], null); // de geplande 'bijna' vervalt
});

Deno.test("'bijna' vertrekt pas 24 uur na de laatste stempel, en één keer", () => {
  equal(plan(2, [], 1, 0), ["Nog 3 stempels tot 5 % korting.", null]); // nog te ver
  equal(plan(3, [], 2, 0), ["Nog 2 stempels tot 5 % korting.", MORGEN]);
  equal(plan(9, [], 5, 0), ["Nog 1 stempel tot 10 % korting.", MORGEN]);
  equal(plan(4, [], 3, 0, "2026-12-28T10:00:00.000Z"), ["Nog 1 stempel tot 5 % korting.", MORGEN]); // nieuwe stempel: opnieuw 24 uur
  equal(plan(4, [], 4, 0, MORGEN), [null, MORGEN]); // te vroeg
  equal(plan(4, [], 4, 0, MORGEN, new Date(MORGEN)), ["Nog 1 stempel tot 5 % korting.", null]);
  equal(plan(4, [], 4, 0, null), [null, null]); // al verstuurd
  equal(plan(4, [], 3, 0, null), ["Nog 1 stempel tot 5 % korting.", null]); // al verstuurd bij 3
});

Deno.test("inwisselen of een correctie stuurt niets te vroeg", () => {
  equal(plan(5, [], 5, 1), [null, null]);
  equal(plan(8, [], 8, 1, MORGEN), [null, MORGEN]); // ingewisseld: de planning blijft
  equal(plan(4, [], 6, 0), [null, null]);
  equal(plan(2, [], 4, 0, MORGEN), [null, null]); // niet meer dichtbij
});

const bakker = { ...meat, name: "Rune The Baker", stamp_goal: 6, euro_per_stamp: null, tiers: [{ threshold: 6, title: "1 gratis zuurdesembrood naar keuze" }] };

Deno.test("de zin onder de stempels", () => {
  equal(toGoText(2, "1 gratis zuurdesembrood naar keuze"), "Nog 2 stempels voor een gratis zuurdesembrood");
  equal(toGoText(1, "Gratis koffie"), "Nog 1 stempel voor uw gratis koffie");
  equal(toGoText(4, "10 % korting"), "Nog 4 stempels tot 10 % korting");
  equal(toGoText(3, "Uw beloning"), "Nog 3 stempels tot uw beloning");
});

Deno.test("meerdere stempels tegelijk geven één melding", () => {
  const state = { last_balance: 1, last_credits: 0, near_due_at: null };
  equal(syncPlan(bakker, klant(2), state, NU).message, { title: "1 stempel erbij!", body: "Nog 4 stempels voor een gratis zuurdesembrood." });
  equal(syncPlan(bakker, klant(4), state, NU).message, { title: "3 stempels erbij!", body: "Nog 2 stempels voor een gratis zuurdesembrood." });
  equal(syncPlan(bakker, klant(1), { ...state, last_balance: 3 }, NU).message, null); // aftrekken: geen melding
  // Kaart vol en meteen verder: enkel de felicitatie
  equal(syncPlan(bakker, klant(2, ["Gratis brood"]), { ...state, last_balance: 5 }, NU).message!.title, "Gefeliciteerd, Sofie!");
});

Deno.test("een los cadeau is gekregen, niet verdiend", () => {
  const c = { ...klant(5, ["Gratis brood", "Gratis koffie"]), gifts: [false, true] };
  equal(syncPlan(bakker, c, { last_balance: 5, last_credits: 1, near_due_at: MORGEN }, NU),
    { message: { title: "Een cadeau voor u, Sofie!", body: "Gratis koffie van Rune The Baker. Toon uw kaart aan de kassa." }, near_due_at: MORGEN });
});

Deno.test("Apple-kaart: staat de zin onder de stempels, dan niet nog eens in de velden", () => {
  const fields = (c: ReturnType<typeof klant>, sentence: boolean) =>
    passJson({ team_id: "T", pass_type_id: "pass.test" } as AppleConfig, bakker, c,
      { customer_id: "c", auth_token: "t", last_message: null, synced_at: null }, false, sentence).storeCard.secondaryFields.map((f) => f.key);
  equal(fields(klant(2), true), ["naam"]);
  equal(fields(klant(2), false), ["naam", "status"]);
  equal(fields(klant(2, ["Gratis brood"]), true), ["naam", "status"]);
});

Deno.test("na het inwisselen verdwijnt de beloning van de Apple-kaart, zonder melding", () => {
  const verdiend = syncPlan(meat, klant(5, ["5 % korting"]), { last_balance: 4, last_credits: 0, near_due_at: null }, NU).message!;
  equal(isRewardMessage(verdiend.title, verdiend.body), true);
  const tekst = `${verdiend.title} ${verdiend.body}`; // zo staat het bij de Apple-kaart
  equal(isRewardMessage(tekst, tekst), true);
  for (const ander of ["1 stempel erbij! Nog 2 stempels tot 5 % korting.", "Kerstbrood: Toon uw kaart aan de kassa."]) {
    equal(isRewardMessage(ander, ander), false);
  }

  equal(rewardMessageOutdated(klant(5, ["5 % korting"]), { last_credits: 1 }), false); // nog te geven
  equal(rewardMessageOutdated(klant(5), { last_credits: 1 }), true); // gegeven
  equal(rewardMessageOutdated(klant(0, ["10 % korting"]), { last_credits: 2 }), true); // één van twee gegeven

  const kaart = (last_message: string | null) => passJson({ team_id: "T", pass_type_id: "pass.test" } as AppleConfig, meat, klant(5),
    { customer_id: "c", auth_token: "t", last_message, synced_at: null }).storeCard;
  const na = kaart("");
  equal(JSON.stringify(na).includes("5 % korting."), true); // enkel nog in "Zo spaart u"
  equal(JSON.stringify(na).includes("verdiende"), false);
  const bericht = (s: typeof na) => s.backFields.find((f) => f.key === "bericht")!;
  equal([bericht(na).value, bericht(na).changeMessage ?? null], ["Bedankt voor uw bezoek aan Lucky Meat!", null]);
  equal(bericht(kaart(tekst)).changeMessage, "%@"); // de volgende melding komt gewoon door
});
