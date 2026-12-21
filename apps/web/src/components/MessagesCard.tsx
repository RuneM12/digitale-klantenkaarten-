import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { useStaff } from "../lib/staff";
import type { MerchantInfo } from "../pages/MerchantHomePage";

type Reach = { wallet: number; push: number; sent_today: boolean };
type Sent = { id: string; title: string; body: string; created_at: string; sent_wallet: number; sent_push: number };

// Een bericht naar alle klanten met een Wallet-kaart of meldingen (bv. een aanbieding).
// Max. 1 per dag: zo blijven de meldingen welkom en binnen de limieten van Google.
export function MessagesCard({ merchant }: { merchant: MerchantInfo }) {
  const staff = useStaff();
  const [reach, setReach] = useState<Reach | null>(null);
  const [sent, setSent] = useState<Sent[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data } = await staff.rpc<Reach>("message_reach", { p_merchant_id: merchant.id });
    setReach(data);
    const { data: list } = await supabase.from("merchant_messages")
      .select("id, title, body, created_at, sent_wallet, sent_push")
      .eq("merchant_id", merchant.id).order("created_at", { ascending: false }).limit(5);
    setSent((list ?? []) as Sent[]);
  }, [merchant.id, staff]);

  useEffect(() => { load(); }, [load]);

  async function onSend(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    const { data, error } = await supabase.functions.invoke("send-message", {
      body: { merchant_id: merchant.id, title, body, staff_token: staff.session?.token ?? null },
    });
    setBusy(false);
    if (error || data?.error) {
      let text = data?.error as string | undefined;
      if (!text && error && "context" in error) {
        try { text = (await (error.context as Response).json()).error; } catch { /* geen details */ }
      }
      return setResult({ kind: "error", text: text ?? "Versturen lukte niet. Probeer het later opnieuw." });
    }
    setResult({ kind: "success", text: `Verstuurd: ${data.wallet} via Wallet, ${data.push} via meldingen.` });
    setTitle("");
    setBody("");
    load();
  }

  const total = reach ? reach.wallet + reach.push : 0;

  return (
    <section className="card">
      <h2 className="dash-title">📣 Bericht naar uw klanten</h2>
      <p className="muted small">
        {reach
          ? `U bereikt ${reach.wallet} ${reach.wallet === 1 ? "klant" : "klanten"} via de Wallet-kaart en ${reach.push} via meldingen. `
          : "Laden… "}
        Max. 1 bericht per dag.
      </p>

      {reach?.sent_today ? (
        <p className="notice info">U stuurde vandaag al een bericht. Morgen kan u een nieuw sturen.</p>
      ) : (
        <form className="stack" onSubmit={onSend}>
          <label>
            Titel
            <input value={title} maxLength={60} required placeholder="bv. Kerstbrood is er!" onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            Bericht <span className="muted small">({body.length}/300)</span>
            <textarea value={body} maxLength={300} required rows={3}
                      placeholder="bv. Vanaf vrijdag ligt ons kerstbrood in de winkel. Tot dan!"
                      onChange={(e) => setBody(e.target.value)} />
          </label>
          <button type="submit" disabled={busy || !title.trim() || !body.trim() || total === 0}>
            {busy ? "Bezig met versturen…" : total === 0 ? "Nog geen klanten bereikbaar" : `Verstuur naar ${total} ${total === 1 ? "klant" : "klanten"}`}
          </button>
        </form>
      )}
      {result && <p className={`notice ${result.kind}`} role="status">{result.text}</p>}

      {sent.length > 0 && (
        <>
          <h3 className="small">Laatst verstuurd</h3>
          <ul className="dash-list">
            {sent.map((m) => (
              <li key={m.id} className="sent-message">
                <strong>{m.title}</strong>
                <span className="muted small">
                  {new Date(m.created_at).toLocaleDateString("nl-BE", { day: "numeric", month: "short" })}
                  {" · "}{m.sent_wallet} Wallet · {m.sent_push} meldingen
                </span>
                <span className="small">{m.body}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
