"use client";
// Admin → Live Field Reporting (docs/FIELD_REPORTING.md; sample approved by the owner on 30 Dec 2026): the Volunteer Appreciation Pack's switch,
// what's in it, its limits, who has earned it and what it would cost, and the places for Emmanuel Adams's own recordings.
import { useCallback, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import Link from "@/components/IntentLink";
import { SHOTS, secondsText, type Shot } from "@/lib/course-media";
import { courseHref, lessonHref, youtubeWatch } from "@/lib/courses";
import { lagosTime } from "@/lib/election-observers";
import { LAST_VOTE, PACK, PACK_LAST_DAY, PACK_NAME, dayText, packPhase, type CostLine, type PackPart, type PackPerson } from "@/lib/field-reporting";
import type { StaffPack } from "@/lib/field-reporting-server";
import { useAdminCall } from "@/lib/useAdminCall";

export type FieldPage = StaffPack & { cost: { pay: CostLine[]; payKobo: number; worth: CostLine[] } };
type Do = (b: Record<string, unknown>) => Promise<boolean>;

export default function FieldReportingAdmin({ user }: { user: User }) {
  const call = useAdminCall(user, "/api/admin/field-reporting");
  const [d, setD] = useState<FieldPage | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const load = useCallback(() => call().then((r) => setD(r as FieldPage)).catch((e) => setErr(e.message)), [call]);
  useEffect(() => { void load(); }, [load]);
  if (!d) return <p className="mt-6 text-sm text-slate" role={err ? "alert" : "status"}>{err || "Loading…"}</p>;
  return <FieldReportingAdminView d={d} err={err} busy={busy} run={async (b) => { setErr(""); setBusy(true); try { setD((await call(b)) as FieldPage); return true; } catch (e) { setErr(e instanceof Error ? e.message : "Something went wrong"); return false; } finally { setBusy(false); } }} />;
}

const naira = (kobo: number) => `₦${Math.round(kobo / 100).toLocaleString("en-GB")}`;
const card = "rounded-2xl border border-rule bg-card p-5";
const field = "mt-1 w-full rounded-xl border border-rule bg-card px-3 py-2.5 text-sm outline-none focus:border-crimson";
function Toggle({ on, label, disabled, change }: { on: boolean; label: string; disabled: boolean; change: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={change} className={`relative h-8 w-14 shrink-0 rounded-full transition-colors disabled:opacity-50 ${on ? "bg-emerald-700" : "bg-rule"}`}>
      <span className={`absolute left-1 top-1 h-6 w-6 rounded-full bg-white shadow transition-transform ${on ? "translate-x-6" : ""}`} />
    </button>
  );
}
const PARTS: { id: PackPart; title: string; say: string }[] = [
  { id: "gold", title: "Gold ✓", say: `${PACK.goldMonths} months, only after a passed Dojah check` },
  { id: "pro", title: "Pro", say: `${PACK.proMonths} months, ends by itself` },
  { id: "credits", title: "Bonus Credits", say: `${naira(PACK.bonusKobo)} for ${PACK.bonusDays} days` },
];

export function FieldReportingAdminView({ d, run, err, busy, now = new Date() }: { d: FieldPage; run: Do; err: string; busy: boolean; now?: Date }) {
  const s = d.settings, phase = packPhase(s, now);
  const [sure, setSure] = useState(false);
  return (
    <div className="mt-5" data-field-reporting-admin>
      <CourseLine d={d} />
      {err && <p className="mb-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{err}</p>}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <section className={card} aria-label={PACK_NAME}>
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="font-ui text-lg font-bold text-ink">{PACK_NAME}</h2>
                <p className="mt-0.5 text-sm text-slate" role="status">{!s.on ? "Off. Nobody sees it and nobody can open it." : phase === "before" ? `On. Selected volunteers see it, and can open it from ${dayText(s.opensOn)}.` : phase === "open" ? `On. It can be opened until ${dayText(s.closesOn)}.` : "On, but closed. Nobody can open one any more."}</p>
              </div>
              <Toggle on={s.on} label={PACK_NAME} disabled={busy} change={() => (s.on ? void run({ action: "settings", on: false }) : setSure(true))} />
            </div>
            {sure && !s.on && (
              <div className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                <p>Selected volunteers will see the pack at once{phase === "before" ? `, and can open it from ${dayText(s.opensOn)}` : phase === "open" ? " and can open it today" : ""}. Up to {s.most.toLocaleString("en-GB")} people, and up to {naira(d.cost.payKobo)} of our money.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={async () => { if (await run({ action: "settings", on: true })) setSure(false); }} className="btn-primary !py-2 text-sm">Switch it on</button>
                  <button type="button" onClick={() => setSure(false)} className="btn-ghost !py-2 text-sm">Not now</button>
                </div>
              </div>
            )}
          </section>
          <section className={card} aria-label="What they get">
            <h2 className="font-ui text-lg font-bold text-ink">What they get</h2>
            <ul className="mt-1 divide-y divide-rule">
              {PARTS.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-4 py-3">
                  <span className="text-sm"><b className="text-ink">{p.title}</b><span className="mt-0.5 block text-slate">{p.say}</span></span>
                  <Toggle on={s[p.id]} label={p.title} disabled={busy} change={() => void run({ action: "settings", [p.id]: !s[p.id] })} />
                </li>
              ))}
            </ul>
            <p className="text-xs text-slate">They keep the election reporter&apos;s badge too. If someone is already paying for Pro or gold, those free months wait, and start by themselves when that ends.</p>
          </section>
          <Limits key={`${s.most}|${s.opensOn}|${s.closesOn}`} d={d} run={run} busy={busy} />
          <People d={d} run={run} busy={busy} />
        </div>
        <div className="min-w-0 space-y-4">
          <section className={card} aria-label="What it costs">
            <h2 className="font-ui text-lg font-bold text-ink">What it costs if all {s.most.toLocaleString("en-GB")} earn it</h2>
            <Lines head="Money we'd really pay" lines={d.cost.pay} total={d.cost.payKobo} />
            <Lines head="What we'd normally charge" lines={d.cost.worth} />
            <p className="mt-3 text-xs text-slate">Pro&apos;s live video isn&apos;t in here: it depends on how long they stream. Check Dojah&apos;s price before you switch identity checks on.</p>
          </section>
          <Recordings d={d} run={run} busy={busy} />
        </div>
      </div>
      {d.log.length > 0 && <details className="mt-6 text-sm"><summary className="cursor-pointer text-slate">Changes ({d.log.length})</summary><ul className="mt-2 space-y-1">{d.log.map((l) => <li key={l.id} className="break-words text-slate">{lagosTime(l.at)} · {l.byEmail} · {l.what}</li>)}</ul></details>}
    </div>
  );
}

function CourseLine({ d }: { d: FieldPage }) {
  if (!d.course) return <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">The course isn&apos;t on Notes Academy yet. Add it in <Link href="/admin/academy" className="font-semibold underline">Admin → Academy</Link> under &quot;Seed courses&quot;. It arrives as a draft that you can read and publish.</p>;
  return (
    <p className="mb-4 text-sm text-slate">
      <Link href={courseHref(d.course.slug)} className="font-semibold text-crimson underline">{d.course.title}</Link> · {d.course.status === "published" ? "published" : <>a draft: only its tutors see it. <Link href={`/academy/teach/${d.course.id}`} className="font-semibold text-crimson underline">Publish it</Link></>}
    </p>
  );
}

function Limits({ d, run, busy }: { d: FieldPage; run: Do; busy: boolean }) {
  const s = d.settings;
  const [most, setMost] = useState(String(s.most)), [opensOn, setOpens] = useState(s.opensOn), [closesOn, setCloses] = useState(s.closesOn);
  const changed = most !== String(s.most) || opensOn !== s.opensOn || closesOn !== s.closesOn, early = opensOn <= LAST_VOTE;
  return (
    <section className={card} aria-label="Limits">
      <h2 className="font-ui text-lg font-bold text-ink">Limits</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-semibold text-ink">Most people<input inputMode="numeric" value={most} onChange={(e) => setMost(e.target.value)} className={field} /></label>
        <label className="text-sm font-semibold text-ink">Opens on<input type="date" value={opensOn} onChange={(e) => setOpens(e.target.value)} className={field} /></label>
        <label className="text-sm font-semibold text-ink">Closes on<input type="date" value={closesOn} max={PACK_LAST_DAY} onChange={(e) => setCloses(e.target.value)} className={field} /></label>
      </div>
      <p className={`mt-3 rounded-xl px-3 py-2.5 text-sm ${early ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}>
        {early ? <><b>That&apos;s before the last vote.</b> INEC&apos;s guidelines (a 2014 copy) tell observers not to accept gifts that might influence their work. Ask your lawyer before you save this.</> : <>INEC&apos;s guidelines (a 2014 copy) tell observers not to accept gifts that might influence their work, so it opens after the last vote. Ask your lawyer before you announce it or choose an earlier day.</>}
      </p>
      {changed && <button type="button" disabled={busy} onClick={() => void run({ action: "settings", most, opensOn, closesOn })} className="btn-primary mt-3 !py-2 text-sm">Save the limits</button>}
    </section>
  );
}

function People({ d, run, busy }: { d: FieldPage; run: Do; busy: boolean }) {
  const c = d.counts, n = (x: number) => x.toLocaleString("en-GB");
  // Passed, checked, and not recorded as having been on air: our team may know better.
  const [q, setQ] = useState("");
  const rows = d.people.filter((p) => !p.opened && (p.byHand || !p.tookPart) && (!q.trim() || `${p.name} ${p.tag ?? ""} ${p.state}`.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <section className={card} aria-label="People">
      <h2 className="font-ui text-lg font-bold text-ink">People</h2>
      <p className="mt-1 text-sm text-slate">{n(c.selected)} selected · {n(c.passed)} passed · {n(c.tookPart)} took part · {n(c.checked)} checked by Dojah · <b className="text-ink">{n(c.opened)} opened</b></p>
      {d.people.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-crimson">Someone reported but isn&apos;t counted?</summary>
          <p className="mt-2 text-slate">Going on air with the badge, or having an update shown, counts by itself. Mark anyone it missed, like a reporter who stayed hidden for safety. Check with the producers first.</p>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, tag or state" aria-label="Find someone" className={field} />
          <ul className="mt-2 divide-y divide-rule">
            {!rows.length && <li className="py-2 text-slate">Nobody to mark.</li>}
            {rows.slice(0, 40).map((p) => <Row key={p.uid} p={p} run={run} busy={busy} />)}
          </ul>
          {rows.length > 40 && <p className="mt-2 text-xs text-slate">{n(rows.length - 40)} more. Type a name to find them.</p>}
        </details>
      )}
    </section>
  );
}
function Row({ p, run, busy }: { p: PackPerson; run: Do; busy: boolean }) {
  return (
    <li className="flex items-center justify-between gap-3 py-2">
      <span className="min-w-0"><b className="text-ink">{p.name}</b><span className="block text-xs text-slate">{[p.tag, p.state, p.passed ? "passed" : "not passed yet", p.checkIns ? `${p.checkIns} check-in${p.checkIns === 1 ? "" : "s"}` : "no check-ins"].filter(Boolean).join(" · ")}</span></span>
      <button type="button" disabled={busy} onClick={() => void run({ action: "took", uid: p.uid, on: !p.byHand })} className={`shrink-0 rounded-full px-3 py-1.5 font-ui text-xs font-bold ${p.byHand ? "bg-emerald-100 text-emerald-900" : "border border-rule text-ink hover:border-crimson"}`}>{p.byHand ? "Took part ✓ Undo" : "Took part"}</button>
    </li>
  );
}

function Lines({ head, lines, total }: { head: string; lines: CostLine[]; total?: number }) {
  return (
    <table className="mt-4 w-full text-sm">
      <thead><tr className="border-b border-rule text-left text-slate"><th scope="col" className="pb-1.5 font-semibold">{head}</th><th scope="col" className="pb-1.5 text-right font-semibold">Up to</th></tr></thead>
      <tbody className="divide-y divide-rule text-ink">
        {lines.map((l) => <tr key={l.label}><td className="py-2">{l.label}</td><td className="py-2 text-right tabular-nums">{naira(l.kobo)}</td></tr>)}
        {total !== undefined && <tr className="font-bold"><td className="py-2">Total</td><td className="py-2 text-right tabular-nums">{naira(total)}</td></tr>}
      </tbody>
    </table>
  );
}

function Recordings({ d, run, busy }: { d: FieldPage; run: Do; busy: boolean }) {
  const have = d.course?.recordings ?? {}, n = SHOTS.filter((s) => have[s.id]).length;
  return (
    <section className={card} aria-label="Your recordings">
      <h2 className="font-ui text-lg font-bold text-ink">Your recordings</h2>
      <p className="mt-0.5 text-sm text-slate">Film each on your phone, put it on YouTube as unlisted, and paste the link. {n} of {SHOTS.length} added.</p>
      <ul className="mt-2 divide-y divide-rule">{SHOTS.map((s) => <ShotRow key={`${s.id}${have[s.id] ?? ""}`} s={s} id={have[s.id]} slug={d.course?.slug} run={run} busy={busy} />)}</ul>
    </section>
  );
}
function ShotRow({ s, id, slug, run, busy }: { s: Shot; id?: string; slug?: string; run: Do; busy: boolean }) {
  const [open, setOpen] = useState(false), [url, setUrl] = useState("");
  return (
    <li className="py-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0"><b className="text-ink">{s.title}</b><span className="mt-0.5 block text-slate">{secondsText(s.seconds)}. {s.where}.</span></span>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`shrink-0 rounded-full px-3 py-1.5 font-ui text-xs font-bold ${id ? "bg-emerald-100 text-emerald-900" : "bg-crimson text-white"}`}>{id ? "Added" : "Add link"}</button>
      </div>
      {open && (
        <div className="mt-3 rounded-xl bg-paper p-3">
          <p className="font-semibold text-ink">What to say, in your own words</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink">{s.say.map((x) => <li key={x}>{x}</li>)}</ul>
          {slug && <p className="mt-2 text-slate">It goes at the top of <Link href={lessonHref(slug, s.lessonId)} className="font-semibold text-crimson underline">its lesson</Link>.</p>}
          {id && <p className="mt-2"><a href={youtubeWatch(id)} target="_blank" rel="noopener noreferrer" className="font-semibold text-crimson underline">Watch the one that&apos;s there now</a></p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="YouTube link" aria-label={`YouTube link for ${s.title}`} className="min-w-0 flex-1 basis-48 rounded-xl border border-rule bg-card px-3 py-2 text-sm" />
            <button type="button" disabled={busy || !url.trim()} onClick={() => void run({ action: "recording", shot: s.id, url })} className="btn-primary !py-2 text-sm disabled:opacity-50">Save</button>
            {id && <button type="button" disabled={busy} onClick={() => void run({ action: "recording", shot: s.id, url: "" })} className="btn-ghost !py-2 text-sm">Take it out</button>}
          </div>
        </div>
      )}
    </li>
  );
}
