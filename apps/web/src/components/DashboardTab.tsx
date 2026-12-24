import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import type { MerchantInfo } from "../pages/MerchantHomePage";
import { CustomerDetail } from "./CustomerDetail";
import { daysUntilBirthday, type CustomerRow } from "./CustomersTab";
import { FeedbackCard } from "./FeedbackCard";
import { MessagesCard } from "./MessagesCard";

type VisitRow = { created_at: string; stamps: number; rewards_earned: number };
type RedemptionRow = { created_at: string };

const WEEKS = 8;
const DAY = 864e5;

/** Maandag 00:00 van de week waarin `d` valt. */
function weekStart(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

// Overzicht voor de zaakvoerder: hoe draait de klantenkaart?
// Leest gewone tabellen (RLS laat enkel de eigen zaak toe), geen extra databasefuncties nodig.
export function DashboardTab({ merchant, onOpenTab }: {
  merchant: MerchantInfo;
  onOpenTab: (tab: "kassa" | "klanten") => void;
}) {
  const [customers, setCustomers] = useState<CustomerRow[] | null>(null);
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [redemptions, setRedemptions] = useState<RedemptionRow[]>([]);
  const [pending, setPending] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const since = new Date(weekStart(new Date()).getTime() - (WEEKS - 1) * 7 * DAY).toISOString();
    Promise.all([
      supabase.from("customers")
        .select("id, first_name, last_name, email, birthday, stamp_balance, reward_credits, last_visit_at, created_at")
        .eq("merchant_id", merchant.id).limit(5000),
      supabase.from("visits").select("created_at, stamps, rewards_earned")
        .eq("merchant_id", merchant.id).gte("created_at", since).limit(10000),
      supabase.from("redemptions").select("created_at")
        .eq("merchant_id", merchant.id).gte("created_at", since).limit(5000),
      supabase.from("scan_requests").select("id", { count: "exact", head: true })
        .eq("merchant_id", merchant.id).eq("status", "pending")
        .gte("created_at", new Date(Date.now() - 10 * 60 * 1000).toISOString()),
    ]).then(([c, v, r, p]) => {
      setCustomers((c.data ?? []) as CustomerRow[]);
      setVisits((v.data ?? []) as VisitRow[]);
      setRedemptions((r.data ?? []) as RedemptionRow[]);
      setPending(p.count ?? 0);
    });
  }, [merchant.id, reload]);

  const stats = useMemo(() => {
    if (!customers) return null;
    const now = new Date();
    const today = new Date(now); today.setHours(0, 0, 0, 0);
    const thisWeek = weekStart(now);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const at = (s: string) => new Date(s).getTime();

    const weeks = Array.from({ length: WEEKS }, (_, i) => {
      const start = new Date(thisWeek.getTime() - (WEEKS - 1 - i) * 7 * DAY);
      return { start, visits: 0 };
    });
    for (const v of visits) {
      const idx = Math.floor((at(v.created_at) - weeks[0].start.getTime()) / (7 * DAY));
      if (idx >= 0 && idx < WEEKS) weeks[idx].visits++;
    }

    const goal = merchant.stamp_goal;
    const name = (c: CustomerRow) => `${c.first_name} ${c.last_name ?? ""}`.trim();
    return {
      total: customers.length,
      newThisMonth: customers.filter((c) => at(c.created_at) >= monthStart.getTime()).length,
      visitsToday: visits.filter((v) => at(v.created_at) >= today.getTime()).length,
      visitsWeek: visits.filter((v) => at(v.created_at) >= thisWeek.getTime()).length,
            redeemedMonth: redemptions.filter((r) => at(r.created_at) >= monthStart.getTime()).length,
      openRewards: customers.reduce((s, c) => s + c.reward_credits, 0),
      weeks,
      birthdays: customers
        .filter((c) => daysUntilBirthday(c.birthday) <= 14)
        .sort((a, b) => daysUntilBirthday(a.birthday) - daysUntilBirthday(b.birthday))
        .map((c) => ({ c, name: name(c), days: daysUntilBirthday(c.birthday) })),
      almost: customers
        .filter((c) => c.reward_credits > 0 || c.stamp_balance >= goal - 2)
        .sort((a, b) => b.reward_credits - a.reward_credits || b.stamp_balance - a.stamp_balance)
        .slice(0, 8)
        .map((c) => ({ c, name: name(c) })),
      away: customers
        .filter((c) => c.last_visit_at && now.getTime() - at(c.last_visit_at) > 30 * DAY)
        .sort((a, b) => at(a.last_visit_at!) - at(b.last_visit_at!))
        .slice(0, 8)
        .map((c) => ({ c, name: name(c), days: Math.floor((now.getTime() - at(c.last_visit_at!)) / DAY) })),
    };
  }, [customers, visits, redemptions, merchant.stamp_goal]);

  if (openId) {
    return (
      <CustomerDetail merchant={merchant} customerId={openId}
                      onClose={() => { setOpenId(null); setReload((n) => n + 1); }} />
    );
  }
  if (!stats) return <p className="muted">Laden…</p>;

  const max = Math.max(1, ...stats.weeks.map((w) => w.visits));
  const dayLabel = (d: number) => (d === 0 ? "vandaag" : d === 1 ? "morgen" : `over ${d} dagen`);

  return (
    <div className="stack-lg">
      {pending > 0 && (
        <button className="notice info pending-banner" onClick={() => onOpenTab("kassa")}>
          {pending === 1 ? "1 klant wacht" : `${pending} klanten wachten`} op een stempel. Naar de kassa ›
        </button>
      )}

      <section className="tiles tiles-dash">
        <div className="tile"><span className="tile-value">{stats.visitsToday}</span><span>bezoeken vandaag</span></div>
        <div className="tile"><span className="tile-value">{stats.visitsWeek}</span><span>bezoeken deze week</span></div>
        <div className="tile"><span className="tile-value">{stats.total}</span><span>klanten in totaal</span></div>
        <div className="tile"><span className="tile-value">{stats.newThisMonth}</span><span>nieuwe klanten deze maand</span></div>
        <div className="tile"><span className="tile-value">{stats.redeemedMonth}</span><span>beloningen ingewisseld deze maand</span></div>
        <div className="tile"><span className="tile-value">{stats.openRewards}</span><span>beloningen nog tegoed</span></div>
      </section>

      <section className="card">
        <h2>Bezoeken per week</h2>
        <div className="week-chart" role="img"
             aria-label={`Bezoeken per week, laatste ${WEEKS} weken: ${stats.weeks.map((w) => w.visits).join(", ")}`}>
          {stats.weeks.map((w, i) => (
            <div key={i} className="week-col">
              <div className="week-area">
                <span className="week-value">{w.visits}</span>
                <div className={i === WEEKS - 1 ? "week-bar current" : "week-bar"}
                     style={{ height: `${Math.max(3, (w.visits / max) * 85)}%` }} />
              </div>
              <span className="week-label">
                {i === WEEKS - 1 ? "nu" : w.start.toLocaleDateString("nl-BE", { day: "numeric", month: "short" })}
              </span>
            </div>
          ))}
        </div>
      </section>

      <div className="dash-lists">
        <DashList title="🎂 Jarig binnen 14 dagen" empty="Niemand jarig de komende 2 weken."
                  items={stats.birthdays.map(({ c, name, days }) => ({ id: c.id, name, info: dayLabel(days) }))}
                  onOpen={setOpenId} />
        <DashList title="🎁 Bijna of al een beloning" empty="Nog niemand dicht bij een beloning."
                  items={stats.almost.map(({ c, name }) => ({
                    id: c.id, name,
                    info: c.reward_credits > 0 ? `${c.reward_credits} tegoed` : `${c.stamp_balance} / ${merchant.stamp_goal}`,
                  }))}
                  onOpen={setOpenId} />
        <DashList title="💤 Al meer dan 30 dagen niet geweest" empty="Iedereen kwam de laatste maand nog langs."
                  items={stats.away.map(({ c, name, days }) => ({ id: c.id, name, info: `${days} dagen` }))}
                  onOpen={setOpenId} />
      </div>

      <MessagesCard merchant={merchant} />
      <FeedbackCard merchantId={merchant.id} />

      <p className="muted small">
        Tik op een naam om de klantfiche te openen. Alle klanten vindt u onder{" "}
        <button className="link" onClick={() => onOpenTab("klanten")}>Klanten</button>.
      </p>
    </div>
  );
}

function DashList({ title, empty, items, onOpen }: {
  title: string;
  empty: string;
  items: { id: string; name: string; info: string }[];
  onOpen: (id: string) => void;
}) {
  return (
    <section className="card">
      <h2 className="dash-title">{title}</h2>
      {items.length === 0 ? (
        <p className="muted small">{empty}</p>
      ) : (
        <ul className="dash-list">
          {items.map((it) => (
            <li key={it.id}>
              <button className="dash-row" onClick={() => onOpen(it.id)}>
                <span>{it.name}</span>
                <span className="muted small">{it.info}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
