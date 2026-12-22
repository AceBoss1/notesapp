"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/IntentLink";
import { useAuthUser, jobsApi } from "@/components/jobs/useAuthUser";
import { formatNaira } from "@/lib/booking-time";
import { short, trend } from "@/lib/clockit-profile";
import type { DramaCreatorAnalytics as Data, DramaEpisodeStat, DramaSeriesStat } from "@/lib/drama-analytics-server";
import {
  DRAMA_ANALYTICS_TABS, DRAMA_ANALYTICS_TAB_LABEL, DRAMA_PERIODS, dramaAnalyticsHref, dramaProfileHref, episodeHref,
  type DayBar, type DramaAnalyticsTab, type DramaPeriod,
} from "@/lib/drama-profile";
import { useDramaHref, useOffDramaHref } from "./links";
import { dcard } from "./DramaProfileLists";

// Your NotesDrama analytics (/drama/analytics; lib/drama-analytics-server.ts), opened from 📊 Analytics on your own profile. In the tabbed
// style of ClockIt-Na's analytics, in NotesDrama's gold: a period (7, 28 or 60 days, each against the same length of time before) and five
// tabs: Overview, Series, Episodes, Audience and Earnings. Only figures NotesApp records; what isn't recorded is said in words. Each
// series' own deep page (where viewers drop off, parts and unlocks, ad share statements) stays at /drama/studio/<id>/analytics.
export default function DramaCreatorAnalytics({ tab: firstTab, days: firstDays }: { tab: DramaAnalyticsTab; days: DramaPeriod }) {
  const router = useRouter();
  const href = useDramaHref();
  const user = useAuthUser();
  const [tab, setTab] = useState<DramaAnalyticsTab>(firstTab);
  const [days, setDays] = useState<DramaPeriod>(firstDays);
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!user) return;
    let on = true;
    setData(null); setErr("");
    jobsApi<Data>(user, `/api/drama/analytics?days=${days}`).then((d) => on && setData(d)).catch((e: Error) => on && setErr(e.message || "Couldn't load your analytics."));
    return () => { on = false; };
  }, [user, days]);

  const go = (t: DramaAnalyticsTab, d: DramaPeriod = days) => {
    setTab(t); setDays(d);
    window.history.replaceState(window.history.state, "", href(dramaAnalyticsHref({ tab: t, days: d })));
  };
  const back = () => (window.history.length > 1 ? router.back() : router.push(href("/drama")));
  const body = user === undefined ? <Note>Loading…</Note>
    : !user ? <Note>Sign in to see your analytics.<br /><Link href={`/login?next=${encodeURIComponent(href(dramaAnalyticsHref({ tab, days })))}`} className="mt-3 inline-block rounded-full bg-[#9b1b1b] px-5 py-2 text-sm font-semibold">Sign in</Link></Note>
    : err ? <Note>{err}</Note>
    : !data ? <Note>Loading…</Note>
    : <DramaAnalyticsBody data={data} tab={tab} onTab={(t) => go(t)} />;
  return (
    <div className="min-h-[100dvh] bg-[#0b0505] pb-10 text-white" data-drama-analytics-page>
      <div className="mx-auto flex w-full max-w-[960px] items-center gap-2 px-3 pb-1 pt-[max(0.75rem,env(safe-area-inset-top))] lg:px-6">
        <button type="button" onClick={back} aria-label="Back" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-lg hover:bg-white/20">‹</button>
        <h1 className="min-w-0 flex-1 truncate text-center text-[15px] font-semibold">Notes<span className="text-[#e2463f]">Drama</span> analytics</h1>
        <label className="relative shrink-0">
          <span className="sr-only">Period</span>
          <select value={days} onChange={(e) => go(tab, Number(e.target.value) as DramaPeriod)}
            className="appearance-none rounded-full border border-[#d8b45a]/50 bg-white/[0.06] py-1.5 pl-3 pr-7 text-xs font-semibold text-[#e8cf8a] focus:outline-none focus:ring-2 focus:ring-[#d8b45a]">
            {DRAMA_PERIODS.map((d) => <option key={d} value={d} className="bg-[#160b0b]">{d} days</option>)}
          </select>
          <span aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-[#e8cf8a]">⌄</span>
        </label>
      </div>
      <div role="tablist" aria-label="Analytics" className="sticky top-0 z-10 border-b border-white/10 bg-[#0b0505]">
        <div className="mx-auto flex max-w-[960px] overflow-x-auto text-[13px] font-semibold [scrollbar-width:none] lg:px-6">
          {DRAMA_ANALYTICS_TABS.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => go(t)}
              className={`flex-1 whitespace-nowrap px-3 py-2.5 ${tab === t ? "border-b-2 border-[#d8b45a] text-[#e8cf8a]" : "text-white/55 hover:text-white/80"}`}>{DRAMA_ANALYTICS_TAB_LABEL[t]}</button>
          ))}
        </div>
      </div>
      {body}
    </div>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => <div className="px-6 py-16 text-center text-sm text-white/65">{children}</div>;
const Trend = ({ now, before }: { now: number; before: number }) => {
  const t = trend(now, before);
  return t ? <span className={`text-[10.5px] font-bold ${t.up ? "text-[#5fd38a]" : "text-[#ff8a8a]"}`}>{t.text}</span> : <span className="text-[10.5px] text-white/40">—</span>;
};
const Stat = ({ label, value, now, before, gold }: { label: string; value: string; now: number; before: number; gold?: boolean }) => (
  <div className="rounded-xl bg-white/[0.05] p-2.5"><b className={`block text-base font-bold tabular-nums ${gold ? "text-[#e8cf8a]" : ""}`}>{value}</b><small className="block text-[11px] text-white/55">{label}</small><Trend now={now} before={before} /></div>
);
const lagos = (day: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", ...o }).format(new Date(`${day}T12:00:00Z`));
const dayLabel = (day: string, days: number) => (day ? lagos(day, days <= 7 ? { weekday: "short" } : { day: "numeric", month: "short" }) : "");
const plural = (n: number, one: string, many = `${one}s`) => `${short(n)} ${n === 1 ? one : many}`;

// One bar a day; hover for the day and count. A table for screen readers.
function DayBars({ bars, days, what }: { bars: DayBar[]; days: number; what: string }) {
  const max = Math.max(1, ...bars.map((b) => b.n));
  return (
    <figure className="mt-3">
      <div className="flex h-28 items-end gap-[2px]" aria-hidden>
        {bars.map((b) => (
          <div key={b.day} title={`${dayLabel(b.day, 60)}: ${b.n.toLocaleString("en-GB")} ${what}`} className="group relative flex h-full flex-1 items-end">
            {b.n ? <span className="block w-full rounded-t-[4px] bg-[#d8b45a] group-hover:bg-[#e8cf8a]" style={{ height: `${Math.max(3, (b.n / max) * 100)}%` }} /> : <span className="block h-px w-full bg-white/15" />}
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-white/45"><span>{dayLabel(bars[0]?.day ?? "", days)}</span><span>max {short(max)}</span><span>{dayLabel(bars[bars.length - 1]?.day ?? "", days)}</span></div>
      <table className="sr-only"><caption>{what} a day</caption><tbody>{bars.map((b) => <tr key={b.day}><th scope="row">{b.day}</th><td>{b.n}</td></tr>)}</tbody></table>
    </figure>
  );
}

function SeriesRow({ s, full, href }: { s: DramaSeriesStat; full?: boolean; href: (p: string) => string }) {
  const bits = [plural(s.plays.now, "play"), plural(s.people.now, "new viewer"), s.completes.now ? plural(s.completes.now, "episode finished", "episodes finished") : ""].filter(Boolean);
  return (
    <li>
      <Link href={href(`/drama/studio/${s.id}/analytics`)} className="flex items-center gap-3 py-2.5 hover:opacity-90">
        <span className="relative h-16 w-12 shrink-0 overflow-hidden rounded-lg bg-white/[0.06]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {s.cover && <img src={s.cover} alt="" className="h-full w-full object-cover" loading="lazy" />}
        </span>
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[13px]">{s.title}{s.season > 1 ? ` · Season ${s.season}` : ""}{s.status !== "published" && <em className="ml-1.5 rounded bg-white/10 px-1 py-px text-[9px] not-italic text-white/60">DRAFT</em>}</b>
          <small className="block text-[11.5px] text-white/60">{bits.join(" · ")}</small>
          {full && <small className="block text-[11px] text-white/45">{[plural(s.opens.now, "open"), plural(s.unlocks.now, "unlock"), formatNaira(s.earnedKobo.now), `${s.finishedPct}% finished the series (all time)`, plural(s.reactions, "reaction"), plural(s.comments, "comment")].join(" · ")}</small>}
        </span>
        <Trend now={s.plays.now} before={s.plays.before} />
      </Link>
    </li>
  );
}

function EpisodeTable({ rows, href }: { rows: DramaEpisodeStat[]; href: (p: string) => string }) {
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[620px] text-left text-[12.5px] text-white/80" data-episode-table>
        <thead className="text-[10.5px] uppercase tracking-wider text-white/45"><tr className="border-b border-white/10">
          <th className="py-2 pr-2 font-medium">Episode</th><th className="px-2 py-2 text-right font-medium">Plays</th><th className="px-2 py-2 text-right font-medium">Viewers</th>
          <th className="px-2 py-2 text-right font-medium">Reach</th><th className="px-2 py-2 text-right font-medium">Finished</th><th className="px-2 py-2 text-right font-medium">Unlocks</th>
          <th className="px-2 py-2 text-right font-medium">Reactions</th><th className="py-2 pl-2 text-right font-medium">Comments</th>
        </tr></thead>
        <tbody>
          {rows.map((e) => (
            <tr key={`${e.seriesId}-${e.ep}`} className="border-b border-white/[0.05] last:border-0">
              <td className="max-w-[220px] py-2 pr-2"><Link href={href(episodeHref(e.seriesId, e.ep))} className="block truncate hover:underline"><b className="text-white">{e.ep}</b> · {e.title}</Link></td>
              <td className="px-2 py-2 text-right tabular-nums">{short(e.plays)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{short(e.viewers)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{e.reachPct}%</td>
              <td className="px-2 py-2 text-right tabular-nums">{e.finishPct}%</td>
              <td className="px-2 py-2 text-right tabular-nums">{short(e.adUnlocks + e.paid)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{short(e.reactions)}</td>
              <td className="py-2 pl-2 text-right tabular-nums">{short(e.comments)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// The tabs' contents (no fetching in here).
export function DramaAnalyticsBody({ data: d, tab, onTab }: { data: Data; tab: DramaAnalyticsTab; onTab: (t: DramaAnalyticsTab) => void }) {
  const href = useDramaHref();
  const off = useOffDramaHref();
  const days = d.period.days;
  const vs = `against the ${days} days before`;
  const box = `${dcard} mx-3 mt-3 p-3 lg:mx-0`;
  const head = (text: string, more?: React.ReactNode) => <p className="flex items-center justify-between text-[13px] font-bold">{text}{more}</p>;
  const m = (key: string) => d.metrics.find((x) => x.key === key)!;
  let inner: React.ReactNode;
  if (tab === "overview") {
    const top = d.series.filter((s) => s.plays.now > 0).slice(0, 3);
    inner = <>
      <div className={box} data-analytics-overview>
        {head(`Last ${days} days`, <span className="text-[11px] font-normal text-white/50">{vs}</span>)}
        <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {d.metrics.map((x) => <Stat key={x.key} label={x.label} value={x.money ? formatNaira(x.now) : x.key === "followers" ? `+${short(x.now)}` : short(x.now)} now={x.now} before={x.before} gold={x.money} />)}
        </div>
        <p className="mt-3 text-[12px] font-semibold text-white/80">Episode plays a day</p>
        <DayBars bars={d.daily.plays} days={days} what="plays" />
      </div>
      <div className={box}>
        {head("Top series", <button type="button" onClick={() => onTab("series")} className="text-xs text-[#e8cf8a]">All ›</button>)}
        {top.length ? <ul className="mt-1 divide-y divide-white/[0.06]">{top.map((s) => <SeriesRow key={s.id} s={s} href={href} />)}</ul>
          : <p className="mt-2 text-xs text-white/60">No plays on your series in the last {days} days yet.</p>}
      </div>
      <p className="mx-3 mt-3 text-[11.5px] leading-snug text-white/50 lg:mx-0" data-analytics-omitted>{d.notRecorded}</p>
    </>;
  } else if (tab === "series") {
    inner = <div className={box}>
      {head(`Your series · last ${days} days`)}
      {d.series.length ? <ul className="mt-1 divide-y divide-white/[0.06]">{d.series.map((s) => <SeriesRow key={s.id} s={s} full href={href} />)}</ul>
        : <p className="mt-2 text-xs text-white/60">You haven&apos;t made a series yet. <Link href={href("/drama/studio")} className="text-[#e8cf8a] underline">＋ New series</Link></p>}
      {d.seriesCapped && <p className="mt-2 text-[11px] text-white/50">Your newest {d.series.length} of {d.seriesCount} series.</p>}
      <p className="mt-2 text-[11px] text-white/50">Plays, viewers, opens, unlocks and earnings are from the period; the arrow compares plays {vs}. Open one for where viewers drop off, its parts and its ad share.</p>
    </div>;
  } else if (tab === "episodes") {
    const bySeries = d.series.map((s) => ({ s, rows: d.episodes.filter((e) => e.seriesId === s.id) })).filter((x) => x.rows.length);
    inner = <>
      {bySeries.length ? bySeries.map(({ s, rows }) => (
        <div key={s.id} className={box}>
          {head(`${s.title}${s.season > 1 ? ` · Season ${s.season}` : ""}`, <Link href={href(`/drama/studio/${s.id}/analytics`)} className="text-xs text-[#e8cf8a]">Details ›</Link>)}
          <EpisodeTable rows={rows} href={href} />
        </div>
      )) : <div className={box}><p className="text-xs text-white/60">No episodes yet.</p></div>}
      <p className="mx-3 mt-3 text-[11.5px] leading-snug text-white/50 lg:mx-0">Episode figures are all time: NotesDrama counts each episode as a whole, not day by day. Reach is the share of episode 1&apos;s viewers who started it; finished is the share of its viewers who reached its end.</p>
    </>;
  } else if (tab === "audience") {
    const r = m("reactions"), c = m("comments");
    inner = <>
      <div className={box}>
        {head("Followers")}
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <div className="rounded-xl bg-white/[0.05] p-2.5"><b className="block text-base font-bold">{d.followers.total.toLocaleString("en-GB")}</b><small className="block text-[11px] text-white/55">Followers now</small></div>
          <Stat label={`New in ${days} days`} value={`+${short(d.followers.added.now)}`} now={d.followers.added.now} before={d.followers.added.before} />
        </div>
        <p className="mt-3 text-[12px] font-semibold text-white/80">New followers a day</p>
        <DayBars bars={d.followers.daily} days={days} what="new followers" />
        <p className="mt-2 text-[11px] text-white/50">New follows only: when someone unfollows, the follow is gone, so unfollows aren&apos;t counted here.{d.followers.dailyCapped ? " The chart is drawn from the first few thousand." : ""} <Link href={href(dramaProfileHref(d.owner.username, { view: "followers" }))} className="text-[#e8cf8a] underline">See your followers</Link></p>
      </div>
      <div className={box}>
        {head("Viewers, reactions and comments")}
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          <Stat label="New viewers" value={short(m("people").now)} now={m("people").now} before={m("people").before} />
          <Stat label="Reactions" value={short(r.now)} now={r.now} before={r.before} />
          <Stat label="Comments" value={short(c.now)} now={c.now} before={c.before} />
        </div>
        <p className="mt-3 text-[12px] font-semibold text-white/80">New viewers a day</p>
        <DayBars bars={d.daily.people} days={days} what="new viewers" />
        <p className="mt-2 text-[11px] text-white/50">Reactions given or changed, and comments written, in the period{d.engagement.pagesCounted < d.engagement.pagesAll ? `, on your ${d.engagement.pagesCounted} most reacted pages of ${d.engagement.pagesAll}` : ""}. A page is a series&apos; cover page or one episode.</p>
      </div>
    </>;
  } else {
    const e = d.earnings;
    inner = <div className={box} data-analytics-earnings>
      {head(`Earnings · last ${days} days`)}
      <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        <Stat label="Earned from unlocks" value={formatNaira(e.unlocksKobo.now)} now={e.unlocksKobo.now} before={e.unlocksKobo.before} gold />
        <Stat label="Gifts earned" value={formatNaira(e.giftsKobo.now)} now={e.giftsKobo.now} before={e.giftsKobo.before} gold />
        <Stat label="Paid unlocks" value={short(e.paidUnlocks.now)} now={e.paidUnlocks.now} before={e.paidUnlocks.before} />
        <Stat label="Unlock ads watched" value={short(e.adViews.now)} now={e.adViews.now} before={e.adViews.before} />
      </div>
      <p className="mt-2 text-[11.5px] leading-snug text-white/60">Earned from unlocks is your share of what viewers paid to unlock episodes. Gifts earned is your share after #NotesApp&apos;s commission, from everywhere on #NotesApp; refunded gifts are left out. Your share of unlock ads comes in your monthly ad share statement, on each series&apos; own analytics.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a href={off("/profile/wallet")} className="rounded-full bg-[#d8b45a] px-4 py-2 text-[13px] font-semibold text-black hover:bg-[#e8cf8a]">Wallet ›</a>
        <Link href={href("/drama/studio/analytics")} className="rounded-full bg-white/10 px-4 py-2 text-[13px] font-semibold hover:bg-white/20">Ad share and every series ›</Link>
      </div>
    </div>;
  }
  return <div className="mx-auto w-full max-w-[960px] pb-8 lg:px-6" data-analytics-tab={tab}>{inner}</div>;
}
