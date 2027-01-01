import type { LogoText } from "../components/TextLogo";

// Instellingen van de klantenpagina (merchants.customer_page), per zaak in te stellen in /admin.

export type ButtonKey = "sparen" | "menu" | "wifi" | "feedback" | "review";
export type PageButton = { key: ButtonKey; on: boolean; label?: string };
export type CustomerPageSettings = {
  cover_url?: string;
  menu_url?: string;
  wifi_ssid?: string;
  wifi_password?: string;
  buttons?: PageButton[];
};
export type PageBranding = {
  primary_color?: string;
  accent_color?: string;
  highlight_color?: string;
  background_color?: string;
  tagline?: string;
  logo_text?: LogoText;
  logo_url?: string;
  review_url?: string;
  card_photo_url?: string;
  stamp_emoji?: string;
};

export const BUTTONS: Record<ButtonKey, { name: string; label: string }> = {
  sparen: { name: "Sparen", label: "Digitale klantenkaart aanmaken" },
  menu: { name: "Menu of aanbod", label: "Bekijk het menu" },
  wifi: { name: "Wifi", label: "Verbind met de wifi" },
  feedback: { name: "Anonieme feedback", label: "Geef anoniem feedback" },
  review: { name: "Google-review", label: "Laat een Google-review na" },
};

/** Alle vijf de knoppen in de gekozen volgorde; zonder instellingen staan ze allemaal aan. */
export function allButtons(page: CustomerPageSettings | undefined): PageButton[] {
  const saved = (page?.buttons ?? []).filter((b) => b.key in BUTTONS);
  const missing = (Object.keys(BUTTONS) as ButtonKey[]).filter((k) => !saved.some((b) => b.key === k));
  return [...saved, ...missing.map((key) => ({ key, on: true }))];
}

/** Heeft de knop alles wat hij nodig heeft (link of wifinaam)? */
export function isComplete(key: ButtonKey, page: CustomerPageSettings | undefined, branding: PageBranding): boolean {
  if (key === "menu") return Boolean(page?.menu_url);
  if (key === "wifi") return Boolean(page?.wifi_ssid);
  if (key === "review") return Boolean(branding.review_url);
  return true;
}

/** Wat de klant ziet: enkel knoppen die aan staan en ingevuld zijn. */
export function visibleButtons(page: CustomerPageSettings | undefined, branding: PageBranding): PageButton[] {
  return allButtons(page).filter((b) => b.on && isComplete(b.key, page, branding));
}
