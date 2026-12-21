import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { supabase, errorText } from "../lib/supabase";
import { useStaff, type StaffSession } from "../lib/staff";

type StaffMember = { id: string; display_name: string; is_manager: boolean };

// Staat de medewerkersoptie aan en is er niemand aangemeld? Dan eerst kiezen wie
// er aan de kassa staat en de pincode intikken. Anders gewoon de inhoud tonen.
export function StaffGate({ merchantId, managerOnly = false, children }: {
  merchantId: string;
  managerOnly?: boolean;
  children: ReactNode;
}) {
  const { staffMode, session, isManager } = useStaff();
  if (!staffMode) return <>{children}</>;
  if (!session) return <PinScreen merchantId={merchantId} />;
  if (managerOnly && !isManager) {
    return (
      <section className="card">
        <h2>Enkel voor een verantwoordelijke</h2>
        <p className="muted">{session.name} is aangemeld als kassier. Wissel van medewerker om dit te bekijken.</p>
      </section>
    );
  }
  return <>{children}</>;
}

function PinScreen({ merchantId }: { merchantId: string }) {
  const { setSession } = useStaff();
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const [picked, setPicked] = useState<StaffMember | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.from("staff").select("id, display_name, is_manager").eq("merchant_id", merchantId).eq("active", true)
      .order("display_name").then(({ data }) => setStaff((data ?? []) as StaffMember[]));
  }, [merchantId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!picked) return;
    setBusy(true);
    setError(null);
    const { data, error } = await supabase.rpc("staff_unlock", { p_staff_id: picked.id, p_pin: pin });
    setBusy(false);
    setPin("");
    if (error) return setError(errorText(error));
    if (!data.ok) return setError(data.error ?? "Verkeerde pincode");
    const session: StaffSession = { token: data.token, staffId: data.staff_id, name: data.display_name, isManager: data.is_manager };
    setSession(session);
  }

  return (
    <section className="card pin-screen">
      <h2>Wie staat er aan de kassa?</h2>
      {!staff ? (
        <p className="muted">Laden…</p>
      ) : (
        <div className="staff-picker">
          {staff.map((s) => (
            <button key={s.id} type="button" className={picked?.id === s.id ? "staff-btn active" : "staff-btn"}
                    aria-pressed={picked?.id === s.id}
                    onClick={() => { setPicked(s); setPin(""); setError(null); }}>
              {s.display_name}
              {s.is_manager && <span className="muted small"> verantwoordelijke</span>}
            </button>
          ))}
        </div>
      )}
      {picked && (
        <form className="stack pin-form" onSubmit={submit}>
          <label>
            Pincode van {picked.display_name}
            <input autoFocus type="password" inputMode="numeric" autoComplete="off" maxLength={6}
                   className="pin-input" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" disabled={busy || pin.length < 4}>{busy ? "Bezig…" : "Aanmelden"}</button>
        </form>
      )}
    </section>
  );
}
