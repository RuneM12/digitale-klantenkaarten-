// deno test --allow-env supabase/functions/_shared/rewards.test.ts
import { cardState } from "./google-wallet.ts";
import { type AppleConfig, passJson } from "./apple-wallet.ts";
import { howToSave, syncPlan } from "./rewards.ts";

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
  equal(plan(2, [], 1, 0), [null, null]); // nog te ver
  equal(plan(3, [], 2, 0), [null, MORGEN]);
  equal(plan(9, [], 5, 0), [null, MORGEN]);
  equal(plan(4, [], 3, 0, "2026-12-28T10:00:00.000Z"), [null, MORGEN]); // nieuwe stempel: opnieuw 24 uur
  equal(plan(4, [], 4, 0, MORGEN), [null, MORGEN]); // te vroeg
  equal(plan(4, [], 4, 0, MORGEN, new Date(MORGEN)), ["Nog 1 stempel tot 5 % korting bij Lucky Meat.", null]);
  equal(plan(4, [], 4, 0, null), [null, null]); // al verstuurd
  equal(plan(4, [], 3, 0, null), [null, null]); // al verstuurd bij 3
});

Deno.test("inwisselen of een correctie stuurt niets te vroeg", () => {
  equal(plan(5, [], 5, 1), [null, null]);
  equal(plan(8, [], 8, 1, MORGEN), [null, MORGEN]); // ingewisseld: de planning blijft
  equal(plan(4, [], 6, 0), [null, null]);
  equal(plan(2, [], 4, 0, MORGEN), [null, null]); // niet meer dichtbij
});
