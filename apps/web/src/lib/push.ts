import { supabase, errorText } from "./supabase";

// Webmeldingen: wat de klantenpagina en de handelaarsapp delen, en de meldingen voor de zaak.

const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
export const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && typeof document !== "undefined" && "ontouchend" in document);
export const isStandalone = typeof window !== "undefined"
  && (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);
export const pushSupported = typeof window !== "undefined"
  && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export function base64UrlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

// Eigen bereik voor de handelaarsapp. Zo staat haar abonnement los van dat van de
// klantenpagina, ook als beide in dezelfde browser gebruikt worden.
const SCOPE = "/app";

async function merchantRegistration() {
  if (!pushSupported) return undefined;
  // getRegistration geeft ook een ruimer bereik terug (de klantenpagina op "/"); dat is niet het onze.
  const reg = await navigator.serviceWorker.getRegistration(SCOPE);
  return reg && new URL(reg.scope).pathname === SCOPE ? reg : undefined;
}

function whenActive(reg: ServiceWorkerRegistration): Promise<void> {
  const worker = reg.installing ?? reg.waiting;
  if (reg.active || !worker) return Promise.resolve();
  return new Promise((resolve, reject) => {
    worker.addEventListener("statechange", () => {
      if (worker.state === "activated") resolve();
      if (worker.state === "redundant") reject(new Error());
    });
  });
}

export async function merchantPushOn(merchantId: string): Promise<boolean> {
  const sub = await (await merchantRegistration())?.pushManager.getSubscription();
  if (!sub || Notification.permission !== "granted") return false;
  const { data } = await supabase.rpc("merchant_push_status", { p_merchant_id: merchantId, p_endpoint: sub.endpoint });
  return data === true;
}

/** De toestemming van de browser moet al gegeven zijn. */
export async function enableMerchantPush(merchantId: string) {
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: SCOPE });
  await whenActive(reg);
  const { data, error } = await supabase.functions.invoke("customer-wallet", { body: { action: "push-key" } });
  if (error || !data?.publicKey) throw new Error("Meldingen aanzetten lukte niet. Probeer het later opnieuw.");
  const sub = (await reg.pushManager.getSubscription())
    ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(data.publicKey) });
  const json = sub.toJSON();
  const { error: saveError } = await supabase.rpc("merchant_push_subscribe", {
    p_merchant_id: merchantId, p_endpoint: json.endpoint, p_p256dh: json.keys?.p256dh, p_auth: json.keys?.auth,
  });
  if (saveError) throw new Error(errorText(saveError));
}

/** Uitzetten voor één zaak, of zonder zaak (bij afmelden) voor dit hele toestel. */
export async function disableMerchantPush(merchantId?: string) {
  const sub = await (await merchantRegistration())?.pushManager.getSubscription();
  if (!sub) return;
  const { error } = await supabase.rpc("merchant_push_unsubscribe", {
    p_endpoint: sub.endpoint, p_merchant_id: merchantId ?? null,
  });
  if (!merchantId) await sub.unsubscribe();
  else if (error) throw new Error(errorText(error));
}

/** Haalt de meldingen weg van aanvragen die niet meer openstaan. */
export async function closeRequestNotifications(openIds: Set<string>) {
  const reg = await merchantRegistration().catch(() => undefined);
  for (const n of (await reg?.getNotifications().catch(() => [])) ?? []) {
    // Een net binnengekomen aanvraag kan nog ontbreken in de wachtrij: die melding even laten staan.
    const age = Date.now() - ((n as Notification & { timestamp?: number }).timestamp ?? 0);
    if (n.tag.startsWith("aanvraag-") && !openIds.has(n.tag.slice("aanvraag-".length)) && age > 5000) n.close();
  }
}
