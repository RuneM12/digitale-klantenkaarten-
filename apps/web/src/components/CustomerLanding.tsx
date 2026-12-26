import { OfferCard } from "./OfferCard";
import type { Offer } from "../lib/offer";
import { useState, type ReactNode } from "react";
import { BUTTONS, visibleButtons, type ButtonKey, type CustomerPageSettings, type PageBranding } from "../lib/customerPage";

type CardSummary = {
  stamp_balance: number;
  stamp_goal: number;
  reward_credits: number;
  pending_request_id?: string | null;
  pending_number?: number | null;
};

// Eerste scherm na het scannen: omslagfoto, rond logo, naam, slogan en de knoppen van de zaak.
// Ook het voorbeeld in het beheer gebruikt dit onderdeel, zodat beide altijd gelijk zijn.
export function CustomerLanding({ name, isDemo, branding, page, card, offer, notice, onOpen }: {
  name: string;
  isDemo?: boolean;
  branding: PageBranding;
  page: CustomerPageSettings | undefined;
  /** undefined = nog aan het laden, null = nog geen kaart */
  card: CardSummary | null | undefined;
  offer?: Offer | null;
  notice?: { kind: string; text: string } | null;
  onOpen: (key: ButtonKey) => void;
}) {
  const color = branding.primary_color ?? "#334155";

  function text(key: ButtonKey, own: string | undefined): { label: string; sub?: string } {
    if (key !== "sparen" || card === null) return { label: own ?? BUTTONS[key].label };
    if (card === undefined) return { label: "Stempelkaart" };
    if (card.pending_request_id) {
      return {
        label: card.pending_number != null ? `Uw nummer is ${card.pending_number}` : "Mijn stempelkaart",
        sub: "Wacht op bevestiging aan de kassa",
      };
    }
    return {
      label: "Mijn stempelkaart",
      sub: `${card.stamp_balance} van ${card.stamp_goal} stempels${card.reward_credits > 0 ? " · beloning klaar" : ""}`,
    };
  }

  // Wie al een kaart heeft, ziet zijn stand altijd in de eerste knop, ook als de zaak een andere volgorde koos.
  const visible = visibleButtons(page, branding);
  const buttons = card
    ? [...visible.filter((b) => b.key === "sparen"), ...visible.filter((b) => b.key !== "sparen")]
    : visible;

  return (
    <div className="landing">
      <div className="landing-cover" style={{ background: color }}>
        {page?.cover_url && <img src={page.cover_url} alt="" />}
        {isDemo && <span className="badge">demo</span>}
      </div>
      <header className="landing-head">
        <RoundLogo name={name} url={branding.logo_url} color={color} />
        <div className="landing-title">
          <h1>{name}</h1>
          {branding.tagline && <p>{branding.tagline}</p>}
        </div>
      </header>
      {notice && <div className="landing-offer"><p className={`notice ${notice.kind}`} role="status">{notice.text}</p></div>}
      {offer && <div className="landing-offer"><OfferCard offer={offer} color={color} /></div>}
      <nav className="landing-buttons" aria-label="Wat wilt u doen?">
        {buttons.map(({ key, label: own }) => {
          const { label, sub } = text(key, own);
          const inner = (
            <>
              <span className={`landing-icon ${key}`}>{ICONS[key]}</span>
              <span className="landing-label">
                {label}
                {sub && <span className="landing-sub">{sub}</span>}
              </span>
              <span className="landing-arrow" aria-hidden="true">›</span>
            </>
          );
          const href = key === "menu" ? page?.menu_url : key === "review" ? branding.review_url : undefined;
          return href
            ? <a key={key} className="landing-button" href={href} target="_blank" rel="noopener noreferrer">{inner}</a>
            : <button key={key} type="button" className="landing-button" onClick={() => onOpen(key)}>{inner}</button>;
        })}
      </nav>
    </div>
  );
}

function RoundLogo({ name, url, color }: { name: string; url?: string; color: string }) {
  // Een vierkant logo vult de cirkel; een breed of hoog logo past er volledig in.
  const [square, setSquare] = useState(false);
  if (!url) return <span className="landing-logo initial" style={{ color }} aria-hidden="true">{name.slice(0, 1)}</span>;
  return (
    <span className="landing-logo">
      <img src={url} alt="" className={square ? "fill" : undefined}
           onLoad={(e) => {
             const ratio = e.currentTarget.naturalWidth / e.currentTarget.naturalHeight;
             setSquare(ratio > 0.9 && ratio < 1.1);
           }} />
    </span>
  );
}

const line = {
  width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true,
} as const;

const ICONS: Record<ButtonKey, ReactNode> = {
  sparen: (
    <svg {...line} fill="currentColor">
      <path d="M12 20.5 4.2 12.8a5 5 0 0 1 7.1-7.1l.7.7.7-.7a5 5 0 0 1 7.1 7.1z" />
    </svg>
  ),
  menu: (
    <svg {...line}>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </svg>
  ),
  wifi: (
    <svg {...line}>
      <path d="M2.5 9.5a14 14 0 0 1 19 0M5.8 13a9 9 0 0 1 12.4 0M9 16.4a4.4 4.4 0 0 1 6 0M12 20h.01" />
    </svg>
  ),
  feedback: (
    <svg {...line}>
      <path d="M20 4H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h3v4l5-4h8a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1zM8 9h8M8 12.5h5" />
    </svg>
  ),
  review: (
    <svg width="22" height="22" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.700 1.200 9.200 3.600l6.900-6.900C35.900 2.400 30.500 0 24 0 14.600 0 6.500 5.400 2.600 13.200l8 6.200C12.400 13.700 17.700 9.500 24 9.500z" />
      <path fill="#4285F4" d="M47 24.500c0-1.600-.2-3.100-.4-4.500H24v9h12.900c-.6 3-2.300 5.500-4.800 7.200l7.700 6C44.400 38 47 31.800 47 24.500z" />
      <path fill="#FBBC05" d="M10.500 28.600a14.500 14.500 0 0 1 0-9.200l-8-6.200a24 24 0 0 0 0 21.600z" />
      <path fill="#34A853" d="M24 48c6.500 0 11.900-2.100 15.900-5.800l-7.700-6c-2.200 1.500-4.900 2.300-8.200 2.300-6.300 0-11.600-4.200-13.500-9.900l-8 6.200C6.500 42.600 14.600 48 24 48z" />
    </svg>
  ),
};
