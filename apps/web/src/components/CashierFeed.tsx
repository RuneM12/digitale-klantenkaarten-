import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { beep } from "../lib/beep";
import { offerText, type Offer } from "../lib/offer";

type FeedEvent = {
  id: string;
  kind: "signup" | "reward" | "gift";
  at: string;
  first_name: string;
  last_name: string | null;
  title: string | null;
};
type Feed = { events: FeedEvent[]; offer: (Offer & { id: string }) | null };

function EventText({ e }: { e: FeedEvent }) {
  const name = <strong>{e.first_name} {e.last_name ?? ""}</strong>;
  if (e.kind === "signup") return <>👋 Nieuwe klant: {name}</>;
  if (e.kind === "gift") return <>🎁 {name} heeft een welkomstcadeau tegoed: <strong>{e.title}</strong></>;
  return <>🎁 {name} heeft een beloning tegoed: <strong>{e.title}</strong></>;
}

// Bovenaan de kassa: nieuwe klanten, verdiende kortingen en cadeaus, en de aanbieding die nu loopt.
// "Gezien" geldt per toestel. Wat ouder is dan 24 uur verdwijnt vanzelf.
export function CashierFeed({ merchantId }: { merchantId: string }) {
  const seenKey = `kassa-gezien-${merchantId}`;
  const [feed, setFeed] = useState<Feed | null>(null);
  const [seen, setSeen] = useState(() => Date.parse(localStorage.getItem(seenKey) ?? "") || 0);
  const known = useRef<Set<string> | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("cashier_feed", { p_merchant_id: merchantId });
    if (error || !data) return; // de vorige stand blijft staan
    const next = data as Feed;
    const ids = [...next.events.map((e) => e.id), ...(next.offer ? [next.offer.id] : [])];
    // Geluid bij iets nieuws (niet bij het eerste laden)
    if (known.current && ids.some((id) => !known.current!.has(id))) beep();
    known.current = new Set(ids);
    setFeed(next);
  }, [merchantId]);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 15000);
    return () => window.clearInterval(timer);
  }, [load]);

  const events = (feed?.events ?? []).filter((e) => Date.parse(e.at) > seen);

  function markSeen() {
    const newest = events[0].at;
    localStorage.setItem(seenKey, newest);
    setSeen(Date.parse(newest));
  }

  return (
    <>
      {feed?.offer && (
        <div className="notice info" role="status">
          📣 Aanbieding voor klanten, t/m {new Date(feed.offer.show_until).toLocaleDateString("nl-BE", { day: "numeric", month: "long" })}:{" "}
          <strong>{offerText(feed.offer.title, feed.offer.body)}</strong>
        </div>
      )}
      {events.length > 0 && (
        <section className="card" aria-live="polite">
          <div className="row-between">
            <h2>Meldingen</h2>
            <button className="secondary small" onClick={markSeen}>Gezien</button>
          </div>
          <ul className="feed">
            {events.map((e) => (
              <li key={e.id}>
                <span><EventText e={e} /></span>
                <span className="muted small">
                  {new Date(e.at).toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" })}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
