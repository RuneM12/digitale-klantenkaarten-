import { useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";

type Props = { variant?: "zaak" | "beheer" };

// Twee aparte ingangen: /login voor zaakvoerders, /beheer voor de beheerder van het platform.
export function LoginPage({ variant = "zaak" }: Props) {
  const { session } = useAuth();
  const beheer = variant === "beheer";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (session) return <Navigate to={beheer ? "/admin" : "/"} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) setError("E-mailadres of wachtwoord klopt niet.");
  }

  async function onForgot() {
    if (!email) {
      setError("Vul eerst uw e-mailadres in.");
      return;
    }
    setError(null);
    await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/wachtwoord`,
    });
    // Altijd dezelfde melding, zodat niemand kan uitzoeken welke adressen bestaan.
    setInfo("Als dit adres bij ons bekend is, ontvangt u zo een e-mail om een nieuw wachtwoord te kiezen.");
  }

  const form = (
      <form onSubmit={onSubmit} className="stack">
        <label>
          E-mailadres
          <input type="email" autoComplete="username" required value={email}
                 onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Wachtwoord
          <input type="password" autoComplete="current-password" required value={password}
                 onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        {info && <p className="info" role="status">{info}</p>}
        <button type="submit" disabled={busy}>{busy ? "Bezig…" : "Aanmelden"}</button>
        <button type="button" className="link" onClick={onForgot}>Wachtwoord vergeten?</button>
      </form>
  );

  if (beheer) {
    return (
      <div className="beheer-login">
        <main className="card narrow">
          <p className="beheer-kicker">Beheer</p>
          <h1>Platformbeheer</h1>
          <p className="muted">
            Enkel voor de beheerder van de software. Na uw wachtwoord vraagt de app de 6-cijferige code uit uw
            authenticator-app.
          </p>
          {form}
          <p className="muted small">Bent u zaakvoerder? <a href="/login">Meld u hier aan</a>.</p>
        </main>
      </div>
    );
  }

  return (
    <main className="card narrow">
      <h1>Klantenbeheer</h1>
      <p className="muted">Aanmelden voor handelaars.</p>
      {form}
      <p className="login-foot"><a href="/beheer">Aanmelden beheerder</a></p>
    </main>
  );
}
