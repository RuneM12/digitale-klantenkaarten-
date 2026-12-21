import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { signOut } from "../lib/auth";

// Na het inloggen: wie een zaak heeft gaat meteen naar /app (ook als hij platformbeheerder is;
// het beheer blijft bereikbaar via /admin). Enkel een beheerder zonder zaak gaat naar /admin.
export function StartPage() {
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data: merchants } = await supabase.rpc("my_merchants");
      if (merchants && merchants.length > 0) return setTarget("/app");
      const { data: admin } = await supabase.rpc("am_i_platform_admin");
      setTarget(admin?.is_admin ? "/admin" : "geen-zaak");
    })();
  }, []);

  if (target === null) return <p className="center muted">Laden…</p>;
  if (target === "geen-zaak") {
    return (
      <main className="card narrow">
        <h1>Geen zaak gekoppeld</h1>
        <p>Uw login is nog niet aan een zaak gekoppeld. Neem contact op met Home by Five.</p>
        <button className="secondary" onClick={() => signOut()}>Afmelden</button>
      </main>
    );
  }
  return <Navigate to={target} replace />;
}
