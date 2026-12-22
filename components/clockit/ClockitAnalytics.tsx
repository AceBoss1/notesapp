"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/IntentLink";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { mediaApi } from "@/lib/media-client";
import { formatNaira } from "@/lib/booking-time";
import type { ClockitStudio, StudioClockit, StudioLive } from "@/lib/clockit-analytics-server";
import { CLOCKIT_NAME, CLOCKIT_PATH, clockitAnalyticsHref, clockitHref } from "@/lib/clockit";
import { clockitProfileHref, short, trend } from "@/lib/clockit-profile";
import {
  ANALYTICS_PERIODS, ANALYTICS_TABS, ANALYTICS_TAB_LABEL, NOT_RECORDED_TEXT, shownMetrics, type AnalyticsPeriod, type AnalyticsTab, type DayBar,
} from "@/lib/clockit-analytics";
import ClockitBar from "./ClockitBar";
import { CLOCKIT_GO_LIVE_PATH } from "./ClockitLive";
import { card } from "./ClockitProfileLists";

// 👌 Your ClockIt-Na analytics (lib/clockit-analytics.ts; approved mockup 6 in docs/mockups/clockit-profile). Dark, like the profile it's
// opened from. A period (7, 28 or 60 days, each against the same length of time before) and five tabs: Overview, ClockIts, Lives,
// Followers and Earnings. Only what #NotesApp records is shown; what isn't (watch time, shares, where views came from) is said in words.
export default function ClockitAnalytics({ tab: firstTab, days: firstDays }: { tab: AnalyticsTab; days: AnalyticsPeriod }) {
  const router = useRouter();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  const [tab, setTab] = useState<AnalyticsTab>(firstTab);
  const [days, setDays] = useState<AnalyticsPeriod>(firstDays);
  const [data, setData] = useState<ClockitStudio | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!user) return;
    let on = true;
    setData(null); setErr("");
    mediaApi<ClockitStudio>(`/api/clockit/analytics?days=${days}`, { signedIn: true })
      .then((d) => on && setData(d)).catch((e) => on && setErr(e instanceof Error ? e.message : "Couldn't load your analytics."));
    return () => { on = false; };
  }, [user, days]);

  const go = (t: AnalyticsTab, d: AnalyticsPeriod = days) => {
    setTab(t); setDays(d);
    window.history.replaceState(window.history.state, "", clockitAnalyticsHref({ tab: t, days: d }));
  };
  const back = () => (window.history.length > 1 ? router.back() : router.push(CLOCKIT_PATH));
  const body = user === undefined ? <Note>Loading…</Note>
    : !user ? <Note>Sign in to see your analytics.<br /><Link href={`/login?next=${encodeURIComponent(clockitAnalyticsHref({ tab, days }))}`} className="mt-3 inline-block rounded-full bg-[#e5122f] px-5 py-2 font-ui text-sm font-bold">Sign in</Link></Note>
    : err ? <Note>{err}</Note>
    : !data ? <Note>Loading…</Note>
    : <AnalyticsBody data={data} tab={tab} onTab={(t) => go(t)} />;
  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-[#0d0a0b] text-white" data-clockit-analytics-page>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <AnalyticsTop days={days} onBack={back} onDays={(d) => go(tab, d)} />
        <AnalyticsTabs tab={tab} onTab={(t) => go(t)} />
        {body}
      </div>
      <ClockitBar onClockit={() => router.push(CLOCKIT_PATH)} here={false} />
    </div>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => <div className="px-6 py-16 text-center text-sm text-white/65">{children}</div>;

export function AnalyticsTop({ days, onBack, onDays }: { days: AnalyticsPeriod; onBack: () => void; onDays: (d: AnalyticsPeriod) => void }) {
  return (
    <div className="mx-auto flex w-full max-w-[960px] items-center gap-2 px-3 pb-1 lg:px-6 pt-[max(0.75rem,env(safe-area-inset-top))]">
      <button type="button" onClick={onBack} aria-label="Back" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-lg hover:bg-white/20">‹</button>
      <h1 className="min-w-0 flex-1 truncate text-center font-ui text-[15px] font-bold">{CLOCKIT_NAME} analytics</h1>
      <label className="relative shrink-0">
        <span className="sr-only">Period</span>
        <select value={days} onChange={(e) => onDays(Number(e.target.value) as AnalyticsPeriod)}
          className="appearance-none rounded-full bg-white/10 py-1.5 pl-3 pr-7 font-ui text-xs font-bold text-white hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-[#e8859f]">
          {ANALYTICS_PERIODS.map((d) => <option key={d} value={d} className="bg-[#1a1416]">{d} days</option>)}
        </select>
        <span aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px]">⌄</span>
      </label>
    </div>
  );
}

export function AnalyticsTabs({ tab, onTab }: { tab: AnalyticsTab; onTab: (t: AnalyticsTab) => void }) {
  return (
    <div role="tablist" aria-label="Analytics" className="sticky top-0 z-10 border-b border-[#2a2225] bg-[#0d0a0b]">
      <div className="mx-auto flex max-w-[960px] overflow-x-auto font-ui lg:px-6 text-[12px] font-bold [scrollbar-width:none] sm:text-[13px]">
        {ANALYTICS_TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => onTab(t)}
            className={`flex-1 whitespace-nowrap px-2.5 py-2.5 ${tab === t ? "border-b-2 border-white text-white" : "text-white/55 hover:text-white/80"}`}>{ANALYTICS_TAB_LABEL[t]}</button>
        ))}
      </div>
    </div>
  );
}

const Trend = ({ now, before }: { now: number; before: number }) => {
  const t = trend(now, before);
  return t ? <span className={`font-ui text-[10.5px] font-bold ${t.up ? "text-[#5fd38a]" : "text-[#ff8a8a]"}`}>{t.text}</span> : <span className="font-ui text-[10.5px] text-white/40">—</span>;
};
const Stat = ({ label, value, now, before }: { label: string; value: string; now: number; before: number }) => (
  <div className="rounded-lg bg-[#241c1f] p-2.5"><b className="block font-ui text-base font-extrabold">{value}</b><small className="block font-ui text-[11px] text-white/60">{label}</small><Trend now={now} before={before} /></div>
);
const lagos = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", ...o }).format(new Date(iso));
const dayLabel = (day: string, days: number) => lagos(`${day}T12:00:00Z`, days <= 7 ? { weekday: "short" } : { day: "numeric", month: "short" });
const plural = (n: number, one: string, many = `${one}s`) => `${short(n)} ${n === 1 ? one : many}`;

// One series of bars, a day each; hover (or focus) a bar for its day and count. A table for screen readers.
function DayBars({ bars, days, what }: { bars: DayBar[]; days: number; what: string }) {
  const max = Math.max(1, ...bars.map((b) => b.n));
  return (
    <figure className="mt-3">
      <div className="flex h-28 items-end gap-[2px]" aria-hidden>
        {bars.map((b) => (
          <div key={b.day} title={`${dayLabel(b.day, 60)}: ${b.n.toLocaleString("en-GB")} ${what}`} className="group relative flex h-full flex-1 items-end">
            <span className="block w-full rounded-t-[4px] bg-[#e8859f] group-hover:bg-[#ffb3c4]" style={{ height: `${b.n ? Math.max(3, (b.n / max) * 100) : 0}%` }} />
            {!b.n && <span className="block h-px w-full bg-white/15" />}
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between font-ui text-[10px] text-white/50"><span>{dayLabel(bars[0]?.day ?? "", days)}</span><span>{dayLabel(bars[bars.length - 1]?.day ?? "", days)}</span></div>
      <table className="sr-only"><caption>{what} a day</caption><tbody>{bars.map((b) => <tr key={b.day}><th scope="row">{b.day}</th><td>{b.n}</td></tr>)}</tbody></table>
    </figure>
  );
}

function ClockitRow({ c, username, full }: { c: StudioClockit; username: string; full?: boolean }) {
  const bits = [plural(c.views, "view"), c.watchedPct !== null ? `${c.watchedPct}% watched to the end` : "", c.remixes ? plural(c.remixes, "remix", "remixes") : ""].filter(Boolean);
  return (
    <li>
      <Link href={clockitHref({ username, start: c.id })} className="flex items-center gap-3 py-2 hover:opacity-90">
        <span className="relative h-14 w-11 shrink-0 overflow-hidden rounded-md bg-[#2b2226]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {c.cover && <img src={c.cover} alt="" className="h-full w-full object-cover" loading="lazy" />}
        </span>
        <span className="min-w-0 flex-1">
          <b className="block truncate font-ui text-[13px]">{c.caption || "A ClockIt"}</b>
          <small className="block text-[11.5px] text-white/60">{bits.join(" · ")}</small>
          {full && <small className="block text-[11px] text-white/45">{[`${plural(c.likes, "like")}`, `${plural(c.gifts, "gift")}`, `${short(c.allViews)} views ever`, lagos(c.createdAt, { day: "numeric", month: "short" })].join(" · ")}</small>}
        </span>
        {full && <Trend now={c.views} before={c.viewsBefore} />}
      </Link>
    </li>
  );
}

function LiveRow({ l }: { l: StudioLive }) {
  return (
    <li className="py-2.5">
      <p className="flex items-center gap-2"><b className="min-w-0 flex-1 truncate font-ui text-[13px]">{l.title || "Live"}</b>{l.status === "live" && <em className="rounded bg-[#e5122f] px-1.5 py-px font-ui text-[9px] font-extrabold not-italic">LIVE</em>}</p>
      <small className="block text-[11.5px] text-white/60">{lagos(l.startedAt, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {l.minutes} min</small>
      <div className="mt-1.5 grid grid-cols-3 gap-1.5 text-center">
        <span className="rounded-md bg-[#241c1f] py-1.5"><b className="block font-ui text-sm">{short(l.viewers)}</b><small className="text-[10.5px] text-white/60">Joined</small></span>
        <span className="rounded-md bg-[#241c1f] py-1.5"><b className="block font-ui text-sm">{short(l.peak)}</b><small className="text-[10.5px] text-white/60">Peak</small></span>
        <span className="rounded-md bg-[#241c1f] py-1.5"><b className="block font-ui text-sm">{short(l.gifts)}</b><small className="text-[10.5px] text-white/60">Gifts</small></span>
      </div>
      {l.war && <p className="mt-1.5 text-[12px] text-white/80">⚔️ {l.war}</p>}
      {l.replay && <Link href={l.replay.href} className="mt-1 inline-block text-[12px] font-bold text-[#e8859f]">▶ Replay · {plural(l.replay.views, "view")} ›</Link>}
    </li>
  );
}

// The tabs' contents (also drawn with sample figures for screenshots: no fetching in here).
export function AnalyticsBody({ data: d, tab, onTab }: { data: ClockitStudio; tab: AnalyticsTab; onTab: (t: AnalyticsTab) => void }) {
  const days = d.period.days;
  const vs = `against the ${days} days before`;
  const box = `${card} mx-3 mt-3 p-3 lg:mx-0`;
  const head = (text: string, more?: React.ReactNode) => <p className="flex items-center justify-between font-ui text-[13px] font-extrabold">{text}{more}</p>;
  const username = d.owner.username;
  let inner: React.ReactNode;
  if (tab === "overview") {
    const shown = shownMetrics(d.metrics);
    const top = d.clockits.filter((c) => c.views > 0).slice(0, 3);
    inner = <>
      <div className={box} data-analytics-overview>
        {head(`Last ${days} days`, <span className="font-ui text-[11px] font-normal text-white/50">{vs}</span>)}
        <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {shown.map((m) => <Stat key={m.key} label={m.label} value={m.money ? formatNaira(m.now) : m.key === "followers" ? `+${short(m.now)}` : short(m.now)} now={m.now} before={m.before} />)}
        </div>
        <p className="mt-3 font-ui text-[12px] font-bold text-white/80">Views a day</p>
        <DayBars bars={d.daily} days={days} what="views" />
        {d.dailyCapped && <p className="mt-1 text-[11px] text-white/50">The chart is drawn from your first few thousand views in this period; the totals count them all.</p>}
      </div>
      <div className={box}>
        {head("Top ClockIts", <button type="button" onClick={() => onTab("clockits")} className="text-xs text-[#e8859f]">All ›</button>)}
        {top.length ? <ul className="mt-1 divide-y divide-[#2a2225]">{top.map((c) => <ClockitRow key={c.id} c={c} username={username} />)}</ul>
          : <p className="mt-2 text-xs text-white/60">No views on your ClockIts in the last {days} days yet.</p>}
      </div>
      <p className="mx-3 mt-3 text-[11.5px] leading-snug text-white/50 lg:mx-0" data-analytics-omitted>{NOT_RECORDED_TEXT}</p>
    </>;
  } else if (tab === "clockits") {
    inner = <div className={box}>
      {head(`Your ClockIts · last ${days} days`)}
      {d.clockits.length ? <ul className="mt-1 divide-y divide-[#2a2225]">{d.clockits.map((c) => <ClockitRow key={c.id} c={c} username={username} full />)}</ul>
        : <p className="mt-2 text-xs text-white/60">You haven&apos;t made a ClockIt yet. <Link href="/clockit/create" className="text-[#e8859f] underline">Make one</Link></p>}
      {d.clockitCount > d.clockits.length && <p className="mt-2 text-[11px] text-white/50">Your newest and most viewed {d.clockits.length} of {d.clockitCount} ClockIts.</p>}
      <p className="mt-2 text-[11px] text-white/50">Views, likes and remixes are from the period; % watched to the end is of the period&apos;s viewers. The arrow compares views {vs}.</p>
    </div>;
  } else if (tab === "lives") {
    inner = <div className={box}>
      {head(`Your lives · last ${days} days`)}
      {d.lives.length ? <ul className="mt-1 divide-y divide-[#2a2225]">{d.lives.map((l) => <LiveRow key={l.id} l={l} />)}</ul>
        : <p className="mt-2 text-xs text-white/60">No lives in the last {days} days. <Link href={CLOCKIT_GO_LIVE_PATH} className="text-[#e8859f] underline">Go live</Link></p>}
      {d.lives.length > 0 && <p className="mt-2 text-[11px] text-white/50">Joined: everyone who came in. War results are the last round of each live.</p>}
    </div>;
  } else if (tab === "followers") {
    inner = <div className={box}>
      {head("Followers")}
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <div className="rounded-lg bg-[#241c1f] p-2.5"><b className="block font-ui text-base font-extrabold">{d.followers.total.toLocaleString("en-GB")}</b><small className="block font-ui text-[11px] text-white/60">Followers now</small></div>
        <Stat label={`New in ${days} days`} value={`+${short(d.followers.added.now)}`} now={d.followers.added.now} before={d.followers.added.before} />
      </div>
      <p className="mt-3 font-ui text-[12px] font-bold text-white/80">New followers a day</p>
      <DayBars bars={d.followers.daily} days={days} what="new followers" />
      <p className="mt-2 text-[11px] text-white/50">New follows only: when someone unfollows, the follow is gone, so unfollows aren&apos;t counted here. <Link href={clockitProfileHref(username, { view: "followers" })} className="text-[#e8859f] underline">See your followers</Link></p>
    </div>;
  } else {
    const e = d.earnings;
    inner = <div className={box} data-analytics-earnings>
      {head(`Earnings · last ${days} days`)}
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <Stat label="Gifts earned" value={formatNaira(e.giftsKobo.now)} now={e.giftsKobo.now} before={e.giftsKobo.before} />
        {e.subscriptionsKobo && <Stat label="Subscriptions" value={formatNaira(e.subscriptionsKobo.now)} now={e.subscriptionsKobo.now} before={e.subscriptionsKobo.before} />}
      </div>
      <p className="mt-2 text-[11.5px] leading-snug text-white/60">Your share after #NotesApp&apos;s commission, from everywhere on #NotesApp (ClockIts, lives and your profile). Refunded gifts are left out.{e.subscriptionsKobo ? "" : " No subscriptions in these periods."}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href={e.withdrawHref} className="rounded-full bg-[#e5122f] px-4 py-2 font-ui text-[13px] font-bold hover:bg-[#c90f28]">Withdraw gifts ›</Link>
        <Link href={e.payoutsHref} className="rounded-full bg-white/10 px-4 py-2 font-ui text-[13px] font-bold hover:bg-white/20">Rates &amp; payouts ›</Link>
      </div>
      <p className="mt-2 text-[11px] text-white/50">Withdraw opens Gifts on your #NotesApp profile, the same wallet as the rest of #NotesApp. Subscriptions are paid to the bank account under Rates &amp; payouts.</p>
    </div>;
  }
  return <div className="mx-auto w-full max-w-[960px] pb-8 lg:px-6" data-analytics-tab={tab}>{inner}</div>;
}
