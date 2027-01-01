// Hoe krijgt een klant zijn stempels? Per zaak te kiezen in /admin. Zie docs/decisions/0030.

export type StampMethod = "request" | "scan" | "both";

export const STAMP_METHODS: { value: StampMethod; label: string }[] = [
  { value: "request", label: "Klant vraagt zelf aan, zaak keurt goed" },
  { value: "scan", label: "Zaak scant de QR-code op de kaart" },
  { value: "both", label: "Allebei" },
];

/** Mag de klant zelf een stempel aanvragen? */
export const canRequest = (m: { stamp_method?: StampMethod }) => m.stamp_method !== "scan";
/** Staat er een QR-code op de kaart? */
export const canScan = (m: { stamp_method?: StampMethod }) => m.stamp_method !== "request";
