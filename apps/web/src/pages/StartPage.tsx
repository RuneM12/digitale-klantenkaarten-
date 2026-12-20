import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { signOut } from "../lib/auth";

// Na het inloggen: beheerder naar /admin, handelaar naar /app.
export function StartPage() {
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data: admin } = await supabase.rpc("am_i_platform_admin");
      if (admin?.is_admin) return setTarget("/admin");
      const { data: merchants } = await supabase.rpc("my_merchants");
      setTarget(merchants && merchants.length > 0 ? "/app" : "geen-zaak");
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
