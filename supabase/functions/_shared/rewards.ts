// Beloningen en welkomstcadeau op de Wallet-kaart, voor Google en Apple dezelfde teksten (zie 0016).
import type { Customer, Merchant } from "./google-wallet.ts";

export type Tier = { threshold: number; title: string };

const stamps = (n: number) => `${n} ${n === 1 ? "stempel" : "stempels"}`;

/** Eerstvolgende beloning vanaf deze stand. Zonder gekende beloningen: de volle kaart. */
export function nextTier(m: Merchant, balance: number): Tier {
  return (m.tiers ?? []).find((t) => t.threshold > balance) ?? { threshold: m.stamp_goal, title: "uw beloning" };
}

/** Wat de klant nu aan de kassa kan krijgen, bv. "Gratis entrecôte burger + 5 % korting". Null als er niets klaarstaat. */
export function readyText(c: Customer): string | null {
  const counts = new Map<string, number>();
  for (const title of c.rewards ?? []) counts.set(title, (counts.get(title) ?? 0) + 1);
  const parts = [...(c.welcome_gift ? [c.welcome_gift] : []), ...[...counts].map(([t, n]) => (n > 1 ? `${n}× ${t}` : t))];
  return parts.length ? parts.join(" + ") : null;
}

/** Bv. "Per € 25 krijgt u 1 stempel.", "5 stempels = 5 % korting." en "10 stempels = 10 % korting, daarna begint uw kaart opnieuw." */
export function howToSave(m: Merchant): string {
  const tiers = m.tiers ?? [];
  const perEuro = m.euro_per_stamp ? `Per € ${m.euro_per_stamp} krijgt u 1 stempel.\n` : "";
  if (tiers.length < 2) return `${perEuro}${m.stamp_goal} stempels = ${tiers[0]?.title ?? "uw beloning"}.`;
  return perEuro + tiers.map((t, i) =>
    `${stamps(t.threshold)} = ${t.title}${i === tiers.length - 1 ? ", daarna begint uw kaart opnieuw" : ""}.`).join("\n");
}

/** Melding na een wijziging van het saldo: een nieuwe beloning, bijna een beloning, of niets. */
export function syncMessage(
  m: Merchant, c: Customer, last: { last_balance: number; last_credits: number },
): { title: string; body: string } | null {
  const earned = c.reward_credits - last.last_credits;
  if (earned > 0) {
    const titles = (c.rewards ?? []).slice(-earned);
    return {
      title: `Gefeliciteerd, ${c.first_name}!`,
      body: titles.length
        ? `U verdiende ${titles.join(" en ")} bij ${m.name}. Toon uw kaart aan de kassa.`
        : `Er wacht een beloning op u bij ${m.name}.`,
    };
  }
  if (earned < 0 || m.near_reward_threshold <= 0) return null;
  const next = nextTier(m, c.stamp_balance);
  const from = next.threshold - m.near_reward_threshold;
  if (c.stamp_balance < from || (last.last_balance >= from && last.last_balance < next.threshold)) return null;
  // Een correctie naar beneden is geen goed nieuws.
  if (c.stamp_balance <= last.last_balance) return null;
  return { title: "Bijna aan uw beloning", body: `Nog ${stamps(next.threshold - c.stamp_balance)} tot ${next.title} bij ${m.name}.` };
}
