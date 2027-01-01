import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { signOut, useAuth } from "../lib/auth";
import { MfaGate } from "../components/MfaGate";
import { BrandingEditor } from "../components/BrandingEditor";
import { CustomerPageEditor } from "../components/CustomerPageEditor";
import { StampIconPicker } from "../components/StampIconPicker";
import { canRequest, STAMP_METHODS, type StampMethod } from "../lib/stampMethod";
import { syncWalletCards } from "../lib/brandingAdmin";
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

// Tabblad in de link als ?tab=…, zodat vernieuwen en de terugknop op dezelfde plek uitkomen.
type Tab = "gebruik" | "zaken" | "wallet" | "nieuw";
const TABS: { id: Tab; label: string }[] = [
  { id: "gebruik", label: "Recent gebruik" },
  { id: "zaken", label: "Uw zaken" },
  { id: "wallet", label: "Apple en Google Wallet" },
  { id: "nieuw", label: "Nieuwe zaak" },
];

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
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.id === params.get("tab"))?.id ?? "gebruik";
  const [rows, setRows] = useState<OverviewRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [mode, setMode] = useState<MerchantRow["loyalty_mode"]>("stamps");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [isDemo, setIsDemo] = useState(false);
  const [stampIcon, setStampIcon] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ row: OverviewRow; screen: "huisstijl" | "klantenpagina" } | null>(null);
  const [showDemo, setShowDemo] = useState(true);
  const [loginLink, setLoginLink] = useState<{ merchant: string; email: string; link: string } | null>(null);
  const [linkBusy, setLinkBusy] = useState<string | null>(null);
  // Zaken met "Melding bij nieuwe aanvraag" aan (null = nog niet geladen)
  const [requestPush, setRequestPush] = useState<Set<string> | null>(null);
  // Per zaak: hoe krijgt de klant zijn stempels? (null = nog niet geladen)
  const [methods, setMethods] = useState<Map<string, StampMethod> | null>(null);
  const [methodBusy, setMethodBusy] = useState<string | null>(null);
  const [methodInfo, setMethodInfo] = useState<string | null>(null);
  const [newMethod, setNewMethod] = useState<StampMethod>("both");
  const [pushBusy, setPushBusy] = useState<string | null>(null);
  // Zaken met een welkomsttekst: staat de mail aan? (null = nog niet geladen)
  const [welcomeMail, setWelcomeMail] = useState<Map<string, boolean> | null>(null);
  const [mailBusy, setMailBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_overview");
    if (error) return setLoadError("Overzicht laden mislukt.");
    setLoadError(null);
    setRows((data ?? []) as OverviewRow[]);
    const { data: settings, error: settingsError } = await supabase.from("merchants").select("id, request_push, stamp_method");
    if (!settingsError) {
      setRequestPush(new Set(settings.filter((m) => m.request_push).map((m) => m.id as string)));
      setMethods(new Map(settings.map((m) => [m.id as string, m.stamp_method as StampMethod])));
    }
    const { data: mails, error: mailError } = await supabase.from("merchant_welcome_mail").select("merchant_id, enabled_at");
    if (!mailError) setWelcomeMail(new Map(mails.map((m) => [m.merchant_id as string, m.enabled_at !== null])));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Een ander tabblad of scherm begint altijd bovenaan
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab, editing]);

  function openTab(id: Tab) {
    setParams({ tab: id });
  }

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
    setLinkError(null);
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
      setLinkError(message);
      return;
    }
    setLoginLink({ merchant: r.name, email: data.email, link: data.link });
  }

  async function toggleRequestPush(r: OverviewRow, enabled: boolean) {
    setPushBusy(r.id);
    setLinkError(null);
    const { error } = await supabase.rpc("admin_set_request_push", { p_merchant_id: r.id, p_enabled: enabled });
    setPushBusy(null);
    if (error) return setLinkError(`Instelling voor ${r.name} bewaren mislukt.`);
    setRequestPush((old) => {
      const next = new Set(old);
      if (enabled) next.add(r.id);
      else next.delete(r.id);
      return next;
    });
  }

  async function changeMethod(r: OverviewRow, method: StampMethod) {
    setMethodBusy(r.id);
    setLinkError(null);
    setMethodInfo(null);
    const { error } = await supabase.rpc("admin_set_stamp_method", { p_merchant_id: r.id, p_method: method });
    if (error) {
      setMethodBusy(null);
      return setLinkError(`Instelling voor ${r.name} bewaren mislukt.`);
    }
    setMethods((old) => new Map(old).set(r.id, method));
    // De QR-code verschijnt op of verdwijnt van de bestaande Wallet-kaarten, zonder melding voor de klant.
    const synced = await syncWalletCards(r.id);
    setMethodBusy(null);
    setMethodInfo(synced ? `${r.name}: bewaard. De Wallet-kaarten zijn bijgewerkt.`
      : `${r.name}: bewaard. Nog niet elke Wallet-kaart kon bijgewerkt worden; dat gebeurt bij de volgende stempel of als u de huisstijl bewaart.`);
  }

  async function toggleWelcomeMail(r: OverviewRow, enabled: boolean) {
    setMailBusy(r.id);
    setLinkError(null);
    const { error } = await supabase.rpc("admin_set_welcome_mail", { p_merchant_id: r.id, p_enabled: enabled });
    setMailBusy(null);
    if (error) return setLinkError(`Welkomstmail voor ${r.name} bewaren mislukt.`);
    setWelcomeMail((old) => new Map(old).set(r.id, enabled));
  }

  function mailto(l: { merchant: string; email: string; link: string }) {
    const subject = `Uw toegang tot Klantenbeheer voor ${l.merchant}`;
    const text =
      `Beste,\n\nMet deze link komt u binnen in Klantenbeheer, de app waarmee u de klanten en stempels van ${l.merchant} beheert. ` +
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
    if (error) {
      setBusy(false);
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
    // De zaak bestaat al: lukt het icoon niet, dan is dat geen reden om opnieuw aan te maken.
    const { error: iconError } = stampIcon
      ? await supabase.rpc("admin_set_branding", { p_merchant_id: data.merchant.id, p_branding: { stamp_icon: stampIcon } })
      : { error: null };
    const { error: methodError } = newMethod !== "both"
      ? await supabase.rpc("admin_set_stamp_method", { p_merchant_id: data.merchant.id, p_method: newMethod })
      : { error: null };
    setBusy(false);
    setInfo(`${data.merchant.name} is aangemaakt. ${data.owner_email} krijgt een e-mail om een wachtwoord te kiezen.`
      + (iconError ? " Het stempel-icoon kon niet bewaard worden: kies het opnieuw via Huisstijl." : "")
      + (methodError ? " De manier van stempelen kon niet bewaard worden: kies ze opnieuw bij Uw zaken." : ""));
    setNewMethod("both");
    setStampIcon(undefined);
    setName("");
    setSlug("");
    setSlugTouched(false);
    setOwnerEmail("");
    setIsDemo(false);
    load();
  }

  const demoToggle = (
    <label className="row small">
      <input type="checkbox" checked={showDemo} onChange={(e) => setShowDemo(e.target.checked)} />
      Demozaken tonen
    </label>
  );

  return (
    <div className="page">
      <header className="topbar" style={{ background: "#1f2937" }}>
        <strong>Beheer</strong>
        <nav className="tabs" aria-label="Onderdelen">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? "tab active" : "tab"} aria-current={tab === t.id ? "page" : undefined}
                    onClick={() => openTab(t.id)}>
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
        {loadError && <p className="notice error" role="alert">{loadError}</p>}

        {tab === "gebruik" && (
          <section>
            <div className="row-between tab-head">
              <h2>Gebruik, laatste 30 dagen</h2>
              {demoToggle}
            </div>
            <div className="kpi-row">
              <div className="kpi"><div className="kpi-value">{visible.length}</div><div className="kpi-label">Zaken</div></div>
              <div className="kpi"><div className="kpi-value">{totals.customers}</div><div className="kpi-label">Klanten in totaal</div></div>
              <div className="kpi"><div className="kpi-value">{totals.newCustomers}</div><div className="kpi-label">Nieuwe klanten</div></div>
              <div className="kpi"><div className="kpi-value">{totals.visits}</div><div className="kpi-label">Bezoeken</div></div>
              <div className="kpi"><div className="kpi-value">{totals.stamps}</div><div className="kpi-label">Stempels gegeven</div></div>
              <div className="kpi"><div className="kpi-value">{totals.wallet}</div><div className="kpi-label">Wallet-kaarten</div></div>
            </div>
            <div className="card">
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
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((r) => (
                        <tr key={r.id}>
                          <td><strong>{r.name}</strong> {r.is_demo && <span className="badge dark">demo</span>}</td>
                          <td className="num">{r.customers}</td>
                          <td className="num">{r.new_customers_30d}</td>
                          <td className="num">{r.visits_30d}</td>
                          <td className="num">{r.redemptions_30d}</td>
                          <td className="num">{r.wallet_cards}</td>
                          <td>{ago(r.last_activity)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="muted small">Klanten en Wallet zijn totalen. Nieuw, Bezoeken en Beloningen tellen de laatste 30 dagen.</p>
            </div>
          </section>
        )}

        {/* Blijft geladen, zodat een open scherm zijn wijzigingen houdt als u even van tabblad wisselt */}
        <div hidden={tab !== "zaken"}>
          {editing?.screen === "klantenpagina" ? (
            <CustomerPageEditor key={editing.row.id} merchant={editing.row} onClose={() => { setEditing(null); load(); }} />
          ) : editing ? (
            <BrandingEditor key={editing.row.id} merchant={editing.row} onClose={() => { setEditing(null); load(); }} />
          ) : (
            <section className="card">
              <div className="row-between tab-head">
                <h2>Uw zaken ({visible.length})</h2>
                {demoToggle}
              </div>
              {linkError && <p className="error" role="alert">{linkError}</p>}
              {methodInfo && <p className="info" role="status">{methodInfo}</p>}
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
                <ul className="merchant-list">
                  {visible.map((r) => (
                    <li key={r.id}>
                      <div className="merchant-who">
                        <div>
                          <strong>{r.name}</strong> {r.is_demo && <span className="badge dark">demo</span>}
                          {r.pending_requests > 0 && <span className="pill">{r.pending_requests} wachtend</span>}
                        </div>
                        <OwnerStatus members={r.members} />
                        {methods?.has(r.id) && (
                          <label className="small merchant-option merchant-method">
                            Stempels geven
                            <select value={methods.get(r.id)} disabled={methodBusy === r.id}
                                    onChange={(e) => changeMethod(r, e.target.value as StampMethod)}>
                              {STAMP_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                            </select>
                          </label>
                        )}
                        {requestPush && canRequest({ stamp_method: methods?.get(r.id) }) && (
                          <label className="row small merchant-option">
                            <input type="checkbox" checked={requestPush.has(r.id)} disabled={pushBusy === r.id}
                                   onChange={(e) => toggleRequestPush(r, e.target.checked)} />
                            Melding bij nieuwe aanvraag
                          </label>
                        )}
                        {welcomeMail?.has(r.id) && (
                          <label className="row small merchant-option">
                            <input type="checkbox" checked={welcomeMail.get(r.id)} disabled={mailBusy === r.id}
                                   onChange={(e) => toggleWelcomeMail(r, e.target.checked)} />
                            Welkomstmail
                          </label>
                        )}
                      </div>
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
                    </li>
                  ))}
                </ul>
              )}
              <p className="muted small">
                <strong>Stempels geven:</strong> kiest u enkel voor zelf aanvragen, dan verdwijnt de QR-code van de kaart en de
                scanknop uit de kassa. Kiest u enkel voor scannen, dan verdwijnt de knop "Stempel aanvragen" bij de klant.
                Een klant opzoeken op naam kan altijd.
              </p>
              <p className="muted small">
                <strong>Melding bij nieuwe aanvraag:</strong> vinkt u dit aan, dan verschijnt in de kassa van die zaak een knop
                om meldingen aan te zetten. De zaakvoerder doet dat één keer per toestel.
              </p>
              <p className="muted small">
                <strong>Welkomstmail:</strong> vertrekt één keer, zodra een nieuwe klant op "Toevoegen aan Wallet" tikt en een
                e-mailadres invulde. U ziet dit enkel bij zaken met een eigen welkomsttekst.
              </p>
              <p className="muted small">
                Zaakvoerders melden zich altijd aan op{" "}
                <code>{APP_ORIGIN}/login</code>{" "}
                <button className="link small" onClick={() => copy(`${APP_ORIGIN}/login`, "loginpage")}>
                  {copied === "loginpage" ? "gekopieerd" : "kopieer"}
                </button>
                . Lukt dat niet (uitnodiging verlopen, wachtwoord kwijt), stuur dan een inloglink.
              </p>
            </section>
          )}
        </div>

        {tab === "wallet" && (
          <>
            <AppleWalletSetup />
            <section className="card">
              <h2>Google Wallet</h2>
              <p style={{ margin: 0 }}>
                Hier hoeft u niets in te stellen: de koppeling met Google zit in de server en geldt voor al uw zaken.
                Kleuren en logo van de kaart past u per zaak aan via <strong>Uw zaken</strong> → <strong>Huisstijl</strong>.
              </p>
              <p className="muted small">
                Uw Google-account voor de kaarten beheert u in de{" "}
                <a href="https://pay.google.com/business/console" target="_blank" rel="noreferrer">Google Pay &amp; Wallet Console</a>.
              </p>
            </section>
          </>
        )}

        {/* Blijft geladen, zodat een half ingevuld formulier niet verloren gaat */}
        <section className="card narrow-left" hidden={tab !== "nieuw"}>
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
              Stempels geven
              <select value={newMethod} onChange={(e) => setNewMethod(e.target.value as StampMethod)}>
                {STAMP_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </label>
            <label>
              E-mailadres van de eigenaar
              <input type="email" required value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} />
            </label>
            <fieldset>
              <legend>Stempel-icoon</legend>
              <StampIconPicker value={stampIcon} onChange={setStampIcon}
                               color="#334155" background="#e2e8f0" detail="#ffffff" />
              <span className="muted small">
                Staat in de stempelrij van de Apple Wallet-kaart, in de kleuren van de zaak. Later aanpassen kan via Huisstijl.
              </span>
            </fieldset>
            <label className="row">
              <input type="checkbox" checked={isDemo} onChange={(e) => setIsDemo(e.target.checked)} />
              Demozaak (enkel om te pitchen)
            </label>
            {error && <p className="error" role="alert">{error}</p>}
            {info && (
              <div className="notice success" role="status">
                {info} <button type="button" className="link" onClick={() => openTab("zaken")}>Naar uw zaken</button>
              </div>
            )}
            <button type="submit" disabled={busy}>{busy ? "Bezig…" : "Aanmaken en uitnodigen"}</button>
          </form>
        </section>
      </main>
    </div>
  );
}
