"use client";

import Link from "@/components/IntentLink";
import { useEffect, useState } from "react";
import { useMember } from "@/lib/member-client";
import { cubeApi } from "@/lib/cube/client";
import { compactCount, cubeHref, formatDuration } from "@/lib/cube/format";
import type { CubeAnalytics as Data, CubeDayRow } from "@/lib/cube/analytics-server";
import { CubeError, CubeSignIn } from "./ui";
import AdEarningsPanel, { useAdEarnings } from "@/components/analytics/AdEarningsPanel";
import type { AdEarnings } from "@/lib/ad-earnings";

// NotesCube Studio · Analytics (/cube/studio/analytics, owner, 3 Dec 2026: "both needs a comprehensive analytics"). The channel: headline
// numbers against the period before, each day by one measure at a time, where views come from, members against guests, the videos that
// did best, subscribers gained and lost, gifts, and Lives on NotesCube. One video (?video=<id>): its numbers, its days, its sources and
// how much of it viewers watched (retention, in 5% steps). Ad share (Adams, 19 Dec 2026): the sponsored breaks shown on each video and the
// estimated ad share, from the same panel as every other product (components/analytics/AdEarningsPanel.tsx, lib/ad-earnings.ts). All from cubeStats and cubeVideoStats (lib/cube/analytics-server.ts). One hue
// on the dark page, a hover readout on every chart, a table for each.
const GOLD = "#d8b45a";
const n0 = (v: number) => Math.round(v).toLocaleString("en-NG");
const naira = (k: number) => `₦${(k / 100).toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
const hours = (min: number) => (min >= 600 ? `${n0(min / 60)} h` : min >= 60 ? `${(min / 60).toFixed(1)} h` : `${n0(min)} min`);
const dayLabel = (k: string) => new Date(`${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const change = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

type Metric = "views" | "watchMin" | "subs" | "likes" | "comments" | "giftKobo";
const METRICS: { id: Metric; label: string; fmt: (v: number) => string; of: (r: CubeDayRow) => number }[] = [
  { id: "views", label: "Views", fmt: n0, of: (r) => r.views },
  { id: "watchMin", label: "Watch time", fmt: (v) => hours(v), of: (r) => r.watchMin },
  { id: "subs", label: "Net subscribers", fmt: (v) => (v > 0 ? `+${n0(v)}` : n0(v)), of: (r) => r.subs - r.unsubs },
  { id: "likes", label: "Likes", fmt: n0, of: (r) => r.likes },
  { id: "comments", label: "Comments", fmt: n0, of: (r) => r.comments },
  { id: "giftKobo", label: "Gifts", fmt: naira, of: (r) => r.giftKobo },
];
const PERIODS = [7, 28, 90, 365];

export default function CubeAnalytics({ video }: { video: string }) {
  const { user } = useMember();
  const [days, setDays] = useState(28);
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const ads = useAdEarnings("cube", days, !!user);
  useEffect(() => {
    if (!user) return;
    setD(null); setError("");
    cubeApi<Data>(`/api/cube/studio/analytics?days=${days}${video ? `&video=${encodeURIComponent(video)}` : ""}`, { signedIn: true }).then(setD).catch((e: Error) => setError(e.message));
  }, [user, days, video, tick]);
  if (user === null) return <CubeSignIn icon="studio" title="NotesCube Analytics">Sign in to see how your videos are doing.</CubeSignIn>;
  return (
    <div className="mx-auto max-w-[1200px] px-3 py-4 sm:px-6" data-cube-analytics>
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/cube/studio" className="cube-focus rounded text-[13px] text-[#aaaaaa] hover:text-white">Studio</Link>
        <span className="text-[#555]" aria-hidden>/</span>
        {video ? <Link href="/cube/studio/analytics" className="cube-focus rounded text-[13px] text-[#aaaaaa] hover:text-white">Analytics</Link> : <h1 className="text-[22px] font-bold text-white">Channel analytics</h1>}
        <div className="ml-auto flex gap-1 rounded-full border border-white/15 p-1" role="group" aria-label="Period">
          {PERIODS.map((n) => <button key={n} type="button" onClick={() => setDays(n)} aria-pressed={days === n} className={`cube-focus rounded-full px-3 py-1 text-[12px] ${days === n ? "bg-white font-semibold text-black" : "text-[#cfcfcf]"}`}>{n === 365 ? "1 year" : `${n} days`}</button>)}
        </div>
      </div>
      {error ? <div className="mt-6"><CubeError message={error} onRetry={() => setTick((t) => t + 1)} /></div>
        : !d ? <div className="mt-6 space-y-3" aria-busy="true" aria-label="Loading analytics">{[0, 1, 2].map((i) => <div key={i} className="cube-shimmer h-28 rounded-xl" />)}</div>
        : d.video ? <VideoDetail d={d} ads={ads.data} /> : <Channel d={d} ads={ads} />}
    </div>
  );
}

function Channel({ d, ads }: { d: Data; ads: { data: AdEarnings | null; error: string } }) {
  const t = d.totals;
  const adOf = new Map((ads.data?.items ?? []).map((r) => [r.id, r]));
  const net = t.subsGained - t.subsLost;
  const audience = t.members + t.guests;
  return (
    <div className="mt-5 space-y-8">
      <p className="text-[13px] text-[#9a9a9a]">{d.channel.name} · {n0(d.channel.subscribers)} subscribers · {n0(d.channel.videos)} videos · {fmtRange(d)}</p>
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Headline numbers">
        <Tile label="Views" value={n0(t.views)} delta={change(t.views, d.previous.views)} note={`${n0(d.last48h)} in the last 48 hours`} />
        <Tile label="Watch time" value={hours(t.watchMin)} delta={change(t.watchMin, d.previous.watchMin)} note={`${formatDuration(t.avgSec)} average view`} />
        <Tile label="Subscribers" value={net > 0 ? `+${n0(net)}` : n0(net)} note={`${n0(t.subsGained)} gained · ${n0(t.subsLost)} lost`} />
        <Tile label="Gifts received" value={naira(t.giftKobo)} note={`${n0(t.gifts)} gift${t.gifts === 1 ? "" : "s"} on your videos`} gold />
      </section>
      <Daily days={d.days} />
      <AdEarningsPanel data={ads.data} error={ads.error} tone="dark" items={false} title="Ad share" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Sources rows={d.sources} total={d.sources.reduce((a, s) => a + s.views, 0)} />
        <section>
          <h2 className="text-[16px] font-semibold text-white">Audience</h2>
          <p className="mt-1 text-[13px] text-[#9a9a9a]">Views by signed-in members and by guests, this period.</p>
          <div className="mt-3 rounded-xl border border-white/10 p-4">
            <div className="flex h-3 overflow-hidden rounded-full bg-white/10" role="img" aria-label={`Members ${pct(t.members, audience)}%, guests ${pct(t.guests, audience)}%`}>
              <div style={{ width: `${pct(t.members, audience)}%`, background: GOLD }} />
              <div className="border-l-2 border-[#0f0f0f]" style={{ width: `${pct(t.guests, audience)}%`, background: "rgba(216,180,90,0.35)" }} />
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-[13px]">
              <div><dt className="text-[#9a9a9a]">Members</dt><dd className="font-semibold text-white">{n0(t.members)} <span className="font-normal text-[#8f8f8f]">({pct(t.members, audience)}%)</span></dd></div>
              <div><dt className="text-[#9a9a9a]">Guests</dt><dd className="font-semibold text-white">{n0(t.guests)} <span className="font-normal text-[#8f8f8f]">({pct(t.guests, audience)}%)</span></dd></div>
              <div><dt className="text-[#9a9a9a]">Likes</dt><dd className="font-semibold text-white">{n0(t.likes)}</dd></div>
              <div><dt className="text-[#9a9a9a]">Comments</dt><dd className="font-semibold text-white">{n0(t.comments)}</dd></div>
            </dl>
          </div>
        </section>
      </div>
      <section>
        <h2 className="text-[16px] font-semibold text-white">Your videos</h2>
        <p className="mt-1 text-[13px] text-[#9a9a9a]">Most viewed this period first. Open one for its retention: how much of it viewers watch.</p>
        <div className="mt-3 overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full min-w-[860px] text-left text-[13px] text-[#d6d6d6]" data-top-videos>
            <thead className="text-[11px] uppercase tracking-wider text-[#8f8f8f]"><tr className="border-b border-white/10"><th className="p-3 font-medium">Video</th><th className="p-3 text-right font-medium">Views</th><th className="p-3 text-right font-medium">Watch time</th><th className="p-3 text-right font-medium">Avg view</th><th className="p-3 text-right font-medium">Likes</th><th className="p-3 text-right font-medium">Comments</th><th className="p-3 text-right font-medium">Ads</th><th className="p-3 text-right font-medium">Est. ad share</th><th className="p-3 text-right font-medium">All-time views</th></tr></thead>
            <tbody>
              {d.top.map((v) => (
                <tr key={v.id} className="border-b border-white/5 last:border-0 hover:bg-white/[0.03]">
                  <td className="p-2">
                    <Link href={`/cube/studio/analytics?video=${encodeURIComponent(v.id)}`} className="cube-focus flex items-center gap-3 rounded">
                      {v.thumbnail
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={v.thumbnail} alt="" className="aspect-video w-24 shrink-0 rounded-md object-cover" />
                        : <span className="aspect-video w-24 shrink-0 rounded-md bg-[#2a0f17]" />}
                      <span className="line-clamp-2 font-medium text-white">{v.title}</span>
                    </Link>
                  </td>
                  <td className="p-3 text-right tabular-nums text-white">{n0(v.views)}</td>
                  <td className="p-3 text-right tabular-nums">{hours(v.watchMin)}</td>
                  <td className="p-3 text-right tabular-nums">{formatDuration(v.avgSec)} <span className="text-[#8f8f8f]">({v.avgPct}%)</span></td>
                  <td className="p-3 text-right tabular-nums">{n0(v.likes)}</td>
                  <td className="p-3 text-right tabular-nums">{n0(v.comments)}</td>
                  <td className="p-3 text-right tabular-nums">{n0(adOf.get(v.id)?.ads ?? 0)}</td>
                  <td className="p-3 text-right tabular-nums text-[#8f8f8f]">{adEstimate(adOf.get(v.id)?.estimateKobo ?? null, ads.data)}</td>
                  <td className="p-3 text-right tabular-nums">{compactCount(v.allViews)}</td>
                </tr>
              ))}
              {!d.top.length && <tr><td colSpan={9} className="p-4 text-[#9a9a9a]">No videos yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      <section>
        <h2 className="text-[16px] font-semibold text-white">Lives on NotesCube</h2>
        {d.lives.length ? (
          <ul className="mt-3 divide-y divide-white/10 rounded-xl border border-white/10">
            {d.lives.map((l) => (
              <li key={l.id} className="flex items-center gap-3 p-3 text-[13px]">
                {l.status === "live" ? <span className="rounded bg-[#cc0000] px-1.5 py-px text-[10px] font-bold text-white">LIVE</span> : <span className="rounded bg-white/10 px-1.5 py-px text-[10px] text-[#cfcfcf]">Ended</span>}
                <span className="min-w-0 flex-1 truncate text-white">{l.title}</span>
                <span className="text-[#9a9a9a]">{new Date(l.startedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} · {l.minutes} min · peak {n0(l.peak)} watching</span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-1 text-[13px] text-[#9a9a9a]">None yet. Go live from the Studio and tick NotesCube; the replay is saved here as a video.</p>}
      </section>
      <Footnote />
    </div>
  );
}

function VideoDetail({ d, ads }: { d: Data; ads: AdEarnings | null }) {
  const v = d.video!;
  const ad = ads?.items.find((r) => r.id === v.id);
  const fixed = v.retention.findIndex((x, i) => i > 0 && x < 50);
  return (
    <div className="mt-4 space-y-8">
      <header className="flex flex-wrap items-center gap-4">
        {v.thumbnail
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={v.thumbnail} alt="" className="aspect-video w-44 rounded-lg object-cover" />
          : <span className="aspect-video w-44 rounded-lg bg-[#2a0f17]" />}
        <div className="min-w-0 flex-1">
          <p className="text-[11px] uppercase tracking-widest text-[#e8c77d]">Video analytics</p>
          <h1 className="text-[20px] font-bold leading-tight text-white">{v.title}</h1>
          <p className="mt-1 text-[13px] text-[#9a9a9a]">{formatDuration(v.durationSec)} · {v.visibility} · {compactCount(v.allViews)} views all time · {fmtRange(d)} · <Link href={cubeHref.watch(v.id)} className="text-[#e8c77d] hover:underline">Watch</Link></p>
        </div>
      </header>
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Headline numbers">
        <Tile label="Views" value={n0(v.views)} />
        <Tile label="Watch time" value={hours(v.watchMin)} />
        <Tile label="Average view" value={formatDuration(v.avgSec)} note={`${v.avgPct}% of the video`} />
        <Tile label="Likes · comments" value={`${n0(v.likes)} · ${n0(v.comments)}`} note={v.gifts ? `${n0(v.gifts)} gifts` : undefined} />
        <Tile label="Sponsored breaks shown" value={n0(ad?.ads ?? 0)} note={`${n0(ad?.allAds ?? 0)} all time, counted from 19 Dec 2026`} />
        <Tile label={ads?.share.rate != null ? "Estimated ad share" : "Ad share"} value={ad?.estimateKobo != null ? `≈ ${naira(ad.estimateKobo)}` : "Not set yet"} note={ads?.share.rate != null ? "An estimate; the real amount is in your monthly statement" : "NotesCube doesn't share ad revenue with creators yet"} gold={ad?.estimateKobo != null} />
      </section>
      <section>
        <h2 className="text-[16px] font-semibold text-white">How much of it viewers watch</h2>
        <p className="mt-1 text-[13px] text-[#9a9a9a]">Viewers still watching at each point, as a share of those who started. {fixed > 0 ? <>Half have left by {formatDuration(Math.round((fixed / 20) * v.durationSec))}: that moment is worth a look.</> : "Most viewers stay to the end."}</p>
        <Retention ret={v.retention} durationSec={v.durationSec} />
      </section>
      <Daily days={v.days} video />
      <Sources rows={v.sources} total={v.sources.reduce((a, s) => a + s.views, 0)} />
      <Footnote />
    </div>
  );
}

const adEstimate = (kobo: number | null, ads: AdEarnings | null) => (!ads ? "…" : kobo !== null ? `≈ ${naira(kobo)}` : ads.share.rate !== null ? "—" : "Not set");
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const fmtRange = (d: Data) => `${dayLabel(d.period.from.replace(/-/g, ""))} – ${dayLabel(d.period.to.replace(/-/g, ""))}`;

function Tile({ label, value, note, delta, gold }: { label: string; value: string; note?: string; delta?: number | null; gold?: boolean }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <p className="text-[12px] text-[#9a9a9a]">{label}</p>
      <p className={`mt-1 text-[26px] font-bold tabular-nums ${gold ? "text-[#e8cf8a]" : "text-white"}`}>{value}</p>
      {delta !== undefined && delta !== null && <p className={`text-[12px] font-medium ${delta >= 0 ? "text-[#a6e3b0]" : "text-[#f1b5c3]"}`}>{delta >= 0 ? "▲" : "▼"} {Math.abs(delta)}% on the period before</p>}
      {note && <p className="mt-0.5 text-[11px] leading-snug text-[#8f8f8f]">{note}</p>}
    </div>
  );
}

// Each day of the period by one measure (chips above), thin bars with a hover readout; a table of the same numbers under a toggle.
function Daily({ days, video }: { days: CubeDayRow[]; video?: boolean }) {
  const metrics = video ? METRICS.filter((x) => x.id !== "subs") : METRICS; // subscribers belong to the channel, not a video
  const [m, setM] = useState<Metric>("views");
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const meta = metrics.find((x) => x.id === m)!;
  const vals = days.map(meta.of);
  const max = Math.max(1, ...vals.map(Math.abs));
  const total = vals.reduce((a, b) => a + b, 0);
  const h = hover ?? vals.length - 1;
  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[16px] font-semibold text-white">Each day</h2>
        <p className="text-[13px] text-[#9a9a9a]">{meta.label}: <b className="text-white">{meta.fmt(total)}</b> in {days.length} days</p>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Measure">
        {metrics.map((x) => <button key={x.id} type="button" onClick={() => setM(x.id)} aria-pressed={m === x.id} className={`cube-focus rounded-full px-3 py-1 text-[12px] ${m === x.id ? "bg-white font-semibold text-black" : "border border-white/15 text-[#cfcfcf]"}`}>{x.label}</button>)}
      </div>
      <div className="mt-3 rounded-xl border border-white/10 p-4">
        <p className="h-5 text-[12px] text-[#aaaaaa]">{dayLabel(days[h].day)}: <b className="text-white">{meta.fmt(vals[h])}</b></p>
        <div className="relative mt-2 h-44" onMouseLeave={() => setHover(null)}>
          {[0.5, 1].map((g) => <div key={g} className="absolute inset-x-0 border-t border-white/[0.07]" style={{ bottom: `${g * 100}%` }} aria-hidden />)}
          <div className="absolute inset-0 flex items-end gap-[2px]">
            {vals.map((v, i) => (
              <div key={i} className="flex h-full flex-1 items-end" onMouseEnter={() => setHover(i)} title={`${dayLabel(days[i].day)}: ${meta.fmt(v)}`}>
                <div className="w-full rounded-t-[4px]" style={{ height: `${v > 0 ? Math.max(2, (v / max) * 100) : 0}%`, background: GOLD, opacity: hover === null || hover === i ? 1 : 0.45 }} />
              </div>
            ))}
          </div>
        </div>
        <div className="mt-2 flex justify-between text-[10px] text-[#777]"><span>{dayLabel(days[0].day)}</span><span>max {meta.fmt(max)}</span><span>{dayLabel(days[days.length - 1].day)}</span></div>
        <button type="button" onClick={() => setTable((x) => !x)} className="cube-focus mt-2 rounded text-[12px] text-[#e8c77d] hover:underline" aria-expanded={table}>{table ? "Hide the table" : "Show as a table"}</button>
        {table && (
          <div className="mt-2 max-h-64 overflow-auto">
            <table className="w-full text-[12px] text-[#d6d6d6]"><thead className="text-[#8f8f8f]"><tr><th className="p-1 text-left font-medium">Day</th>{metrics.map((x) => <th key={x.id} className="p-1 text-right font-medium">{x.label}</th>)}</tr></thead>
              <tbody>{[...days].reverse().map((r) => <tr key={r.day} className="border-t border-white/5"><td className="p-1">{dayLabel(r.day)}</td>{metrics.map((x) => <td key={x.id} className="p-1 text-right tabular-nums">{x.fmt(x.of(r))}</td>)}</tr>)}</tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

// Where views came from: one horizontal bar each, largest first, with the number and share beside it.
function Sources({ rows, total }: { rows: Data["sources"]; total: number }) {
  return (
    <section>
      <h2 className="text-[16px] font-semibold text-white">Where views come from</h2>
      <p className="mt-1 text-[13px] text-[#9a9a9a]">The page that sent each viewer.</p>
      <div className="mt-3 rounded-xl border border-white/10 p-4" data-sources>
        {rows.length ? (
          <ul className="space-y-2.5">
            {rows.map((s) => (
              <li key={s.source} className="text-[13px]">
                <div className="flex justify-between"><span className="text-[#d6d6d6]">{s.label}</span><span className="tabular-nums text-white">{n0(s.views)} <span className="text-[#8f8f8f]">· {pct(s.views, total)}%</span></span></div>
                <div className="mt-1 h-2 rounded-full bg-white/[0.06]"><div className="h-2 rounded-full" style={{ width: `${Math.max(2, pct(s.views, rows[0].views))}%`, background: GOLD }} /></div>
              </li>
            ))}
          </ul>
        ) : <p className="text-[13px] text-[#9a9a9a]">No views yet.</p>}
      </div>
    </section>
  );
}

// Retention: viewers still watching at each 5% of the video, as an area line with a hover readout and a time axis.
function Retention({ ret, durationSec }: { ret: number[]; durationSec: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 600, H = 180;
  const x = (i: number) => (i / (ret.length - 1)) * W, y = (v: number) => H - (Math.min(100, v) / 100) * H;
  const line = ret.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const h = hover ?? ret.length - 1;
  const at = (i: number) => formatDuration(Math.round((i / 20) * durationSec));
  return (
    <div className="mt-3 rounded-xl border border-white/10 p-4" data-retention>
      <p className="h-5 text-[12px] text-[#aaaaaa]">At {at(h)}: <b className="text-white">{ret[h]}% still watching</b></p>
      <div className="relative mt-2" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-44 w-full overflow-visible" role="img" aria-label={`Retention: ${ret.map((v, i) => `${at(i)} ${v}%`).join(", ")}`}>
          {[50, 100].map((g) => <line key={g} x1={0} x2={W} y1={y(g)} y2={y(g)} stroke="rgba(255,255,255,0.08)" vectorEffect="non-scaling-stroke" />)}
          <path d={`${line} L${W},${H} L0,${H} Z`} fill="rgba(216,180,90,0.16)" />
          <path d={line} fill="none" stroke={GOLD} strokeWidth={2} vectorEffect="non-scaling-stroke" />
          <line x1={x(h)} x2={x(h)} y1={0} y2={H} stroke="rgba(255,255,255,0.3)" vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="absolute inset-0 flex">{ret.map((_, i) => <div key={i} className="h-full flex-1" onMouseEnter={() => setHover(i)} />)}</div>
        <span className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0f0f0f]" style={{ left: `${(h / (ret.length - 1)) * 100}%`, top: `${(y(ret[h]) / H) * 100}%`, background: GOLD }} />
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-[#777]"><span>0:00</span><span>{at(10)}</span><span>{formatDuration(durationSec)}</span></div>
    </div>
  );
}

function Footnote() {
  return <p className="text-[11px] text-[#777]">A view counts once per viewer a day; your own views don&apos;t count. Watch time and retention come from signed-in members (guests aren&apos;t followed). Nothing here names a viewer.</p>;
}
