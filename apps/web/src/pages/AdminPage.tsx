import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { signOut, useAuth } from "../lib/auth";
import { MfaGate } from "../components/MfaGate";
import { BrandingEditor } from "../components/BrandingEditor";

type MerchantRow = {
  id: string;
  slug: string;
  name: string;
  loyalty_mode: "stamps" | "points" | "both";
  is_demo: boolean;
  created_at: string;
};

const MODE_LABEL = { stamps: "Stempels", points: "Punten", both: "Stempels en punten" } as const;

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

function AdminDashboard() {
  const { session } = useAuth();
  const [merchants, setMerchants] = useState<MerchantRow[]>([]);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [mode, setMode] = useState<MerchantRow["loyalty_mode"]>("stamps");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [isDemo, setIsDemo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [editing, setEditing] = useState<MerchantRow | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("merchants")
      .select("id, slug, name, loyalty_mode, is_demo, created_at")
      .order("created_at", { ascending: false });
    setMerchants(data ?? []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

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
        <strong>Beheer – alle handelaars</strong>
        <div className="topbar-right">
          <span className="who">{session?.user.email}</span>
          <button className="secondary small" onClick={() => signOut()}>Afmelden</button>
        </div>
      </header>

      {editing && (
        <div className="content">
          <BrandingEditor key={editing.id} merchant={editing} onClose={() => setEditing(null)} />
        </div>
      )}

      <main className="content two-col">
        <section className="card">
          <h2>Handelaars ({merchants.length})</h2>
          <table>
            <thead><tr><th>Naam</th><th>Link</th><th>Spaarsysteem</th><th></th></tr></thead>
            <tbody>
              {merchants.map((m) => (
                <tr key={m.id}>
                  <td>{m.name} {m.is_demo && <span className="badge dark">demo</span>}</td>
                  <td><code>/s/{m.slug}</code></td>
                  <td>{MODE_LABEL[m.loyalty_mode]}</td>
                  <td><button className="secondary small" onClick={() => setEditing(m)}>Huisstijl</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card">
          <h2>Nieuwe handelaar</h2>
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
