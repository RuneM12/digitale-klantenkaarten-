import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { errorText, supabase } from "../lib/supabase";
import { syncWalletCards, uploadLogo } from "../lib/brandingAdmin";
import { STAMP_ICONS } from "../lib/stampIcons";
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
  stamp_icon?: string;
  logo_url?: string;
  logo_text?: LogoText;
};

/** Beloning bij een aantal stempels. De laatste hoort altijd bij de volle kaart. */
type Reward = { threshold: string; title: string };

type Props = {
  merchant: { id: string; slug: string; name: string };
  onClose: () => void;
};

export function BrandingEditor({ merchant, onClose }: Props) {
  const [loaded, setLoaded] = useState(false);
  const [b, setB] = useState<Branding>({});
  const [goal, setGoal] = useState(10);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [euro, setEuro] = useState("");
  const [gift, setGift] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    supabase.rpc("public_merchant", { p_slug: merchant.slug }).then(({ data }) => {
      setB((data?.branding as Branding) ?? {});
      const full = String(data?.stamp_goal ?? 10);
      const tiers = ((data?.rewards ?? []) as { threshold: number; title: string }[])
        .map((r) => ({ threshold: String(r.threshold), title: r.title }));
      setGoal(Number(full));
      setRewards(tiers.length ? tiers : [{ threshold: full, title: "" }]);
      setGift(data?.welcome_gift ?? "");
      setEuro(String(data?.euro_per_stamp ?? ""));
      setLoaded(true);
    });
  }, [merchant.slug]);

  const set = <K extends keyof Branding>(k: K, v: Branding[K]) => setB((old) => ({ ...old, [k]: v }));
  const setLogoText = (k: "title" | "subtitle", v: string) =>
    setB((old) => ({ ...old, logo_text: { ...(old.logo_text ?? { title: "" }), [k]: v } }));

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      set("logo_url", await uploadLogo(merchant.slug, file));
    } catch (e) {
      setError((e as Error).message);
    }
    setUploading(false);
  }

  async function onSave(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    const { error: saveError } = await supabase.rpc("admin_set_branding", {
      p_merchant_id: merchant.id, p_branding: b,
    });
    const { error: rewardError } = saveError ? { error: saveError } : await supabase.rpc("admin_set_rewards", {
      p_merchant_id: merchant.id,
      p_rewards: rewards.map((r) => ({ threshold: Number(r.threshold), title: r.title })),
      p_welcome_gift: gift || null,
      p_euro_per_stamp: euro ? Number(euro) : null,
    });
    if (rewardError) {
      setBusy(false);
      return setError(errorText(rewardError, "Bewaren mislukt."));
    }
    const synced = await syncWalletCards(merchant.id);
    setBusy(false);
    setInfo(!synced
      ? "Huisstijl bewaard. Niet elke Wallet-kaart kon al bijgewerkt worden. Bewaar later nog eens om opnieuw te proberen."
      : "Huisstijl bewaard. Klantenpagina, kassa en Wallet-kaart zijn bijgewerkt.");
  }

  if (!loaded) return <section className="card"><p className="muted">Laden…</p></section>;

  const primary = b.primary_color ?? "#334155";
  const accent = b.accent_color ?? "#f1f5f9";
  const highlight = b.highlight_color ?? primary;
  // Voorbeeldkaart met 7 van de 10 stempels
  const next = rewards.find((r) => Number(r.threshold) > 7);
  const previewNext = { threshold: Number(next?.threshold ?? 10), title: next?.title || "uw beloning" };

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

          <fieldset>
            <legend>Stempel-icoon</legend>
            <div className="stamp-icons">
              {[["", "Vinkje"], ...Object.entries(STAMP_ICONS).map(([k, i]) => [k, i.label])].map(([key, label]) => (
                <label key={key}>
                  <input type="radio" name="stamp_icon" checked={(b.stamp_icon ?? "") === key}
                         onChange={() => set("stamp_icon", key || undefined)} />
                  <StampIconView icon={key} color={primary} background={highlight} detail={accent} />
                  {label}
                </label>
              ))}
            </div>
            <span className="muted small">Staat in de stempelrij van de Apple Wallet-kaart.</span>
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
          <fieldset className="stack">
            <legend>Beloningen</legend>
            <label>
              Welkomstcadeau <span className="muted small">(optioneel, één keer bij de eerste aankoop met een Wallet-kaart)</span>
              <input maxLength={80} value={gift} placeholder="bv. 1 gratis koffie" onChange={(e) => setGift(e.target.value)} />
            </label>
            <label>
              Bedrag per stempel in euro <span className="muted small">(leeg = de kassa kiest zelf het aantal stempels)</span>
              <input inputMode="numeric" value={euro} placeholder="bv. 25"
                     onChange={(e) => setEuro(e.target.value.replace(/\D/g, ""))} />
            </label>
            <div className="reward-rows">
              <span className="muted small">Aantal stempels en beloning. Bij {goal} stempels is de kaart vol en begint ze opnieuw.</span>
              {rewards.map((r, i) => {
                const last = i === rewards.length - 1;
                const change = (v: Partial<Reward>) => setRewards(rewards.map((x, j) => (j === i ? { ...x, ...v } : x)));
                return (
                  <div key={i} className="row">
                    <input aria-label="Aantal stempels" inputMode="numeric" required disabled={last} value={r.threshold}
                           onChange={(e) => change({ threshold: e.target.value.replace(/\D/g, "") })} />
                    <input aria-label="Beloning" required minLength={2} maxLength={80} value={r.title}
                           placeholder="bv. 1 gratis brood naar keuze" onChange={(e) => change({ title: e.target.value })} />
                    {!last && (
                      <button type="button" className="link" onClick={() => setRewards(rewards.filter((_, j) => j !== i))}>Weg</button>
                    )}
                  </div>
                );
              })}
              {rewards.length < 5 && (
                <button type="button" className="link"
                        onClick={() => setRewards([...rewards.slice(0, -1), { threshold: "", title: "" }, ...rewards.slice(-1)])}>
                  + Tussentijdse beloning
                </button>
              )}
            </div>
          </fieldset>

          {error && <p className="error" role="alert">{error}</p>}
          {info && <p className="info" role="status">{info}</p>}
          <button type="submit" disabled={busy || uploading}>{busy ? "Bezig…" : "Huisstijl bewaren"}</button>
        </form>

        <div className="branding-preview" aria-label="Voorbeeld">
          <p className="muted small">Voorbeeld stempelkaart</p>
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
              <p className="small muted center-text">Nog {previewNext.threshold - 7} tot {previewNext.title.toLowerCase()}.</p>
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
            <div className="wallet-title">Klantenkaart</div>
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

/** Gevulde stempel zoals op de Wallet-kaart. De tekening komt uit onze eigen code, nooit van een gebruiker. */
function StampIconView({ icon, color, background, detail }: {
  icon: string; color: string; background: string; detail: string;
}) {
  const drawing = STAMP_ICONS[icon]?.filled
    ?? '<path d="M27 51L43 67L74 34" fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>';
  return (
    <span className="stamp-icon" aria-hidden="true"
          style={{ background, color, "--detail": detail } as CSSProperties}>
      <svg viewBox="0 0 100 100" dangerouslySetInnerHTML={{ __html: drawing }} />
    </span>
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
