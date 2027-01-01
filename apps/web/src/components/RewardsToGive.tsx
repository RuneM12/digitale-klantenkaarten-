import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import type { OpenReward } from "../lib/gift";

type Person = { id: string; first_name: string; last_name: string | null };
type Item = {
  key: string;
  customer: Person;
  title: string;
  at: string;
  /** Leeg = welkomstcadeau, dat staat bij de klant zelf. */
  reward: OpenReward | null;
};

const SHORT = 5;

function since(at: string) {
  const d = new Date(at);
  return d.toDateString() === new Date().toDateString()
    ? `vandaag om ${d.toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" })}`
    : `op ${d.toLocaleDateString("nl-BE", { day: "numeric", month: "long" })}`;
}

// Alles wat klanten nog tegoed hebben, nieuwste eerst. Een regel verdwijnt pas als de zaak aanduidt dat
// de korting of het cadeau gegeven is; dan verdwijnt het ook van de Wallet-kaart (zie 0029).
export function RewardsToGive({ merchantId, refresh, onRedeem, onGift }: {
  merchantId: string;
  /** Verandert na elke actie aan de kassa: dan meteen opnieuw laden. */
  refresh: unknown;
  onRedeem: (c: Person, r: OpenReward) => Promise<void>;
  onGift: (c: Person) => Promise<void>;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [rewards, gifts] = await Promise.all([
      supabase.from("customer_rewards").select("id, title, earned_at, customer:customers(id, first_name, last_name)")
        .eq("merchant_id", merchantId).is("redeemed_at", null).order("earned_at", { ascending: false }).limit(200),
      supabase.from("customers").select("id, first_name, last_name, welcome_gift, created_at")
        .eq("merchant_id", merchantId).not("welcome_gift", "is", null).order("created_at", { ascending: false }).limit(200),
    ]);
    if (rewards.error || gifts.error) return; // de vorige stand blijft staan
    const earned = rewards.data as unknown as { id: string; title: string; earned_at: string; customer: Person }[];
    setItems([
      ...earned.map((r) => ({ key: r.id, customer: r.customer, title: r.title, at: r.earned_at, reward: { id: r.id, title: r.title } })),
      ...gifts.data.map((c) => ({ key: `welkom-${c.id}`, customer: c as Person, title: c.welcome_gift as string, at: c.created_at as string, reward: null })),
    ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)));
  }, [merchantId]);

  useEffect(() => { load(); }, [load, refresh]);
  useEffect(() => {
    const timer = window.setInterval(load, 15000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function give(item: Item) {
    setBusy(true);
    await (item.reward ? onRedeem(item.customer, item.reward) : onGift(item.customer));
    await load();
    setAsking(null);
    setBusy(false);
  }

  if (!items.length) return null;
  return (
    <section className="card to-give" aria-live="polite">
      <h2>🎁 Nog te geven ({items.length})</h2>
      <p className="muted small">Korting of cadeau gegeven? Duid het hier aan, dan verdwijnt het ook van de Wallet-kaart van de klant.</p>
      <ul>
        {(all ? items : items.slice(0, SHORT)).map((i) => (
          <li key={i.key}>
            <div>
              <strong>{i.customer.first_name} {i.customer.last_name ?? ""}</strong>
              <div>{i.title}</div>
              <div className="muted small">{i.reward ? `Gekregen ${since(i.at)}` : "Welkomstcadeau"}</div>
            </div>
            {asking === i.key ? (
              <div className="to-give-actions">
                <button disabled={busy} onClick={() => give(i)}>Ja, gegeven</button>
                <button className="secondary" disabled={busy} onClick={() => setAsking(null)}>Nee</button>
              </div>
            ) : (
              <button className="secondary" disabled={busy} onClick={() => setAsking(i.key)}
                      aria-label={`${i.title} gegeven aan ${i.customer.first_name}`}>Gegeven</button>
            )}
          </li>
        ))}
      </ul>
      {items.length > SHORT && (
        <button className="link" onClick={() => setAll(!all)}>{all ? "Toon minder" : `Toon alle ${items.length}`}</button>
      )}
    </section>
  );
}
