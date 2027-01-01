import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { useStaff } from "../lib/staff";
import { loadGifts, loadRewards, type OpenReward } from "../lib/gift";
import { closeRequestNotifications } from "../lib/push";
import { loadWalletStates, type WalletStates } from "../lib/walletState";
import { CashierFeed } from "./CashierFeed";
import { RewardsToGive } from "./RewardsToGive";
import { WalletPill } from "./WalletPill";
import { Scanner } from "./Scanner";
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

type AwardResult = { stamps_added: number; stamp_balance: number; rewards_earned: number; earned_titles: string[] };
/** Ofwel een aantal stempels, ofwel het bedrag: dan rekent de database ze uit. */
type Award = { count: number } | { amount: number };
const awardParams = (a: Award) => ("amount" in a ? { p_amount: a.amount } : { p_count: a.count });
type Redeem = (c: { id: string; first_name: string }, reward: OpenReward) => Promise<void>;

/** Meer dan één bezoek per dag gaat niet via de kassa; de eigenaar kan het wel altijd op de klantfiche. */
const awardError = (error: string | null) =>
  !error ? "Er liep iets mis."
    : /vandaag al stempels/.test(error) ? `${error}. Toch stempels toevoegen? Dat kan bij Klanten, op de fiche van de klant.` : error;

function resultText(name: string, r: AwardResult) {
  const base = `${name}: +${r.stamps_added}, nu ${r.stamp_balance} stempels.`;
  return r.rewards_earned > 0 ? `${base} 🎁 ${r.earned_titles.join(" en ")} verdiend!` : base;
}

export function CashierTab({ merchant, onOpenCustomer }: { merchant: MerchantInfo; onOpenCustomer: (id: string) => void }) {
  const { rpc } = useStaff();
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [gifts, setGifts] = useState<Map<string, string>>(new Map());
  const [rewards, setRewards] = useState<Map<string, OpenReward[]>>(new Map());
  const [wallets, setWallets] = useState<WalletStates | null>(null);
  const [flash, setFlash] = useState<Flash>(null);
  const [live, setLive] = useState(false);
  const [given, setGiven] = useState(0); // telt mee wat gegeven is, zodat alle lijsten in de kassa mee veranderen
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
    const ids = items.map((i) => i.customer.id);
    const [openGifts, openRewards, walletStates] = await Promise.all([
      loadGifts(ids), loadRewards(ids), ids.length ? loadWalletStates(merchant.id) : null,
    ]);
    setGifts(openGifts);
    setRewards(openRewards);
    setWallets(walletStates);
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
    setGiven((n) => n + 1);
    loadQueue();
  }

  async function approve(item: QueueItem, award: Award) {
    const { data, error } = await rpc<AwardResult>("approve_request", { p_request_id: item.id, ...awardParams(award) });
    if (error || !data) setFlash({ kind: "error", text: awardError(error) });
    else setFlash({ kind: "success", text: resultText(item.customer.first_name, data), gift: giftOf(item.customer) });
    loadQueue();
  }

  async function reject(item: QueueItem) {
    const { error } = await rpc("reject_request", { p_request_id: item.id });
    setFlash(error ? { kind: "error", text: error } : { kind: "info", text: `Aanvraag van ${item.customer.first_name} geweigerd.` });
    loadQueue();
  }

  const redeem: Redeem = async (customer, reward) => {
    const { data, error } = await rpc<{ reward_title: string }>("redeem_reward", {
      p_customer_id: customer.id, p_customer_reward_id: reward.id,
    });
    setFlash(error || !data ? { kind: "error", text: error ?? "Er liep iets mis." }
                   : { kind: "success", text: `${customer.first_name}: ${data.reward_title} ingewisseld.` });
    setGiven((n) => n + 1);
    loadQueue();
  };

  return (
    <div className="stack-lg">
      {flash && (
        <div className={`notice ${flash.kind}`} role="status">
          {flash.text}
          {flash.gift && <GiftTag title={flash.gift.title} onGive={() => giveGift(flash.gift!)} />}
        </div>
      )}

      <ScanCard merchant={merchant} given={given} queue={queue} onFlash={setFlash} onRedeem={redeem} onGift={giveGift}
                onApprove={approve} onOpenCustomer={onOpenCustomer} />

      <RewardsToGive merchantId={merchant.id} refresh={flash} onRedeem={redeem} onGift={giveGift} />

      <CashierFeed merchantId={merchant.id} />

      <section className="card">
        <div className="row-between">
          <h2>Wachtrij</h2>
          <span className={live ? "live on" : "live"}>{live ? "● live" : "○ verbinden…"}</span>
        </div>
        {merchant.request_push && <RequestNotifications merchantId={merchant.id} />}
        {queue.length === 0 ? (
          <p className="muted">Geen aanvragen. Vraagt een klant zelf een stempel aan op zijn gsm, dan verschijnt hij hier.</p>
        ) : (
          <ul className="queue">
            {queue.map((item) => (
              <QueueRow key={item.id} item={item} euroPerStamp={merchant.euro_per_stamp} onApprove={approve} onReject={reject} onRedeem={redeem}
                        rewards={rewards.get(item.customer.id)} gift={gifts.get(item.customer.id)} onGift={giveGift} wallets={wallets} />
            ))}
          </ul>
        )}
      </section>

      <ManualLookup merchantId={merchant.id} given={given} euroPerStamp={merchant.euro_per_stamp} onFlash={setFlash} onRedeem={redeem} onGift={giveGift} />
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

function RewardTags({ rewards = [], onRedeem }: { rewards?: OpenReward[]; onRedeem: (r: OpenReward) => void }) {
  return rewards.map((r) => (
    <div key={r.id} className="reward-tag">
      🎁 Tegoed: <strong>{r.title}</strong>{" "}
      <button className="link" onClick={() => onRedeem(r)}>Inwisselen</button>
    </div>
  ));
}

const MAX_STAMPS = 20; // zelfde grens als de database

/** Bedrag intikken, de app rekent de stempels uit. Enkel volle schijven tellen. */
function AmountForm({ euroPerStamp, onPick }: { euroPerStamp: number; onPick: (a: Award) => void }) {
  const [amount, setAmount] = useState("");
  const value = Number(amount.replace(",", "."));
  const count = Math.floor(value / euroPerStamp) || 0;
  const plural = count === 1 ? "stempel" : "stempels";
  return (
    <form className="amount-form" onSubmit={(e) => { e.preventDefault(); onPick({ amount: value }); setAmount(""); }}>
      <label>
        <span className="muted small">Bedrag van de aankoop (€ {euroPerStamp} = 1 stempel)</span>
        <span className="amount-field">
          €
          <input inputMode="decimal" placeholder="0,00" value={amount}
                 onChange={(e) => {
                   // cijfers met hoogstens 2 na de komma; een punt mag ook
                   if (/^\d{0,5}([.,]\d{0,2})?$/.test(e.target.value)) setAmount(e.target.value);
                 }} />
        </span>
      </label>
      <button type="submit" disabled={count < 1 || count > MAX_STAMPS}>
        {count > 0 ? `Geef ${count} ${plural}` : "Geef stempels"}
      </button>
      {amount && count < 1 && <span className="muted small">Onder € {euroPerStamp}: nog geen stempel.</span>}
      {count > MAX_STAMPS && <span className="muted small">Max. {MAX_STAMPS} stempels per keer.</span>}
    </form>
  );
}

function CountButtons({ euroPerStamp, onPick }: { euroPerStamp: number | null; onPick: (a: Award) => void }) {
  const [custom, setCustom] = useState("");
  if (euroPerStamp) {
    return (
      <>
        <AmountForm euroPerStamp={euroPerStamp} onPick={onPick} />
        <details className="count-details">
          <summary className="muted small">Zelf een aantal kiezen</summary>
          <CountButtons euroPerStamp={null} onPick={onPick} />
        </details>
      </>
    );
  }
  return (
    <div className="count-buttons">
      {[1, 2, 3].map((n) => (
        <button key={n} onClick={() => onPick({ count: n })}>+{n}</button>
      ))}
      <input aria-label="Ander aantal" inputMode="numeric" placeholder="aantal" value={custom}
             onChange={(e) => setCustom(e.target.value.replace(/\D/g, ""))} />
      <button className="secondary" disabled={!custom} onClick={() => { onPick({ count: Number(custom) }); setCustom(""); }}>
        Ok
      </button>
    </div>
  );
}

function QueueRow({ item, euroPerStamp, rewards, gift, wallets, onApprove, onReject, onRedeem, onGift }: {
  item: QueueItem;
  euroPerStamp: number | null;
  onApprove: (i: QueueItem, a: Award) => void;
  onReject: (i: QueueItem) => void;
  onRedeem: Redeem;
  rewards?: OpenReward[];
  gift?: string;
  wallets: WalletStates | null;
  onGift: (c: QueueItem["customer"]) => void;
}) {
  const c = item.customer;
  return (
    <li className="queue-item">
      {item.number != null && (
        <div className="queue-number" aria-label={`Nummer ${item.number}`}>{item.number}</div>
      )}
      <div className="queue-who">
        <strong>{c.first_name} {c.last_name ?? ""}</strong> <WalletPill states={wallets} customerId={c.id} />
        <div className="muted small">
          {c.stamp_balance} stempels · aangevraagd om{" "}
          {new Date(item.created_at).toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" })}
        </div>
        <RewardTags rewards={rewards} onRedeem={(r) => onRedeem(c, r)} />
        {gift && <GiftTag title={gift} onGive={() => onGift(c)} />}
      </div>
      <div className="queue-actions">
        {!euroPerStamp && <span className="muted small">Aantal stempels goedkeuren:</span>}
        <CountButtons euroPerStamp={euroPerStamp} onPick={(a) => onApprove(item, a)} />
        <button className="secondary small" onClick={() => onReject(item)}>Weigeren</button>
      </div>
    </li>
  );
}

type ScannedCustomer = QueueItem["customer"] & { last_visit_at: string | null };

// De gewone manier aan de kassa: de klant toont zijn kaart, de zaak scant de QR-code en geeft stempels (zie 0028).
function ScanCard({ merchant, given, queue, onFlash, onRedeem, onGift, onApprove, onOpenCustomer }: {
  merchant: MerchantInfo;
  given: number;
  queue: QueueItem[];
  onFlash: (f: Flash) => void;
  onRedeem: Redeem;
  onGift: (c: { id: string; first_name: string }) => Promise<void>;
  onApprove: (i: QueueItem, a: Award) => Promise<void>;
  onOpenCustomer: (id: string) => void;
}) {
  const { rpc } = useStaff();
  const [scanning, setScanning] = useState(false);
  const [customer, setCustomer] = useState<ScannedCustomer | null>(null);
  const [gift, setGift] = useState<string | undefined>();
  const [rewards, setRewards] = useState<OpenReward[]>([]);
  const [busy, setBusy] = useState(false);

  const open = useCallback(async (id: string) => {
    setScanning(false);
    setCustomer(null);
    const { data, error } = await supabase
      .from("customers")
      .select("id, first_name, last_name, stamp_balance, reward_credits, last_visit_at")
      .eq("id", id).eq("merchant_id", merchant.id).maybeSingle();
    if (error) return onFlash({ kind: "error", text: "De klant kon niet geladen worden. Kijk de verbinding na en scan opnieuw." });
    if (!data) return onFlash({ kind: "error", text: `Deze kaart hoort niet bij ${merchant.name}.` });
    const [gifts, open] = await Promise.all([loadGifts([id]), loadRewards([id])]);
    setGift(gifts.get(id));
    setRewards(open.get(id) ?? []);
    setCustomer(data as ScannedCustomer);
  }, [merchant.id, merchant.name, onFlash]);

  // De QR-code gescand met de gewone camera van de gsm: /app?klant=<id>
  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("klant");
    if (!id) return;
    url.searchParams.delete("klant");
    window.history.replaceState(window.history.state, "", url);
    open(id);
  }, [open]);

  // Elders in de kassa iets als gegeven aangeduid? Dan hier ook weg.
  const openId = customer?.id;
  useEffect(() => {
    if (!given || !openId) return;
    let current = true;
    Promise.all([loadGifts([openId]), loadRewards([openId])]).then(([gifts, rewards]) => {
      if (!current) return;
      setGift(gifts.get(openId));
      setRewards(rewards.get(openId) ?? []);
    });
    return () => { current = false; };
  }, [given, openId]);

  async function award(picked: Award) {
    if (!customer || busy) return;
    setBusy(true);
    // Vroeg de klant ook zelf al een stempel aan? Dan die aanvraag goedkeuren, zodat ze niet blijft openstaan.
    const request = queue.find((i) => i.customer.id === customer.id);
    if (request) await onApprove(request, picked);
    else {
      const { data, error } = await rpc<AwardResult>("award_stamps", { p_customer_id: customer.id, ...awardParams(picked) });
      onFlash(error || !data ? { kind: "error", text: awardError(error) }
                             : { kind: "success", text: resultText(customer.first_name, data) });
    }
    await open(customer.id);
    setBusy(false);
  }

  return (
    <>
      {scanning && <Scanner onCustomer={open} onClose={() => setScanning(false)} />}
      <button className="big scan-button" onClick={() => { onFlash(null); setScanning(true); }}>
        {customer ? "Volgende klant scannen" : "Scan klant"}
      </button>
      {customer && (
        <section className="card scanned" aria-label="Gescande klant">
          <div className="row-between">
            <h2>{customer.first_name} {customer.last_name ?? ""}</h2>
            <button className="link" onClick={() => setCustomer(null)}>Sluiten</button>
          </div>
          <p className="muted">
            {customer.stamp_balance} van {merchant.stamp_goal} stempels ·{" "}
            {customer.last_visit_at ? `laatste bezoek ${new Date(customer.last_visit_at).toLocaleDateString("nl-BE")}` : "eerste bezoek"}
          </p>
          <fieldset className="scanned-award" disabled={busy}>
            <legend className="visually-hidden">Stempels geven</legend>
            <CountButtons euroPerStamp={merchant.euro_per_stamp} onPick={award} />
          </fieldset>
          <RewardTags rewards={rewards} onRedeem={(r) => onRedeem(customer, r)} />
          {gift && <GiftTag title={gift} onGive={() => onGift(customer)} />}
          <button className="secondary" onClick={() => onOpenCustomer(customer.id)}>Volledige klantfiche openen</button>
        </section>
      )}
    </>
  );
}

// Klant zonder gsm of zonder internet: opzoeken op naam of e-mail en manueel stempels geven.
function ManualLookup({ merchantId, given, euroPerStamp, onFlash, onRedeem, onGift }: {
  merchantId: string;
  given: number;
  euroPerStamp: number | null;
  onFlash: (f: Flash) => void;
  onRedeem: Redeem;
  onGift: (c: { id: string; first_name: string }) => Promise<void>;
}) {
  const { rpc } = useStaff();
  const [term, setTerm] = useState("");
  const [noWifi, setNoWifi] = useState(false);
  const [results, setResults] = useState<FoundCustomer[]>([]);
  const [gifts, setGifts] = useState<Map<string, string>>(new Map());
  const [rewards, setRewards] = useState<Map<string, OpenReward[]>>(new Map());
  const [wallets, setWallets] = useState<WalletStates | null>(null);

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
    const ids = found.map((c) => c.id);
    const [openGifts, openRewards, walletStates] = await Promise.all([
      loadGifts(ids), loadRewards(ids), ids.length ? loadWalletStates(merchantId) : null,
    ]);
    setGifts(openGifts);
    setRewards(openRewards);
    setWallets(walletStates);
  }, [merchantId]);

  useEffect(() => {
    const t = window.setTimeout(() => search(term), 250);
    return () => window.clearTimeout(t);
  }, [term, search, given]);

  async function award(c: FoundCustomer, picked: Award) {
    const { data, error } = await rpc<AwardResult>("award_stamps", {
      p_customer_id: c.id, ...awardParams(picked), ...(noWifi ? { p_no_wifi: true } : {}),
    });
    // Geldt voor één klant: daarna weer uit.
    if (!error) setNoWifi(false);
    onFlash(error || !data ? { kind: "error", text: awardError(error) }
                           : { kind: "success", text: resultText(c.first_name, data),
                               gift: gifts.has(c.id) ? { id: c.id, first_name: c.first_name, title: gifts.get(c.id)! } : undefined });
    search(term);
  }

  return (
    <section className="card">
      <h2>Klant opzoeken</h2>
      <p className="muted small">Voor een klant die zijn kaart niet kan tonen.</p>
      <input type="search" placeholder="Naam of e-mailadres" value={term} onChange={(e) => setTerm(e.target.value)} />
      <label className="row no-wifi">
        <input type="checkbox" checked={noWifi} onChange={(e) => setNoWifi(e.target.checked)} />
        Klant heeft geen wifi (komt zo in het logboek)
      </label>
      {results.length > 0 && (
        <ul className="queue">
          {results.map((c) => (
            <li key={c.id} className="queue-item">
              <div>
                <strong>{c.first_name} {c.last_name ?? ""}</strong> <WalletPill states={wallets} customerId={c.id} />
                <div className="muted small">{c.email ?? "geen e-mail"} · {c.stamp_balance} stempels</div>
                <RewardTags rewards={rewards.get(c.id)} onRedeem={(r) => onRedeem(c, r)} />
                {gifts.has(c.id) && <GiftTag title={gifts.get(c.id)!} onGive={() => onGift(c)} />}
              </div>
              <div className="queue-actions"><CountButtons euroPerStamp={euroPerStamp} onPick={(a) => award(c, a)} /></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
