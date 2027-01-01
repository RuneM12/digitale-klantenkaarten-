import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import type { MerchantInfo } from "../pages/MerchantHomePage";
import { loadWalletStates, type WalletStates } from "../lib/walletState";
import { WalletPill } from "./WalletPill";
import { CustomerDetail } from "./CustomerDetail";

export type CustomerRow = {
  id: string;
  first_name: string;
  last_name: string | null;
  email: string | null;
  birthday: string | null;
  stamp_balance: number;
  reward_credits: number;
  last_visit_at: string | null;
  created_at: string;
};

type Sort = "recent" | "name" | "stamps" | "birthday";

// Klantenoverzicht. Tik op een klant om de fiche te openen.
export function CustomersTab({ merchant, initialOpenId = null }: { merchant: MerchantInfo; initialOpenId?: string | null }) {
  const [customers, setCustomers] = useState<CustomerRow[] | null>(null);
  const [wallets, setWallets] = useState<WalletStates | null>(null);
  const [openId, setOpenId] = useState<string | null>(initialOpenId);
  const [term, setTerm] = useState("");
  const [sort, setSort] = useState<Sort>("recent");

  const load = useCallback(() => {
    supabase
      .from("customers")
      .select("id, first_name, last_name, email, birthday, stamp_balance, reward_credits, last_visit_at, created_at")
      .eq("merchant_id", merchant.id)
      .order("last_visit_at", { ascending: false, nullsFirst: false })
      .limit(1000)
      .then(({ data }) => setCustomers((data ?? []) as CustomerRow[]));
    loadWalletStates(merchant.id).then(setWallets);
  }, [merchant.id]);

  useEffect(load, [load]);

  const shown = useMemo(() => {
    if (!customers) return [];
    const q = term.trim().toLowerCase();
    const list = q
      ? customers.filter((c) => `${c.first_name} ${c.last_name ?? ""} ${c.email ?? ""}`.toLowerCase().includes(q))
      : [...customers];
    if (sort === "name") list.sort((a, b) => a.first_name.localeCompare(b.first_name, "nl"));
    if (sort === "stamps") list.sort((a, b) => b.reward_credits - a.reward_credits || b.stamp_balance - a.stamp_balance);
    if (sort === "birthday") list.sort((a, b) => daysUntilBirthday(a.birthday) - daysUntilBirthday(b.birthday));
    return list;
  }, [customers, term, sort]);

  if (!customers) return <p className="muted">Laden…</p>;

  if (openId) {
    return (
      <CustomerDetail
        merchant={merchant}
        customerId={openId}
        onClose={() => { setOpenId(null); load(); }}
      />
    );
  }

  const week = Date.now() - 7 * 864e5;
  const month = new Date();
  month.setDate(1);
  month.setHours(0, 0, 0, 0);
  const birthdaysSoon = customers.filter((c) => daysUntilBirthday(c.birthday) <= 7).length;

  return (
    <div className="stack-lg">
      <section className="tiles">
        <div className="tile"><span className="tile-value">{customers.length}</span><span>klanten</span></div>
        <div className="tile">
          <span className="tile-value">{customers.filter((c) => new Date(c.created_at) >= month).length}</span>
          <span>nieuw deze maand</span>
        </div>
        <div className="tile">
          <span className="tile-value">
            {customers.filter((c) => c.last_visit_at && new Date(c.last_visit_at).getTime() > week).length}
          </span>
          <span>bezoek deze week</span>
        </div>
        <div className="tile">
          <span className="tile-value">{birthdaysSoon}</span>
          <span>jarig binnen 7 dagen</span>
        </div>
      </section>

      <section className="card">
        <div className="list-tools">
          <h2>Klanten</h2>
          <input type="search" placeholder="Zoek op naam of e-mail" aria-label="Zoek klant" value={term}
                 onChange={(e) => setTerm(e.target.value)} />
          <select aria-label="Sorteren" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="recent">Laatste bezoek</option>
            <option value="name">Naam</option>
            <option value="stamps">Tegoed en stempels</option>
            <option value="birthday">Eerstvolgende verjaardag</option>
          </select>
        </div>
        {customers.length === 0 ? (
          <p className="muted">Nog geen klanten. Zodra iemand het bordje scant, verschijnt hij hier.</p>
        ) : shown.length === 0 ? (
          <p className="muted">Geen klant gevonden voor “{term}”.</p>
        ) : (
          <ul className="customer-list">
            {shown.map((c) => (
              <li key={c.id}>
                <button className="customer-row" onClick={() => setOpenId(c.id)}>
                  <span className="customer-name">
                    <strong>{c.first_name} {c.last_name ?? ""}</strong>
                    {daysUntilBirthday(c.birthday) <= 7 && <span className="pill">🎂 binnenkort jarig</span>}
                    <WalletPill states={wallets} customerId={c.id} />
                    <span className="muted small">{c.email ?? "geen e-mail"}</span>
                  </span>
                  <span className="customer-stats">
                    <span><strong>{c.stamp_balance}</strong> <span className="muted small">/ {merchant.stamp_goal}</span></span>
                    {c.reward_credits > 0 && <span className="reward-tag">🎁 {c.reward_credits}</span>}
                    <span className="muted small">
                      {c.last_visit_at ? new Date(c.last_visit_at).toLocaleDateString("nl-BE") : "nog geen bezoek"}
                    </span>
                  </span>
                  <span className="chevron" aria-hidden="true">›</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Aantal dagen tot de volgende verjaardag (0 = vandaag). Geen verjaardag: heel groot. */
export function daysUntilBirthday(iso: string | null): number {
  if (!iso) return 9999;
  const [, m, d] = iso.split("-").map(Number);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let next = new Date(today.getFullYear(), m - 1, d);
  if (next < today) next = new Date(today.getFullYear() + 1, m - 1, d);
  return Math.round((next.getTime() - today.getTime()) / 864e5);
}
