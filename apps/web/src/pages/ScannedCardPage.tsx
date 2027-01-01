import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";

// /k/<klant>: de link in de QR-code, geopend met de gewone camera van een gsm in plaats van met "Scan klant".
// Is de zaak hier ingelogd, dan opent de klant in Klantenbeheer. Anders tonen we niets over de klant.
export function ScannedCardPage() {
  const { id = "" } = useParams();
  const { session, loading } = useAuth();
  const [slug, setSlug] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!session) return;
    supabase.from("customers").select("merchant:merchants(slug)").eq("id", id).maybeSingle()
      .then(({ data }) => setSlug((data?.merchant as unknown as { slug: string } | null)?.slug ?? null));
  }, [session, id]);

  if (loading || (session && slug === undefined)) return <p className="center muted">Laden…</p>;
  if (session && slug) return <Navigate to={`/app?zaak=${slug}&klant=${id}`} replace />;
  return (
    <main className="card narrow stack">
      <h1>Klantenkaart</h1>
      {session
        ? <p>Deze kaart hoort niet bij uw zaak.</p>
        : <p>Toon deze QR-code aan de kassa. De zaak scant ze en geeft u uw stempels.</p>}
      <p className="muted small">
        {session ? <Link to="/app">Naar Klantenbeheer</Link> : <>Bent u van de zaak? <Link to="/login">Meld u aan</Link> en scan opnieuw.</>}
      </p>
    </main>
  );
}
