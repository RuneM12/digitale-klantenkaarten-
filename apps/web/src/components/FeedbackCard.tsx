import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

type Row = { id: string; message: string; created_on: string };

// Anonieme feedback van de klantenpagina. Enkel de datum is bekend, niet wie het schreef.
export function FeedbackCard({ merchantId }: { merchantId: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("feedback").select("id, message, created_on")
      .eq("merchant_id", merchantId).order("created_on", { ascending: false }).order("id").limit(50);
    if (error) return setError("Feedback laden mislukt.");
    setError(null);
    setRows(data as Row[]);
  }, [merchantId]);

  useEffect(() => { load(); }, [load]);

  async function remove(id: string) {
    setConfirming(null);
    const { error } = await supabase.from("feedback").delete().eq("id", id);
    if (error) return setError("Verwijderen mislukt.");
    load();
  }

  return (
    <section className="card">
      <h2 className="dash-title">💬 Anonieme feedback</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {rows?.length === 0 && <p className="muted small">Nog geen feedback ontvangen.</p>}
      {rows && rows.length > 0 && (
        <ul className="dash-list">
          {rows.map((r) => (
            <li key={r.id} className="feedback-row">
              <span className="muted small">
                {new Date(`${r.created_on}T12:00:00`).toLocaleDateString("nl-BE", { day: "numeric", month: "long" })}
              </span>
              <span className="pre">{r.message}</span>
              {confirming === r.id ? (
                <span className="row">
                  <button className="danger small" onClick={() => remove(r.id)}>Definitief verwijderen</button>
                  <button className="secondary small" onClick={() => setConfirming(null)}>Annuleren</button>
                </span>
              ) : (
                <button className="link small" onClick={() => setConfirming(r.id)}>Verwijderen</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
