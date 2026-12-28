import { supabase } from "./supabase";

export type WalletState = "apple" | "google" | "both" | "unconfirmed";
/** Klant-id -> Wallet-stand. Wie er niet in staat, heeft geen kaart in Wallet. */
export type WalletStates = Record<string, WalletState>;

/** Null als de stand niet te laden is: dan tonen we niets, in plaats van ten onrechte "niet in Wallet". */
export async function loadWalletStates(merchantId: string): Promise<WalletStates | null> {
  const { data, error } = await supabase.rpc("customer_wallet_states", { p_merchant_id: merchantId });
  return error ? null : (data as WalletStates);
}

export function walletText(state: WalletState | undefined): string {
  switch (state) {
    case "apple": return "ja, Apple Wallet";
    case "google": return "ja, Google Wallet";
    case "both": return "ja, Apple en Google Wallet";
    case "unconfirmed": return "aangevraagd bij Google, nog niet bevestigd";
    default: return "nee";
  }
}
