import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { supabase } from "../lib/supabase";

type Step =
  | { kind: "loading" }
  | { kind: "ok" }
  | { kind: "enroll"; factorId: string; qr: string; secret: string }
  | { kind: "verify"; factorId: string };

// Tweestapsverificatie voor de platformbeheerder.
// De database laat een beheerder pas iets zien na deze stap (aal2).
export function MfaGate({ children }: { children: ReactNode }) {
  const [step, setStep] = useState<Step>({ kind: "loading" });
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.currentLevel === "aal2") return setStep({ kind: "ok" });

      const { data: factors } = await supabase.auth.mfa.listFactors();
      const verified = factors?.totp?.find((f) => f.status === "verified");
      if (verified) return setStep({ kind: "verify", factorId: verified.id });

      // Nog geen app gekoppeld: oude, onafgewerkte pogingen opruimen en opnieuw starten.
      for (const f of factors?.all ?? []) {
        if (f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "Authenticator-app",
      });
      if (error || !data) return setError("Tweestapsverificatie instellen mislukt.");
      setStep({ kind: "enroll", factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    })();
  }, []);

  async function onVerify(e: FormEvent) {
    e.preventDefault();
    if (step.kind !== "enroll" && step.kind !== "verify") return;
    setError(null);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: step.factorId, code: code.trim() });
    if (error) return setError("Code klopt niet. Probeer de volgende code uit uw app.");
    setStep({ kind: "ok" });
  }

  if (step.kind === "ok") return <>{children}</>;
  if (step.kind === "loading") return <p className="center muted">{error ?? "Laden…"}</p>;

  return (
    <main className="card narrow">
      <h1>Tweestapsverificatie</h1>
      {step.kind === "enroll" ? (
        <>
          <p>Scan deze code met een authenticator-app (bv. Google Authenticator of 1Password).</p>
          <img src={step.qr} alt="QR-code voor uw authenticator-app" width={180} height={180} />
          <p className="muted small">Lukt scannen niet? Geef deze sleutel in: <code>{step.secret}</code></p>
        </>
      ) : (
        <p>Geef de 6 cijfers uit uw authenticator-app in.</p>
      )}
      <form onSubmit={onVerify} className="stack">
        <label>
          Code
          <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
                 required value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit">Bevestigen</button>
      </form>
    </main>
  );
}
