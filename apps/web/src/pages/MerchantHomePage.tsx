import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { signOut, useAuth } from "../lib/auth";

type Merchant = {
  id: string;
  slug: string;
  name: string;
  is_demo: boolean;
  branding: { primary_color?: string; tagline?: string };
};
type Customer = {
  id: string;
  first_name: string;
  last_name: string | null;
  stamp_balance: number;
  last_visit_at: string | null;
};

// Startscherm van de handelaarsapp. In stap 1 enkel: wie ben ik, welke zaak,
// en een eerste blik op de klanten. Kassa, klantfiche en berichten volgen.
export function MerchantHomePage() {
  const { session } = useAuth();
  const [merchant, setMerchant] = useState<Merchant | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data: list, error: e1 } = await supabase.rpc("my_merchants");
      if (e1 || !list?.length) {
        setError("Geen zaak gevonden voor deze login.");
        return;
      }
      const m = list[0] as Merchant;
      setMerchant(m);
      const { data: rows, error: e2 } = await supabase
        .from("customers")
        .select("id, first_name, last_name, stamp_balance, last_visit_at")
        .eq("merchant_id", m.id)
        .order("last_visit_at", { ascending: false, nullsFirst: false })
        .limit(50);
      if (e2) setError("Klanten laden mislukt.");
      else setCustomers(rows ?? []);
    })();
  }, []);

  if (error) return <main className="card narrow"><p className="error">{error}</p></main>;
  if (!merchant) return <p className="center muted">Laden…</p>;

  const color = merchant.branding.primary_color ?? "#334155";
  const visitedThisWeek = customers.filter(
    (c) => c.last_visit_at && Date.now() - new Date(c.last_visit_at).getTime() < 7 * 864e5,
  ).length;

  return (
    <div className="page">
      <header className="topbar" style={{ background: color }}>
        <div>
          <strong>{merchant.name}</strong>
          {merchant.is_demo && <span className="badge">demo</span>}
          {merchant.branding.tagline && <div className="tagline">{merchant.branding.tagline}</div>}
        </div>
        <div className="topbar-right">
          <span className="who">{session?.user.email}</span>
          <button className="secondary small" onClick={() => signOut()}>Afmelden</button>
        </div>
      </header>

      <main className="content">
        <section className="tiles">
          <div className="tile"><span className="tile-value">{customers.length}</span><span>klanten</span></div>
          <div className="tile"><span className="tile-value">{visitedThisWeek}</span><span>bezoek deze week</span></div>
        </section>

        <section className="card">
          <h2>Klanten</h2>
          {customers.length === 0 ? (
            <p className="muted">Nog geen klanten. Zodra iemand het bordje scant, verschijnt hij hier.</p>
          ) : (
            <table>
              <thead><tr><th>Naam</th><th className="num">Stempels</th><th>Laatste bezoek</th></tr></thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td>{c.first_name} {c.last_name ?? ""}</td>
                    <td className="num">{c.stamp_balance}</td>
                    <td>{c.last_visit_at ? new Date(c.last_visit_at).toLocaleDateString("nl-BE") : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <p className="muted small">Kassa, klantfiches en berichten komen in de volgende stappen.</p>
      </main>
    </div>
  );
}
