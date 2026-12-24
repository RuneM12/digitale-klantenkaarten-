import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { signOut, useAuth } from "../lib/auth";
import { MfaGate } from "../components/MfaGate";
import { BrandingEditor } from "../components/BrandingEditor";
import { CustomerPageEditor } from "../components/CustomerPageEditor";
import { AppleWalletSetup } from "../components/AppleWalletSetup";

type MerchantRow = {
  id: string;
  slug: string;
  name: string;
  loyalty_mode: "stamps" | "points" | "both";
  is_demo: boolean;
  created_at: string;
};

function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function AdminPage() {
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);

  useEffect(() => {
    supabase.rpc("am_i_platform_admin").then(({ data }) => setIsAdmin(Boolean(data?.is_admin)));
  }, []);

  if (isAdmin === null) return <p className="center muted">Laden…</p>;
  if (!isAdmin) return <Navigate to="/" replace />;
  return (
    <MfaGate>
      <AdminDashboard />
    </MfaGate>
  );
}

type Member = { email: string; role: string; invited_at: string | null; confirmed: boolean; last_sign_in_at: string | null };
type OverviewRow = {
  id: string;
  slug: string;
  name: string;
  is_demo: boolean;
  loyalty_mode: MerchantRow["loyalty_mode"];
  created_at: string;
  customers: number;
  new_customers_30d: number;
  active_customers_30d: number;
  visits_30d: number;
  stamps_30d: number;
  redemptions_30d: number;
  wallet_cards: number;
  push_subscribers: number;
  messages_30d: number;
  pending_requests: number;
  last_activity: string | null;
  members: Member[];
};

const APP_ORIGIN = typeof window !== "undefined" ? window.location.origin : "";

function ago(iso: string | null) {
  if (!iso) return "nog nooit";
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "vandaag";
  if (days === 1) return "gisteren";
  if (days < 31) return `${days} dagen geleden`;
  return new Date(iso).toLocaleDateString("nl-BE");
}

function OwnerStatus({ members }: { members: Member[] }) {
  const owner = members[0];
  if (!owner) return <span className="muted small"><span className="status-dot off" />geen eigenaar</span>;
  const state = owner.last_sign_in_at ? "ok" : owner.invited_at ? "wait" : "off";
  const label = owner.last_sign_in_at ? `ingelogd ${ago(owner.last_sign_in_at)}` : "nog niet ingelogd";
  return (
    <span className="muted small" title={owner.email}>
      <span className={`status-dot ${state}`} />{owner.email} · {label}
    </span>
  );
}

function AdminDashboard() {
  const { session } = useAuth();
  const [rows, setRows] = useState<OverviewRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [mode, setMode] = useState<MerchantRow["loyalty_mode"]>("stamps");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [isDemo, setIsDemo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ row: OverviewRow; screen: "huisstijl" | "klantenpagina" } | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const [showDemo, setShowDemo] = useState(true);
  const [loginLink, setLoginLink] = useState<{ merchant: string; email: string; link: string } | null>(null);
  const [linkBusy, setLinkBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_overview");
    if (error) return setLoadError("Overzicht laden mislukt.");
    setLoadError(null);
    setRows((data ?? []) as OverviewRow[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Het scherm opent bovenaan: ernaartoe schuiven als de lijst lang is
  useEffect(() => {
    if (editing) editorRef.current?.scrollIntoView({ block: "start" });
  }, [editing]);

  const visible = (rows ?? []).filter((r) => showDemo || !r.is_demo);
  const totals = visible.reduce(
    (t, r) => ({
      customers: t.customers + r.customers,
      newCustomers: t.newCustomers + r.new_customers_30d,
      visits: t.visits + r.visits_30d,
      stamps: t.stamps + r.stamps_30d,
      wallet: t.wallet + r.wallet_cards,
    }),
    { customers: 0, newCustomers: 0, visits: 0, stamps: 0, wallet: 0 },
  );

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000);
    } catch {
      window.prompt("Kopieer deze tekst:", text);
    }
  }

  async function makeLoginLink(r: OverviewRow) {
    setLinkBusy(r.id);
    setLoginLink(null);
    const { data, error } = await supabase.functions.invoke("admin-login-link", { body: { merchant_id: r.id } });
    setLinkBusy(null);
    if (error || !data?.link) {
      let message = "Inloglink maken mislukt.";
      try {
        const body = await (error as { context?: Response }).context?.json();
        if (body?.error) message = body.error;
      } catch {
        /* standaardmelding */
      }
      setLoginLink(null);
      setError(message);
      return;
    }
    setError(null);
    setLoginLink({ merchant: r.name, email: data.email, link: data.link });
  }

  function mailto(l: { merchant: string; email: string; link: string }) {
    const subject = `Uw toegang tot de digitale klantenkaart van ${l.merchant}`;
    const text =
      `Beste,\n\nMet deze link komt u binnen in de omgeving van ${l.merchant}. ` +
      `U kiest er meteen een eigen wachtwoord.\n\n${l.link}\n\n` +
      `De link werkt één keer en is één uur geldig.\n` +
      `Daarna meldt u zich altijd aan via ${APP_ORIGIN}/login met uw e-mailadres en wachtwoord.\n\nMet vriendelijke groeten`;
    return `mailto:${encodeURIComponent(l.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    const { data, error } = await supabase.functions.invoke("admin-create-merchant", {
      body: { name, slug, loyalty_mode: mode, owner_email: ownerEmail, is_demo: isDemo },
    });
    setBusy(false);
    if (error) {
      let message = "Aanmaken mislukt.";
      try {
        const body = await (error as { context?: Response }).context?.json();
        if (body?.error) message = body.error;
      } catch {
        /* standaardmelding */
      }
      setError(message);
      return;
    }
    setInfo(`${data.merchant.name} is aangemaakt. ${data.owner_email} krijgt een e-mail om een wachtwoord te kiezen.`);
    setName("");
    setSlug("");
    setSlugTouched(false);
    setOwnerEmail("");
    setIsDemo(false);
    load();
  }

  return (
    <div className="page">
      <header className="topbar" style={{ background: "#1f2937" }}>
        <strong>Beheer – al uw zaken</strong>
        <div className="topbar-right">
          <span className="who">{session?.user.email}</span>
          <button className="secondary small" onClick={() => signOut()}>Afmelden</button>
        </div>
      </header>

      {editing && (
        <div className="content" ref={editorRef}>
          {editing.screen === "klantenpagina" ? (
            <CustomerPageEditor key={editing.row.id} merchant={editing.row} onClose={() => { setEditing(null); load(); }} />
          ) : (
            <BrandingEditor key={editing.row.id} merchant={editing.row} onClose={() => { setEditing(null); load(); }} />
          )}
        </div>
      )}

      <main className="content">
        <section>
          <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
            <h2 style={{ margin: "0 0 0.75rem" }}>Gebruik, laatste 30 dagen</h2>
            <label className="row small">
              <input type="checkbox" checked={showDemo} onChange={(e) => setShowDemo(e.target.checked)} />
              Demozaken meetellen
            </label>
          </div>
          <div className="kpi-row">
            <div className="kpi"><div className="kpi-value">{visible.length}</div><div className="kpi-label">Zaken</div></div>
            <div className="kpi"><div className="kpi-value">{totals.customers}</div><div className="kpi-label">Klanten in totaal</div></div>
            <div className="kpi"><div className="kpi-value">{totals.newCustomers}</div><div className="kpi-label">Nieuwe klanten</div></div>
            <div className="kpi"><div className="kpi-value">{totals.visits}</div><div className="kpi-label">Bezoeken</div></div>
            <div className="kpi"><div className="kpi-value">{totals.stamps}</div><div className="kpi-label">Stempels gegeven</div></div>
            <div className="kpi"><div className="kpi-value">{totals.wallet}</div><div className="kpi-label">Wallet-kaarten</div></div>
          </div>
        </section>

        <section className="card">
          <h2>Uw zaken ({visible.length})</h2>
          {loadError && <p className="error" role="alert">{loadError}</p>}
          {error && !busy && <p className="error" role="alert">{error}</p>}
          {loginLink && (
            <div className="link-box" role="status">
              <p style={{ marginTop: 0 }}>
                <strong>Inloglink voor {loginLink.merchant}</strong> ({loginLink.email}). Werkt één keer, één uur lang.
                Open hem niet zelf: dan bent u in deze browser ingelogd als de klant.
              </p>
              <input readOnly value={loginLink.link} onFocus={(e) => e.currentTarget.select()} aria-label="Inloglink" />
              <div className="overview-actions" style={{ marginTop: "0.5rem" }}>
                <button className="small" onClick={() => copy(loginLink.link, "login")}>
                  {copied === "login" ? "Gekopieerd" : "Kopieer link"}
                </button>
                <a className="button secondary small" href={mailto(loginLink)}>Mail openen</a>
                <button className="secondary small" onClick={() => setLoginLink(null)}>Sluiten</button>
              </div>
            </div>
          )}
          {rows === null ? (
            <p className="muted">Laden…</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="overview-table">
                <thead>
                  <tr>
                    <th>Zaak</th>
                    <th className="num">Klanten</th>
                    <th className="num">Nieuw</th>
                    <th className="num">Bezoeken</th>
                    <th className="num">Beloningen</th>
                    <th className="num">Wallet</th>
                    <th>Laatste activiteit</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.name}</strong> {r.is_demo && <span className="badge dark">demo</span>}
                        {r.pending_requests > 0 && <span className="badge">{r.pending_requests} wachtend</span>}
                        <br />
                        <OwnerStatus members={r.members} />
                      </td>
                      <td className="num">{r.customers}</td>
                      <td className="num">{r.new_customers_30d}</td>
                      <td className="num">{r.visits_30d}</td>
                      <td className="num">{r.redemptions_30d}</td>
                      <td className="num">{r.wallet_cards}</td>
                      <td>{ago(r.last_activity)}</td>
                      <td>
                        <div className="overview-actions">
                          <a className="button small" href={`/app?zaak=${encodeURIComponent(r.slug)}`}>Openen</a>
                          <button className="secondary small" onClick={() => setEditing({ row: r, screen: "klantenpagina" })}>
                            Klantenpagina
                          </button>
                          <button className="secondary small" onClick={() => setEditing({ row: r, screen: "huisstijl" })}>Huisstijl</button>
                          <button className="secondary small" disabled={linkBusy === r.id || !r.members.length}
                                  onClick={() => makeLoginLink(r)}>
                            {linkBusy === r.id ? "Bezig…" : "Inloglink"}
                          </button>
                          <button className="secondary small" onClick={() => copy(`${APP_ORIGIN}/s/${r.slug}`, `s-${r.id}`)}
                                  title={`${APP_ORIGIN}/s/${r.slug}`}>
                            {copied === `s-${r.id}` ? "Gekopieerd" : "Klantenlink"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted small">
            Nieuw en Bezoeken tellen de laatste 30 dagen. Zaakvoerders melden zich altijd aan op{" "}
            <code>{APP_ORIGIN}/login</code>{" "}
            <button className="link small" onClick={() => copy(`${APP_ORIGIN}/login`, "loginpage")}>
              {copied === "loginpage" ? "gekopieerd" : "kopieer"}
            </button>
            . Lukt dat niet (uitnodiging verlopen, wachtwoord kwijt), stuur dan een inloglink.
          </p>
        </section>

        <AppleWalletSetup />

        <section className="card narrow-left">
          <h2>Nieuwe zaak toevoegen</h2>
          <form onSubmit={onCreate} className="stack">
            <label>
              Naam van de zaak
              <input required value={name} onChange={(e) => {
                setName(e.target.value);
                if (!slugTouched) setSlug(slugify(e.target.value));
              }} />
            </label>
            <label>
              Link
              <input required value={slug} pattern="[a-z0-9]+(-[a-z0-9]+)*" minLength={3} maxLength={40}
                     onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }} />
              <span className="muted small">Klantenpagina: /s/{slug || "…"}</span>
            </label>
            <label>
              Spaarsysteem
              <select value={mode} onChange={(e) => setMode(e.target.value as MerchantRow["loyalty_mode"])}>
                <option value="stamps">Stempels</option>
                <option value="points">Punten</option>
                <option value="both">Stempels en punten</option>
              </select>
            </label>
            <label>
              E-mailadres van de eigenaar
              <input type="email" required value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} />
            </label>
            <label className="row">
              <input type="checkbox" checked={isDemo} onChange={(e) => setIsDemo(e.target.checked)} />
              Demozaak (enkel om te pitchen)
            </label>
            {error && <p className="error" role="alert">{error}</p>}
            {info && <p className="info" role="status">{info}</p>}
            <button type="submit" disabled={busy}>{busy ? "Bezig…" : "Aanmaken en uitnodigen"}</button>
          </form>
        </section>
      </main>
    </div>
  );
}
