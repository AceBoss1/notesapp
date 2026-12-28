"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "@/components/IntentLink";
import PageHero from "@/components/PageHero";
import { useMember } from "@/lib/member-client";
import { isYearPeriod, lastDay, MONTHS, n, periodLabel, quiet, recapReady, type Recap } from "@/lib/recap";
import { drawCard } from "./draw";

const RecapVideo = dynamic(() => import("./RecapVideo"), { ssr: false });

// Your month and your year on #NotesApp (lib/recap.ts; owner, 24 Dec 2026). Only you see it until you share it.
type Data = { recap: Recap; periods: { months: string[]; years: string[] }; defaultPeriod: string; pictures?: string[] };

function Stat({ big, label, note }: { big: string; label: string; note?: string }) {
  return (
    <div className="rounded-2xl border border-rule bg-card p-4">
      <p className="font-display text-3xl font-semibold text-ink">{big}</p>
      <p className="mt-1 font-ui text-sm text-ink">{label}</p>
      {note && <p className="mt-1 text-xs text-slate">{note}</p>}
    </div>
  );
}

export default function RecapApp() {
  const { user, profile } = useMember();
  const [period, setPeriod] = useState<string | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [video, setVideo] = useState(false);

  const load = useCallback(async (p: string | null) => {
    if (!user) return;
    setLoading(true); setError("");
    try {
      const q = new URLSearchParams({ pictures: "1", ...(p ? { period: p } : {}) });
      const r = await fetch(`/api/recap?${q}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Couldn't load your recap.");
      setData(j); setPeriod(j.recap.period);
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't load your recap."); }
    finally { setLoading(false); }
  }, [user]);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("period");
    void load(p);
  }, [load]);

  async function sharePicture() {
    if (!data) return;
    const c = document.createElement("canvas");
    c.width = 1080; c.height = 1350;
    drawCard(c.getContext("2d")!, data.recap, profile?.username ?? "");
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/png"));
    if (!blob) return;
    const file = new File([blob], `notesapp-recap-${data.recap.period}.png`, { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: `My ${data.recap.label} on #NotesApp` }).catch(() => {}); return; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  }

  if (user === null) return <section className="mx-auto max-w-3xl px-4 py-24 text-center"><p className="text-slate">Sign in to see your recap.</p><Link href="/login?next=/profile/recap" className="mt-4 inline-block rounded-full bg-crimson px-5 py-2.5 font-ui text-sm font-semibold text-paper">Sign in</Link></section>;
  const r = data?.recap;
  const year = r ? isYearPeriod(r.period) : false;
  const tabs = data ? [{ id: "month", label: "Month", first: data.periods.months[0] }, { id: "year", label: "Year", first: data.periods.years[0] }] : [];
  const choices = data ? (year ? data.periods.years : data.periods.months) : [];

  return (
    <>
      <PageHero eyebrow="My account" title={r ? (year ? `Your ${r.label} on #NotesApp` : `Your ${r.label.split(" ")[0]} on #NotesApp`) : "Your recap"}>
        <p>Your views, new followers, reactions and what you published{r?.partial ? ", so far" : ""}. {r?.partial && recapReady(r.period) ? `It's ready to share, and keeps counting until the end of ${lastDay(r.period)}. ` : ""}Only you see this until you share it.</p>
      </PageHero>
      <section className="mx-auto max-w-4xl px-4 pb-16 sm:px-6">
        {data && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-full border border-rule bg-card p-1">
              {tabs.map((t) => (
                <button key={t.id} type="button" onClick={() => void load(t.first)} className={`rounded-full px-4 py-1.5 font-ui text-sm font-semibold ${(t.id === "year") === year ? "bg-crimson text-paper" : "text-ink"}`}>{t.label}</button>
              ))}
            </div>
            <select value={period ?? ""} onChange={(e) => void load(e.target.value)} aria-label={year ? "Year" : "Month"} className="rounded-full border border-rule bg-card px-3 py-2 font-ui text-sm">
              {choices.map((p) => <option key={p} value={p}>{periodLabel(p)}{p === choices[0] && !year && data.recap.partial && p === data.recap.period ? " (so far)" : ""}</option>)}
            </select>
          </div>
        )}
        {error && <p className="mt-6 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {loading && !r && <p className="mt-10 text-center text-slate">Adding up your {MONTHS[new Date().getUTCMonth()]}…</p>}
        {r && (
          <div className={loading ? "opacity-60" : ""}>
            <div className="mt-6 overflow-hidden rounded-3xl bg-gradient-to-br from-crimson to-[#4a0017] p-6 text-paper sm:p-8">
              <p className="font-mono text-[11px] uppercase tracking-eyebrow text-[#f4c66b]">{r.label}{r.partial ? " · so far" : ""}</p>
              <p className="mt-3 font-display text-5xl font-semibold sm:text-6xl">{n(r.views.total)}</p>
              <p className="mt-1 text-paper/85">views on your journals, profile, ClickIt-Na and NotesCube</p>
              {quiet(r) && <p className="mt-4 rounded-xl bg-paper/10 px-3 py-2 text-sm">A quiet {year ? "year" : "month"}. Publish something and your next recap fills up.</p>}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat big={`+${n(r.followersGained)}`} label="new followers" />
              <Stat big={n(r.reactions)} label="reactions" note="Likes on your journals, NotesCube, NotesDrama and pictures, and ClickIt-Na reactions" />
              <Stat big={n(r.published.total)} label="things published" note={`${r.published.journals} journals · ${r.published.clockit} ClickIt-Na · ${r.published.cube} NotesCube`} />
              <Stat big={n(r.followed)} label="accounts you followed" />
            </div>
            <div className="mt-3 grid grid-cols-3 gap-3 text-center">
              {[["Journals and profile", r.views.pages], ["ClickIt-Na", r.views.clockit], ["NotesCube", r.views.cube]].map(([k, v]) => (
                <div key={k as string} className="rounded-2xl bg-paper px-3 py-3"><p className="font-ui text-lg font-bold">{n(v as number)}</p><p className="text-xs text-slate">{k} views</p></div>
              ))}
            </div>
            {(r.top.length > 0 || r.bestMonth || r.topTopic) && (
              <div className="mt-6 rounded-2xl border border-rule bg-card p-5">
                <p className="font-ui text-sm font-bold">Your top {r.top.length || ""}</p>
                <ol className="mt-3 space-y-2">
                  {r.top.map((t, i) => (
                    <li key={`${t.kind}${t.id}`}>
                      <Link href={t.href} className="flex items-center gap-3 rounded-xl p-1 hover:bg-paper">
                        <span className="w-5 font-ui font-bold text-crimson">{i + 1}</span>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {t.image ? <img src={t.image} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <span className="h-12 w-12 rounded-lg bg-paper" />}
                        <span className="min-w-0 flex-1"><span className="block truncate font-ui text-sm font-semibold">{t.title}</span><span className="text-xs text-slate">{t.kind === "journal" ? "Journal" : t.kind === "clockit" ? "ClickIt-Na" : "NotesCube"} · {n(t.views)} views</span></span>
                      </Link>
                    </li>
                  ))}
                </ol>
                <p className="mt-3 text-sm text-slate">
                  {r.bestMonth && <>Best month: <b className="text-ink">{r.bestMonth}</b>{r.topTopic ? " · " : ""}</>}
                  {r.topTopic && <>Top topic: <b className="text-ink">{r.topTopic.replace(/-/g, " ")}</b></>}
                </p>
              </div>
            )}
            <div className="mt-6 grid gap-2 sm:grid-cols-2">
              <button type="button" onClick={() => setVideo(true)} className="rounded-full bg-crimson py-3.5 font-ui text-base font-semibold text-paper">Make my recap video</button>
              <button type="button" onClick={sharePicture} className="rounded-full border border-crimson py-3.5 font-ui text-base font-semibold text-crimson">Share as a picture</button>
            </div>
            <p className="mt-3 text-xs text-slate">
              Views: your journals, profile and site, store and courses, ClickIt-Na views in the {year ? "year" : "month"}, and NotesCube videos you published in it.
              New followers count those still following. Recaps start in {periodLabel("2026-01")}.
            </p>
          </div>
        )}
      </section>
      {video && r && <RecapVideo recap={r} pictures={data?.pictures ?? []} handle={profile?.username ?? ""} onClose={() => setVideo(false)} />}
    </>
  );
}
