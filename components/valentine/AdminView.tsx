"use client";

import type { ReactNode } from "react";
import Link from "@/components/IntentLink";
import EnterForm from "@/components/valentine/EnterForm";
import RulesView from "@/components/valentine/RulesView";
<<<<<<< HEAD
import { ChallengeView, PointsView, ShowView } from "@/components/valentine/Views";
=======
import { ChallengeView, PointsView, ShowView, TeaserView } from "@/components/valentine/Views";
>>>>>>> push/valentine-visible
import { MISSING_TEXT, PRIZES, REQUEST_TEXT, naira, type PrizeId, type ValentineSettings } from "@/lib/valentine";
import type { AdminValentine, MemberRow, PrizeDoc } from "@/lib/valentine-server";
import { SAMPLE_MINE, samplePublic } from "@/lib/valentine-sample";

// Admin → Growth → Valentine challenge (lib/valentine-server.ts, app/api/admin/valentine/route.ts; docs/VALENTINE.md): the two switches,
// "This story is about me" requests, the creators and their count, the closing show, the judges' marks, and the winners and prizes. The
// previews show the public screens with made-up names before anything is switched on.
export type View = AdminValentine & { can: { review: boolean; money: boolean; settings: boolean } };
const day = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }) : "");
const DATES: { key: "opensAt" | "closesAt" | "countEndsAt" | "winnersAt" | "showAt"; label: string }[] = [
  { key: "opensAt", label: "Entries open" }, { key: "closesAt", label: "Entries close" }, { key: "countEndsAt", label: "Counting ends" }, { key: "winnersAt", label: "Winners announced" }, { key: "showAt", label: "Closing show starts" },
];
const NUMBERS: { key: keyof ValentineSettings; label: string }[] = [
  { key: "maxEntries", label: "Stories each creator can enter" }, { key: "minMembers", label: "New members needed to win on points" }, { key: "risingUnder", label: "Rising: followers under" }, { key: "returnDays", label: "Days a new member must come back" },
  { key: "thankYouPlaces", label: "Thank-you prizes" }, { key: "liveMinutes", label: "Minutes of a live to count" }, { key: "pointsWatch", label: "Points: watched" }, { key: "pointsLike", label: "Points: liked" },
  { key: "pointsComment", label: "Points: commented" }, { key: "pointsMember", label: "Points: new member" }, { key: "flagAt", label: "Bot score: flagged from" }, { key: "holdAt", label: "Bot score: held out from" },
];
// A date box works in Lagos time (UTC+1 all year), whatever the admin's own clock says.
const toBox = (iso: string) => new Date(Date.parse(iso) + 3_600_000).toISOString().slice(0, 16);
const fromBox = (v: string) => `${v}:00+01:00`;
const btn = "rounded-full border border-ink/15 px-3.5 py-1.5 font-ui text-xs font-bold text-ink hover:border-crimson hover:text-crimson disabled:opacity-50";
const main = "rounded-full bg-crimson px-4 py-2 font-ui text-sm font-bold text-white disabled:opacity-50";
const box = "mt-1 w-full rounded-lg border border-rule bg-card px-2.5 py-1.5 text-sm text-ink";
const Block = ({ id, title, sub, children }: { id: string; title: string; sub?: ReactNode; children: ReactNode }) => <section className="mt-9" aria-labelledby={id}><h2 id={id} className="font-display text-2xl text-ink">{title}</h2>{sub && <p className="mt-1 max-w-3xl text-sm text-slate">{sub}</p>}<div className="mt-3">{children}</div></section>;

<<<<<<< HEAD
export type Preview = "" | "page" | "enter" | "points" | "show" | "rules";
=======
export type Preview = "" | "teaser" | "page" | "enter" | "points" | "show" | "rules";
>>>>>>> push/valentine-visible
export type Props = {
  v: View; msg: string; busy: boolean; edit: Record<string, string>; setEdit: (f: (x: Record<string, string>) => Record<string, string>) => void; act: (body: Record<string, unknown>, done: string) => Promise<boolean>;
  members: Record<string, MemberRow[]>; openMembers: (uid: string) => void; preview: Preview; setPreview: (p: Preview) => void;
};
export default function AdminView({ v, msg, busy, edit, setEdit, act, members, openMembers, preview, setPreview }: Props) {
  const s = v.settings, can = v.can;
  const name = (uid: string) => { const e = v.entrants.find((x) => x.uid === uid); return e ? `@${e.username}` : uid; };
<<<<<<< HEAD
  const flip = (key: "shown" | "open" | "million", on: string, off: string, warnOn: string) => (
=======
  const flip = (key: "shown" | "details" | "open" | "million", on: string, off: string, warnOn: string) => (
>>>>>>> push/valentine-visible
    <button disabled={busy || !can.settings} className={s[key] ? btn : main} onClick={() => { if (window.confirm(s[key] ? `${off}?` : warnOn)) void act({ action: "settings", settings: { [key]: !s[key] } }, s[key] ? "Switched off." : "Switched on."); }}>{s[key] ? off : on}</button>
  );
  const save = () => {
    const out: Record<string, unknown> = {};
    for (const n of NUMBERS) if (edit[n.key]) out[n.key] = Number(edit[n.key]);
    for (const d of DATES) if (edit[d.key]) out[d.key] = fromBox(edit[d.key]);
    if (edit.judges !== undefined) out.judges = edit.judges.split(/[,\s]+/).filter(Boolean);
    if (Object.keys(out).length) void act({ action: "settings", settings: out }, "Saved.").then((ok) => ok && setEdit(() => ({})));
  };
  const show = (patch: Partial<ValentineSettings["show"]>, done: string) => act({ action: "settings", settings: { show: patch } }, done);
  const open = v.requests.filter((r) => r.status === "open" || r.status === "hidden");
  const named = v.prizes.filter((p) => p.status !== "cancelled");
  const reason = (q: string) => window.prompt(q, "")?.trim() || null;
  return (
    <section className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6">
      <p className="font-mono text-[11px] uppercase tracking-eyebrow text-crimson-bright">Growth</p>
      <h1 className="font-display text-3xl text-ink">Valentine challenge</h1>
<<<<<<< HEAD
      <p className="mt-1 text-sm text-slate">Pages: <strong className="text-ink">{s.shown ? "shown" : "hidden from everyone"}</strong> · Entries: <strong className="text-ink">{v.phase === "open" ? "open" : "not open"}</strong> · {v.entrants.length} creators · {v.entries.filter((e) => e.status === "in").length} stories{s.shown && <> · <Link href="/valentine" className="text-crimson underline">See the page</Link></>}</p>
      {msg && <p className="mt-3 text-sm text-crimson" role="status">{msg}</p>}

      <Block id="switches" title="The switches" sub="Keep the pages hidden until the lawyer has checked the rules and the consumer regulator has registered the promotion: showing them announces the prizes. Entries open only between the dates below.">
        <div className="card flex flex-wrap gap-3 p-5">
          {flip("shown", "Show the pages", "Hide the pages", "Show the pages to everyone? This announces the challenge and its prizes. Has the lawyer checked the rules, and is the promotion registered?")}
=======
      <p className="mt-1 text-sm text-slate">Pages: <strong className="text-ink">{!s.shown ? "hidden from everyone" : s.details ? "shown, with the prizes, dates and rules" : "only says what's coming"}</strong> · Entries: <strong className="text-ink">{v.phase === "open" ? "open" : "not open"}</strong> · {v.entrants.length} creators · {v.entries.filter((e) => e.status === "in").length} stories{s.shown && <> · <Link href="/valentine" className="text-crimson underline">See the page</Link></>}</p>
      {msg && <p className="mt-3 text-sm text-crimson" role="status">{msg}</p>}

      <Block id="switches" title="The switches" sub="The challenge page can say what's coming on its own. Keep the prizes, dates and rules off until the lawyer has checked the rules and the consumer regulator has registered the promotion: showing them announces the prizes. Entries open only between the dates below.">
        <div className="card flex flex-wrap gap-3 p-5">
          {flip("shown", "Show the page", "Hide the page", "Show everyone that the challenge is coming? No prizes, dates or rules, and nobody can enter.")}
          {flip("details", "Show the prizes, dates and rules", "Hide the prizes, dates and rules", "Show the prizes, dates and rules to everyone? This announces the promotion. Has the lawyer checked the rules, and is the promotion registered?")}
>>>>>>> push/valentine-visible
          {flip("open", "Open entries", "Close entries", "Open entries? Creators can enter between the dates below.")}
          {flip("million", "Mention the ₦1m challenge", "Stop mentioning the ₦1m challenge", "Mention the ₦1m challenge on these pages?")}
        </div>
        <details className="mt-3 card p-5">
          <summary className="cursor-pointer font-ui text-sm font-bold text-ink">Dates, numbers and judges</summary>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {DATES.map((d) => <label key={d.key} className="text-xs text-slate">{d.label} (Lagos time)<input type="datetime-local" disabled={!can.settings} value={edit[d.key] ?? toBox(s[d.key])} onChange={(e) => setEdit((x) => ({ ...x, [d.key]: e.target.value }))} className={box} /></label>)}
            {NUMBERS.map((n) => <label key={n.key} className="text-xs text-slate">{n.label}<input type="number" disabled={!can.settings} placeholder={String(s[n.key])} value={edit[n.key] ?? ""} onChange={(e) => setEdit((x) => ({ ...x, [n.key]: e.target.value }))} className={box} /></label>)}
            <label className="text-xs text-slate">Three judges (usernames)<input disabled={!can.settings} value={edit.judges ?? s.judges.join(", ")} onChange={(e) => setEdit((x) => ({ ...x, judges: e.target.value }))} className={box} /></label>
          </div>
          <button disabled={busy || !can.settings} onClick={save} className={`${main} mt-4`}>Save</button>
        </details>
      </Block>

      <Block id="previews" title="See the pages first" sub="The real screens, with made-up names and numbers. Only the team sees them here.">
        <div className="flex flex-wrap gap-2">
<<<<<<< HEAD
          {(["page", "enter", "points", "show", "rules"] as const).map((k) => <button key={k} className={preview === k ? main : btn} aria-pressed={preview === k} onClick={() => setPreview(preview === k ? "" : k)}>{{ page: "Challenge page", enter: "Entering a story", points: "Points", show: "Closing show", rules: "Rules" }[k]}</button>)}
        </div>
        {preview && (
          <div className="mt-4 overflow-hidden rounded-xl2 border border-rule bg-paper" data-preview={preview}>
=======
          {(["teaser", "page", "enter", "points", "show", "rules"] as const).map((k) => <button key={k} className={preview === k ? main : btn} aria-pressed={preview === k} onClick={() => setPreview(preview === k ? "" : k)}>{{ teaser: "Coming soon", page: "Challenge page", enter: "Entering a story", points: "Points", show: "Closing show", rules: "Rules" }[k]}</button>)}
        </div>
        {preview && (
          <div className="mt-4 overflow-hidden rounded-xl2 border border-rule bg-paper" data-preview={preview}>
            {preview === "teaser" && <TeaserView />}
>>>>>>> push/valentine-visible
            {preview === "page" && <ChallengeView p={samplePublic(s)} now={new Date(Date.parse(s.opensAt) + 7 * 86_400_000)} />}
            {preview === "show" && <ShowView p={samplePublic(s)} now={new Date(s.opensAt)} remind={<span className="btn-primary w-full !bg-crimson-bright">Remind me</span>} />}
            {preview === "rules" && <RulesView settings={s} />}
            {preview === "enter" && <div className="mx-auto max-w-lg px-5 py-7"><EnterForm m={{ ...SAMPLE_MINE, settings: s, entries: [] }} send={async () => "This is a preview, so nothing was entered."} /></div>}
            {preview === "points" && <div className="mx-auto max-w-lg px-5 py-7"><PointsView m={{ ...SAMPLE_MINE, settings: s }} link="https://naapp.tech/r/adaeze" now={new Date(Date.parse(s.countEndsAt) - 9 * 86_400_000)} /></div>}
          </div>
        )}
      </Block>

      <Block id="requests" title={`"This story is about me"${open.length ? ` (${open.length})` : ""}`} sub="Someone says a story is about them and they didn't agree. Answer each within 24 hours. Hiding takes the video off the site while you look; a live has to be ended from Lives.">
        {v.requests.length === 0 ? <p className="text-sm text-slate">No requests.</p> : (
          <ul className="space-y-3">{[...open, ...v.requests.filter((r) => !open.includes(r)).slice(-10)].map((r) => (
            <li key={r.id} className="card p-4 text-sm">
              <p className="font-semibold text-ink"><Link href={v.entries.find((e) => e.id === r.entry)?.href ?? "/valentine"} target="_blank" className="underline">{r.entryTitle}</Link> by @{r.ownerUsername} · <span className={r.status === "open" && Date.parse(r.dueAt) < Date.now() ? "text-crimson" : "text-slate"}>{REQUEST_TEXT[r.status]}{r.status === "open" ? `, answer by ${day(r.dueAt)}` : ""}</span></p>
              <p className="mt-1 whitespace-pre-wrap text-ink">{r.why}</p>
              <p className="mt-1 text-xs text-slate">{r.name}, {r.contact} · asked {day(r.at)}{r.note ? ` · ${r.note}` : ""}</p>
              {(r.status === "open" || r.status === "hidden") && can.review && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {r.status === "open" && <button disabled={busy} className={btn} onClick={() => void act({ action: "request", id: r.id, decision: "hidden" }, "Hidden while you look.")}>Hide it while we look</button>}
                  <button disabled={busy} className={btn} onClick={() => { const n = reason("Why does it stay up?"); if (n) void act({ action: "request", id: r.id, decision: "kept", note: n }, "It stays up."); }}>Keep it up</button>
                  <button disabled={busy} className={btn} onClick={() => { const n = reason("Why does it come down?"); if (n) void act({ action: "request", id: r.id, decision: "removed", note: n }, "Taken down."); }}>Take it down</button>
                </div>
              )}
            </li>
          ))}</ul>
        )}
      </Block>

      <Block id="show" title="The closing show" sub={`${day(s.showAt)}. Name the four at noon two days before. Start the live from a profile, bring two contenders on stage, then choose "I'm presenting" when you start a battle.`}>
        <div className="card grid gap-4 p-5 sm:grid-cols-2">
          <label className="text-xs text-slate">Singer (blank shows &quot;to be announced&quot;)<input disabled={!can.review} defaultValue={s.show.singer} onChange={(e) => setEdit((x) => ({ ...x, singer: e.target.value }))} className={box} /></label>
          <label className="text-xs text-slate">The live&apos;s link, once it&apos;s on<input disabled={!can.review} defaultValue={s.show.roomId ? `/live/${s.show.roomId}` : ""} onChange={(e) => setEdit((x) => ({ ...x, live: e.target.value }))} className={box} /></label>
          <div className="text-sm text-ink"><p>Contenders: {s.show.contenders.length ? s.show.contenders.map(name).join(", ") : "not named"}</p><p className="mt-1 text-xs text-slate">Leading now: {v.suggested.length ? v.suggested.map(name).join(", ") : "nobody has points yet"}</p></div>
          <label className="text-xs text-slate">Fans&apos; champion<select disabled={!can.review || busy} value={s.show.champion} onChange={(e) => { const uid = e.target.value; if (window.confirm(uid ? `Crown ${name(uid)}? It shows on their profile and the challenge page.` : "Take the crown back?")) void show({ champion: uid }, uid ? "Crowned." : "Taken back."); }} className={box}><option value="">Not decided</option>{s.show.contenders.map((c) => <option key={c} value={c}>{name(c)}</option>)}</select></label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button disabled={busy || !can.review} className={main} onClick={() => void show({ ...(edit.singer !== undefined ? { singer: edit.singer } : {}), ...(edit.live !== undefined ? { roomId: edit.live.trim().replace(/[?#].*$/, "").split("/").pop() ?? "" } : {}) }, "Show saved.")}>Save the show</button>
            <button disabled={busy || !can.review || !v.suggested.length} className={btn} onClick={() => { if (window.confirm(`Name ${v.suggested.map(name).join(", ")} as the contenders? Their names show on the page.`)) void show({ contenders: v.suggested }, "Contenders named."); }}>Name the leading four</button>
            <button disabled={busy || !can.review} className={btn} onClick={() => { const t = reason("The four usernames: the two Top creators first, then the two Rising ones"); if (!t) return; const ids = t.split(/[,\s]+/).map((x) => v.entrants.find((e) => e.username === x.replace(/^@/, "").toLowerCase())?.uid); if (ids.some((i) => !i)) return window.alert("One of those hasn't entered."); void show({ contenders: ids as string[] }, "Contenders named."); }}>Choose them by name</button>
          </div>
        </div>
      </Block>

      <Block id="creators" title="Creators" sub="Counted every three hours. Tap a creator to see the new members they brought and why any don't count.">
        {v.entrants.length === 0 ? <p className="text-sm text-slate">Nobody has entered yet.</p> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm">
            <thead><tr className="border-b border-rule text-xs text-slate"><th className="py-2 pr-3">Creator</th><th className="pr-3">Group</th><th className="pr-3 text-right">Points</th><th className="pr-3 text-right">Watched</th><th className="pr-3 text-right">Liked</th><th className="pr-3 text-right">Commented</th><th className="pr-3 text-right">New members</th><th className="pr-3 text-right">Not counted</th><th>Counted</th><th /></tr></thead>
            <tbody>{v.entrants.map((e) => [
              <tr key={e.uid} className={`border-b border-rule text-ink ${e.out ? "opacity-60" : ""}`}>
                <td className="py-2 pr-3"><button className="font-semibold underline" onClick={() => openMembers(e.uid)}>@{e.username}</button>{e.out && <span className="ml-2 text-xs text-crimson">Out: {e.outWhy}</span>}</td>
                <td className="pr-3">{e.rising ? "Rising" : "Top"}</td><td className="pr-3 text-right font-bold">{e.points}</td><td className="pr-3 text-right">{e.watched}</td><td className="pr-3 text-right">{e.liked}</td><td className="pr-3 text-right">{e.commented}</td><td className="pr-3 text-right">{e.members}{e.waiting ? ` (+${e.waiting} waiting)` : ""}</td><td className="pr-3 text-right">{e.held}</td><td className="pr-3 text-xs text-slate">{e.final ? "Final" : day(e.countedAt) || "Not yet"}</td>
                <td className="whitespace-nowrap py-1.5 text-right">{can.review && <><button disabled={busy || e.final} className={btn} onClick={() => void act({ action: "recount", uid: e.uid }, "Counted again.")}>Recount</button> <button disabled={busy} className={btn} onClick={() => { if (e.out) return void act({ action: "out", uid: e.uid, out: false }, "Back in."); const w = reason("Why? They see this reason."); if (w) void act({ action: "out", uid: e.uid, out: true, why: w }, "Taken out."); }}>{e.out ? "Put back" : "Take out"}</button></>}</td>
              </tr>,
              members[e.uid] && <tr key={`${e.uid}-m`}><td colSpan={10} className="bg-field px-3 py-2 text-xs text-ink">{members[e.uid].length === 0 ? "No new members through their link yet." : <ul className="space-y-1">{members[e.uid].map((m) => <li key={m.uid}><strong>{m.username ? `@${m.username}` : "No username yet"}</strong>: {m.status === "counted" ? "counted" : m.status === "waiting" ? `waiting to ${m.missing.map((x) => MISSING_TEXT[x]).join(", ")}` : m.status === "held" ? `held out as a likely fake (${m.signals.join(", ")})` : `not counted (${String(m.why).replace(/_/g, " ")})`} · joined {day(m.joinedAt)}</li>)}</ul>}</td></tr>,
            ])}</tbody>
          </table></div>
        )}
      </Block>

      <Block id="stories" title="Stories and marks" sub={<>The judges mark at /valentine/judge: story out of 40, honesty out of 30, good use of what they had out of 30.</>}>
        {v.entries.length === 0 ? <p className="text-sm text-slate">No stories yet.</p> : <ul className="divide-y divide-rule border-y border-rule text-sm">{v.entries.map((e) => <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2 text-ink"><span><Link href={e.href} target="_blank" className="font-semibold underline">{e.title}</Link> @{e.username} <span className="text-xs text-slate">{e.tags.map((t) => `#${t}`).join(" ")}{e.status !== "in" ? ` · ${e.status}` : ""}</span></span><span>{e.judged ? <><strong>{e.average}</strong> from {e.judged} {e.judged === 1 ? "judge" : "judges"}</> : "Not marked"}</span></li>)}</ul>}
      </Block>

      <Block id="winners" title="Winners and prizes" sub="Naming keeps the result to the team. Announcing shows it on the page and tells each winner. Finance gives the credit and the plan; the team sends the kit and records the Hail-Na message, then marks them here.">
        {named.length === 0 ? (
          <div className="card p-5 text-sm text-ink">
            {v.ready.length > 0 && <ul className="mb-3 list-disc pl-5 text-slate">{v.ready.map((r) => <li key={r}>{r}</li>)}</ul>}
            <p className="font-semibold">As it stands now:</p>
            {v.proposed.length ? <ul className="mt-1">{v.proposed.map((w) => <li key={`${w.prize}${w.uid}`}>{PRIZES[w.prize].label}: @{w.username}</li>)}</ul> : <p className="text-slate">Nobody has qualified yet.</p>}
            <button disabled={busy || !can.settings || v.ready.length > 0 || !v.proposed.length} className={`${main} mt-4`} onClick={() => { if (window.confirm("Name these winners? Check each one's new members first.")) void act({ action: "winners" }, "Winners named. Not announced yet."); }}>Name the winners</button>
          </div>
        ) : (
          <>
            {named.some((p) => !p.announced) && <button disabled={busy || !can.settings} className={`${main} mb-3`} onClick={() => { if (window.confirm("Announce the winners now? Their names show on the page and each one is told.")) void act({ action: "announce" }, "Announced."); }}>Announce the winners</button>}
            <ul className="space-y-3">{named.map((p) => <PrizeRow key={p.id} p={p} can={can} busy={busy} act={act} />)}</ul>
            {can.settings && <button disabled={busy} className={`${btn} mt-3`} onClick={() => { const t = reason(`Prize and username, like "top1 adaeze" (${Object.keys(PRIZES).join(", ")})`); if (!t) return; const [prize, who] = t.split(/\s+/); const uid = v.entrants.find((e) => e.username === who?.replace(/^@/, "").toLowerCase())?.uid; if (!uid) return window.alert("They haven't entered."); void act({ action: "name", prize, uid }, "Named."); }}>Give a freed prize to the next person</button>}
          </>
        )}
      </Block>

      {v.log.length > 0 && <Block id="log" title="What the team did"><ul className="space-y-1 text-xs text-slate">{v.log.map((l, i) => <li key={i}>{day(l.at)} · {l.op}{l.note ? ` · ${l.note}` : ""}</li>)}</ul></Block>}
    </section>
  );
}
function PrizeRow({ p, can, busy, act }: { p: PrizeDoc; can: View["can"]; busy: boolean; act: Props["act"] }) {
  const w = PRIZES[p.prize as PrizeId];
  const step = (label: string, on: boolean, given: string | undefined, allowed: boolean, go: () => void) => on && (given ? <span className="text-xs text-slate">✓ {label}, {day(given)}</span> : <button disabled={busy || !allowed} className={btn} onClick={go}>{label}</button>);
  return (
    <li className="card p-4 text-sm text-ink">
      <p><strong>{w.label}</strong>: {p.name} (@{p.username}){p.status === "done" ? " · all given" : ` · claim by ${day(p.claimBy)}`}{p.announced ? "" : " · not announced"}{p.note ? ` · ${p.note}` : ""}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {step(`Give ${naira(w.creditKobo)} credit`, true, p.given.credit, can.money && p.announced, () => { if (window.confirm(`Give @${p.username} ${naira(w.creditKobo)} of Bonus Credits?`)) void act({ action: "credit", id: p.id }, "Credit given."); })}
        {step(`Give Business for ${w.planMonths} ${w.planMonths === 1 ? "month" : "months"}`, w.planMonths > 0, p.given.plan, can.money && p.announced, () => { if (window.confirm(`Put @${p.username} on Business for ${w.planMonths} months, free?`)) void act({ action: "plan", id: p.id }, "Plan given."); })}
        {step("Agreed something else for the plan", w.planMonths > 0 && !p.given.plan, undefined, can.money, () => { const n = window.prompt("What did you agree?", "")?.trim(); if (n) void act({ action: "given", id: p.id, what: "plan", note: n }, "Marked."); })}
        {step(`${w.kit} sent`, !!w.kit, p.given.kit, can.review, () => void act({ action: "given", id: p.id, what: "kit" }, "Marked as sent."))}
        {step("Hail-Na message done", w.hailna, p.given.hailna, can.review, () => void act({ action: "given", id: p.id, what: "hailna" }, "Marked as done."))}
        {!Object.keys(p.given).length && can.money && <button disabled={busy} className={btn} onClick={() => { const n = window.prompt("Why cancel it?", "")?.trim(); if (n) void act({ action: "cancel", id: p.id, note: n }, "Cancelled."); }}>Cancel</button>}
      </div>
    </li>
  );
}
