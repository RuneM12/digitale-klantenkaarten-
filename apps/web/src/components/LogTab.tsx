import { useEffect, useState } from "react";
import { useStaff } from "../lib/staff";
import type { MerchantInfo } from "../pages/MerchantHomePage";

export type LogEntry = {
  at: string;
  kind: "visit" | "adjustment" | "redemption" | "rejected" | "gift";
  customer_id: string;
  customer: string;
  amount: number;
  detail: string | null;
  staff: string | null;
};

type Filter = "all" | LogEntry["kind"];

// Logboek voor de eigenaar: elke stempel, correctie, inwisseling en weigering.
export function LogTab({ merchant }: { merchant: MerchantInfo }) {
  const { rpc, staffMode } = useStaff();
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    rpc<LogEntry[]>("activity_log", { p_merchant_id: merchant.id, p_limit: 300 }).then(({ data, error }) => {
      setError(error);
      setEntries(data ?? []);
    });
  }, [merchant.id, rpc]);

  if (error) return <p className="notice error">{error}</p>;
  if (!entries) return <p className="muted">Laden…</p>;

  const shown = filter === "all" ? entries : entries.filter((e) => e.kind === filter);
  const corrections = entries.filter((e) => e.kind === "adjustment").length;

  return (
    <section className="card">
      <div className="list-tools">
        <h2>Logboek</h2>
        <select aria-label="Filter" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
          <option value="all">Alles</option>
          <option value="visit">Stempels</option>
          <option value="adjustment">Correcties ({corrections})</option>
          <option value="gift">Cadeaus</option>
          <option value="redemption">Ingewisseld</option>
          <option value="rejected">Geweigerd</option>
        </select>
      </div>
      <p className="muted small">
        De laatste 300 acties.{staffMode ? " Bij elke actie staat welke medewerker ze deed." : ""}
      </p>
      <LogList entries={shown} showCustomer />
    </section>
  );
}

const LABEL: Record<LogEntry["kind"], string> = {
  visit: "Stempels",
  adjustment: "Correctie",
  redemption: "Ingewisseld",
  rejected: "Geweigerd",
  gift: "Cadeau",
};

export function LogList({ entries, showCustomer }: { entries: LogEntry[]; showCustomer: boolean }) {
  if (entries.length === 0) return <p className="muted">Nog niets te tonen.</p>;
  return (
    <ul className="log">
      {entries.map((e, i) => (
        <li key={`${e.at}-${i}`} className={`log-item ${e.kind}`}>
          <span className="log-when">
            {new Date(e.at).toLocaleDateString("nl-BE", { day: "2-digit", month: "2-digit" })}{" "}
            {new Date(e.at).toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" })}
          </span>
          <span className="log-what">
            <span className={`log-kind ${e.kind}`}>{LABEL[e.kind]}</span>
            {showCustomer && <strong>{e.customer}</strong>}
            {e.kind === "visit" && <span>+{e.amount}</span>}
            {e.kind === "adjustment" && <span>{e.amount > 0 ? `+${e.amount}` : e.amount}</span>}
            {e.detail && <span className="muted">{e.kind === "adjustment" ? `“${e.detail}”` : e.detail}</span>}
          </span>
          <span className="log-who muted small">{e.staff ?? "eigenaar"}</span>
        </li>
      ))}
    </ul>
  );
}
