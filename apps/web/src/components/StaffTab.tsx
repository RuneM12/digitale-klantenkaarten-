import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { useStaff } from "../lib/staff";
import type { MerchantInfo } from "../pages/MerchantHomePage";

type StaffMember = { id: string; display_name: string; is_manager: boolean; active: boolean };

// Medewerkers met pincode. Optie: veel zaken hebben geen personeel, dan blijft dit uit.
export function StaffTab({ merchant }: { merchant: MerchantInfo }) {
  const { staffMode, setStaffMode, rpc, session, setSession } = useStaff();
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const [editing, setEditing] = useState<StaffMember | "new" | null>(null);
  const [flash, setFlash] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const load = useCallback(() => {
    supabase.from("staff").select("id, display_name, is_manager, active").eq("merchant_id", merchant.id)
      .order("display_name").then(({ data }) => setStaff((data ?? []) as StaffMember[]));
  }, [merchant.id]);
  useEffect(load, [load]);

  async function toggleMode(on: boolean) {
    const { error } = await rpc("set_staff_mode", { p_merchant_id: merchant.id, p_on: on });
    if (error) return setFlash({ kind: "error", text: error });
    setStaffMode(on);
    if (!on) setSession(null);
    setFlash({ kind: "success", text: on
      ? "Medewerkers staan aan. Vanaf nu meldt iedereen zich aan de kassa aan met naam en pincode."
      : "Medewerkers staan uit. De kassa werkt weer zonder pincode." });
  }

  if (!staff) return <p className="muted">Laden…</p>;
  const hasManager = staff.some((s) => s.active && s.is_manager);

  return (
    <div className="stack-lg">
      {flash && <p className={`notice ${flash.kind}`} role="status">{flash.text}</p>}
      <section className="card">
        <h2>Medewerkers</h2>
        <p className="muted">
          Werkt u alleen? Dan hoeft u hier niets te doen. Met personeel meldt elke medewerker zich aan de kassa aan met
          zijn naam en een pincode. Zo ziet u in het logboek wie welke stempel gaf of corrigeerde.
        </p>
        <div className="mode-switch">
          <span><strong>Medewerkers met pincode:</strong> {staffMode ? "aan" : "uit"}</span>
          {staffMode ? (
            <button className="secondary small" onClick={() => toggleMode(false)}>Uitzetten</button>
          ) : (
            <button className="small" disabled={!hasManager} onClick={() => toggleMode(true)}>Aanzetten</button>
          )}
        </div>
        {!staffMode && !hasManager && (
          <p className="muted small">Maak eerst uzelf aan als verantwoordelijke met een pincode. Daarna kan u de optie aanzetten.</p>
        )}
      </section>

      <section className="card">
        <div className="row-between">
          <h2>Lijst</h2>
          <button className="small" onClick={() => setEditing("new")}>+ Medewerker</button>
        </div>
        {editing && (
          <StaffForm merchantId={merchant.id} member={editing === "new" ? null : editing}
                     onDone={(text) => { setEditing(null); setFlash({ kind: "success", text }); load(); }}
                     onCancel={() => setEditing(null)} />
        )}
        {staff.length === 0 ? (
          <p className="muted">Nog geen medewerkers.</p>
        ) : (
          <ul className="customer-list">
            {staff.map((s) => (
              <li key={s.id}>
                <button className="customer-row" onClick={() => setEditing(s)}>
                  <span className="customer-name">
                    <strong>{s.display_name}</strong>
                    <span className="muted small">
                      {s.is_manager ? "verantwoordelijke" : "kassier"}{s.active ? "" : " · uitgeschakeld"}
                      {session?.staffId === s.id ? " · nu aangemeld" : ""}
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

function StaffForm({ merchantId, member, onDone, onCancel }: {
  merchantId: string;
  member: StaffMember | null;
  onDone: (text: string) => void;
  onCancel: () => void;
}) {
  const { rpc } = useStaff();
  const [name, setName] = useState(member?.display_name ?? "");
  const [pin, setPin] = useState("");
  const [manager, setManager] = useState(member?.is_manager ?? false);
  const [active, setActive] = useState(member?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await rpc("save_staff", {
      p_merchant_id: merchantId, p_staff_id: member?.id ?? null, p_display_name: name,
      p_pin: pin || null, p_is_manager: manager, p_active: active,
    });
    setBusy(false);
    if (error) return setError(error);
    onDone(member ? `${name} bijgewerkt.` : `${name} toegevoegd.`);
  }

  return (
    <form className="stack staff-form" onSubmit={submit}>
      <h3>{member ? `${member.display_name} wijzigen` : "Nieuwe medewerker"}</h3>
      <label>Naam<input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>
        {member ? "Nieuwe pincode" : "Pincode"} <span className="muted small">(4 tot 6 cijfers{member ? ", leeg laten = niet wijzigen" : ""})</span>
        <input required={!member} type="password" inputMode="numeric" autoComplete="new-password" maxLength={6}
               value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
      </label>
      <label className="row">
        <input type="checkbox" checked={manager} onChange={(e) => setManager(e.target.checked)} />
        <span>Verantwoordelijke: mag het logboek zien en medewerkers beheren</span>
      </label>
      {member && (
        <label className="row">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          <span>Actief (uitvinken als iemand niet meer bij u werkt)</span>
        </label>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button type="submit" disabled={busy}>{busy ? "Bezig…" : "Bewaren"}</button>
        <button type="button" className="secondary" onClick={onCancel}>Annuleren</button>
      </div>
    </form>
  );
}
