import { useEffect, useState, type FormEvent } from "react";
import { errorText, supabase } from "../lib/supabase";
import { TextLogo, type LogoText } from "./TextLogo";

// Huisstijl van één zaak instellen (enkel platformbeheerder).
// Het logo gaat naar de openbare opslag "logos"; de rest naar merchants.branding.

export type Branding = {
  primary_color?: string;
  background_color?: string;
  accent_color?: string;
  highlight_color?: string;
  tagline?: string;
  website_url?: string;
  review_url?: string;
  daily_quote?: boolean;
  logo_url?: string;
  logo_text?: LogoText;
};

type Props = {
  merchant: { id: string; slug: string; name: string };
  onClose: () => void;
};

const MAX_BYTES = 2 * 1024 * 1024;
const TYPES = ["image/png", "image/jpeg", "image/webp"];

export function BrandingEditor({ merchant, onClose }: Props) {
  const [loaded, setLoaded] = useState(false);
  const [b, setB] = useState<Branding>({});
  const [reward, setReward] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    supabase.rpc("public_merchant", { p_slug: merchant.slug }).then(({ data }) => {
      setB((data?.branding as Branding) ?? {});
      setReward(data?.reward_title ?? "");
      setLoaded(true);
    });
  }, [merchant.slug]);

  const set = <K extends keyof Branding>(k: K, v: Branding[K]) => setB((old) => ({ ...old, [k]: v }));
  const setLogoText = (k: "title" | "subtitle", v: string) =>
    setB((old) => ({ ...old, logo_text: { ...(old.logo_text ?? { title: "" }), [k]: v } }));

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!TYPES.includes(file.type)) return setError("Kies een PNG-, JPG- of WebP-bestand.");
    if (file.size > MAX_BYTES) return setError("Het logo mag max. 2 MB zijn.");
    setUploading(true);
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${merchant.slug}/logo-${Date.now()}.${ext}`;
    const { error: upError } = await supabase.storage.from("logos").upload(path, file, {
      contentType: file.type, cacheControl: "31536000", upsert: false,
    });
    setUploading(false);
    if (upError) return setError("Opladen mislukt. Probeer het opnieuw.");
    set("logo_url", supabase.storage.from("logos").getPublicUrl(path).data.publicUrl);
  }

  async function onSave(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    const { error: saveError } = await supabase.rpc("admin_set_branding", {
      p_merchant_id: merchant.id, p_branding: b, p_reward_title: reward || null,
    });
    if (saveError) {
      setBusy(false);
      return setError(errorText(saveError, "Bewaren mislukt."));
    }
    // De Google Wallet-kaartsoort meteen meenemen (bestaande kaarten krijgen zo ook het nieuwe logo).
    const { error: walletError } = await supabase.functions.invoke("customer-wallet", {
      body: { action: "admin-sync-class", merchant_id: merchant.id },
    });
    // Quote van de dag meteen op de bestaande kaarten zetten, of eraf halen.
    const { data: quote, error: quoteError } = await supabase.functions.invoke("daily-quote", {
      body: { merchant_id: merchant.id },
    });
    setBusy(false);
    setInfo(walletError || quoteError || !quote?.ok
      ? "Huisstijl bewaard. Niet elke Wallet-kaart kon al bijgewerkt worden. Bewaar later nog eens om opnieuw te proberen."
      : "Huisstijl bewaard. Klantenpagina, kassa en Wallet-kaart zijn bijgewerkt.");
  }

  if (!loaded) return <section className="card"><p className="muted">Laden…</p></section>;

  const primary = b.primary_color ?? "#334155";
  const accent = b.accent_color ?? "#f1f5f9";
  const highlight = b.highlight_color ?? primary;

  return (
    <section className="card branding-editor">
      <div className="row-between">
        <h2>Huisstijl – {merchant.name}</h2>
        <button className="link" onClick={onClose}>Sluiten</button>
      </div>

      <div className="branding-grid">
        <form onSubmit={onSave} className="stack">
          <fieldset className="stack">
            <legend>Logo</legend>
            {b.logo_url && (
              <div className="row">
                <img src={b.logo_url} alt="Huidig logo" className="logo-thumb" />
                <button type="button" className="link" onClick={() => set("logo_url", undefined)}>Logo weghalen</button>
              </div>
            )}
            <label>
              {b.logo_url ? "Ander logo opladen" : "Logo opladen"}
              <input type="file" accept="image/png,image/jpeg,image/webp" disabled={uploading}
                     onChange={(e) => onFile(e.target.files?.[0])} />
              <span className="muted small">
                PNG, JPG of WebP, max. 2 MB. Een vierkant logo van minstens 660×660 pixels werkt het best op de Wallet-kaart.
              </span>
            </label>
            {uploading && <p className="muted small">Bezig met opladen…</p>}
          </fieldset>

          {!b.logo_url && (
            <fieldset className="stack">
              <legend>Of een tekstlogo</legend>
              <label>
                Naam in het logo
                <input maxLength={40} value={b.logo_text?.title ?? ""} placeholder={merchant.name}
                       onChange={(e) => setLogoText("title", e.target.value)} />
              </label>
              <label>
                Regel eronder (sierletters)
                <input maxLength={40} value={b.logo_text?.subtitle ?? ""} placeholder="bv. Zuurdesembrood"
                       onChange={(e) => setLogoText("subtitle", e.target.value)} />
              </label>
            </fieldset>
          )}

          <fieldset className="color-grid">
            <legend>Kleuren</legend>
            <ColorField label="Hoofdkleur" hint="knoppen, stempels, Wallet-kaart" value={primary}
                        onChange={(v) => set("primary_color", v)} />
            <ColorField label="Achtergrond" hint="achter de kaart" value={accent}
                        onChange={(v) => set("accent_color", v)} />
            <ColorField label="Accent" hint="beloning, sierletters" value={highlight}
                        onChange={(v) => set("highlight_color", v)} />
            <ColorField label="Achter het logo" hint="bovenaan de klantenpagina" value={b.background_color ?? "#ffffff"}
                        onChange={(v) => set("background_color", v)} />
          </fieldset>

          <label>
            Slogan <span className="muted small">(optioneel)</span>
            <input maxLength={60} value={b.tagline ?? ""} placeholder="bv. Ambachtelijk sinds 1990"
                   onChange={(e) => set("tagline", e.target.value)} />
          </label>
          <label>
            Website <span className="muted small">(optioneel, op de Wallet-kaart)</span>
            <input type="url" maxLength={300} value={b.website_url ?? ""} placeholder="https://www.uwzaak.be"
                   onChange={(e) => set("website_url", e.target.value)} />
          </label>
          <label>
            Link naar reviews <span className="muted small">(optioneel, bv. uw Google-reviews)</span>
            <input type="url" maxLength={300} value={b.review_url ?? ""} placeholder="https://g.page/r/..."
                   onChange={(e) => set("review_url", e.target.value)} />
          </label>
          <label className="row">
            <input type="checkbox" checked={b.daily_quote ?? false}
                   onChange={(e) => set("daily_quote", e.target.checked)} />
            <span>
              Quote van de dag op de Wallet-kaart
              <span className="muted small"> Elke ochtend een nieuwe zin, zonder melding. Op een iPhone staat hij op de achterkant van de kaart.</span>
            </span>
          </label>
          <label>
            Beloning bij een volle kaart
            <input maxLength={80} value={reward} placeholder="bv. 1 gratis brood naar keuze"
                   onChange={(e) => setReward(e.target.value)} />
          </label>

          {error && <p className="error" role="alert">{error}</p>}
          {info && <p className="info" role="status">{info}</p>}
          <button type="submit" disabled={busy || uploading}>{busy ? "Bezig…" : "Huisstijl bewaren"}</button>
        </form>

        <div className="branding-preview" aria-label="Voorbeeld">
          <p className="muted small">Voorbeeld klantenpagina</p>
          <div className="preview-phone" style={{ background: accent }}>
            <PreviewHeader b={b} name={merchant.name} />
            <div className="preview-card">
              <strong>Dag Sofie</strong>
              <div className="stamps">
                {Array.from({ length: 10 }, (_, i) => (
                  <span key={i} className={i < 7 ? "stamp filled" : "stamp"}
                        style={i < 7 ? { background: primary, borderColor: primary } : { borderColor: primary, color: primary }}>
                    {i < 7 ? "✓" : i + 1}
                  </span>
                ))}
              </div>
              <p className="small muted center-text">Nog 3 tot {reward ? reward.toLowerCase() : "uw beloning"}.</p>
            </div>
            <div className="preview-button" style={{ background: primary }}>Stempel aanvragen</div>
          </div>

          <p className="muted small">Voorbeeld Google Wallet-kaart</p>
          <div className="preview-wallet" style={{ background: primary }}>
            <div className="row">
              {b.logo_url
                ? <img src={b.logo_url} alt="" className="wallet-logo" />
                : <span className="wallet-logo placeholder">{merchant.name.slice(0, 1)}</span>}
              <span>{merchant.name}</span>
            </div>
            <div className="wallet-title">Stempelkaart</div>
            <div className="row-between small">
              <span>Stempels<br /><strong>7 / 10</strong></span>
              <span>Beloning tegoed<br /><strong>0</strong></span>
            </div>
          </div>
          {!b.logo_url && (
            <p className="muted small">Zonder logo-afbeelding toont de Wallet-kaart een algemeen icoon.</p>
          )}
        </div>
      </div>
    </section>
  );
}

function PreviewHeader({ b, name }: { b: Branding; name: string }) {
  const primary = b.primary_color ?? "#334155";
  if (b.logo_url) {
    return (
      <div className="preview-head" style={{ background: b.background_color ?? "#fff" }}>
        <img src={b.logo_url} alt="" className="preview-logo" />
        {b.tagline && <p style={{ color: primary }}>{b.tagline}</p>}
      </div>
    );
  }
  if (b.logo_text?.title) {
    return (
      <div className="preview-head" style={{ background: b.background_color ?? "#fff" }}>
        <TextLogo logo={b.logo_text} color={primary} accent={b.highlight_color} size="small" />
      </div>
    );
  }
  return (
    <div className="preview-head" style={{ background: primary, color: "#fff" }}>
      <strong>{name}</strong>
      {b.tagline && <p>{b.tagline}</p>}
    </div>
  );
}

function ColorField({ label, hint, value, onChange }: {
  label: string; hint: string; value: string; onChange: (v: string) => void;
}) {
  return (
    <label className="color-field">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      <span>
        {label}
        <span className="muted small"> {hint}</span>
      </span>
    </label>
  );
}
