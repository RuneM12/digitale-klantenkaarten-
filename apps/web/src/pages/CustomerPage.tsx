import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { BirthdayInput, emptyBirthday, parseBirthday, type BirthdayParts } from "../components/BirthdayInput";
import { useParams, useSearchParams } from "react-router-dom";
import { customerClient as sb, errorText } from "../lib/supabase";
import { rememberDevice } from "../lib/device";
import { customerRpc } from "../lib/customerRpc";
import { toGoText } from "../lib/toGo";
import { StampGrid } from "../components/StampGrid";
import { TextLogo } from "../components/TextLogo";
import { CustomerLanding } from "../components/CustomerLanding";
import { visibleButtons, type ButtonKey, type CustomerPageSettings, type PageBranding } from "../lib/customerPage";
import { OfferCard } from "../components/OfferCard";
import type { Offer } from "../lib/offer";
import { CustomerQr, PassCard } from "../components/PassCard";
import { cardQr } from "../lib/cardQr";
import { canRequest, canScan, type StampMethod } from "../lib/stampMethod";
import { WalletAndNotifications } from "../components/WalletAndNotifications";

type Merchant = {
  id: string;
  slug: string;
  name: string;
  stamp_goal: number;
  is_demo: boolean;
  reward_title: string | null;
  rewards: { threshold: number; title: string }[];
  welcome_gift: string | null;
  euro_per_stamp: number | null;
  stamp_method?: StampMethod;
  branding: PageBranding;
  customer_page?: CustomerPageSettings;
};
type Card = {
  first_name: string;
  stamp_balance: number;
  stamp_goal: number;
  reward_credits: number;
  open_rewards: string[];
  welcome_gift: string | null;
  next_reward: { threshold: number; title: string } | null;
  near_reward: boolean;
  pending_request_id: string | null;
  pending_number: number | null;
  recent_visits: { date: string; stamps: number; rewards_earned: number }[];
};
type Notice = { kind: "success" | "info" | "error"; text: string } | null;

// Schermen achter de knoppen, in de link als ?scherm=… zodat de terugknop van de gsm werkt.
const SCREENS: ButtonKey[] = ["sparen", "wifi", "feedback"];

// De klantenpagina: opent wanneer de klant het QR-bordje scant. Eerst de knoppen, daarachter de klantenkaart.
// Geen app en geen wachtwoord: de gsm krijgt een anonieme sessie die onthouden wordt.
export function CustomerPage() {
  const { slug = "" } = useParams();
  const [merchant, setMerchant] = useState<Merchant | null | undefined>(undefined);
  const [card, setCard] = useState<Card | null | undefined>(undefined);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState<false | "sending" | "retrying">(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();

  const openScreen = useCallback((key: ButtonKey | null) => {
    setParams((old) => {
      const next = new URLSearchParams(old);
      if (key) next.set("scherm", key);
      else next.delete("scherm");
      return next;
    });
    window.scrollTo(0, 0);
  }, [setParams]);

  const loadCard = useCallback(async () => {
    const { data, error } = await customerRpc("customer_card", { p_slug: slug });
    if (error) {
      setNotice({ kind: "error", text: error });
      return null;
    }
    const loaded = data ? { ...(data as Card), open_rewards: data.open_rewards ?? [] } : null;
    setCard(loaded);
    return loaded;
  }, [slug]);

  // 1. Zaak laden en (anonieme) sessie verzekeren
  useEffect(() => {
    (async () => {
      const { data: m, error } = await customerRpc("public_merchant", { p_slug: slug });
      if (error) return setLoadError(error);
      setMerchant(m ? { ...(m as Merchant), rewards: m.rewards ?? [] } : null);
      if (!m) return;
      const { data: s } = await sb.auth.getSession();
      if (!s.session) {
        const { error } = await sb.auth.signInAnonymously();
        if (error) {
          setNotice({ kind: "error", text: "Kon geen verbinding maken. Probeer het zo meteen opnieuw." });
          return;
        }
        // Nieuwe sessie: misschien vergat de browser de vorige. De toestelcookie haalt de kaart dan terug.
        await rememberDevice();
      }
      let loaded = await loadCard();
      if (s.session) {
        // Bekende kaart: cookie zetten of verlengen, zonder te wachten. Geen kaart: nog eens proberen terughalen.
        if (loaded) rememberDevice();
        else if (await rememberDevice()) loaded = await loadCard();
      }
      if (loaded) sb.rpc("customer_offer", { p_slug: slug }).then(({ data }) => setOffer(data as Offer | null));
    })();
  }, [slug, loadCard]);

  // De QR-code op de kaart: de zaak scant ze en geeft zo de stempels (zie docs/decisions/0028).
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const hasCard = Boolean(card);
  const showQr = hasCard && Boolean(merchant && canScan(merchant));
  useEffect(() => {
    if (!showQr) return;
    customerRpc("customer_wallet_info", { p_slug: slug }).then(({ data }) => {
      if (data?.customer_id) setQrUrl(cardQr(data.customer_id, window.location.origin));
    });
  }, [showQr, slug]);

  // Scant de zaak de QR-code terwijl deze pagina openstaat, dan verschijnt de nieuwe stand vanzelf (de eerste vijf minuten).
  const pending = card?.pending_request_id;
  useEffect(() => {
    if (!hasCard || pending) return;
    const until = Date.now() + 5 * 60_000;
    const timer = window.setInterval(async () => {
      if (Date.now() > until) return window.clearInterval(timer);
      if (document.visibilityState !== "visible") return;
      const { data } = await sb.rpc("customer_card", { p_slug: slug });
      if (data) setCard({ ...(data as Card), open_rewards: data.open_rewards ?? [] });
    }, 8000);
    return () => window.clearInterval(timer);
  }, [hasCard, pending, slug]);

  // 2. Een open aanvraag live volgen (met een trage reserve-controle voor als live wegvalt)
  const pendingId = card?.pending_request_id ?? null;
  useEffect(() => {
    if (!pendingId) return;
    const handle = async (row: { status: string; stamps_awarded: number; rewards_earned: number }) => {
      // Na het herladen kent de kaart ook de namen van de nieuwe beloningen (laatst verdiend achteraan).
      const fresh = await loadCard();
      if (row.status === "approved") {
        const earned = fresh?.open_rewards.slice(-row.rewards_earned).join(" en ") || "een beloning";
        setNotice({
          kind: "success",
          text: row.rewards_earned > 0
            ? `Proficiat! U heeft ${earned.toLowerCase()} verdiend.`
            : `+${row.stamps_awarded} ${row.stamps_awarded === 1 ? "stempel" : "stempels"}. Bedankt!`,
        });
      } else if (row.status === "rejected") {
        setNotice({ kind: "info", text: "Uw aanvraag werd niet goedgekeurd. Vraag het gerust aan de kassa." });
      }
    };
    const channel = sb
      .channel(`aanvraag-${pendingId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "scan_requests", filter: `id=eq.${pendingId}` },
        (payload) => handle(payload.new as never),
      )
      .subscribe();
    const poll = window.setInterval(async () => {
      const { data } = await sb.from("scan_requests")
        .select("status, stamps_awarded, rewards_earned").eq("id", pendingId).maybeSingle();
      if (data && data.status !== "pending") handle(data);
    }, 5000);
    return () => {
      sb.removeChannel(channel);
      window.clearInterval(poll);
    };
  }, [pendingId, loadCard]);

  async function onRequest() {
    setBusy("sending");
    setNotice(null);
    const { error } = await customerRpc("request_stamp", { p_slug: slug }, () => setBusy("retrying"));
    if (error) {
      setNotice({ kind: "error", text: error });
      window.scrollTo(0, 0); // de melding staat bovenaan, de knop onderaan
    } else await loadCard(); // de knop blijft bezet tot het nummer er staat
    setBusy(false);
  }

  if (loadError) {
    return (
      <main className="card narrow">
        <h1>Geen verbinding</h1>
        <p>{loadError}</p>
        <button className="big" onClick={() => window.location.reload()}>Opnieuw proberen</button>
      </main>
    );
  }
  if (merchant === undefined) return <p className="center muted">Laden…</p>;
  if (merchant === null) {
    return <main className="card narrow"><h1>Zaak niet gevonden</h1><p>Controleer de link of scan het bordje opnieuw.</p></main>;
  }

  const color = merchant.branding.primary_color ?? "#334155";
  const page = merchant.customer_page;
  const buttons = visibleButtons(page, merchant.branding);
  const screen = SCREENS.find((k) => k === params.get("scherm") && buttons.some((b) => b.key === k));

  if (!screen) {
    return (
      <div className="customer" style={{ background: merchant.branding.accent_color ?? "#f1f5f9" }}>
        <CustomerLanding name={merchant.name} isDemo={merchant.is_demo} branding={merchant.branding} page={page}
                         card={card} offer={offer} notice={notice} onOpen={openScreen} />
      </div>
    );
  }

  const back = () => openScreen(null);
  if (screen === "wifi") {
    return <Shell merchant={merchant} onBack={back}><WifiCard page={page ?? {}} color={color} /></Shell>;
  }
  if (screen === "feedback") {
    return <Shell merchant={merchant} onBack={back}><FeedbackForm slug={slug} color={color} /></Shell>;
  }

  return (
    <Shell merchant={merchant} onBack={back}>
        {notice && <p className={`notice ${notice.kind}`} role="status">{notice.text}</p>}

        {card === undefined && <p className="center muted">Laden…</p>}
        {card === null && <RegisterForm slug={slug} merchant={merchant} color={color} onDone={(c) => { setCard(c); window.scrollTo(0, 0); rememberDevice(); }} />}
        {card && (
          <>
            <WalletAndNotifications slug={slug} color={color} gift={merchant.welcome_gift || card.welcome_gift ? {
              title: card.welcome_gift ?? merchant.welcome_gift!,
              pending: Boolean(card.welcome_gift),
              borderColor: merchant.branding.highlight_color ?? color,
            } : null} />
            {offer && <OfferCard offer={offer} color={color} />}
            {merchant.branding.card_photo_url ? (
              <PassCard name={merchant.name} branding={merchant.branding} balance={card.stamp_balance} goal={card.stamp_goal} qrUrl={qrUrl}
                        label={card.next_reward
                          ? toGoText(card.next_reward.threshold - card.stamp_balance, card.next_reward.title)
                          : `Klantenkaart van ${card.first_name}`} />
            ) : <section className="card">
              <h2>Dag {card.first_name}</h2>
              <StampGrid balance={card.stamp_balance} goal={card.stamp_goal} color={color}
                         milestones={merchant.rewards.length > 1 ? merchant.rewards.map((r) => r.threshold) : []} />
              <p className="center-text">
                <strong>{card.stamp_balance} van {card.stamp_goal}</strong> stempels
              </p>
              {card.next_reward && (merchant.rewards.length > 1 ? (
                <p className="center-text muted">
                  Nog {card.next_reward.threshold - card.stamp_balance} tot {card.next_reward.title.toLowerCase()}.
                </p>
              ) : (
                <p className="center-text">{toGoText(card.next_reward.threshold - card.stamp_balance, card.next_reward.title)}.</p>
              ))}
              {qrUrl && <CustomerQr url={qrUrl} />}
            </section>}
            {qrUrl && <p className="center-text">Toon deze QR-code aan de kassa. De zaak scant ze en geeft u uw stempels.</p>}

            {card.open_rewards.length > 0 && (
              <section className="card reward" style={{ borderColor: merchant.branding.highlight_color ?? color }}>
                {card.open_rewards.map((title, i) => <strong key={i}>🎁 {title}</strong>)}
                <p>Staat klaar. Vraag het aan de kassa wanneer u wil.</p>
              </section>
            )}

            {card.pending_request_id ? (
              <section className="card center-text">
                {card.pending_number != null && (
                  <>
                    <p className="muted small">Uw nummer</p>
                    <div className="request-number" style={{ color }} aria-label={`Uw nummer is ${card.pending_number}`}>
                      {card.pending_number}
                    </div>
                    <p>Noem of toon dit nummer aan de kassa.</p>
                  </>
                )}
                <div className="pulse" style={{ background: color }} />
                <p><strong>Wacht op bevestiging aan de kassa…</strong></p>
                <p className="muted small">Laat deze pagina open staan.</p>
              </section>
            ) : canRequest(merchant) && (
              <button className="big" style={{ background: color }} disabled={busy !== false} onClick={onRequest}>
                {busy === "retrying" ? "Trage verbinding, nog even…" : busy ? "Bezig…" : "Stempel aanvragen"}
              </button>
            )}

            {card.recent_visits.length > 0 && (
              <section className="card">
                <h2>Laatste bezoeken</h2>
                <ul className="plain">
                  {card.recent_visits.map((v, i) => (
                    <li key={i}>
                      {new Date(v.date).toLocaleDateString("nl-BE", { day: "numeric", month: "long" })}
                      {" · "}+{v.stamps} {v.stamps === 1 ? "stempel" : "stempels"}
                      {v.rewards_earned > 0 && " · 🎁 beloning verdiend"}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
    </Shell>
  );
}

// Kop in de huisstijl met een knop Terug, en daaronder de inhoud van het scherm.
function Shell({ merchant, onBack, children }: { merchant: Merchant; onBack: () => void; children: ReactNode }) {
  const { logo_url, logo_text, tagline, primary_color, highlight_color, background_color, accent_color } = merchant.branding;
  const color = primary_color ?? "#334155";
  const light = Boolean(logo_url || logo_text);
  return (
    <div className="customer" style={{ background: accent_color ?? "#f1f5f9" }}>
      <header className={light ? "customer-head light" : "customer-head"}
              style={{ background: light ? background_color ?? "#fff" : color }}>
        <button className="back-button" onClick={onBack}>‹ Terug</button>
        <h1 className={light ? "visually-hidden" : undefined}>{merchant.name}</h1>
        {logo_url ? <img src={logo_url} alt={`Logo ${merchant.name}`} className="customer-logo" />
          : logo_text ? <TextLogo logo={logo_text} color={color} accent={highlight_color} /> : null}
        {tagline && (logo_url || !logo_text) && (
          <p className={logo_url ? "customer-tagline" : undefined} style={logo_url ? { color } : undefined}>{tagline}</p>
        )}
        {merchant.is_demo && <span className="badge">demo</span>}
      </header>
      <main className="customer-body">{children}</main>
    </div>
  );
}

function WifiCard({ page, color }: { page: CustomerPageSettings; color: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(page.wifi_password ?? "");
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="card stack">
      <h2>Verbind met de wifi</h2>
      <dl className="wifi-facts">
        <dt>Netwerk</dt>
        <dd>{page.wifi_ssid}</dd>
        <dt>Wachtwoord</dt>
        <dd>{page.wifi_password ?? "Geen wachtwoord nodig"}</dd>
      </dl>
      {page.wifi_password && (
        <button className="big" style={{ background: color }} onClick={copy}>
          {copied ? "Gekopieerd ✓" : "Kopieer het wachtwoord"}
        </button>
      )}
      {copied === false && (
        <p className="error" role="alert">Kopiëren lukte niet. Hou uw vinger op het wachtwoord om het te kopiëren.</p>
      )}
      <ol className="wifi-steps muted">
        <li>Open <strong>Instellingen</strong> op uw gsm en kies <strong>Wifi</strong>.</li>
        <li>Tik op <strong>{page.wifi_ssid}</strong>.</li>
        {page.wifi_password && <li>Plak het wachtwoord.</li>}
      </ol>
    </section>
  );
}

function FeedbackForm({ slug, color }: { slug: string; color: string }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await sb.rpc("leave_feedback", { p_slug: slug, p_message: message });
    setBusy(false);
    if (error) return setError(errorText(error, "Versturen lukte niet. Probeer het later opnieuw."));
    setSent(true);
  }

  if (sent) {
    return (
      <section className="card center-text" role="status">
        <h2>Bedankt voor uw feedback</h2>
        <p className="muted">Uw bericht is anoniem doorgegeven.</p>
      </section>
    );
  }
  return (
    <section className="card">
      <h2>Geef anoniem feedback</h2>
      <p className="muted">Wat vond u goed, en wat kan beter? De zaak ziet niet wie dit bericht stuurt.</p>
      <form className="stack" onSubmit={onSubmit}>
        <label>
          Uw bericht
          <textarea required minLength={3} maxLength={1000} rows={5} value={message}
                    onChange={(e) => setMessage(e.target.value)} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="big" style={{ background: color }} disabled={busy || message.trim().length < 3}>
          {busy ? "Bezig…" : "Versturen"}
        </button>
      </form>
    </section>
  );
}

function RegisterForm({ slug, merchant, color, onDone }: {
  slug: string;
  merchant: Merchant;
  color: string;
  onDone: (c: Card) => void;
}) {
  const [firstName, setFirstName] = useState("");
  const [email, setEmail] = useState("");
  const [birthdayParts, setBirthdayParts] = useState<BirthdayParts>(emptyBirthday);
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const birthday = parseBirthday(birthdayParts);
    if (!birthday) {
      return setError("Vul een geldige verjaardag in, bijvoorbeeld 14 03.");
    }
    setBusy(true);
    // Sessie verdwenen terwijl het formulier openstond? Dan eerst een nieuwe, anders weigert de database.
    const { data: s } = await sb.auth.getSession();
    if (!s.session) {
      const { error } = await sb.auth.signInAnonymously();
      if (error) {
        setBusy(false);
        return setError("Kon geen verbinding maken. Probeer het zo meteen opnieuw.");
      }
    }
    const { data, error } = await sb.rpc("customer_register", {
      p_slug: slug,
      p_first_name: firstName,
      p_email: email || null,
      p_birthday: birthday,
      p_accept_privacy: accept,
    });
    setBusy(false);
    if (error) return setError(errorText(error));
    onDone(data as Card);
  }

  return (
    <section className="card">
      <h2>Maak uw klantenkaart aan</h2>
      <p className="muted">Vul uw gegevens in. U hoeft niets te installeren.</p>
      <form className="stack" onSubmit={onSubmit}>
        <label>
          Voornaam
          <input required autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
        </label>
        <label>
          E-mailadres <span className="muted small">(aanbevolen, om uw kaart terug te vinden op een nieuwe gsm)</span>
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <BirthdayInput value={birthdayParts} onChange={setBirthdayParts}
                       legend="Verjaardag" hint="(voor een verrassing op uw verjaardag)" />
        <label className="row">
          <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} required />
          <span>Ik ga akkoord dat {merchant.name} deze gegevens bewaart voor mijn klantenkaart.</span>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="big" style={{ background: color }} disabled={busy}>
          {busy ? "Bezig…" : "Digitale klantenkaart aanmaken"}
        </button>
      </form>
    </section>
  );
}
