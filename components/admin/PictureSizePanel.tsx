"use client";

import { useCallback, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { PICTURE_SIZES, PICTURE_USD_MAX, SHARP, SIZE_LABEL, gbPerHour, seatsFor, sendingNeeds, usdPerHour, type EntryState, type PictureSize, type Switches } from "@/lib/picture-size";
import type { PictureLogRow, PictureRow } from "@/lib/picture-size-server";
import type { ElectionDates } from "@/lib/election-coverage";

export type PictureView = {
  config: Switches; rows: PictureRow[]; log: PictureLogRow[];
  usual?: { height: number; kbps: number }; election?: { on: boolean; dates: ElectionDates[] };
};
const LAGOS_MS = 3_600_000;
const lagosDay = (t: number) => new Date(t + LAGOS_MS).toISOString().slice(0, 10);
// A day in Lagos: from its first minute, until its last.
const dayStart = (d: string) => { const t = Date.parse(`${d}T00:00:00.000Z`); return Number.isFinite(t) ? new Date(t - LAGOS_MS).toISOString() : ""; };
const dayEnd = (d: string) => { const t = Date.parse(`${d}T23:59:00.000Z`); return Number.isFinite(t) ? new Date(t - LAGOS_MS).toISOString() : ""; };
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Africa/Lagos" });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });
const STATE: Record<EntryState, string> = { on: "", soon: "Starts later", off: "Switched off", ended: "Dates over", used: "Hours used up" };
const cents = (usd: number) => `${(usd * 100).toLocaleString("en-GB", { maximumFractionDigits: 1 })} cents`;
const gb = (n: number) => `${n.toLocaleString("en-GB", { maximumFractionDigits: 1 })} GB`;

// Admin → Picture size (lib/picture-size.ts): the switches, the approvals and what each size uses. The sample was approved by the owner on
// 30 Dec 2026.
export default function PictureSizePanel({ user }: { user: User }) {
  const [res, setRes] = useState<PictureView | null>(null);
  const [msg, setMsg] = useState(""), [bad, setBad] = useState(false), [busy, setBusy] = useState(false);
  const call = useCallback(async (body?: Record<string, unknown>) => {
    const r = await fetch("/api/admin/picture", { ...(body ? { method: "POST", body: JSON.stringify(body) } : {}), headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" } });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Something went wrong");
    setRes((old) => ({ ...old, ...(j as PictureView) }));
  }, [user]);
  useEffect(() => { call().catch((e) => { setBad(true); setMsg(e.message); }); }, [call]);
  const act = (body: Record<string, unknown>, done: string) => {
    setBusy(true); setMsg(""); setBad(false);
    return call(body).then(() => { setMsg(done); return true; }).catch((e) => { setBad(true); setMsg(e.message); return false; }).finally(() => setBusy(false));
  };
  if (!res) return <p className="mt-6 text-sm text-slate" role={bad ? "alert" : "status"}>{msg || "Loading…"}</p>;
  return <PictureSizeView view={res} act={act} busy={busy} msg={msg} bad={bad} />;
}

const Switch = ({ on, label, hint, busy, onChange }: { on: boolean; label: string; hint: string; busy: boolean; onChange: (v: boolean) => void }) => (
  <div className="flex items-center justify-between gap-4 border-b border-rule py-3">
    <span className="min-w-0"><b className="block text-sm text-ink">{label}</b><span className="block text-sm text-slate">{hint}</span></span>
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={busy} onClick={() => onChange(!on)} className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-50 ${on ? "bg-crimson" : "bg-rule"}`}>
      <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${on ? "left-6" : "left-1"}`} />
    </button>
  </div>
);

// What the page shows, apart from fetching it (also drawn for the help pictures).
export function PictureSizeView({ view, act, busy, msg, bad }: { view: PictureView; act: (body: Record<string, unknown>, done: string) => Promise<boolean>; busy: boolean; msg: string; bad: boolean }) {
  const { config: c, rows } = view, usual = view.usual ?? { height: 480, kbps: 600 };
  const [who, setWho] = useState(""), [sizes, setSizes] = useState<PictureSize[]>(["online"]), [hours, setHours] = useState("20");
  const [from, setFrom] = useState(() => lagosDay(Date.now())), [until, setUntil] = useState(() => lagosDay(Date.now() + 2 * 86_400_000));
  const [usd, setUsd] = useState(String(c.usd));
  const field = "min-w-0 rounded border border-rule bg-card px-2 py-1.5 text-sm";
  const dates = (view.election?.dates ?? []).map((d) => `${day(d.from)} to ${day(d.until)}`).join(", and ");
  const needs = [480, 720, 1080].map((x) => sendingNeeds(x as 480 | 720 | 1080, usual.kbps));
  const uses: [string, string, string, string][] = [
    ["Who can watch it", "Everyone", "Viewers who choose it", "Approved centres and event screens"],
    ["One camera to one viewer, each hour", cents(usdPerHour(usual.kbps)), cents(usdPerHour(SHARP.online.kbps)), cents(usdPerHour(SHARP.screen.kbps))],
    ["Data that viewer uses, each hour", gb(gbPerHour(usual.kbps)), gb(gbPerHour(SHARP.online.kbps)), gb(gbPerHour(SHARP.screen.kbps))],
    ["Upload a volunteer's phone needs", ...(needs.map((n) => `${n.mbps} Mbps`) as [string, string, string])],
    ["Data that volunteer uses, each hour", ...(needs.map((n) => gb(n.gb)) as [string, string, string])],
  ];
  const again = (r: PictureRow) => { setWho(r.label); setSizes(r.sizes); setHours(String(r.hours)); setFrom(lagosDay(Date.now())); setUntil(lagosDay(Date.now() + 2 * 86_400_000)); document.getElementById("approve-who")?.focus(); };
  return (
    <div className="mt-6 space-y-8">
      <section>
        <Switch on={c.on} busy={busy} label={`Sharper picture is ${c.on ? "on" : "off"}`} hint={`Off puts every camera and viewer on ${usual.height}p within a minute or so. Nobody's live stops.`} onChange={(on) => void act({ action: "switches", on }, on ? "Sharper picture is on." : "Sharper picture is off.")} />
        <Switch on={c.election} busy={busy} label="Hosts on the election list get 720p" hint={dates ? `Only while the election dates run: ${dates}` : "Only while the election dates run"} onChange={(election) => void act({ action: "switches", election }, "Saved.")} />
      </section>

      <section>
        <h2 className="font-display text-2xl text-ink">When our side is under strain</h2>
        <form className="flex flex-wrap items-center justify-between gap-3 border-b border-rule py-3" onSubmit={(e) => { e.preventDefault(); void act({ action: "switches", usd: Number(usd) }, "Saved."); }}>
          <span className="min-w-0 flex-1 basis-72"><b className="block text-sm text-ink">Move a live&apos;s viewers to 480p when its 720p viewing costs more than</b><span className="block text-sm text-slate">{Number(usd) > 0 ? `$${Number(usd)} an hour is about ${seatsFor(Number(usd)).toLocaleString("en-GB")} people at 720p.` : "At $0 nobody in a live can choose 720p."} They go back up once a fifth of them have left.</span></span>
          <span className="flex items-center gap-2 text-sm text-slate">$ <input type="number" min={0} max={PICTURE_USD_MAX} step="0.5" value={usd} onChange={(e) => setUsd(e.target.value)} aria-label="US dollars an hour" className={`${field} w-20`} /> an hour
            <button className="btn-ghost disabled:opacity-50" disabled={busy || usd === "" || Number(usd) === c.usd}>Save</button></span>
        </form>
        <Switch on={c.recorder} busy={busy} label="Move viewers to 480p when the recorder falls behind" hint="For the election page, which the recorder makes. 720p comes back with the next recording." onChange={(recorder) => void act({ action: "switches", recorder }, "Saved.")} />
        <Switch on={c.saver} busy={busy} label="Everyone on 480p now, in every live" hint="Nobody's picture stops. Cameras, approved screens, YouTube and Facebook aren't changed." onChange={(saver) => void act({ action: "switches", saver }, saver ? "Every live's viewers go to 480p within a minute." : "720p is back.")} />
      </section>

      <section>
        <h2 className="font-display text-2xl text-ink">Approve an account</h2>
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); void act({ action: "approve", who, sizes, from: dayStart(from), until: dayEnd(until), hours: Number(hours) }, `${who.startsWith("@") ? who : `@${who}`} is approved.`).then((ok) => { if (ok) setWho(""); }); }}>
          <div className="flex flex-wrap items-center gap-2">
            <input id="approve-who" value={who} onChange={(e) => setWho(e.target.value)} placeholder="@username" aria-label="The account's username" className={`${field} flex-1 basis-48 sm:max-w-xs`} />
            {PICTURE_SIZES.map((s) => (
              <label key={s} className={`${field} flex items-center gap-2`}><input type="checkbox" checked={sizes.includes(s)} onChange={(e) => setSizes(PICTURE_SIZES.filter((x) => (x === s ? e.target.checked : sizes.includes(x))))} className="h-4 w-4 accent-crimson" />{SIZE_LABEL[s]}</label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate">
            From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="First day" className={field} />
            until <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} aria-label="Last day" className={field} />
            for at most <input type="number" min={1} max={1000} value={hours} onChange={(e) => setHours(e.target.value)} aria-label="Hours" className={`${field} w-20`} /> hours
            <button className="btn-primary disabled:opacity-50" disabled={busy || !who.trim() || !sizes.length}>Approve</button>
          </div>
          <p className="text-xs text-slate">Whole days, Lagos time. The hours are the time their lives have a camera on.</p>
        </form>
        {msg && <p className={`mt-2 text-sm ${bad ? "text-crimson" : "text-slate"}`} role={bad ? "alert" : "status"}>{msg}</p>}
      </section>

      <section>
        <h2 className="font-display text-2xl text-ink">Approved accounts</h2>
        <ul className="mt-3 divide-y divide-rule border-y border-rule">
          {!rows.length && <li className="py-3 text-sm text-slate">Nobody yet.</li>}
          {rows.map((r) => {
            const live = r.state === "on" || r.state === "soon", used = Math.min(r.hours, r.usedMs / 3_600_000);
            return (
              <li key={r.uid} className="grid gap-x-4 gap-y-2 py-3 text-sm sm:grid-cols-[1.2fr_1.6fr_1fr_1fr_auto] sm:items-center">
                <b className={`min-w-0 break-words ${live ? "text-ink" : "text-slate"}`}>{r.label}</b>
                <span className="flex flex-wrap gap-1.5">
                  {live ? r.sizes.map((s) => <span key={s} className="rounded-full bg-crimson px-2.5 py-1 font-ui text-xs font-bold text-white">{SIZE_LABEL[s]}</span>) : <span className="rounded-full bg-paper px-2.5 py-1 font-ui text-xs font-bold text-ink">Back to {usual.height}p</span>}
                </span>
                <span className="text-ink">{r.state === "soon" ? `From ${day(r.from)}` : live ? `Until ${when(r.until)}` : STATE[r.state]}</span>
                <span className="text-ink">{used.toLocaleString("en-GB", { maximumFractionDigits: 1 })} of {r.hours} hours
                  <span className="mt-1 block h-1.5 w-28 rounded-full bg-rule" aria-hidden><span className="block h-1.5 rounded-full bg-crimson" style={{ width: `${Math.min(100, (used / r.hours) * 100)}%` }} /></span></span>
                <span className="flex gap-3 sm:justify-end">
                  {live ? <button type="button" disabled={busy} onClick={() => { if (confirm(`Switch the sharper picture off for ${r.label}? A live that's on carries on at ${usual.height}p.`)) void act({ action: "off", uid: r.uid }, `Switched off for ${r.label}.`); }} className="font-semibold text-crimson disabled:opacity-50">Switch off</button>
                    : <><button type="button" onClick={() => again(r)} className="font-semibold text-crimson">Approve again</button><button type="button" disabled={busy} onClick={() => void act({ action: "remove", uid: r.uid }, `${r.label} is off the list.`)} className="text-slate disabled:opacity-50">Remove</button></>}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-sm text-slate">When the hours or the dates run out, their live carries on at {usual.height}p with the usual video minutes. It isn&apos;t cut off.</p>
      </section>

      <section>
        <h2 className="font-display text-2xl text-ink">What each size costs</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs sm:text-sm">
            <thead><tr className="border-b border-rule"><th className="py-2 pr-2 sm:pr-4"><span className="sr-only">What</span></th><th className="px-1.5 py-2 align-bottom sm:px-2 font-semibold">{usual.height}p</th><th className="px-1.5 py-2 align-bottom sm:px-2 font-semibold">720p</th><th className="px-1.5 py-2 align-bottom sm:px-2 font-semibold">1080p</th></tr></thead>
            <tbody>{uses.map(([a, b, d, e]) => <tr key={a} className="border-b border-rule"><td className="py-2 pr-2 sm:pr-4 text-ink">{a}</td><td className="px-1.5 py-2 align-top sm:px-2 text-slate">{b}</td><td className="px-1.5 py-2 align-top sm:px-2 font-semibold text-ink">{d}</td><td className="px-1.5 py-2 align-top sm:px-2 font-semibold text-ink">{e}</td></tr>)}</tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-slate">A phone at 720p sends {usual.height}p as well, and one at 1080p sends all three, so each viewer gets the size they chose. 1080p is only sent from a camera on air, while an approved screen is watching. An app&apos;s feed (Larix, DJI Fly) sends one size, so everyone who sees it gets that one. The election page&apos;s 720p doesn&apos;t use these cents: it&apos;s made once and kept as files.</p>
        <p className="mt-3 text-xs text-slate">US dollars, from Cloudflare&apos;s price of 5 cents a GB after 1,000 free GB a month, read on 30 December 2026. A camera that was already on when the account was approved needs turning off and on again.</p>
      </section>

      {view.log.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-slate">Changes ({view.log.length})</summary>
          <ul className="mt-2 space-y-1">{view.log.map((l) => <li key={l.id} className="break-words text-slate">{new Date(l.at).toLocaleString("en-GB")} · {l.byEmail}: {l.what}</li>)}</ul>
        </details>
      )}
    </div>
  );
}
