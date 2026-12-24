import { useEffect, useState, type FormEvent } from "react";
import { syncWalletCards, uploadCover, uploadLogo } from "../lib/brandingAdmin";
import {
  allButtons, BUTTONS, isComplete, type ButtonKey, type CustomerPageSettings, type PageBranding, type PageButton,
} from "../lib/customerPage";
import { errorText, supabase } from "../lib/supabase";
import { CustomerLanding } from "./CustomerLanding";

// Klantenpagina van één zaak instellen (enkel platformbeheerder): foto, logo, slogan, knoppen en links.

type Props = {
  merchant: { id: string; slug: string; name: string };
  onClose: () => void;
};

/** "www.zaak.be" wordt "https://www.zaak.be". */
const fixUrl = (v: string | undefined) => {
  const url = v?.trim();
  return url && !/^[a-z][a-z0-9+.-]*:/i.test(url) ? `https://${url}` : url;
};

export function CustomerPageEditor({ merchant, onClose }: Props) {
  const [loaded, setLoaded] = useState(false);
  const [page, setPage] = useState<CustomerPageSettings>({});
  const [branding, setBranding] = useState<PageBranding>({});
  const [buttons, setButtons] = useState<PageButton[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState<"logo" | "cover" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    // Rechtstreeks uit de tabel: public_merchant laat de wifigegevens weg als die knop uit staat
    supabase.from("merchants").select("branding, customer_page").eq("id", merchant.id).single().then(({ data, error }) => {
      if (error) return setError("Instellingen laden mislukt. Sluit dit scherm en probeer opnieuw.");
      setBranding((data.branding as PageBranding) ?? {});
      setPage((data.customer_page as CustomerPageSettings) ?? {});
      setButtons(allButtons(data.customer_page as CustomerPageSettings));
      setLoaded(true);
    });
  }, [merchant.id]);

  const setP = (k: keyof CustomerPageSettings, v: string | undefined) => setPage((old) => ({ ...old, [k]: v }));
  const setB = (k: "logo_url" | "tagline" | "review_url", v: string | undefined) => setBranding((old) => ({ ...old, [k]: v }));
  const setButton = (key: ButtonKey, change: Partial<PageButton>) =>
    setButtons((old) => old.map((b) => (b.key === key ? { ...b, ...change } : b)));

  function move(index: number, by: -1 | 1) {
    setButtons((old) => {
      const next = [...old];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return next;
    });
  }

  async function onFile(kind: "logo" | "cover", file: File | undefined) {
    if (!file) return;
    setError(null);
    setInfo(null);
    setUploading(kind);
    try {
      if (kind === "logo") setB("logo_url", await uploadLogo(merchant.slug, file));
      else setP("cover_url", await uploadCover(merchant.slug, file));
    } catch (e) {
      setError((e as Error).message);
    }
    setUploading(null);
  }

  async function onSave(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    const menu_url = fixUrl(page.menu_url);
    const review_url = fixUrl(branding.review_url);
    setP("menu_url", menu_url);
    setB("review_url", review_url);
    const { error: saveError } = await supabase.rpc("admin_set_customer_page", {
      p_merchant_id: merchant.id,
      p_page: { ...page, menu_url, buttons },
      p_shared: { logo_url: branding.logo_url, tagline: branding.tagline, review_url },
    });
    if (saveError) {
      setBusy(false);
      return setError(errorText(saveError, "Bewaren mislukt."));
    }
    const synced = await syncWalletCards(merchant.id);
    setBusy(false);
    setInfo(synced
      ? "Klantenpagina bewaard. Ze staat meteen online."
      : "Klantenpagina bewaard en online. Niet elke Wallet-kaart kon al bijgewerkt worden. Bewaar later nog eens om opnieuw te proberen.");
  }

  if (!loaded) {
    return <section className="card">{error ? <p className="error" role="alert">{error}</p> : <p className="muted">Laden…</p>}</section>;
  }

  const preview: CustomerPageSettings = { ...page, buttons };

  function fields(key: ButtonKey) {
    if (key === "menu") {
      return (
        <label>
          Link naar het menu of aanbod
          <input inputMode="url" maxLength={300} value={page.menu_url ?? ""} placeholder="https://www.uwzaak.be/menu"
                 onChange={(e) => setP("menu_url", e.target.value)} />
        </label>
      );
    }
    if (key === "wifi") {
      return (
        <>
          <div className="two-fields">
            <label>
              Naam van het netwerk
              <input maxLength={32} value={page.wifi_ssid ?? ""} autoComplete="off"
                     onChange={(e) => setP("wifi_ssid", e.target.value)} />
            </label>
            <label>
              Wachtwoord
              <input maxLength={63} value={page.wifi_password ?? ""} autoComplete="off"
                     onChange={(e) => setP("wifi_password", e.target.value)} />
            </label>
          </div>
          <span className="muted small">Iedereen met de link kan dit zien. Gebruik enkel een apart gastnetwerk.</span>
        </>
      );
    }
    if (key === "review") {
      return (
        <label>
          Link naar de Google-reviews <span className="muted small">(ook op de Wallet-kaart)</span>
          <input inputMode="url" maxLength={300} value={branding.review_url ?? ""} placeholder="https://g.page/r/..."
                 onChange={(e) => setB("review_url", e.target.value)} />
        </label>
      );
    }
    if (key === "feedback") return <span className="muted small">De zaakvoerder leest de berichten onder Overzicht.</span>;
    return <span className="muted small">Staat altijd aan. Wie al een kaart heeft, ziet hier zijn aantal stempels.</span>;
  }

  return (
    <section className="card branding-editor">
      <div className="row-between">
        <h2>Klantenpagina – {merchant.name}</h2>
        <button className="link" onClick={onClose}>Sluiten</button>
      </div>

      <div className="branding-grid">
        <form onSubmit={onSave} className="stack">
          <fieldset className="stack">
            <legend>Omslagfoto</legend>
            {page.cover_url && (
              <div className="row">
                <img src={page.cover_url} alt="Huidige omslagfoto" className="cover-thumb" />
                <button type="button" className="link" onClick={() => setP("cover_url", undefined)}>Foto weghalen</button>
              </div>
            )}
            <label>
              {page.cover_url ? "Andere foto opladen" : "Foto opladen"}
              <input type="file" accept="image/*" disabled={uploading !== null}
                     onChange={(e) => onFile("cover", e.target.files?.[0])} />
              <span className="muted small">Liefst een liggende foto. Grote foto's worden vanzelf verkleind.</span>
            </label>
            {uploading === "cover" && <p className="muted small">Bezig met opladen…</p>}
          </fieldset>

          <fieldset className="stack">
            <legend>Logo en slogan</legend>
            {branding.logo_url && (
              <div className="row">
                <img src={branding.logo_url} alt="Huidig logo" className="logo-thumb" />
                <button type="button" className="link" onClick={() => setB("logo_url", undefined)}>Logo weghalen</button>
              </div>
            )}
            <label>
              {branding.logo_url ? "Ander logo opladen" : "Logo opladen"}
              <input type="file" accept="image/png,image/jpeg,image/webp" disabled={uploading !== null}
                     onChange={(e) => onFile("logo", e.target.files?.[0])} />
              <span className="muted small">PNG, JPG of WebP, max. 2 MB, liefst vierkant. Dit logo staat ook op de kassa en de Wallet-kaart.</span>
            </label>
            {uploading === "logo" && <p className="muted small">Bezig met opladen…</p>}
            <label>
              Slogan <span className="muted small">(optioneel)</span>
              <input maxLength={60} value={branding.tagline ?? ""} placeholder="bv. Ambachtelijk sinds 1990"
                     onChange={(e) => setB("tagline", e.target.value)} />
            </label>
          </fieldset>

          <fieldset className="stack">
            <legend>Knoppen</legend>
            <ol className="button-list">
              {buttons.map((b, i) => (
                <li key={b.key} className={b.on ? "button-item" : "button-item off"}>
                  <div className="button-item-head">
                    <label className="row">
                      <input type="checkbox" checked={b.on} disabled={b.key === "sparen"}
                             onChange={(e) => setButton(b.key, { on: e.target.checked })} />
                      <strong>{BUTTONS[b.key].name}</strong>
                    </label>
                    {b.on && !isComplete(b.key, page, branding) && <span className="pill">nog invullen, nu verborgen</span>}
                    <span className="button-move">
                      <button type="button" className="secondary small" disabled={i === 0}
                              aria-label={`${BUTTONS[b.key].name} naar boven`} onClick={() => move(i, -1)}>↑</button>
                      <button type="button" className="secondary small" disabled={i === buttons.length - 1}
                              aria-label={`${BUTTONS[b.key].name} naar onder`} onClick={() => move(i, 1)}>↓</button>
                    </span>
                  </div>
                  {b.on && (
                    <>
                      <label>
                        Tekst op de knop
                        <input maxLength={30} value={b.label ?? ""} placeholder={BUTTONS[b.key].label}
                               onChange={(e) => setButton(b.key, { label: e.target.value || undefined })} />
                      </label>
                      {fields(b.key)}
                    </>
                  )}
                </li>
              ))}
            </ol>
          </fieldset>

          {error && <p className="error" role="alert">{error}</p>}
          {info && <p className="info" role="status">{info}</p>}
          <button type="submit" disabled={busy || uploading !== null}>{busy ? "Bezig…" : "Klantenpagina bewaren"}</button>
          <p className="muted small">Kleuren wijzig je in het scherm Huisstijl.</p>
        </form>

        <div className="branding-preview">
          <p className="muted small">Voorbeeld voor een nieuwe klant</p>
          <div className="preview-phone" style={{ background: branding.accent_color ?? "#f1f5f9" }} inert>
            <CustomerLanding name={merchant.name} branding={branding} page={preview} card={null} onOpen={() => {}} />
          </div>
          <a href={`/s/${merchant.slug}`} target="_blank" rel="noopener noreferrer" className="small">Klantenpagina openen</a>
        </div>
      </div>
    </section>
  );
}
