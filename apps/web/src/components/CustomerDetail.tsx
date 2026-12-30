import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase, errorText } from "../lib/supabase";
import { useStaff } from "../lib/staff";
import { loadGifts, loadRewards, loadTiers, type OpenReward, type Tier } from "../lib/gift";
import type { MerchantInfo } from "../pages/MerchantHomePage";
import { loadWalletStates, walletText, type WalletStates } from "../lib/walletState";
import { StampGrid } from "./StampGrid";
import { BirthdayInput, formatBirthday, parseBirthday, splitBirthday, type BirthdayParts } from "./BirthdayInput";
import { LogList, type LogEntry } from "./LogTab";

type Customer = {
  id: string;
  first_name: string;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  birthday: string | null;
  notes: string | null;
  tags: string[];
  stamp_balance: number;
  reward_credits: number;
  last_visit_at: string | null;
  created_at: string;
  auth_user_id: string | null;
};

type Flash = { kind: "success" | "error"; text: string } | null;

// Klantfiche: gegevens, stempels, correcties en geschiedenis van één klant.
export function CustomerDetail({ merchant, customerId, onClose }: {
  merchant: MerchantInfo;
  customerId: string;
  onClose: () => void;
}) {
  const { rpc } = useStaff();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [gift, setGift] = useState<string | undefined>();
  const [rewards, setRewards] = useState<OpenReward[]>([]);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [wallets, setWallets] = useState<WalletStates | null>(null);
  const [history, setHistory] = useState<LogEntry[]>([]);
  const [flash, setFlash] = useState<Flash>(null);
  const [editing, setEditing] = useState(false);
  const color = merchant.branding.primary_color ?? "#334155";

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("customers")
      .select("id, first_name, last_name, email, phone, birthday, notes, tags, stamp_balance, reward_credits, last_visit_at, created_at, auth_user_id")
      .eq("id", customerId)
      .single();
    setCustomer(data as Customer | null);
    setGift((await loadGifts([customerId])).get(customerId));
    setRewards((await loadRewards([customerId])).get(customerId) ?? []);
    setWallets(await loadWalletStates(merchant.id));
    const log = await rpc<LogEntry[]>("activity_log", { p_merchant_id: merchant.id, p_limit: 50, p_customer_id: customerId });
    setHistory(log.data ?? []);
  }, [customerId, merchant.id, rpc]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadTiers(merchant.slug).then(setTiers); }, [merchant.slug]);

  if (!customer) return <p className="muted">Laden…</p>;

  async function redeem(reward: OpenReward) {
    const { data, error } = await rpc<{ reward_title: string }>("redeem_reward", {
      p_customer_id: customerId, p_customer_reward_id: reward.id,
    });
    setFlash(error || !data ? { kind: "error", text: error ?? "Er liep iets mis." }
                            : { kind: "success", text: `${data.reward_title} ingewisseld.` });
    load();
  }

  async function giveGift() {
    const { data, error } = await rpc<{ gift: string }>("give_welcome_gift", { p_customer_id: customerId });
    setFlash(error || !data ? { kind: "error", text: error ?? "Er liep iets mis." }
                            : { kind: "success", text: `${data.gift} meegegeven.` });
    load();
  }

  async function remove() {
    if (!customer) return;
    const sure = window.confirm(
      `${customer.first_name} en alle stempels en bezoeken van deze klant definitief verwijderen? Dit kan niet ongedaan gemaakt worden.`,
    );
    if (!sure) return;
    const { error } = await supabase.from("customers").delete().eq("id", customerId);
    if (error) setFlash({ kind: "error", text: errorText(error) });
    else onClose();
  }

  return (
    <div className="stack-lg">
      <div className="row">
        <button className="secondary small" onClick={onClose}>‹ Alle klanten</button>
      </div>
      {flash && <p className={`notice ${flash.kind}`} role="status">{flash.text}</p>}

      <div className="detail-grid">
        <section className="card">
          <div className="row-between">
            <h2>{customer.first_name} {customer.last_name ?? ""}</h2>
            {!editing && <button className="secondary small" onClick={() => setEditing(true)}>Bewerken</button>}
          </div>
          {editing ? (
            <EditForm customer={customer}
                      onSaved={() => { setEditing(false); setFlash({ kind: "success", text: "Gegevens bewaard." }); load(); }}
                      onCancel={() => setEditing(false)} />
          ) : (
            <dl className="facts">
              <dt>E-mail</dt><dd>{customer.email ?? "–"}</dd>
              <dt>Telefoon</dt><dd>{customer.phone ?? "–"}</dd>
              <dt>Verjaardag</dt><dd>{formatBirthday(customer.birthday)}</dd>
              <dt>Klant sinds</dt><dd>{new Date(customer.created_at).toLocaleDateString("nl-BE")}</dd>
              <dt>Laatste bezoek</dt>
              <dd>{customer.last_visit_at ? new Date(customer.last_visit_at).toLocaleDateString("nl-BE") : "–"}</dd>
              <dt>Kaart op gsm</dt><dd>{customer.auth_user_id ? "ja" : "nee (enkel aan de kassa)"}</dd>
              {wallets && (<><dt>Kaart in Wallet</dt><dd>{walletText(wallets[customer.id])}</dd></>)}
              {customer.tags.length > 0 && (<><dt>Labels</dt><dd>{customer.tags.join(", ")}</dd></>)}
              {customer.notes && (<><dt>Notitie</dt><dd className="pre">{customer.notes}</dd></>)}
            </dl>
          )}
        </section>

        <section className="card">
          <h2>Stempelkaart</h2>
          <StampGrid balance={customer.stamp_balance} goal={merchant.stamp_goal} color={color}
                     milestones={tiers.map((t) => t.threshold)} />
          <p className="center-text"><strong>{customer.stamp_balance} van {merchant.stamp_goal}</strong> stempels</p>
          {tiers.length > 0 && (
            <p className="center-text muted small">
              {tiers.map((t) => `🎁 ${t.threshold} stempels: ${t.title}`).join(" · ")}
            </p>
          )}
          {rewards.map((r) => (
            <div key={r.id} className="reward-box">
              <span>🎁 Tegoed: {r.title}</span>
              <button className="small" onClick={() => redeem(r)}>Inwisselen</button>
            </div>
          ))}
          {gift && (
            <div className="reward-box">
              <span>🎁 Welkomstcadeau: {gift}</span>
              <button className="small" onClick={giveGift}>Meegegeven</button>
            </div>
          )}
          <AdjustForm customerId={customer.id} balance={customer.stamp_balance} goal={merchant.stamp_goal}
                      onDone={(text, ok) => { setFlash({ kind: ok ? "success" : "error", text }); if (ok) load(); }} />
          <GiftForm customerId={customer.id}
                    onDone={(text, ok) => { setFlash({ kind: ok ? "success" : "error", text }); if (ok) load(); }} />
        </section>
      </div>

      <section className="card">
        <h2>Geschiedenis</h2>
        <LogList entries={history} showCustomer={false} />
      </section>

      <section className="card danger-zone">
        <h2>Klant verwijderen</h2>
        <p className="muted small">Op vraag van de klant (privacy). Alle gegevens, stempels en bezoeken van deze klant verdwijnen.</p>
        <button className="danger small" onClick={remove}>Klant definitief verwijderen</button>
      </section>
    </div>
  );
}

function AdjustForm({ customerId, balance, goal, onDone }: {
  customerId: string;
  balance: number;
  goal: number;
  onDone: (text: string, ok: boolean) => void;
}) {
  const { rpc } = useStaff();
  const [delta, setDelta] = useState(1);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const after = balance + delta;
  const valid = delta !== 0 && after >= 0 && delta <= 50 && reason.trim().length >= 3;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await rpc<{ earned_titles?: string[] }>("adjust_stamps", { p_customer_id: customerId, p_delta: delta, p_reason: reason });
    setBusy(false);
    if (error) return onDone(error, false);
    const earned = data?.earned_titles?.length ? ` 🎁 Verdiend: ${data.earned_titles.join(" en ")}.` : "";
    onDone(`Bewaard: ${delta > 0 ? "+" : ""}${delta} stempel${Math.abs(delta) > 1 ? "s" : ""}.${earned}`, true);
    setReason("");
    setDelta(1);
  }

  return (
    <form className="stack adjust" onSubmit={submit}>
      <h3>Stempels toevoegen of aftrekken</h3>
      <div className="stepper" role="group" aria-label="Aantal stempels">
        <button type="button" className="secondary" aria-label="Eén minder" onClick={() => setDelta((d) => (d - 1 === 0 ? -1 : d - 1))}>−</button>
        <span className="stepper-value" aria-live="polite">{delta > 0 ? `+${delta}` : delta}</span>
        <button type="button" className="secondary" aria-label="Eén meer" onClick={() => setDelta((d) => (d + 1 === 0 ? 1 : d + 1))}>+</button>
        <span className="muted small">wordt {after >= goal ? after % goal : after}</span>
      </div>
      <label>
        Reden <span className="muted small">(verplicht, komt in het logboek)</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="bv. vergeten bij vorig bezoek" maxLength={200} />
      </label>
      {after >= goal && <p className="muted small">De kaart wordt vol: de klant krijgt zijn beloning en begint opnieuw op {after % goal}.</p>}
      {after < 0 && <p className="muted small">De klant heeft maar {balance} stempels.</p>}
      <button type="submit" disabled={!valid || busy}>{busy ? "Bezig…" : "Stempels bewaren"}</button>
    </form>
  );
}

// Een los cadeau geven, wanneer de zaak dat wil. Komt op de kaart van de klant, met een melding.
function GiftForm({ customerId, onDone }: { customerId: string; onDone: (text: string, ok: boolean) => void }) {
  const { rpc } = useStaff();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await rpc<{ gift: string }>("give_customer_gift", { p_customer_id: customerId, p_title: title });
    setBusy(false);
    if (error || !data) return onDone(error ?? "Er liep iets mis.", false);
    onDone(`🎁 Cadeau toegevoegd: ${data.gift}.`, true);
    setTitle("");
  }

  return (
    <form className="stack adjust" onSubmit={submit}>
      <h3>Cadeau toevoegen</h3>
      <label>
        Cadeau <span className="muted small">(de klant ziet dit op zijn kaart en krijgt een melding)</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="bv. Gratis koffie" maxLength={80} />
      </label>
      <button type="submit" disabled={title.trim().length < 2 || busy}>{busy ? "Bezig…" : "Cadeau toevoegen"}</button>
    </form>
  );
}

function EditForm({ customer, onSaved, onCancel }: { customer: Customer; onSaved: () => void; onCancel: () => void }) {
  const [firstName, setFirstName] = useState(customer.first_name);
  const [lastName, setLastName] = useState(customer.last_name ?? "");
  const [email, setEmail] = useState(customer.email ?? "");
  const [phone, setPhone] = useState(customer.phone ?? "");
  const [birthday, setBirthday] = useState<BirthdayParts>(splitBirthday(customer.birthday));
  const [notes, setNotes] = useState(customer.notes ?? "");
  const [tags, setTags] = useState(customer.tags.join(", "));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const hasBirthday = birthday.day || birthday.month;
    const iso = hasBirthday ? parseBirthday(birthday) : null;
    if (hasBirthday && !iso) return setError("Vul een geldige verjaardag in, bijvoorbeeld 14 03.");
    setBusy(true);
    setError(null);
    const { error } = await supabase.from("customers").update({
      first_name: firstName.trim(),
      last_name: lastName.trim() || null,
      email: email.trim().toLowerCase() || null,
      phone: phone.trim() || null,
      birthday: iso,
      notes: notes.trim() || null,
      tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
    }).eq("id", customer.id);
    setBusy(false);
    if (error) {
      setError(/customers_merchant_id_email_key|duplicate/i.test(error.message)
        ? "Er is al een klant met dit e-mailadres."
        : /phone/i.test(error.message) ? "Ongeldig telefoonnummer." : errorText(error));
      return;
    }
    onSaved();
  }

  return (
    <form className="stack" onSubmit={submit}>
      <div className="two-fields">
        <label>Voornaam<input required value={firstName} onChange={(e) => setFirstName(e.target.value)} /></label>
        <label>Achternaam<input value={lastName} onChange={(e) => setLastName(e.target.value)} /></label>
      </div>
      <label>E-mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>Telefoon<input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+32 4.." /></label>
      <BirthdayInput value={birthday} onChange={setBirthday} required={false} legend="Verjaardag" />
      <label>Labels <span className="muted small">(gescheiden door komma's, bv. vaste klant)</span>
        <input value={tags} onChange={(e) => setTags(e.target.value)} />
      </label>
      <label>Notitie<textarea rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button type="submit" disabled={busy}>{busy ? "Bezig…" : "Bewaren"}</button>
        <button type="button" className="secondary" onClick={onCancel}>Annuleren</button>
      </div>
    </form>
  );
}
