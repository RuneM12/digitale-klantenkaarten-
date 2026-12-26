import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { disableMerchantPush } from "./push";

type AuthState = {
  session: Session | null;
  loading: boolean;
  /** "PASSWORD_RECOVERY" of "INVITE" zodra iemand via een e-maillink binnenkomt */
  linkType: string | null;
};

const AuthContext = createContext<AuthState>({ session: null, loading: true, linkType: null });

function linkTypeFromUrl(): string | null {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  return hash.get("type");
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    session: null,
    loading: true,
    linkType: linkTypeFromUrl(),
  });

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setState((s) => ({ ...s, session: data.session, loading: false }));
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      setState((s) => ({
        session,
        loading: false,
        linkType: event === "PASSWORD_RECOVERY" ? "recovery" : s.linkType,
      }));
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

export async function signOut() {
  // Wie afgemeld is, krijgt op dit toestel ook geen klantnamen meer in meldingen.
  await disableMerchantPush().catch(() => {});
  await supabase.auth.signOut();
}
