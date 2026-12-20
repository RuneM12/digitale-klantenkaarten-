import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";

// Hier komt iemand terecht via de uitnodigingsmail of "wachtwoord vergeten".
export function SetPasswordPage() {
  const { session, loading, linkType } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) return <p className="center muted">Laden…</p>;
  if (!session) {
    return (
      <main className="card narrow">
        <h1>Link verlopen</h1>
        <p>Deze link is niet meer geldig. Vraag via “Wachtwoord vergeten?” een nieuwe aan.</p>
        <a href="/login">Naar aanmelden</a>
      </main>
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 10 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
      setError("Kies minstens 10 tekens, met letters én cijfers.");
      return;
    }
    if (password !== repeat) {
      setError("De twee wachtwoorden zijn niet gelijk.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) {
      setError("Opslaan mislukt. Probeer een ander wachtwoord.");
      return;
    }
    navigate("/", { replace: true });
  }

  return (
    <main className="card narrow">
      <h1>{linkType === "invite" ? "Welkom! Kies uw wachtwoord" : "Nieuw wachtwoord kiezen"}</h1>
      <p className="muted">{session.user.email}</p>
      <form onSubmit={onSubmit} className="stack">
        <label>
          Nieuw wachtwoord
          <input type="password" autoComplete="new-password" required value={password}
                 onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label>
          Herhaal wachtwoord
          <input type="password" autoComplete="new-password" required value={repeat}
                 onChange={(e) => setRepeat(e.target.value)} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? "Bezig…" : "Opslaan"}</button>
      </form>
    </main>
  );
}
