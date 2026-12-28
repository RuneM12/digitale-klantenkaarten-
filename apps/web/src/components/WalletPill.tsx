import type { WalletStates } from "../lib/walletState";

/** Label bij een klant: staat zijn kaart in Wallet? Niets als de stand niet geladen is. */
export function WalletPill({ states, customerId }: { states: WalletStates | null; customerId: string }) {
  if (!states) return null;
  const state = states[customerId];
  if (!state) return <span className="wallet-pill">Niet in Wallet</span>;
  if (state === "unconfirmed") return <span className="wallet-pill">Wallet niet bevestigd</span>;
  return <span className="wallet-pill on">✓ In Wallet</span>;
}
