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
  /** mag deze zaak meldingen krijgen bij een nieuwe aanvraag? (instelling van de platformbeheerder) */
  request_push: boolean;
  /** 1 stempel per volle schijf van dit bedrag; null = de kassa kiest zelf het aantal */
  euro_per_stamp: number | null;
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
  const [viaAdmin, setViaAdmin] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      // /app?zaak=<link>: de platformbeheerder opent een zaak vanuit /admin
      const zaak = new URLSearchParams(window.location.search).get("zaak");
      const { data: mine } = await supabase.rpc("my_merchants");
      const own = (mine ?? []) as { id: string; slug: string }[];
      const slug = zaak ?? own[0]?.slug;
      if (!slug) return setError("Geen zaak gevonden voor deze login.");

      const { data, error } = await supabase
        .from("merchants")
        .select("id, slug, name, is_demo, branding, stamp_goal, staff_mode, request_push, euro_per_stamp")
        .eq("slug", slug)
        .maybeSingle();
      if (error || !data) {
        return setError(zaak
          ? "Geen toegang tot deze zaak."
          : "Geen zaak gevonden voor deze login.");
      }
      setViaAdmin(!own.some((m) => m.id === data.id));
      setMerchant({ ...data, branding: data.branding ?? {} } as MerchantInfo);
    })();
  }, []);

  if (error) {
    return (
      <main className="card narrow">
        <p className="error">{error}</p>
        <button className="secondary" onClick={() => signOut()}>Afmelden</button>
      </main>
    );
  }
  if (!merchant) return <p className="center muted">Laden…</p>;

  return (
    <StaffProvider merchantId={merchant.id} initialMode={merchant.staff_mode}>
      {viaAdmin && (
        <div className="admin-banner" role="status">
          U bekijkt <strong>{merchant.name}</strong> als beheerder. <a href="/admin?tab=zaken">← Terug naar beheer</a>
        </div>
      )}
      <MerchantShell merchant={merchant} />
    </StaffProvider>
  );
}

function MerchantShell({ merchant }: { merchant: MerchantInfo }) {
  const { session } = useAuth();
  const staff = useStaff();
  const [tab, setTab] = useState<Tab>("kassa");

  // Tik op een melding terwijl de app al open staat: naar de kassa
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (e: MessageEvent) => { if (e.data?.type === "open-kassa") setTab("kassa"); };
    navigator.serviceWorker.addEventListener("message", onMessage);
    navigator.serviceWorker.startMessages();
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  // Op het beginscherm krijgt de handelaarsapp een eigen naam en opent ze meteen de kassa
  useEffect(() => {
    const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const title = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    if (!manifest || !title) return;
    const old = [manifest.href, title.content];
    manifest.href = "/manifest-kassa.webmanifest";
    title.content = "Kassa";
    return () => { [manifest.href, title.content] = old; };
  }, []);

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
