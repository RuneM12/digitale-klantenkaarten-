import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { signOut, useAuth } from "../lib/auth";
import { CashierTab } from "../components/CashierTab";
import { CustomersTab } from "../components/CustomersTab";
import { QrTab } from "../components/QrTab";
import { LogTab } from "../components/LogTab";
import { StaffTab } from "../components/StaffTab";
import { DashboardTab } from "../components/DashboardTab";
import { StaffGate } from "../components/StaffGate";
import { StaffProvider, useStaff } from "../lib/staff";

export type MerchantInfo = {
  id: string;
  slug: string;
  name: string;
  is_demo: boolean;
  branding: { primary_color?: string; tagline?: string; logo_url?: string };
  stamp_goal: number;
  staff_mode: boolean;
};

type Tab = "kassa" | "overzicht" | "klanten" | "logboek" | "medewerkers" | "qr";
const TABS: { id: Tab; label: string; managerOnly?: boolean }[] = [
  { id: "kassa", label: "Kassa" },
  { id: "overzicht", label: "Overzicht", managerOnly: true },
  { id: "klanten", label: "Klanten" },
  { id: "logboek", label: "Logboek", managerOnly: true },
  { id: "medewerkers", label: "Medewerkers", managerOnly: true },
  { id: "qr", label: "QR-bordje" },
];

// De handelaarsapp. Staat normaal open op de kassacomputer.
export function MerchantHomePage() {
  const [merchant, setMerchant] = useState<MerchantInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.rpc("my_merchants");
      if (error || !data?.length) return setError("Geen zaak gevonden voor deze login.");
      const base = data[0];
      const { data: extra } = await supabase.from("merchants").select("stamp_goal, staff_mode").eq("id", base.id).single();
      setMerchant({ ...base, stamp_goal: extra?.stamp_goal ?? 10, staff_mode: extra?.staff_mode ?? false } as MerchantInfo);
    })();
  }, []);

  if (error) return <main className="card narrow"><p className="error">{error}</p></main>;
  if (!merchant) return <p className="center muted">Laden…</p>;

  return (
    <StaffProvider merchantId={merchant.id} initialMode={merchant.staff_mode}>
      <MerchantShell merchant={merchant} />
    </StaffProvider>
  );
}

function MerchantShell({ merchant }: { merchant: MerchantInfo }) {
  const { session } = useAuth();
  const staff = useStaff();
  const [tab, setTab] = useState<Tab>("kassa");

  const color = merchant.branding.primary_color ?? "#334155";

  return (
    <div className="page">
      <header className="topbar" style={{ background: color }}>
        <div className="topbar-brand">
          {merchant.branding.logo_url && <img src={merchant.branding.logo_url} alt="" className="topbar-logo" />}
          <strong>{merchant.name}</strong>
          {merchant.is_demo && <span className="badge">demo</span>}
        </div>
        <nav className="tabs" aria-label="Onderdelen">
          {TABS.filter((t) => !t.managerOnly || staff.isManager).map((t) => (
            <button key={t.id} className={tab === t.id ? "tab active" : "tab"} aria-current={tab === t.id ? "page" : undefined}
                    onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="topbar-right">
          {staff.session ? (
            <button className="staff-chip" onClick={() => staff.lock()} title="Andere medewerker aanmelden">
              {staff.session.name} · wisselen
            </button>
          ) : (
            <span className="who">{session?.user.email}</span>
          )}
          <button className="secondary small" onClick={() => signOut()}>Afmelden</button>
        </div>
      </header>

      <main className="content">
        {/* De kassa blijft geladen in de achtergrond, zodat nieuwe aanvragen altijd binnenkomen */}
        <div hidden={tab !== "kassa"}>
          <StaffGate merchantId={merchant.id}><CashierTab merchant={merchant} /></StaffGate>
        </div>
        {tab === "overzicht" && (
          <StaffGate merchantId={merchant.id} managerOnly><DashboardTab merchant={merchant} onOpenTab={setTab} /></StaffGate>
        )}
        {tab === "klanten" && <StaffGate merchantId={merchant.id}><CustomersTab merchant={merchant} /></StaffGate>}
        {tab === "logboek" && <StaffGate merchantId={merchant.id} managerOnly><LogTab merchant={merchant} /></StaffGate>}
        {tab === "medewerkers" && (
          <StaffGate merchantId={merchant.id} managerOnly><StaffTab merchant={merchant} /></StaffGate>
        )}
        {tab === "qr" && <QrTab merchant={merchant} />}
      </main>
    </div>
  );
}
