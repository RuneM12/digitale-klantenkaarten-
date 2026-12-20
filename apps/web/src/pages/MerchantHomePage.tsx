import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { signOut, useAuth } from "../lib/auth";
import { CashierTab } from "../components/CashierTab";
import { CustomersTab } from "../components/CustomersTab";
import { QrTab } from "../components/QrTab";

export type MerchantInfo = {
  id: string;
  slug: string;
  name: string;
  is_demo: boolean;
  branding: { primary_color?: string; tagline?: string };
};

type Tab = "kassa" | "klanten" | "qr";
const TABS: { id: Tab; label: string }[] = [
  { id: "kassa", label: "Kassa" },
  { id: "klanten", label: "Klanten" },
  { id: "qr", label: "QR-bordje" },
];

// De handelaarsapp. Staat normaal open op de kassacomputer.
export function MerchantHomePage() {
  const { session } = useAuth();
  const [merchant, setMerchant] = useState<MerchantInfo | null>(null);
  const [tab, setTab] = useState<Tab>("kassa");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.rpc("my_merchants").then(({ data, error }) => {
      if (error || !data?.length) setError("Geen zaak gevonden voor deze login.");
      else setMerchant(data[0] as MerchantInfo);
    });
  }, []);

  if (error) return <main className="card narrow"><p className="error">{error}</p></main>;
  if (!merchant) return <p className="center muted">Laden…</p>;

  const color = merchant.branding.primary_color ?? "#334155";

  return (
    <div className="page">
      <header className="topbar" style={{ background: color }}>
        <div>
          <strong>{merchant.name}</strong>
          {merchant.is_demo && <span className="badge">demo</span>}
        </div>
        <nav className="tabs" aria-label="Onderdelen">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? "tab active" : "tab"} aria-current={tab === t.id ? "page" : undefined}
                    onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="topbar-right">
          <span className="who">{session?.user.email}</span>
          <button className="secondary small" onClick={() => signOut()}>Afmelden</button>
        </div>
      </header>

      <main className="content">
        {/* De kassa blijft geladen in de achtergrond, zodat nieuwe aanvragen altijd binnenkomen */}
        <div hidden={tab !== "kassa"}><CashierTab merchant={merchant} /></div>
        {tab === "klanten" && <CustomersTab merchant={merchant} />}
        {tab === "qr" && <QrTab merchant={merchant} />}
      </main>
    </div>
  );
}
