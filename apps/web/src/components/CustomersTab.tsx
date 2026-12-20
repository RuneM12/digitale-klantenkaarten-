import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import type { MerchantInfo } from "../pages/MerchantHomePage";

type Customer = {
  id: string;
  first_name: string;
  last_name: string | null;
  stamp_balance: number;
  reward_credits: number;
  last_visit_at: string | null;
  created_at: string;
};

// Eerste versie van het klantenoverzicht. Klantfiche en bewerken volgen in stap 3.
export function CustomersTab({ merchant }: { merchant: MerchantInfo }) {
  const [customers, setCustomers] = useState<Customer[] | null>(null);

  useEffect(() => {
    supabase
      .from("customers")
      .select("id, first_name, last_name, stamp_balance, reward_credits, last_visit_at, created_at")
      .eq("merchant_id", merchant.id)
      .order("last_visit_at", { ascending: false, nullsFirst: false })
      .limit(200)
      .then(({ data }) => setCustomers(data ?? []));
  }, [merchant.id]);

  if (!customers) return <p className="muted">Laden…</p>;

  const week = Date.now() - 7 * 864e5;
  const month = new Date();
  month.setDate(1);
  month.setHours(0, 0, 0, 0);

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
          <span className="tile-value">{customers.reduce((n, c) => n + c.reward_credits, 0)}</span>
          <span>beloningen tegoed</span>
        </div>
      </section>

      <section className="card">
        <h2>Klanten</h2>
        {customers.length === 0 ? (
          <p className="muted">Nog geen klanten. Zodra iemand het bordje scant, verschijnt hij hier.</p>
        ) : (
          <table>
            <thead>
              <tr><th>Naam</th><th className="num">Stempels</th><th className="num">Tegoed</th><th>Laatste bezoek</th></tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id}>
                  <td>{c.first_name} {c.last_name ?? ""}</td>
                  <td className="num">{c.stamp_balance}</td>
                  <td className="num">{c.reward_credits || ""}</td>
                  <td>{c.last_visit_at ? new Date(c.last_visit_at).toLocaleDateString("nl-BE") : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
