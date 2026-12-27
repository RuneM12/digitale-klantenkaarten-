import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { useStaff } from "../lib/staff";
import { loadGifts } from "../lib/gift";
import { closeRequestNotifications } from "../lib/push";
import { RequestNotifications } from "./RequestNotifications";
import type { MerchantInfo } from "../pages/MerchantHomePage";

type QueueItem = {
  id: string;
  created_at: string;
  number: number | null;
  customer: { id: string; first_name: string; last_name: string | null; stamp_balance: number; reward_credits: number };
};
type FoundCustomer = QueueItem["customer"] & { email: string | null };
// gift: klant met een welkomstcadeau dat na het goedkeuren nog gegeven moet worden
type Flash = { kind: "success" | "error" | "info"; text: string; gift?: { id: string; first_name: string; title: string } } | null;

const EXPIRY_MS = 10 * 60 * 1000;

function beep() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
  } catch {
    /* geen geluid mogelijk */
  }
}

type AwardResult = { stamps_added: number; stamp_balance: number; rewards_earned: number };

function resultText(name: string, r: AwardResult) {
  const base = `${name}: +${r.stamps_added}, nu ${r.stamp_balance} stempels.`;
  return r.rewards_earned > 0 ? `${base} 🎁 ${r.rewards_earned > 1 ? `${r.rewards_earned} beloningen` : "Beloning"} verdiend!` : base;
}

export function CashierTab({ merchant }: { merchant: MerchantInfo }) {
  const { rpc } = useStaff();
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [gifts, setGifts] = useState<Map<string, string>>(new Map());
  const [flash, setFlash] = useState<Flash>(null);
  const [live, setLive] = useState(false);
  const known = useRef<Set<string> | null>(null);

  const loadQueue = useCallback(async () => {
    const since = new Date(Date.now() - EXPIRY_MS).toISOString();
    const { data, error } = await supabase
      .from("scan_requests")
      .select("id, created_at, number, customer:customers(id, first_name, last_name, stamp_balance, reward_credits)")
      .eq("merchant_id", merchant.id)
      .eq("status", "pending")
      .gt("created_at", since)
      .order("created_at");
    const items = (data ?? []) as unknown as QueueItem[];
    // Geluid bij een nieuwe aanvraag (niet bij het eerste laden)
    if (known.current && items.some((i) => !known.current!.has(i.id))) beep();
    known.current = new Set(items.map((i) => i.id));
    setQueue(items);
    setGifts(await loadGifts(items.map((i) => i.customer.id)));
    // Behandelde of verlopen aanvragen: hun melding op dit toestel weghalen
    if (!error) closeRequestNotifications(known.current);
  }, [merchant.id]);

  useEffect(() => {
    loadQueue();
    const channel = supabase
      .channel(`kassa-${merchant.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "scan_requests", filter: `merchant_id=eq.${merchant.id}` },
        () => loadQueue(),
      )
      .subscribe((status) => setLive(status === "SUBSCRIBED"));
    // Reserve: elke 15 seconden opnieuw laden, en verlopen aanvragen opruimen
    const timer = window.setInterval(loadQueue, 15000);
    return () => {
      supabase.removeChannel(channel);
      window.clearInterval(timer);
    };
  }, [merchant.id, loadQueue]);

  const giftOf = (c: { id: string; first_name: string }) => {
    const title = gifts.get(c.id);
    return title ? { id: c.id, first_name: c.first_name, title } : undefined;
  };

  async function giveGift(c: { id: string; first_name: string }) {
    const { data, error } = await rpc<{ gift: string }>("give_welcome_gift", { p_customer_id: c.id });
    setFlash(error || !data ? { kind: "error", text: error ?? "Er liep iets mis." }
                            : { kind: "success", text: `${c.first_name}: ${data.gift} meegegeven.` });
    loadQueue();
  }

  async function approve(item: QueueItem, count: number) {
    const { data, error } = await rpc<AwardResult>("approve_request", { p_request_id: item.id, p_count: count });
    if (error || !data) setFlash({ kind: "error", text: error ?? "Er liep iets mis." });
    else setFlash({ kind: "success", text: resultText(item.customer.first_name, data), gift: giftOf(item.customer) });
    loadQueue();
  }

  async function reject(item: QueueItem) {
    const { error } = await rpc("reject_request", { p_request_id: item.id });
    setFlash(error ? { kind: "error", text: error } : { kind: "info", text: `Aanvraag van ${item.customer.first_name} geweigerd.` });
    loadQueue();
  }

  async function redeem(customer: { id: string; first_name: string }) {
    const { data, error } = await rpc<{ reward_title: string }>("redeem_reward", { p_customer_id: customer.id });
    setFlash(error || !data ? { kind: "error", text: error ?? "Er liep iets mis." }
                   : { kind: "success", text: `${customer.first_name}: ${data.reward_title} meegegeven.` });
    loadQueue();
  }

  return (
    <div className="stack-lg">
      {flash && (
        <div className={`notice ${flash.kind}`} role="status">
          {flash.text}
          {flash.gift && <GiftTag title={flash.gift.title} onGive={() => giveGift(flash.gift!)} />}
        </div>
      )}

      <section className="card">
        <div className="row-between">
          <h2>Wachtrij</h2>
          <span className={live ? "live on" : "live"}>{live ? "● live" : "○ verbinden…"}</span>
        </div>
        {merchant.request_push && <RequestNotifications merchantId={merchant.id} />}
        {queue.length === 0 ? (
          <p className="muted">Geen aanvragen. Zodra een klant het bordje scant en een stempel aanvraagt, verschijnt hij hier.</p>
        ) : (
          <ul className="queue">
            {queue.map((item) => (
              <QueueRow key={item.id} item={item} onApprove={approve} onReject={reject} onRedeem={redeem}
                        gift={gifts.get(item.customer.id)} onGift={giveGift} />
            ))}
          </ul>
        )}
      </section>

      <ManualLookup merchantId={merchant.id} onFlash={setFlash} onRedeem={redeem} onGift={giveGift} />
    </div>
  );
}

function GiftTag({ title, onGive }: { title: string; onGive: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="gift-tag">
      <span>🎁 Welkomstcadeau: <strong>{title}</strong></span>
      <button className="small" disabled={busy} onClick={() => { setBusy(true); onGive(); }}>Meegegeven</button>
    </div>
  );
}

function CountButtons({ onPick }: { onPick: (n: number) => void }) {
  const [custom, setCustom] = useState("");
  return (
    <div className="count-buttons">
      {[1, 2, 3].map((n) => (
        <button key={n} onClick={() => onPick(n)}>+{n}</button>
      ))}
      <input aria-label="Ander aantal" inputMode="numeric" placeholder="aantal" value={custom}
             onChange={(e) => setCustom(e.target.value.replace(/\D/g, ""))} />
      <button className="secondary" disabled={!custom} onClick={() => { onPick(Number(custom)); setCustom(""); }}>
        Ok
      </button>
    </div>
  );
}

function QueueRow({ item, gift, onApprove, onReject, onRedeem, onGift }: {
  item: QueueItem;
  onApprove: (i: QueueItem, n: number) => void;
  onReject: (i: QueueItem) => void;
  onRedeem: (c: QueueItem["customer"]) => void;
  gift?: string;
  onGift: (c: QueueItem["customer"]) => void;
}) {
  const c = item.customer;
  return (
    <li className="queue-item">
      {item.number != null && (
        <div className="queue-number" aria-label={`Nummer ${item.number}`}>{item.number}</div>
      )}
      <div className="queue-who">
        <strong>{c.first_name} {c.last_name ?? ""}</strong>
        <div className="muted small">
          {c.stamp_balance} stempels · aangevraagd om{" "}
          {new Date(item.created_at).toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" })}
        </div>
        {c.reward_credits > 0 && (
          <div className="reward-tag">
            🎁 {c.reward_credits} beloning{c.reward_credits > 1 ? "en" : ""} tegoed{" "}
            <button className="link" onClick={() => onRedeem(c)}>Inwisselen</button>
          </div>
        )}
        {gift && <GiftTag title={gift} onGive={() => onGift(c)} />}
      </div>
      <div className="queue-actions">
        <span className="muted small">Aantal broden goedkeuren:</span>
        <CountButtons onPick={(n) => onApprove(item, n)} />
        <button className="secondary small" onClick={() => onReject(item)}>Weigeren</button>
      </div>
    </li>
  );
}

// Klant zonder gsm bij de hand: opzoeken op naam of e-mail en manueel stempels geven.
function ManualLookup({ merchantId, onFlash, onRedeem, onGift }: {
  merchantId: string;
  onFlash: (f: Flash) => void;
  onRedeem: (c: { id: string; first_name: string }) => Promise<void>;
  onGift: (c: { id: string; first_name: string }) => Promise<void>;
}) {
  const { rpc } = useStaff();
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<FoundCustomer[]>([]);
  const [gifts, setGifts] = useState<Map<string, string>>(new Map());

  const search = useCallback(async (q: string) => {
    const clean = q.trim().replace(/[%,()]/g, "");
    if (clean.length < 2) return setResults([]);
    const { data } = await supabase
      .from("customers")
      .select("id, first_name, last_name, email, stamp_balance, reward_credits")
      .eq("merchant_id", merchantId)
      .or(`first_name.ilike.%${clean}%,last_name.ilike.%${clean}%,email.ilike.%${clean}%`)
      .order("first_name")
      .limit(8);
    const found = (data ?? []) as FoundCustomer[];
    setResults(found);
    setGifts(await loadGifts(found.map((c) => c.id)));
  }, [merchantId]);

  useEffect(() => {
    const t = window.setTimeout(() => search(term), 250);
    return () => window.clearTimeout(t);
  }, [term, search]);

  async function award(c: FoundCustomer, n: number) {
    const { data, error } = await rpc<AwardResult>("award_stamps", { p_customer_id: c.id, p_count: n });
    onFlash(error || !data ? { kind: "error", text: error ?? "Er liep iets mis." }
                           : { kind: "success", text: resultText(c.first_name, data),
                               gift: gifts.has(c.id) ? { id: c.id, first_name: c.first_name, title: gifts.get(c.id)! } : undefined });
    search(term);
  }

  return (
    <section className="card">
      <h2>Klant opzoeken</h2>
      <p className="muted small">Voor een klant die zijn gsm niet bij heeft.</p>
      <input type="search" placeholder="Naam of e-mailadres" value={term} onChange={(e) => setTerm(e.target.value)} />
      {results.length > 0 && (
        <ul className="queue">
          {results.map((c) => (
            <li key={c.id} className="queue-item">
              <div>
                <strong>{c.first_name} {c.last_name ?? ""}</strong>
                <div className="muted small">{c.email ?? "geen e-mail"} · {c.stamp_balance} stempels</div>
                {c.reward_credits > 0 && (
                  <div className="reward-tag">
                    🎁 {c.reward_credits} tegoed{" "}
                    <button className="link" onClick={() => onRedeem(c).then(() => search(term))}>Inwisselen</button>
                  </div>
                )}
                {gifts.has(c.id) && <GiftTag title={gifts.get(c.id)!} onGive={() => onGift(c).then(() => search(term))} />}
              </div>
              <div className="queue-actions"><CountButtons onPick={(n) => award(c, n)} /></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
