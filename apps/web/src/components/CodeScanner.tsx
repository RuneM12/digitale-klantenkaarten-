import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { cardNumber } from "../lib/cardNumber";

// Leest de code op de Wallet-kaart met de camera van de kassa. Het beeld blijft op dit toestel.
export default function CodeScanner({ onNumber }: { onNumber: (n: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const done = useRef(onNumber);
  done.current = onNumber;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer = 0;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    const look = () => {
      const v = video.current;
      if (stopped || !v || !ctx || !v.videoWidth) return;
      const scale = Math.min(1, 640 / v.videoWidth);
      canvas.width = Math.round(v.videoWidth * scale);
      canvas.height = Math.round(v.videoHeight * scale);
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const found = cardNumber(jsQR(image.data, image.width, image.height)?.data ?? "");
      if (!found) return;
      window.clearInterval(timer);
      done.current(found);
    };

    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }).then(async (s) => {
      if (stopped) return s.getTracks().forEach((t) => t.stop());
      stream = s;
      video.current!.srcObject = s;
      await video.current!.play().catch(() => {});
      timer = window.setInterval(look, 200);
    }).catch(() => setError("De camera kon niet starten. Geef toestemming in uw browser, of tik het nummer in."));

    return () => {
      stopped = true;
      window.clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  if (error) return <p className="error" role="alert">{error}</p>;
  return <video ref={video} className="code-scanner" muted playsInline aria-label="Hou de code van de Wallet-kaart voor de camera" />;
}
