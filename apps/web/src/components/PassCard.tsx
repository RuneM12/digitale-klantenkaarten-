import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { POWERED_BY, stampRow } from "../lib/cardQr";

/** QR-code van de klant, met "Powered by Loyaal" eronder zoals op de Wallet-kaart. */
export function CustomerQr({ url }: { url: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M" })
      .then((s) => setSvg(`data:image/svg+xml,${encodeURIComponent(s)}`));
  }, [url]);
  return (
    <div className="customer-qr">
      {svg ? <img src={svg} alt="QR-code van uw klantenkaart" /> : <span />}
      <small>{POWERED_BY}</small>
    </div>
  );
}

/** De klantenkaart zoals in Apple Wallet: foto, emoji-stempels en QR-code. Ook het voorbeeld in het beheer. */
export function PassCard({ name, branding, balance, goal, label, qrUrl }: {
  name: string;
  branding: { primary_color?: string; accent_color?: string; highlight_color?: string; logo_url?: string; card_photo_url?: string; stamp_emoji?: string };
  balance: number;
  goal: number;
  /** Regel boven de stempels, bv. "Nog 2 stempels tot 5 % korting". */
  label: string;
  qrUrl: string | null;
}) {
  const bg = branding.primary_color ?? "#1B2F5E";
  const ink = textOn(bg);
  const accent = branding.highlight_color ?? branding.accent_color;
  const labelColor = accent && contrast(accent, bg) > 2.5 ? accent : ink;
  return (
    <section className="pass-card" style={{ background: bg, color: ink }} aria-label={`Klantenkaart ${name}`}>
      <div className="pass-head">
        {branding.logo_url && <img src={branding.logo_url} alt="" />}
        <span className="pass-name">{name}</span>
        <span className="pass-count"><small style={{ color: labelColor }}>STEMPELS</small>{balance}/{goal}</span>
      </div>
      {branding.card_photo_url && <img className="pass-photo" src={branding.card_photo_url} alt="" />}
      <div className="pass-stamps">
        <small style={{ color: labelColor }}>{label}</small>
        <span role="img" aria-label={`${balance} van ${goal} stempels`}>{stampRow(branding.stamp_emoji, balance, goal)}</span>
      </div>
      {qrUrl && <CustomerQr url={qrUrl} />}
    </section>
  );
}

// Zelfde regels als op de Wallet-kaart (supabase/functions/_shared/apple-wallet.ts)
const channels = (hex: string) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
function textOn(hex: string): string {
  const [r, g, b] = channels(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6 ? "#1f2937" : "#ffffff";
}
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = channels(hex).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
