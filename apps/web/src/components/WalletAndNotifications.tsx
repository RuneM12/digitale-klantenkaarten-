import { useEffect, useState } from "react";
import { customerClient as sb, errorText } from "../lib/supabase";

// Op de klantenpagina: de kaart in Google of Apple Wallet zetten en webmeldingen aanzetten.
// Beide zijn een keuze van de klant (toestemming per kanaal).

const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && typeof document !== "undefined" && "ontouchend" in document);
const isStandalone = typeof window !== "undefined"
  && (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);
const pushSupported = typeof window !== "undefined"
  && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function base64UrlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

type PushState = "unknown" | "off" | "on" | "blocked" | "busy";

export function WalletAndNotifications({ slug, color }: { slug: string; color: string }) {
  const [walletBusy, setWalletBusy] = useState(false);
  const [push, setPush] = useState<PushState>("unknown");
  const [error, setError] = useState<string | null>(null);
  const [appleReady, setAppleReady] = useState(false);

  useEffect(() => {
    if (!isIOS) return;
    sb.rpc("apple_wallet_ready").then(({ data }) => setAppleReady(data === true));
  }, []);

  useEffect(() => {
    if (!pushSupported) return;
    if (Notification.permission === "denied") return setPush("blocked");
    navigator.serviceWorker.getRegistration("/").then(async (reg) => {
      const sub = await reg?.pushManager.getSubscription();
      setPush(sub && Notification.permission === "granted" ? "on" : "off");
    }).catch(() => setPush("off"));
  }, []);

  async function addToGoogleWallet() {
    setError(null);
    setWalletBusy(true);
    const { data, error } = await sb.functions.invoke("customer-wallet", { body: { action: "google-save-link", slug } });
    setWalletBusy(false);
    if (error || !data?.url) return setError("De Wallet-kaart kon niet aangemaakt worden. Probeer het later opnieuw.");
    window.location.href = data.url;
  }

  async function addToAppleWallet() {
    setError(null);
    setWalletBusy(true);
    const { data, error } = await sb.functions.invoke("apple-wallet", { body: { action: "pass-link", slug } });
    setWalletBusy(false);
    if (error || !data?.url) return setError("De Wallet-kaart kon niet aangemaakt worden. Probeer het later opnieuw.");
    window.location.href = data.url;
  }

  async function enablePush() {
    setError(null);
    setPush("busy");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return setPush(permission === "denied" ? "blocked" : "off");
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const { data, error } = await sb.functions.invoke("customer-wallet", { body: { action: "push-key" } });
      if (error || !data?.publicKey) throw new Error("geen sleutel");
      const sub = (await reg.pushManager.getSubscription())
        ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(data.publicKey) });
      const json = sub.toJSON();
      const { error: saveError } = await sb.rpc("customer_push_subscribe", {
        p_slug: slug, p_endpoint: json.endpoint, p_p256dh: json.keys?.p256dh, p_auth: json.keys?.auth,
      });
      if (saveError) throw new Error(errorText(saveError));
      setPush("on");
    } catch (e) {
      setPush("off");
      setError(e instanceof Error && e.message !== "geen sleutel" ? e.message : "Meldingen aanzetten lukte niet. Probeer het later opnieuw.");
    }
  }

  async function disablePush() {
    setPush("busy");
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await sb.rpc("customer_push_unsubscribe", { p_endpoint: sub.endpoint });
      await sub.unsubscribe();
    }
    setPush("off");
  }

  return (
    <section className="card wallet-card">
      <h2>Blijf op de hoogte</h2>
      <p className="muted small">
        Zet uw kaart in uw Wallet of zet meldingen aan. Zo ziet u uw stempels altijd en krijgt u een seintje
        bij een beloning of een aanbieding. U kan dit op elk moment weer uitzetten.
      </p>

      {error && <p className="notice error" role="alert">{error}</p>}

      {!isIOS && (
        <button className="wallet-button" onClick={addToGoogleWallet} disabled={walletBusy}>
          {walletBusy ? "Bezig…" : "Toevoegen aan Google Wallet"}
        </button>
      )}
      {isIOS && appleReady && (
        <button className="wallet-button" onClick={addToAppleWallet} disabled={walletBusy}>
          {walletBusy ? "Bezig…" : "Toevoegen aan Apple Wallet"}
        </button>
      )}

      {pushSupported ? (
        push === "on" ? (
          <div className="row-between push-on">
            <span>🔔 Meldingen staan aan</span>
            <button className="link" onClick={disablePush}>Uitzetten</button>
          </div>
        ) : push === "blocked" ? (
          <p className="muted small">
            Meldingen zijn geblokkeerd voor deze site. U kan ze toelaten in de instellingen van uw browser.
          </p>
        ) : (
          <button className="secondary push-button" style={{ borderColor: color, color }} onClick={enablePush}
                  disabled={push === "busy" || push === "unknown"}>
            {push === "busy" ? "Bezig…" : "🔔 Meldingen aanzetten"}
          </button>
        )
      ) : isIOS && !isStandalone && !appleReady ? (
        <div className="ios-tip">
          <strong>Meldingen op uw iPhone?</strong>
          <ol>
            <li>Tik onderaan op het deelicoon (het vierkantje met een pijl omhoog).</li>
            <li>Kies <strong>Zet op beginscherm</strong>.</li>
            <li>Open de stempelkaart via het nieuwe icoon en tik op <strong>Meldingen aanzetten</strong>.</li>
          </ol>
        </div>
      ) : null}
    </section>
  );
}
