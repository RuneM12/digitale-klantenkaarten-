import { useEffect, useRef, useState } from "react";
import QrScanner from "qr-scanner";
import { readScan } from "../lib/cardQr";

// Schermvullende camera die de QR-code op de klantenkaart leest. Werkt in elke browser op gsm en tablet:
// Safari op iPhone kan zelf geen QR-codes lezen, daarom de bibliotheek qr-scanner.
export function Scanner({ onCustomer, onClose }: { onCustomer: (id: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const found = useRef(onCustomer);
  found.current = onCustomer;

  useEffect(() => {
    dialog.current?.showModal();
    let done = false;
    const scanner = new QrScanner(video.current!, ({ data }) => {
      if (done) return;
      const scan = readScan(data);
      if (scan.kind === "customer") {
        done = true;
        scanner.stop();
        navigator.vibrate?.(60);
        found.current(scan.id);
      } else {
        setHint(scan.kind === "sign"
          ? "Dit is het bordje van de zaak. Scan de code op de kaart van de klant."
          : "Dit is geen klantenkaart. Scan de code op de kaart van de klant.");
      }
    }, { preferredCamera: "environment", highlightScanRegion: false, returnDetailedScanResult: true, onDecodeError: () => {} });
    scanner.start().catch(async () => {
      if (done) return;
      const denied = await navigator.permissions?.query({ name: "camera" as PermissionName })
        .then((p) => p.state === "denied").catch(() => false);
      setError(denied
        ? "De camera is geblokkeerd. Laat de camera toe in de instellingen van uw browser of toestel en probeer opnieuw."
        : "De camera kon niet starten. Kijk na of dit toestel een camera heeft en of ze toegelaten is.");
    });
    return () => { done = true; scanner.destroy(); };
  }, []);

  return (
    <dialog ref={dialog} className="scanner" aria-label="Scan klant" onClose={onClose}>
      <div className="scanner-bar">
        <strong>Scan klant</strong>
        <button className="secondary small" onClick={() => dialog.current?.close()}>Sluiten</button>
      </div>
      <video ref={video} muted playsInline />
      {error ? (
        <p className="notice error" role="alert">{error} U kan de klant ook opzoeken op naam.</p>
      ) : (
        <>
          <div className="scanner-frame" aria-hidden="true" />
          <p className="scanner-hint" role="status">{hint ?? "Hou de QR-code van de klant in het kader."}</p>
        </>
      )}
    </dialog>
  );
}
