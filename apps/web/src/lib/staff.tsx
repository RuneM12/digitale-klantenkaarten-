import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { supabase, errorText } from "./supabase";

// Medewerkers met pincode (optie per zaak). De kassacomputer blijft ingelogd
// op de zaak; wie aan de kassa staat, meldt zich aan met naam + pincode en
// krijgt een kassasessie. Die gaat mee met elke actie (zie 0007).

export type StaffSession = { token: string; staffId: string; name: string; isManager: boolean };

type StaffState = {
  /** staat de medewerkersoptie aan voor deze zaak? */
  staffMode: boolean;
  session: StaffSession | null;
  /** mag deze gebruiker het logboek en de instellingen zien? */
  isManager: boolean;
  setSession: (s: StaffSession | null) => void;
  setStaffMode: (on: boolean) => void;
  lock: () => Promise<void>;
  /** Roept een databasefunctie aan met de kassasessie erbij. */
  rpc: <T = unknown>(fn: string, args: Record<string, unknown>) => Promise<{ data: T | null; error: string | null }>;
};

const StaffContext = createContext<StaffState | null>(null);

const storageKey = (merchantId: string) => `kassasessie-${merchantId}`;

export function StaffProvider({ merchantId, initialMode, children }: {
  merchantId: string;
  initialMode: boolean;
  children: ReactNode;
}) {
  const [staffMode, setStaffMode] = useState(initialMode);
  const [session, setSessionState] = useState<StaffSession | null>(() => {
    try {
      const raw = localStorage.getItem(storageKey(merchantId));
      return raw ? (JSON.parse(raw) as StaffSession) : null;
    } catch {
      return null;
    }
  });

  const setSession = useCallback((s: StaffSession | null) => {
    setSessionState(s);
    if (s) localStorage.setItem(storageKey(merchantId), JSON.stringify(s));
    else localStorage.removeItem(storageKey(merchantId));
  }, [merchantId]);

  const lock = useCallback(async () => {
    if (session) await supabase.rpc("staff_lock", { p_staff_token: session.token });
    setSession(null);
  }, [session, setSession]);

  const rpc = useCallback(async <T,>(fn: string, args: Record<string, unknown>) => {
    const token = staffMode ? session?.token ?? null : null;
    const { data, error } = await supabase.rpc(fn, { ...args, p_staff_token: token });
    if (error) {
      // Sessie verlopen of medewerker uitgeschakeld: opnieuw aanmelden
      if (error.hint === "staff_required") setSession(null);
      return { data: null, error: errorText(error) };
    }
    return { data: data as T, error: null };
  }, [staffMode, session, setSession]);

  const value = useMemo<StaffState>(() => ({
    staffMode,
    session: staffMode ? session : null,
    isManager: !staffMode || !!session?.isManager,
    setSession,
    setStaffMode,
    lock,
    rpc,
  }), [staffMode, session, setSession, lock, rpc]);

  return <StaffContext.Provider value={value}>{children}</StaffContext.Provider>;
}

export function useStaff() {
  const ctx = useContext(StaffContext);
  if (!ctx) throw new Error("useStaff buiten StaffProvider");
  return ctx;
}
