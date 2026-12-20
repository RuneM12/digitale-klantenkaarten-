import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { MerchantInfo } from "../pages/MerchantHomePage";

// QR-code voor het bordje aan de kassa. Afdrukken of als afbeelding bewaren.
export function QrTab({ merchant }: { merchant: MerchantInfo }) {
  const url = `${window.location.origin}/s/${merchant.slug}`;
  const [png, setPng] = useState<string | null>(null);

  useEffect(() => {
    QRCode.toDataURL(url, { width: 1024, margin: 2, errorCorrectionLevel: "M" }).then(setPng);
  }, [url]);

  return (
    <section className="card qr-sign">
      <div className="print-area">
        <h2>{merchant.name}</h2>
        <p className="big-text">Scan voor uw digitale klantenkaart</p>
        {png && <img src={png} alt={`QR-code naar ${url}`} width={280} height={280} />}
        <p className="muted small">{url}</p>
      </div>
      <div className="row no-print">
        <button onClick={() => window.print()}>Afdrukken</button>
        {png && (
          <a className="button secondary" href={png} download={`qr-${merchant.slug}.png`}>Afbeelding downloaden</a>
        )}
        <a className="button secondary" href={url} target="_blank" rel="noreferrer">Klantenpagina openen</a>
      </div>
      {url.includes("localhost") || url.includes("127.0.0.1") ? (
        <p className="notice info no-print">
          Let op: dit adres werkt enkel op deze computer. Een gsm kan het pas openen wanneer de app online staat.
        </p>
      ) : null}
    </section>
  );
}
