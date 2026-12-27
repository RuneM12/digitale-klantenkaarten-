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

/** "Bijna aan uw beloning" vertrekt pas zo lang na de laatste stempel, niet terwijl de klant nog aan de kassa staat (zie 0017). */
export const NEAR_DELAY_MS = 24 * 60 * 60 * 1000;

export type NotifyState = { last_balance: number; last_credits: number; near_due_at: string | null };
type Message = { title: string; body: string };

/**
 * Wat er nu gemeld wordt, en wanneer "bijna aan uw beloning" mag vertrekken (null = niet ingepland).
 * Een nieuwe beloning wordt meteen gemeld.
 */
export function syncPlan(
  m: Merchant, c: Customer, last: NotifyState, now: Date,
): { message: Message | null; near_due_at: string | null } {
  const earned = c.reward_credits - last.last_credits;
  if (earned > 0) {
    const titles = (c.rewards ?? []).slice(-earned);
    return {
      message: {
        title: `Gefeliciteerd, ${c.first_name}!`,
        body: titles.length
          ? `U verdiende ${titles.join(" en ")} bij ${m.name}. Toon uw kaart aan de kassa.`
          : `Er wacht een beloning op u bij ${m.name}.`,
      },
      near_due_at: null,
    };
  }

  const next = nextTier(m, c.stamp_balance);
  const from = next.threshold - m.near_reward_threshold;
  if (m.near_reward_threshold <= 0 || c.stamp_balance < from) return { message: null, near_due_at: null };

  if (c.stamp_balance > last.last_balance) {
    // Al gemeld voor deze beloning? Dan niet opnieuw. Nog aan het wachten? Dan telt de nieuwste stempel.
    const wasNear = last.last_balance >= from;
    if (wasNear && !last.near_due_at) return { message: null, near_due_at: null };
    return { message: null, near_due_at: new Date(now.getTime() + NEAR_DELAY_MS).toISOString() };
  }

  // Geen nieuwe stempel (bv. een cadeau ingewisseld, of de geplande ronde): de planning blijft staan.
  if (!last.near_due_at || new Date(last.near_due_at) > now) return { message: null, near_due_at: last.near_due_at };
  return {
    message: { title: "Bijna aan uw beloning", body: `Nog ${stamps(next.threshold - c.stamp_balance)} tot ${next.title} bij ${m.name}.` },
    near_due_at: null,
  };
}
