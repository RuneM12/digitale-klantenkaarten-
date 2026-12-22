import { useCallback, useEffect, useState, type FormEvent } from "react";
import { BirthdayInput, emptyBirthday, parseBirthday, type BirthdayParts } from "../components/BirthdayInput";
import { useParams } from "react-router-dom";
import { customerClient as sb, errorText } from "../lib/supabase";
import { StampGrid } from "../components/StampGrid";
import { TextLogo, type LogoText } from "../components/TextLogo";
import { WalletAndNotifications } from "../components/WalletAndNotifications";

type Merchant = {
  id: string;
  slug: string;
  name: string;
  stamp_goal: number;
  is_demo: boolean;
  reward_title: string | null;
  branding: {
    primary_color?: string;
    accent_color?: string;
    highlight_color?: string;
    background_color?: string;
    tagline?: string;
    logo_text?: LogoText;
    logo_url?: string;
  };
};
type Card = {
  first_name: string;
  stamp_balance: number;
  stamp_goal: number;
  reward_credits: number;
  near_reward: boolean;
  pending_request_id: string | null;
  pending_number: number | null;
  recent_visits: { date: string; stamps: number; rewards_earned: number }[];
};
type Notice = { kind: "success" | "info" | "error"; text: string } | null;

// De klantenpagina: opent wanneer de klant het QR-bordje scant.
// Geen app en geen wachtwoord: de gsm krijgt een anonieme sessie die onthouden wordt.
export function CustomerPage() {
  const { slug = "" } = useParams();
  const [merchant, setMerchant] = useState<Merchant | null | undefined>(undefined);
  const [card, setCard] = useState<Card | null | undefined>(undefined);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);

  const loadCard = useCallback(async () => {
    const { data, error } = await sb.rpc("customer_card", { p_slug: slug });
    if (error) {
      setNotice({ kind: "error", text: errorText(error) });
      return null;
    }
    setCard(data as Card | null);
    return data as Card | null;
  }, [slug]);

  // 1. Zaak laden en (anonieme) sessie verzekeren
  useEffect(() => {
    (async () => {
      const { data: m } = await sb.rpc("public_merchant", { p_slug: slug });
      setMerchant((m as Merchant) ?? null);
      if (!m) return;
      const { data: s } = await sb.auth.getSession();
      if (!s.session) {
        const { error } = await sb.auth.signInAnonymously();
        if (error) {
          setNotice({ kind: "error", text: "Kon geen verbinding maken. Probeer het zo meteen opnieuw." });
          return;
        }
      }
      await loadCard();
    })();
  }, [slug, loadCard]);

  // 2. Een open aanvraag live volgen (met een trage reserve-controle voor als live wegvalt)
  const pendingId = card?.pending_request_id ?? null;
  useEffect(() => {
    if (!pendingId) return;
    const handle = (row: { status: string; stamps_awarded: number; rewards_earned: number }) => {
      if (row.status === "approved") {
        const reward = merchant?.reward_title ?? "uw beloning";
        setNotice({
          kind: "success",
          text: row.rewards_earned > 0
            ? `Proficiat! U heeft ${row.rewards_earned > 1 ? `${row.rewards_earned}× ` : ""}${reward.toLowerCase()} verdiend.`
            : `+${row.stamps_awarded} ${row.stamps_awarded === 1 ? "stempel" : "stempels"}. Bedankt!`,
        });
      } else if (row.status === "rejected") {
        setNotice({ kind: "info", text: "Uw aanvraag werd niet goedgekeurd. Vraag het gerust aan de kassa." });
      }
      loadCard();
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
  }, [pendingId, merchant, loadCard]);

  async function onRequest() {
    setBusy(true);
    setNotice(null);
    const { error } = await sb.rpc("request_stamp", { p_slug: slug });
    setBusy(false);
    if (error) return setNotice({ kind: "error", text: errorText(error) });
    loadCard();
  }

  if (merchant === undefined) return <p className="center muted">Laden…</p>;
  if (merchant === null) {
    return <main className="card narrow"><h1>Zaak niet gevonden</h1><p>Controleer de link of scan het bordje opnieuw.</p></main>;
  }

  const color = merchant.branding.primary_color ?? "#334155";
  const accent = merchant.branding.accent_color ?? "#f1f5f9";
  const logo = merchant.branding.logo_text;

  return (
    <div className="customer" style={{ background: accent }}>
      {merchant.branding.logo_url ? (
        <header className="customer-head light" style={{ background: merchant.branding.background_color ?? "#fff" }}>
          <h1 className="visually-hidden">{merchant.name}</h1>
          <img src={merchant.branding.logo_url} alt={`Logo ${merchant.name}`} className="customer-logo" />
          {merchant.branding.tagline && <p className="customer-tagline" style={{ color }}>{merchant.branding.tagline}</p>}
          {merchant.is_demo && <span className="badge">demo</span>}
        </header>
      ) : logo ? (
        <header className="customer-head light" style={{ background: merchant.branding.background_color ?? "#fff" }}>
          <h1 className="visually-hidden">{merchant.name}</h1>
          <TextLogo logo={logo} color={color} accent={merchant.branding.highlight_color} />
          {merchant.is_demo && <span className="badge">demo</span>}
        </header>
      ) : (
        <header className="customer-head" style={{ background: color }}>
          <h1>{merchant.name}</h1>
          {merchant.branding.tagline && <p>{merchant.branding.tagline}</p>}
          {merchant.is_demo && <span className="badge">demo</span>}
        </header>
      )}

      <main className="customer-body">
        {notice && <p className={`notice ${notice.kind}`} role="status">{notice.text}</p>}

        {card === undefined && <p className="center muted">Laden…</p>}
        {card === null && <RegisterForm slug={slug} merchant={merchant} color={color} onDone={setCard} />}
        {card && (
          <>
            <section className="card">
              <h2>Dag {card.first_name}</h2>
              <StampGrid balance={card.stamp_balance} goal={card.stamp_goal} color={color} />
              <p className="center-text">
                <strong>{card.stamp_balance} van {card.stamp_goal}</strong> stempels
              </p>
              {card.near_reward && card.reward_credits === 0 && (
                <p className="center-text muted">
                  Nog {card.stamp_goal - card.stamp_balance} tot {merchant.reward_title?.toLowerCase() ?? "uw beloning"}.
                </p>
              )}
            </section>

            {card.reward_credits > 0 && (
              <section className="card reward" style={{ borderColor: merchant.branding.highlight_color ?? color }}>
                <strong>🎁 {card.reward_credits > 1 ? `${card.reward_credits}× ` : ""}{merchant.reward_title ?? "Beloning"}</strong>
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
            ) : (
              <button className="big" style={{ background: color }} disabled={busy} onClick={onRequest}>
                {busy ? "Bezig…" : "Stempel aanvragen"}
              </button>
            )}

            <WalletAndNotifications slug={slug} color={color} />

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
      </main>
    </div>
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
      return setError("Vul een geldige verjaardag in, bijvoorbeeld 14 03 1988.");
    }
    setBusy(true);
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
      <h2>Uw digitale klantenkaart</h2>
      <p className="muted">
        Spaar stempels bij {merchant.name}
        {merchant.reward_title ? ` voor ${merchant.reward_title.toLowerCase()}` : ""}. U hoeft niets te installeren.
      </p>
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
          {busy ? "Bezig…" : "Kaart aanmaken"}
        </button>
      </form>
    </section>
  );
}
