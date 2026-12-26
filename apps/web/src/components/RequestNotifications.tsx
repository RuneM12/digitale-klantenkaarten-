import { useEffect, useState } from "react";
import { disableMerchantPush, enableMerchantPush, isIOS, isStandalone, merchantPushOn, pushSupported } from "../lib/push";

type State = "unknown" | "off" | "on" | "blocked" | "busy";

// In de kassa: per toestel een melding bij elke nieuwe aanvraag, ook als deze pagina dicht is.
export function RequestNotifications({ merchantId }: { merchantId: string }) {
  const [state, setState] = useState<State>("unknown");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!pushSupported) return;
    if (Notification.permission === "denied") return setState("blocked");
    merchantPushOn(merchantId).then((on) => setState(on ? "on" : "off")).catch(() => setState("off"));
  }, [merchantId]);

  async function enable() {
    setError(null);
    setState("busy");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return setState(permission === "denied" ? "blocked" : "off");
      await enableMerchantPush(merchantId);
      setState("on");
    } catch (e) {
      setState("off");
      setError(e instanceof DOMException || !(e instanceof Error) || !e.message
        ? "Meldingen aanzetten lukte niet. Probeer het later opnieuw." : e.message);
    }
  }

  async function disable() {
    setError(null);
    setState("busy");
    try {
      await disableMerchantPush(merchantId);
      setState("off");
    } catch {
      setState("on");
      setError("Meldingen uitzetten lukte niet. Probeer het opnieuw.");
    }
  }

  if (!pushSupported) {
    return isIOS && !isStandalone ? (
      <div className="ios-tip request-push">
        <strong>Melding bij elke nieuwe aanvraag?</strong>
        <ol>
          <li>Tik in Safari op het deelicoon (het vierkantje met een pijl omhoog).</li>
          <li>Kies <strong>Zet op beginscherm</strong>.</li>
          <li>Open de kassa via het nieuwe icoon, meld u aan en zet hier de meldingen aan.</li>
        </ol>
      </div>
    ) : null;
  }
  if (state === "unknown") return null;

  return (
    <div className="request-push">
      {error && <p className="notice error" role="alert">{error}</p>}
      {state === "on" ? (
        <div className="row-between small">
          <span>🔔 U krijgt op dit toestel een melding bij elke nieuwe aanvraag</span>
          <button className="link" onClick={disable}>Uitzetten</button>
        </div>
      ) : state === "blocked" ? (
        <p className="notice info">
          Meldingen zijn geblokkeerd voor deze site. U kan ze toelaten in de instellingen van uw browser.
        </p>
      ) : (
        <div className="request-push-off">
          <span>Krijg een melding bij elke nieuwe aanvraag, ook als deze pagina dicht is.</span>
          <button onClick={enable} disabled={state === "busy"}>{state === "busy" ? "Bezig…" : "🔔 Meldingen aanzetten"}</button>
        </div>
      )}
    </div>
  );
}
