import { useCallback, useEffect, useState } from "react";
import { customerClient as sb, errorText } from "../lib/supabase";
import { base64UrlToBytes, isIOS, isStandalone, pushSupported } from "../lib/push";

// Op de klantenpagina: de kaart in Google of Apple Wallet zetten. De Wallet-kaart geeft de meldingen;
// webmeldingen (die een browser kan blokkeren) bieden we enkel aan waar Wallet niet kan.
// Alles is een keuze van de klant.
// Daaronder het welkomstcadeau, dat pas klaarstaat met een Wallet-kaart.
// Staat de kaart al in Wallet, dan verdwijnt alles: die kaart toont het cadeau en geeft zelf al meldingen.

type WalletState = { saved: boolean; requested: boolean };

/** saved: staat de kaart in de Wallet van dit soort toestel? Bij twijfel nee, dan blijft de knop staan.
 *  requested: ooit een Google-kaart aangemaakt, en toen het cadeau al gekregen. */
async function walletState(slug: string): Promise<WalletState> {
  const { data } = await sb.rpc("customer_wallet_status", { p_slug: slug });
  const requested = data?.google === true;
  if (isIOS) return { saved: data?.apple === true, requested };
  if (!requested) return { saved: false, requested };
  // Ooit aangevraagd; enkel Google weet of de klant de kaart ook bewaarde.
  const { data: google } = await sb.functions.invoke("customer-wallet", { body: { action: "google-saved", slug } });
  return { saved: google?.saved === true, requested };
}

type PushState = "unknown" | "off" | "on" | "blocked" | "busy";

export function WalletAndNotifications({ slug, color, gift }: {
  slug: string;
  color: string;
  /** Welkomstcadeau van de zaak. pending: staat al klaar voor deze klant. */
  gift?: { title: string; pending: boolean; borderColor: string } | null;
}) {
  const [walletBusy, setWalletBusy] = useState(false);
  const [push, setPush] = useState<PushState>("unknown");
  const [error, setError] = useState<string | null>(null);
  const [appleReady, setAppleReady] = useState(false);
  const [wallet, setWallet] = useState<WalletState | null>(null); // null = nog aan het nakijken
  const inWallet = wallet?.saved ?? null;
  const [adding, setAdding] = useState(false);

  const checkWallet = useCallback(() => {
    walletState(slug).catch(() => ({ saved: false, requested: false })).then(setWallet);
  }, [slug]);

  // Bij het openen, en telkens de klant terugkomt op deze pagina (bijvoorbeeld uit Wallet).
  useEffect(() => {
    checkWallet();
    const onVisible = () => { if (document.visibilityState === "visible") checkWallet(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [checkWallet]);

  // Op iPhone schuift Wallet over de pagina zonder ze te verlaten: na de tik twee minuten lang nakijken.
  useEffect(() => {
    if (!adding || inWallet) return;
    const timer = window.setInterval(checkWallet, 4000);
    const stop = window.setTimeout(() => setAdding(false), 120_000);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(stop);
    };
  }, [adding, inWallet, checkWallet]);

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
    setAdding(true);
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

  if (inWallet === null) return null;
  // Webmeldingen die al aan staan, moet de klant altijd kunnen uitzetten.
  if (inWallet) {
    return push === "on" ? (
      <section className="card wallet-card">
        <div className="row-between push-on">
          <span>🔔 Meldingen staan aan</span>
          <button className="link" onClick={disablePush}>Uitzetten</button>
        </div>
      </section>
    ) : null;
  }

  const walletPossible = !isIOS || appleReady;
  const showGift = gift && walletPossible && (gift.pending || !wallet?.requested);

  return (
    <>
    <section className="card wallet-card">
      {walletPossible ? (
        <>
          <h2>Zet uw klantenkaart in uw Wallet</h2>
          <ul className="wallet-benefits">
            <li><strong>Altijd bij de hand</strong>, zonder app of plastic kaartje</li>
            <li><strong>Uw stempels</strong> altijd up-to-date op uw telefoon</li>
            <li><strong>Een seintje</strong> bij een beloning of aanbieding</li>
          </ul>
        </>
      ) : (
        <>
          <h2>Blijf op de hoogte</h2>
          <p className="muted small">Zet meldingen aan en krijg een seintje bij een beloning of een aanbieding.</p>
        </>
      )}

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
        ) : walletPossible ? null : push === "blocked" ? (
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
            <li>Open de klantenkaart via het nieuwe icoon en tik op <strong>Meldingen aanzetten</strong>.</li>
          </ol>
        </div>
      ) : null}

      <p className="muted small">
        {walletPossible
          ? "U kan uw Wallet-kaart altijd verwijderen en meldingen altijd uitzetten."
          : "U kan meldingen altijd weer uitzetten."}
      </p>
    </section>

    {showGift && (
      <section className="card reward" style={{ borderColor: gift.borderColor }}>
        <strong>🎁 {gift.title}</strong>
        <p>
          Bedankt voor het aanmaken van uw klantenkaart! Daarvoor trakteren wij u bij uw volgende
          bezoek op {/^gratis /i.test(gift.title) ? `een ${gift.title[0].toLowerCase()}${gift.title.slice(1)}` : "dit cadeau"}.
          {" "}<strong>Vergeet uw kaart niet toe te voegen aan uw Wallet.</strong>
        </p>
      </section>
    )}
    </>
  );
}
