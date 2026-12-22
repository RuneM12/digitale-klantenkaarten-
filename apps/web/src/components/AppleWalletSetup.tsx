import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { supabase } from "../lib/supabase";

// Apple Wallet instellen (enkel platformbeheerder). De sleutels maakt de server zelf;
// hier gaan enkel de aanvraag (naar Apple) en de bestanden van Apple (terug) over en weer.

type Status = {
  team_id: string | null;
  pass_type_id: string | null;
  has_csr: boolean;
  has_cert: boolean;
  cert_expires_at: string | null;
  apns_key_id: string | null;
  has_apns_key: boolean;
  ready: boolean;
};

const DEFAULT_PASS_TYPE = "pass.be.runemoriau.klantenkaart";

async function call(body: Record<string, string>) {
  const { data, error } = await supabase.functions.invoke("apple-wallet", { body });
  if (error) {
    let message = "Er ging iets mis.";
    try {
      const b = await (error as { context?: Response }).context?.json();
      if (b?.error) message = b.error;
    } catch {
      /* standaardmelding */
    }
    throw new Error(message);
  }
  return data;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function AppleWalletSetup() {
  const [status, setStatus] = useState<Status | null>(null);
  const [teamId, setTeamId] = useState("");
  const [passTypeId, setPassTypeId] = useState(DEFAULT_PASS_TYPE);
  const [keyId, setKeyId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  function apply(s: Status) {
    setStatus(s);
    if (s.team_id) setTeamId(s.team_id);
    if (s.pass_type_id) setPassTypeId(s.pass_type_id);
    if (s.apns_key_id) setKeyId(s.apns_key_id);
  }

  useEffect(() => {
    call({ action: "admin-status" }).then(apply).catch((e) => setError(e.message));
  }, []);

  async function run(name: string, fn: () => Promise<void>) {
    setBusy(name);
    setError(null);
    setInfo(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Er ging iets mis.");
    } finally {
      setBusy(null);
    }
  }

  const saveIds = (e: FormEvent) => {
    e.preventDefault();
    run("ids", async () => {
      apply(await call({ action: "admin-set-ids", team_id: teamId, pass_type_id: passTypeId }));
      setInfo("Bewaard.");
    });
  };

  const downloadCsr = (renew: boolean) =>
    run("csr", async () => {
      if (renew && !window.confirm("Een nieuwe aanvraag maakt het huidige certificaat ongeldig. Doorgaan?")) return;
      const { csr } = await call({ action: "admin-make-csr", renew: renew ? "yes" : "no" });
      const url = URL.createObjectURL(new Blob([csr], { type: "application/pkcs10" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "klantenkaart.certSigningRequest";
      a.click();
      URL.revokeObjectURL(url);
      apply(await call({ action: "admin-status" }));
      setInfo("Aanvraag gedownload. Laad dit bestand op bij Apple (stap 2b).");
    });

  const uploadCert = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    run("cert", async () => {
      apply(await call({ action: "admin-upload-cert", cer_base64: await fileToBase64(file) }));
      setInfo("Certificaat bewaard. Apple Wallet-kaarten werken nu.");
    });
  };

  const uploadApns = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    run("apns", async () => {
      apply(await call({ action: "admin-upload-apns", key_id: keyId, p8: await file.text() }));
      setInfo("Updatesleutel bewaard. Kaarten op iPhones worden nu automatisch bijgewerkt.");
    });
  };

  if (!status) {
    return (
      <section className="card">
        <h2>Apple Wallet</h2>
        {error ? <p className="error">{error}</p> : <p className="muted">Laden…</p>}
      </section>
    );
  }

  const idsDone = Boolean(status.team_id && status.pass_type_id);
  const expires = status.cert_expires_at ? new Date(status.cert_expires_at).toLocaleDateString("nl-BE") : null;

  return (
    <section className="card apple-setup">
      <div className="row-between">
        <h2 style={{ margin: 0 }}>Apple Wallet</h2>
        <span className={`badge ${status.ready ? "" : "dark"}`}>
          {status.ready ? (status.has_apns_key ? "Klaar" : "Kaarten werken, updates nog niet") : "Nog in te stellen"}
        </span>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {info && <p className="info" role="status">{info}</p>}

      <ol className="apple-steps">
        <li className={idsDone ? "done" : ""}>
          <strong>Gegevens van uw Apple-account</strong>
          <form className="row" onSubmit={saveIds}>
            <label>
              Team ID
              <input value={teamId} onChange={(e) => setTeamId(e.target.value.toUpperCase())} placeholder="AB12CD34EF"
                     maxLength={10} required />
            </label>
            <label>
              Pass Type ID
              <input value={passTypeId} onChange={(e) => setPassTypeId(e.target.value)} required />
            </label>
            <button className="small" disabled={busy === "ids"}>{busy === "ids" ? "Bezig…" : "Bewaren"}</button>
          </form>
        </li>

        <li className={status.has_cert ? "done" : ""}>
          <strong>Certificaat</strong>
          {status.has_cert ? (
            <p className="muted small">
              Geldig tot {expires}.{" "}
              <button className="link small" onClick={() => downloadCsr(true)}>Nieuwe aanvraag maken</button>
            </p>
          ) : (
            <>
              <p className="small">a. <button className="small" disabled={!idsDone || busy === "csr"} onClick={() => downloadCsr(false)}>
                {busy === "csr" ? "Bezig…" : "Download certificaataanvraag"}
              </button></p>
              <p className="small">
                b. Laad dat bestand op bij Apple:{" "}
                <a href="https://developer.apple.com/account/resources/certificates/add" target="_blank" rel="noreferrer">
                  nieuw certificaat
                </a>{" "}
                → <em>Pass Type ID Certificate</em> → kies uw Pass Type ID → download het certificaat (pass.cer).
              </p>
              <label className="small">
                c. Laad pass.cer hier op
                <input type="file" accept=".cer,.crt,.pem" onChange={uploadCert} disabled={!status.has_csr || busy === "cert"} />
              </label>
            </>
          )}
        </li>

        <li className={status.has_apns_key ? "done" : ""}>
          <strong>Updates naar iPhones (stempels en berichten)</strong>
          <p className="small">
            Maak bij Apple een{" "}
            <a href="https://developer.apple.com/account/resources/authkeys/add" target="_blank" rel="noreferrer">nieuwe sleutel</a>{" "}
            met <em>Apple Push Notifications service (APNs)</em> aangevinkt, en download het .p8-bestand (dat kan maar één keer).
          </p>
          <div className="row">
            <label>
              Key ID
              <input value={keyId} onChange={(e) => setKeyId(e.target.value.toUpperCase())} placeholder="XYZ123ABCD" maxLength={10} />
            </label>
            <label className="small">
              .p8-bestand
              <input type="file" accept=".p8" onChange={uploadApns} disabled={keyId.length !== 10 || busy === "apns"} />
            </label>
          </div>
          {status.has_apns_key && <p className="muted small">Sleutel {status.apns_key_id} is bewaard.</p>}
        </li>
      </ol>
      <p className="muted small">
        De bestanden gaan rechtstreeks naar uw eigen database en zijn nergens anders zichtbaar. Stuur ze nooit door per mail of chat.
      </p>
    </section>
  );
}
