import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { useStaff } from "../lib/staff";
import { offerText } from "../lib/offer";
import type { MerchantInfo } from "../pages/MerchantHomePage";

type Reach = { wallet: number; push: number; sent_today: boolean };
type Sent = { id: string; title: string; body: string; created_at: string; sent_wallet: number; sent_push: number };

// Een bericht naar alle klanten met een Wallet-kaart of meldingen (bv. een aanbieding).
// De klant leest de aanbieding in de melding zelf; na een tik staat ze op de kaart en de klantenpagina.
// Max. 1 per dag: zo blijven de meldingen welkom en binnen de limieten van Google.
const SHOW_DAYS = [
  { days: 1, label: "Enkel vandaag" },
  { days: 3, label: "3 dagen" },
  { days: 7, label: "1 week" },
  { days: 14, label: "2 weken" },
];

export function MessagesCard({ merchant }: { merchant: MerchantInfo }) {
  const staff = useStaff();
  const [reach, setReach] = useState<Reach | null>(null);
  const [sent, setSent] = useState<Sent[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [showDays, setShowDays] = useState(3);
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
      body: { merchant_id: merchant.id, title, body, show_days: showDays, staff_token: staff.session?.token ?? null },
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
          <label>
            Hoelang zichtbaar op de kaart?
            <select value={showDays} onChange={(e) => setShowDays(Number(e.target.value))}>
              {SHOW_DAYS.map((o) => <option key={o.days} value={o.days}>{o.label}</option>)}
            </select>
          </label>
          {(title.trim() || body.trim()) && (
            <div className="push-preview" aria-label="Voorbeeld van de melding">
              <span className="muted small">Zo ongeveer ziet de klant de melding</span>
              <div className="push-bubble">
                <strong>{merchant.name}</strong>
                <span>{offerText(title.trim(), body.trim())}</span>
              </div>
              <span className="muted small">
                Zet het belangrijkste vooraan: op een vergrendeld scherm is soms enkel het begin te lezen.
              </span>
            </div>
          )}
          <button type="submit" disabled={busy || !title.trim() || !body.trim() || total === 0}>
            {busy ? "Bezig met versturen…" : total === 0 ? "Nog geen klanten bereikbaar" : "Bericht versturen"}
          </button>
        </form>
      )}
      {result && <p className={`notice ${result.kind}`} role="status">{result.text}</p>}

      {sent.length > 0 && (
        <>
          <h3 className="small sent-title">Laatst verstuurd</h3>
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
