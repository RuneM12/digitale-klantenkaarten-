import { useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";

export function LoginPage() {
  const { session } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (session) return <Navigate to="/" replace />;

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

  return (
    <main className="card narrow">
      <h1>Aanmelden</h1>
      <p className="muted">Voor handelaars en beheer.</p>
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
    </main>
  );
}
