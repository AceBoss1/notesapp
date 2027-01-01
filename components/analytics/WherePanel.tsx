"use client";

// Where people come from (lib/visit-places.ts): Admin → Where people are (counts, every level) and Me → Analytics → Where they are (shares,
// small places folded into "Other places"). Tabs pick who is counted; Countries, States / regions and Cities pick the level.
import { useEffect, useState } from "react";
import Link from "next/link";
import type { User } from "firebase/auth";
import { usersLinkFor } from "@/lib/admin-user-places";
import { TAB_LABEL, compact, type AdminTab, type MemberTab, type WhereRow, type WhereView } from "@/lib/visit-places";

type Mode = "admin" | "member";
const LEVELS = [["countries", "Countries"], ["states", "States / regions"], ["cities", "Cities"]] as const;
type LevelKey = (typeof LEVELS)[number][0];

const NOTE: Record<Mode, Record<string, string>> = {
  admin: {
    visitors: "Every counted visit (journals, profiles, events, videos and lives), estimated from the visit's internet address: country, region and city. No address or account is kept.",
    viewers: "People watching NotesCube and ClockIt-Na videos, replays and lives, estimated from each view's internet address.",
    members: "The place members saved in Your place, at every level, the parts they hide included (Admin only). Children have no place.",
    customers: "Everyone who paid an order in the period, by their saved place, or by the delivery address when they saved none.",
    engagers: "Everyone who liked, commented, replied, followed or mentioned someone in the period, by their saved place.",
  },
  member: {
    viewers: "People who viewed your profile, journals, events, videos and lives, estimated from each visit's internet address. Not your own visits.",
    followers: "Your followers, by the place they saved.",
    customers: "Everyone who paid you for an order, by their saved place, or by the delivery address's state.",
    engagers: "People who liked, commented, replied, followed or mentioned you in the period, by their saved place.",
  },
};

export default function WherePanel({ mode, user, days, as, title }: { mode: Mode; user: User | null | undefined; days: number; as?: string; title?: string }) {
  const tabs: (AdminTab | MemberTab)[] = mode === "admin" ? ["visitors", "members", "customers", "engagers", "viewers"] : ["viewers", "followers", "customers", "engagers"];
  const [tab, setTab] = useState<AdminTab | MemberTab>(tabs[0]);
  const [level, setLevel] = useState<LevelKey>(mode === "admin" ? "countries" : "states");
  const [data, setData] = useState<WhereView | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    let live = true;
    setBusy(true); setError("");
    (async () => {
      const url = mode === "admin" ? `/api/admin/places?tab=${tab}&days=${days}` : `/api/analytics/places?tab=${tab}&days=${days}${as ? `&as=${encodeURIComponent(as)}` : ""}`;
      const r = await fetch(url, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
      const j = await r.json();
      if (!live) return;
      if (!r.ok) throw new Error(j.error || "Couldn't load where people are.");
      setData(j);
    })().catch((e) => { if (live) setError(e instanceof Error ? e.message : "Couldn't load where people are."); }).finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [user, mode, tab, days, as]);

  const rows = data ? data[level] : [];
  const max = Math.max(1, ...rows.map((r) => r.n));
  const word = mode === "admin" ? (tab === "visitors" || tab === "viewers" ? "visits" : "people") : "";
  const ng = data?.countries.find((r) => r.key === "NG");
  const topCity = data?.cities.find((r) => r.key !== "other");
  const members = mode === "admin" && tab === "members"; // each place links to its members on Admin → Users

  return (
    <div className="card p-4 sm:p-5" data-where-panel={mode}>
      <p className="eyebrow text-crimson">{mode === "admin" ? "Where people are" : "Where your audience is"}</p>
      <h2 className="mt-1 font-display text-2xl text-ink">{title ?? (mode === "admin" ? "Where people come from" : "Where your audience is")}</h2>
      <p className="mt-0.5 text-sm text-slate">Last {days} days{mode === "admin" ? " · all of #NotesApp" : ""}</p>

      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Who">
        {tabs.map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} aria-pressed={tab === t}
            className={`rounded-full border px-3 py-1.5 font-ui text-[13px] font-semibold ${tab === t ? "border-crimson bg-crimson text-paper" : "border-rule bg-card text-ink hover:border-crimson"}`}>
            {t === "viewers" && mode === "admin" ? "Viewers (lives & videos)" : TAB_LABEL[t]}
          </button>
        ))}
      </div>

      {mode === "admin" && data && (
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Kpi value={compact(data.total)} label={word} />
          <Kpi value={String(data.countries.filter((r) => r.key !== "other").length + (data.countries.find((r) => r.key === "other")?.other ?? 0))} label="countries" />
          <Kpi value={`${ng ? Math.round(ng.share) : 0}%`} label="Nigeria" />
          <Kpi value={`${ng ? Math.round(100 - ng.share) : data.known ? 100 : 0}%`} label="outside Nigeria" />
        </div>
      )}

      <div className="mt-4 flex gap-5 overflow-x-auto border-b border-rule font-ui text-[13px]" role="group" aria-label="Level">
        {LEVELS.map(([k, label]) => (
          <button key={k} type="button" onClick={() => setLevel(k)} aria-pressed={level === k}
            className={`-mb-px shrink-0 border-b-[3px] py-2 ${level === k ? "border-crimson-bright font-bold text-ink" : "border-transparent text-slate hover:text-ink"}`}>{label}</button>
        ))}
      </div>

      {error ? <p className="mt-3 text-sm text-crimson" role="alert">{error}</p> : !data ? (
        <p className="mt-3 text-sm text-slate">{busy ? "Counting…" : ""}</p>
      ) : !rows.length ? (
        <p className="mt-3 text-sm text-slate" data-where-empty>
          {data.known ? `Nothing to show at this level yet${mode === "member" ? " (a place needs at least 5 people)" : ""}.` : tab === "visitors" || tab === "viewers" ? "No visits counted with a place yet. Places are counted from today." : "Nobody here has saved a place yet."}
        </p>
      ) : (
        <ul className={`mt-2 ${busy ? "opacity-60" : ""}`} data-where-rows>
          {rows.map((r) => <Row key={r.key} r={r} max={max} shares={mode === "member"} pin={level !== "countries"} href={members && r.key !== "other" ? usersLinkFor(r.key) : undefined} />)}
          {/* Places part 5: members who haven't added a place, straight to them on Admin → Users. */}
          {members && level === "countries" && data.total > data.known && (
            <Row r={{ key: "none", label: "No place yet", n: data.total - data.known, share: 0 }} max={max} shares={false} pin={false} href={usersLinkFor("none")} muted />
          )}
        </ul>
      )}

      {mode === "member" && topCity && (tab === "customers" || tab === "followers") && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rule px-3 py-2.5 text-sm">
          <span>Top city for your {TAB_LABEL[tab].toLowerCase()}: <b>{topCity.label}</b> ({Math.round(topCity.share)}%)</span>
          {/* Boost focused on it (lib/promo-place.ts): opens Boost with the place chosen. Saved-place keys are "NG~Lagos~Ikeja". */}
          <Link href={`/boost?place=${encodeURIComponent(topCity.key)}`} className="rounded-full bg-crimson px-3 py-1.5 font-ui text-xs font-bold text-paper" data-boost-place-link>Boost in {topCity.label} →</Link>
        </div>
      )}

      <p className="mt-3 rounded-xl bg-paper px-3 py-2.5 text-xs leading-relaxed text-slate">
        {NOTE[mode][tab]}{" "}
        {mode === "member"
          ? "Estimates only, shown as shares. A place with fewer than 5 people is grouped into \"Other places\", so nobody can be picked out. Teens and members who hide their place count only by country."
          : "Counts only: a place is never tied to a person here."}
      </p>
    </div>
  );
}

function Kpi({ value, label }: { value: string; label: string }) {
  return <div className="rounded-xl border border-rule p-2.5"><b className="block text-lg text-ink">{value}</b><span className="text-xs text-slate">{label}</span></div>;
}

function Row({ r, max, shares, pin, href, muted = false }: { r: WhereRow; max: number; shares: boolean; pin: boolean; href?: string; muted?: boolean }) {
  return (
    <li className={`grid items-center gap-3 py-1.5 text-sm ${href ? "grid-cols-[minmax(0,8rem)_1fr_auto_auto] sm:grid-cols-[minmax(0,11rem)_1fr_4.5rem_auto]" : "grid-cols-[minmax(0,9.5rem)_1fr_auto] sm:grid-cols-[minmax(0,11rem)_1fr_4.5rem]"}`}>
      <span className={`truncate ${muted ? "text-slate" : ""}`}>{r.key === "other" || muted ? "" : r.flag ? `${r.flag} ` : pin ? "📍 " : ""}{r.label}</span>
      <span className="h-2.5 overflow-hidden rounded-full bg-[#f1e7e2]"><i className="block h-full rounded-full bg-crimson-bright" style={{ width: `${muted ? 0 : Math.max(2, Math.round((r.n / max) * 100))}%` }} /></span>
      <span className="text-right tabular-nums text-slate">{shares ? `${Math.round(r.share)}%` : r.n.toLocaleString("en-NG")}</span>
      {href && <Link href={href} className="whitespace-nowrap font-ui text-xs font-bold text-crimson hover:underline" data-where-members-link>Members →</Link>}
    </li>
  );
}
