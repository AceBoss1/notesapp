"use client";
import Link from "@/components/IntentLink";
import { useEffect, useMemo, useState } from "react";
import { useDramaHref } from "./links";
import { useAuthUser, jobsApi } from "@/components/jobs/useAuthUser";
import type { DramaAnalytics as Data, DramaOverviewRow } from "@/lib/drama-server";
import AdEarningsPanel, { useAdEarnings } from "@/components/analytics/AdEarningsPanel";

// NotesDrama analytics for the creator (owner, 3 Dec 2026: "both needs a comprehensive analytics"). One series: the headline numbers,
// each day, how far viewers get episode by episode (where they drop off), each part's unlocks by ads and by paying, and the money. All
// from dramaStats/{seriesId} (lib/drama-server.ts dramaAnalytics). One hue on the dark page; every chart has a table under it.
const GOLD = "#d8b45a";
const naira = (k: number) => `₦${(k / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
const n0 = (v: number) => v.toLocaleString("en-NG");
const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

type Metric = "plays" | "people" | "completes" | "unlocks" | "adViews" | "earnedKobo";
const METRICS: { id: Metric; label: string; fmt: (v: number) => string }[] = [
  { id: "plays", label: "Episode plays", fmt: n0 }, { id: "people", label: "New viewers", fmt: n0 }, { id: "completes", label: "Episodes finished", fmt: n0 },
  { id: "unlocks", label: "Unlocks", fmt: n0 }, { id: "adViews", label: "Unlock ads", fmt: n0 }, { id: "earnedKobo", label: "Earned", fmt: naira },
];

export default function DramaAnalytics({ id }: { id: string }) {
  const href = useDramaHref();
  const user = useAuthUser();
  const [days, setDays] = useState(30);
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!user) return;
    setD(null);
    jobsApi<Data>(user, `/api/drama?id=${encodeURIComponent(id)}&analytics=1&days=${days}`).then(setD).catch((e: Error) => setError(e.message));
  }, [user, id, days]);
  if (user === undefined) return <p className="text-sm text-white/60">Loading…</p>;
  if (!user) return <p className="text-white/80"><Link href={`/login?next=/drama/studio/${id}/analytics`} className="text-[#d8b45a] underline">Sign in</Link> to see your analytics.</p>;
  if (error) return <p className="text-sm text-red-300">{error}</p>;
  if (!d) return <p className="text-sm text-white/60">Loading analytics…</p>;
  const t = d.totals;
  const periodUnlocks = d.days.reduce((a, x) => a + x.unlocks, 0);
  return (
    <div className="space-y-8" data-drama-analytics>
      <header className="flex items-center gap-4">
        {d.series.cover
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={d.series.cover} alt="" className="h-20 w-14 shrink-0 rounded-lg object-cover" />
          : <div className="h-20 w-14 shrink-0 rounded-lg bg-[#3a0d0d]" />}
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-widest text-[#d8b45a]">Analytics</p>
          <h1 className="truncate text-2xl font-bold text-white">{d.series.title}</h1>
          <p className="text-sm text-white/55">{d.series.status === "published" ? "Published" : "Draft"} · {d.series.episodes} episodes · {naira(d.series.episodeKobo)} an episode</p>
        </div>
        <div className="flex shrink-0 gap-1 rounded-full border border-white/15 p-1" role="group" aria-label="Period">
          {[7, 30, 90].map((n) => <button key={n} type="button" onClick={() => setDays(n)} aria-pressed={days === n} className={`rounded-full px-3 py-1 text-xs ${days === n ? "bg-white font-semibold text-black" : "text-white/70"}`}>{n}d</button>)}
        </div>
      </header>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Headline numbers">
        <Tile label="Viewers" value={n0(t.people)} note={`${n0(t.opens)} opened the series · ${d.rates.openToPlay}% started watching`} />
        <Tile label="Episode plays" value={n0(t.plays)} note={`${d.rates.avgEpisodes} episodes a viewer on average`} />
        <Tile label="Finished the series" value={`${d.rates.completion}%`} note={`${n0(d.episodes[d.episodes.length - 1]?.completes ?? 0)} viewers reached the last episode`} />
        <Tile label="Unlocks" value={n0(t.adUnlocks + t.paidEpisodes + t.paidParts)} note={`${d.rates.adUnlockShare}% of unlocked episodes by ads · ${n0(periodUnlocks)} in ${days} days`} />
        <Tile label="Paying viewers" value={n0(t.buyers)} note={`${d.rates.buyerRate}% of viewers paid to unlock`} />
        <Tile label="Earned from unlocks" value={naira(t.earnedKobo)} note={`${n0(d.earnings.sales)} sale${d.earnings.sales === 1 ? "" : "s"} · 60% is yours`} gold />
      </section>

      <DailyChart d={d} />

      <section>
        <h2 className="text-lg font-semibold text-white">Where viewers drop off</h2>
        <p className="mt-1 text-sm text-white/55">Viewers who started each episode, as a share of episode 1. {d.biggestDrop ? <>The biggest drop is from episode {d.biggestDrop.from} to {d.biggestDrop.to} ({n0(d.biggestDrop.lost)} fewer viewers): a stronger hook at the end of episode {d.biggestDrop.from} keeps more of them.</> : "No drop-off yet."}</p>
        <Retention d={d} />
      </section>

      <section>
        <h2 className="text-lg font-semibold text-white">Parts and unlocks</h2>
        <p className="mt-1 text-sm text-white/55">Part 1 is free; each later part takes more ads an episode, or a payment.</p>
        <div className="mt-3 overflow-x-auto rounded-2xl border border-white/10">
          <table className="w-full min-w-[520px] text-left text-sm text-white/80">
            <thead className="text-[11px] uppercase tracking-wider text-white/45"><tr className="border-b border-white/10"><th className="p-3 font-medium">Part</th><th className="p-3 font-medium">Episodes</th><th className="p-3 font-medium">To unlock</th><th className="p-3 text-right font-medium">Reached</th><th className="p-3 text-right font-medium">By ads</th><th className="p-3 text-right font-medium">Paid</th></tr></thead>
            <tbody>
              {d.parts.map((p) => (
                <tr key={p.part} className="border-b border-white/5 last:border-0">
                  <td className="p-3 font-semibold text-white">{p.part + 1}</td>
                  <td className="p-3">{p.from}{p.to > p.from ? `–${p.to}` : ""}</td>
                  <td className="p-3">{p.part === 0 ? "Free" : `${p.ads} ad${p.ads === 1 ? "" : "s"} each`}</td>
                  <td className="p-3 text-right tabular-nums">{n0(p.viewers)} <span className="text-white/40">({p.reach}%)</span></td>
                  <td className="p-3 text-right tabular-nums">{n0(p.adUnlocks)}</td>
                  <td className="p-3 text-right tabular-nums">{n0(p.paid)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-white">Money</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Tile label="As NotesApp Credit" value={naira(d.earnings.creditKobo)} note="your 60% of what was paid in credit" />
          <Tile label="As Bonus Credits" value={naira(d.earnings.bonusKobo)} note="your 60% of what was paid in Bonus Credits" />
          <Tile label="Unlock ads watched" value={n0(t.adViews)} note="60% of their ad revenue is yours: the amount is set in your monthly statement" />
          <Tile label="Paid unlocks" value={n0(t.paidEpisodes + t.paidParts)} note={`${n0(t.paidEpisodes)} episodes · ${n0(t.paidParts)} parts`} />
        </div>
        <div className="mt-3 rounded-2xl border border-white/10 p-4">
          <p className="text-sm font-semibold text-white">Ad share statements</p>
          {d.earnings.adShare.length ? (
            <ul className="mt-2 space-y-1 text-sm text-white/75">
              {d.earnings.adShare.map((s) => <li key={s.month} className="flex justify-between"><span>{s.month}</span><span className="tabular-nums">{naira(s.shareKobo)} · {s.status.replace(/_/g, " ")}</span></li>)}
            </ul>
          ) : <p className="mt-1 text-sm text-white/55">None yet. Each month&apos;s statement covers the unlock ads watched on all your series, and is reviewed before it&apos;s paid.</p>}
        </div>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-white">Every episode</h2>
        <div className="mt-3 overflow-x-auto rounded-2xl border border-white/10">
          <table className="w-full min-w-[640px] text-left text-sm text-white/80" data-episode-table>
            <thead className="text-[11px] uppercase tracking-wider text-white/45"><tr className="border-b border-white/10"><th className="p-3 font-medium">Ep</th><th className="p-3 font-medium">Title</th><th className="p-3 text-right font-medium">Plays</th><th className="p-3 text-right font-medium">Viewers</th><th className="p-3 text-right font-medium">Reach</th><th className="p-3 text-right font-medium">Finished</th><th className="p-3 text-right font-medium">Ad unlocks</th><th className="p-3 text-right font-medium">Paid</th></tr></thead>
            <tbody>
              {d.episodes.map((e) => (
                <tr key={e.n} className="border-b border-white/5 last:border-0">
                  <td className="p-3 font-semibold text-white">{e.n + 1}</td>
                  <td className="max-w-[220px] truncate p-3">{e.title || "Untitled"}{e.free ? <span className="ml-2 rounded bg-white/10 px-1.5 py-px text-[10px] text-white/60">free</span> : null}</td>
                  <td className="p-3 text-right tabular-nums">{n0(e.plays)}</td>
                  <td className="p-3 text-right tabular-nums">{n0(e.viewers)}</td>
                  <td className="p-3 text-right tabular-nums">{e.reach}%</td>
                  <td className="p-3 text-right tabular-nums">{e.finish}%</td>
                  <td className="p-3 text-right tabular-nums">{n0(e.adUnlocks)}</td>
                  <td className="p-3 text-right tabular-nums">{n0(e.paid)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p className="text-xs text-white/40">Viewers are signed-in members, each counted once. Plays include guests watching part 1. Numbers update as people watch; your own views don&apos;t count. <Link href={href("/drama/studio/analytics")} className="underline">All your series</Link></p>
    </div>
  );
}

function Tile({ label, value, note, gold }: { label: string; value: string; note?: string; gold?: boolean }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <p className="text-xs text-white/55">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${gold ? "text-[#e8cf8a]" : "text-white"}`}>{value}</p>
      {note && <p className="mt-1 text-[11px] leading-snug text-white/45">{note}</p>}
    </div>
  );
}

// Each day of the period, one measure at a time (chosen above the chart), as thin bars with a hover readout.
function DailyChart({ d }: { d: Data }) {
  const [m, setM] = useState<Metric>("plays");
  const [hover, setHover] = useState<number | null>(null);
  const meta = METRICS.find((x) => x.id === m)!;
  const vals = d.days.map((x) => x[m]);
  const max = Math.max(1, ...vals);
  const total = vals.reduce((a, b) => a + b, 0);
  const h = hover ?? vals.length - 1;
  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold text-white">Each day</h2>
        <p className="text-sm text-white/55">{meta.label}: <b className="text-white">{meta.fmt(total)}</b> in {d.days.length} days</p>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Measure">
        {METRICS.map((x) => <button key={x.id} type="button" onClick={() => setM(x.id)} aria-pressed={m === x.id} className={`rounded-full px-3 py-1 text-xs ${m === x.id ? "bg-white font-semibold text-black" : "border border-white/15 text-white/70"}`}>{x.label}</button>)}
      </div>
      <div className="mt-3 rounded-2xl border border-white/10 p-4">
        <p className="h-5 text-xs text-white/60">{shortDay(d.days[h].day)}: <b className="text-white">{meta.fmt(vals[h])}</b></p>
        <div className="relative mt-2 h-40" onMouseLeave={() => setHover(null)}>
          {[0.5, 1].map((g) => <div key={g} className="absolute inset-x-0 border-t border-white/[0.07]" style={{ bottom: `${g * 100}%` }} aria-hidden />)}
          <div className="absolute inset-0 flex items-end gap-[2px]">
            {vals.map((v, i) => (
              <div key={i} className="flex h-full flex-1 cursor-default items-end" onMouseEnter={() => setHover(i)} title={`${shortDay(d.days[i].day)}: ${meta.fmt(v)}`}>
                <div className="w-full rounded-t-[4px]" style={{ height: `${v ? Math.max(2, (v / max) * 100) : 0}%`, background: GOLD, opacity: hover === null || hover === i ? 1 : 0.45 }} />
              </div>
            ))}
          </div>
        </div>
        <div className="mt-2 flex justify-between text-[10px] text-white/40"><span>{shortDay(d.days[0].day)}</span><span>max {meta.fmt(max)}</span><span>{shortDay(d.days[d.days.length - 1].day)}</span></div>
      </div>
    </section>
  );
}

// Episode by episode: viewers who started it (bar, share of episode 1), part boundaries marked, free part labelled.
function Retention({ d }: { d: Data }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...d.episodes.map((e) => e.viewers));
  const e = d.episodes[hover ?? 0];
  const starts = useMemo(() => new Set(d.parts.map((p) => p.from - 1)), [d.parts]);
  if (!d.episodes.length) return null;
  return (
    <div className="mt-3 rounded-2xl border border-white/10 p-4" data-retention>
      <p className="h-5 text-xs text-white/60">Episode {e.n + 1}{e.title ? ` · ${e.title}` : ""}: <b className="text-white">{n0(e.viewers)} viewers ({e.reach}%)</b> · {e.finish}% finished · {n0(e.adUnlocks)} by ads · {n0(e.paid)} paid</p>
      <div className="relative mt-2 h-44" onMouseLeave={() => setHover(null)}>
        <div className="absolute inset-0 flex items-end gap-[3px]">
          {d.episodes.map((x) => (
            <div key={x.n} className={`flex h-full flex-1 items-end ${starts.has(x.n) && x.n > 0 ? "border-l border-dashed border-white/15 pl-[2px]" : ""}`} onMouseEnter={() => setHover(x.n)} title={`Episode ${x.n + 1}: ${x.viewers} viewers`}>
              <div className="w-full rounded-t-[4px]" style={{ height: `${x.viewers ? Math.max(2, (x.viewers / max) * 100) : 0}%`, background: GOLD, opacity: hover === null || hover === x.n ? (x.free ? 1 : 0.85) : 0.4 }} />
            </div>
          ))}
        </div>
      </div>
      <div className="mt-2 flex gap-[3px] text-[9px] text-white/40" aria-hidden>
        {d.episodes.map((x) => <span key={x.n} className="flex-1 text-center">{d.episodes.length <= 30 || x.n % 5 === 0 ? x.n + 1 : ""}</span>)}
      </div>
      <p className="mt-2 text-[11px] text-white/45">Dashed lines mark where a new part starts.</p>
    </div>
  );
}

// All the creator's series side by side (/drama/studio/analytics).
export function DramaAnalyticsOverview() {
  const href = useDramaHref();
  const user = useAuthUser();
  const [rows, setRows] = useState<DramaOverviewRow[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { if (user) jobsApi<{ series: DramaOverviewRow[] }>(user, "/api/drama?analytics=all").then((j) => setRows(j.series)).catch((e: Error) => setError(e.message)); }, [user]);
  const ads = useAdEarnings("drama", 28, !!user); // unlock ads on each series and the estimated ad share (lib/ad-earnings.ts)
  if (user === undefined) return <p className="text-sm text-white/60">Loading…</p>;
  if (!user) return <p className="text-white/80"><Link href="/login?next=/drama/studio/analytics" className="text-[#d8b45a] underline">Sign in</Link> to see your analytics.</p>;
  if (error) return <p className="text-sm text-red-300">{error}</p>;
  if (!rows) return <p className="text-sm text-white/60">Loading analytics…</p>;
  const sum = (k: keyof DramaOverviewRow) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  return (
    <div className="space-y-6" data-drama-overview>
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label="Viewers" value={n0(sum("people"))} note={`across ${rows.length} series`} />
        <Tile label="Series opened" value={n0(sum("opens"))} />
        <Tile label="Unlocks" value={n0(sum("unlocks"))} note={`${n0(sum("adViews"))} unlock ads watched`} />
        <Tile label="Earned from unlocks" value={naira(sum("earnedKobo"))} gold />
      </section>
      <AdEarningsPanel data={ads.data} error={ads.error} tone="dark" title="Ad share, last 28 days" />
      {!rows.length ? <p className="text-sm text-white/60">No series yet.</p> : (
        <ul className="divide-y divide-white/10 rounded-2xl border border-white/10">
          {rows.map((r) => {
            const max = Math.max(1, ...r.last7);
            return (
              <li key={r.id}>
                <Link href={href(`/drama/studio/${r.id}/analytics`)} className="flex items-center gap-3 p-3 hover:bg-white/[0.03]">
                  {r.cover
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={r.cover} alt="" className="h-14 w-10 rounded-lg object-cover" />
                    : <div className="h-14 w-10 rounded-lg bg-[#3a0d0d]" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-white">{r.title}</p>
                    <p className="text-xs text-white/50">{r.status === "published" ? "Published" : "Draft"} · {r.episodes} ep · {n0(r.people)} viewers · {n0(r.completes)} finished · {n0(r.unlocks)} unlocks · {naira(r.earnedKobo)}</p>
                  </div>
                  <div className="flex h-8 w-20 shrink-0 items-end gap-[2px]" title="Episode plays, last 7 days" aria-label={`Plays in the last 7 days: ${r.last7.join(", ")}`}>
                    {r.last7.map((v, i) => <div key={i} className="flex-1 rounded-t-[2px]" style={{ height: `${v ? Math.max(8, (v / max) * 100) : 4}%`, background: v ? GOLD : "rgba(255,255,255,0.12)" }} />)}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
