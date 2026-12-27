"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { useAdminAuth } from "@/lib/useAdminAuth";
import type { AdminView } from "@/lib/challenge-server";
import { DEFAULT_CHALLENGE, PRIZE_STATUS_TEXT, cashAfterVat, naira, type ChallengeSettings } from "@/lib/challenge";

// Admin → Growth → Challenge (lib/challenge-server.ts, app/api/admin/challenge/route.ts): the switch and settings (super admins), the
// review queue of winning lives with their prizes (clear, review, cancel, announce; Finance grants credits and approves cash into the
// payout ledger, which Finance then releases in Payments), and the influencers enrolled.
type View = AdminView & { can: { review: boolean; money: boolean; settings: boolean } };
type ViewerRow = { uid: string; username: string; verdict: string; points: number; reasons: string[]; watchMinutes: number };
const day = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }) : "");
const NUMBERS: { key: keyof ChallengeSettings; label: string; naira?: boolean; share?: boolean }[] = [
  { key: "viewsBar", label: "Views to unlock" }, { key: "followersBar", label: "New followers to unlock" }, { key: "liveBar", label: "Counted viewers in one live" },
  { key: "watchMinutes", label: "Minutes watched to count" }, { key: "accountAgeDays", label: "Account age to count (days)" }, { key: "newFollowerHours", label: "Follow within (hours of sign-up)" },
  { key: "monthlySlots", label: "Paid winners a month" }, { key: "claimDays", label: "Claim window (days)" }, { key: "cashHoldDays", label: "Cash hold (days)" },
  { key: "creditKobo", label: "Influencer's NotesApp Credit", naira: true }, { key: "cashKobo", label: "Influencer's cash (before VAT)", naira: true }, { key: "vatPct", label: "VAT off the cash (%)", share: true }, { key: "followersPoolKobo", label: "Followers' Bonus Credits pool", naira: true },
  { key: "followerMinKobo", label: "Smallest follower share", naira: true }, { key: "followerMaxKobo", label: "Largest follower share", naira: true }, { key: "badgeMonths", label: "Free badge months" },
  { key: "flagAt", label: "Bot score: flagged from" }, { key: "holdAt", label: "Bot score: held out from" }, { key: "reviewShare", label: "Review a live above (share)", share: true },
  { key: "pauseShare", label: "Pause the influencer above (share)", share: true }, { key: "liveCheckMinutes", label: "Count a live every (minutes)" }, { key: "pickWindowMinutes", label: "Pick list: last minutes of the live" },
  { key: "giftViewerKobo", label: "Gifts: amount that counts as a viewer", naira: true }, { key: "giftViewersMax", label: "Gifts: most viewers in one live" },
];

export default function AdminChallengePage() {
  const { user, loading } = useAdminAuth();
  const [v, setV] = useState<View | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<Partial<Record<keyof ChallengeSettings, string>>>({});
  const [viewers, setViewers] = useState<Record<string, ViewerRow[]>>({});
  const call = useCallback(async (q: string, body?: Record<string, unknown>) => {
    const r = await fetch(`/api/admin/challenge${q}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${await user!.getIdToken()}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Something went wrong");
    return j;
  }, [user]);
  const load = useCallback(() => call("").then(setV).catch((e) => setMsg(e.message)), [call]);
  useEffect(() => { if (user) void load(); }, [user, load]);
  const act = async (body: Record<string, unknown>, done: string) => {
    setBusy(true); setMsg("");
    try { await call("", body); setMsg(done); await load(); } catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't do that."); } finally { setBusy(false); }
  };
  const ask = (q: string) => { const n = window.prompt(q, ""); return n === null ? null : n; };

  if (loading || !user) return <p className="p-6 text-sm text-slate">Loading…</p>;
  if (!v) return <p className="p-6 text-sm text-slate">{msg || "Loading…"}</p>;
  const s = v.settings;
  const saveNumbers = () => {
    const out: Record<string, number> = {};
    for (const n of NUMBERS) { const t = edit[n.key]; if (t === undefined || t === "") continue; const x = Number(t); out[n.key] = n.naira ? Math.round(x * 100) : x; }
    if (!Object.keys(out).length) return setMsg("Nothing changed.");
    void act({ action: "settings", settings: out }, "Settings saved.").then(() => setEdit({}));
  };
  return (
    <section className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6">
      <p className="font-mono text-[11px] uppercase tracking-eyebrow text-crimson-bright">Growth</p>
      <h1 className="font-display text-3xl text-ink">#1MillionNairaNotesAppChallenge</h1>
      <p className="mt-1 text-sm text-slate">Status: <strong className="text-ink">{s.open ? "Open" : "Coming soon (closed)"}</strong> · {v.month.taken} of {v.month.slots} paid places taken in {v.month.month} · <Link href="/challenge" className="text-crimson underline">public page</Link> · <Link href="/admin/payments" className="text-crimson underline">Payments</Link></p>
      {msg && <p className="mt-3 text-sm text-crimson" role="status">{msg}</p>}

      <section className="mt-8 card p-6" aria-labelledby="switch">
        <h2 id="switch" className="font-display text-2xl text-ink">The switch</h2>
        <p className="mt-1 text-sm text-slate">Opening it changes the banner, the home page and /challenge to &quot;Now on&quot;, lets members enrol, and starts counting lives. Closing it stops new entries and counting; wins and prizes already recorded stay. Super admins only.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button disabled={busy || !v.can.settings} onClick={() => { if (window.confirm(s.open ? "Close the challenge? New entries and counting stop." : "Open the challenge to everyone now? The banner and pages say it's on, and members can enrol.")) void act({ action: "settings", settings: { open: !s.open } }, s.open ? "The challenge is closed." : "The challenge is open."); }} className={`rounded-full px-6 py-3 font-ui text-sm font-bold disabled:opacity-50 ${s.open ? "border border-rule text-ink" : "bg-crimson text-white"}`}>{s.open ? "Close the challenge" : "Open the challenge"}</button>
          <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" disabled={busy || !v.can.settings} checked={s.autoGrant} onChange={(e) => void act({ action: "settings", settings: { autoGrant: e.target.checked } }, e.target.checked ? "Credits and badges now grant themselves once identity passes." : "Each credit and badge now waits for Finance.")} /> Grant credits and badges by themselves once identity passes (cash always waits for Finance)</label>
          <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" disabled={busy || !v.can.settings} checked={s.giftsCount} onChange={(e) => { if (window.confirm(e.target.checked ? `Count gifts toward the win? Someone who gifts the host ${naira(s.giftViewerKobo)} or more in a live counts as one viewer, at most ${s.giftViewersMax} a live, and /challenge says so.` : "Stop counting gifts toward the win? Lives already counted keep their counts.")) void act({ action: "settings", settings: { giftsCount: e.target.checked } }, e.target.checked ? "Gifts now count toward the win." : "Gifts no longer count toward the win."); }} /> Count gifts toward the win (a gift of the set amount counts as one viewer; check with a lawyer first)</label>
        </div>
        <details className="mt-6">
          <summary className="cursor-pointer font-ui text-sm font-bold text-ink">Numbers</summary>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {NUMBERS.map((n) => {
              const cur = s[n.key] as number;
              const shown = n.naira ? cur / 100 : cur;
              const def = DEFAULT_CHALLENGE[n.key] as number;
              return (
                <label key={n.key} className="text-xs text-slate">{n.label}{n.naira ? " (₦)" : ""}
                  <input disabled={!v.can.settings} type="number" step={n.share ? 0.05 : 1} placeholder={String(shown)} value={edit[n.key] ?? ""} onChange={(e) => setEdit((x) => ({ ...x, [n.key]: e.target.value }))} className="mt-1 w-full rounded border border-rule px-2 py-1 text-sm text-ink" />
                  <span className="text-[11px]">Now {n.naira ? naira(cur) : shown}{cur !== def ? ` (default ${n.naira ? naira(def) : def})` : ""}</span>
                </label>
              );
            })}
          </div>
          <button disabled={busy || !v.can.settings} onClick={saveNumbers} className="mt-4 rounded-full bg-ink px-5 py-2 font-ui text-sm font-bold text-paper disabled:opacity-50">Save numbers</button>
        </details>
      </section>

      <section className="mt-8" aria-labelledby="queue">
        <h2 id="queue" className="font-display text-2xl text-ink">Winning lives and prizes</h2>
        {v.wins.length === 0 ? <p className="mt-2 text-sm text-slate">No live has reached the bar yet.</p> : v.wins.map((w) => (
          <div key={w.id} className="card mt-4 p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-ui font-bold text-ink">@{w.hostUsername} · {w.title || "Live"} · {day(w.qualifiedAt)}{w.slot ? ` · place ${w.slot} of ${w.month}` : ""}</p>
              <span className="rounded-full bg-field px-3 py-1 text-xs font-bold text-ink">{w.status}{w.review !== "ok" ? ` · checks: ${w.review}` : ""}{w.announced ? " · announced" : ""}</span>
            </div>
            {w.holdReasons?.length ? <p className="mt-1 text-sm text-crimson">Held for a person: {w.holdReasons.join("; ")}.</p> : null}
            <p className="mt-1 text-sm text-slate">{w.counted.toLocaleString("en-GB")} counted ({w.flagged} flagged), {w.held} held out, {w.excluded} not eligible{w.final ? "" : " · still counting"}{w.note ? ` · ${w.note}` : ""}</p>
            {v.can.review && (
              <div className="mt-3 flex flex-wrap gap-2 text-sm">
                {w.status === "review" && <button disabled={busy} onClick={() => { const n = ask("Clear this win and open its prizes? A note for the log (optional):"); if (n !== null) void act({ action: "win", id: w.id, decision: "clear", note: n }, "Cleared."); }} className="rounded-full bg-crimson px-4 py-1.5 font-bold text-white">Clear</button>}
                {w.status === "open" && <button disabled={busy} onClick={() => { const n = ask("Send to review (prizes not yet granted wait)? Note:"); if (n !== null) void act({ action: "win", id: w.id, decision: "review", note: n }, "Sent to review."); }} className="rounded-full border border-rule px-4 py-1.5 text-ink">Send to review</button>}
                {w.status !== "cancelled" && <button disabled={busy} onClick={() => { const n = ask("Cancel this win? Prizes not yet granted are cancelled. Why?"); if (n) void act({ action: "win", id: w.id, decision: "cancel", note: n }, "Cancelled."); }} className="rounded-full border border-rule px-4 py-1.5 text-crimson">Cancel win</button>}
                {w.status === "open" && <button disabled={busy} onClick={() => void act({ action: "announce", id: w.id, on: !w.announced }, w.announced ? "Taken off /challenge." : "Shown on /challenge.")} className="rounded-full border border-rule px-4 py-1.5 text-ink">{w.announced ? "Unannounce" : "Announce on /challenge"}</button>}
                <button onClick={() => call(`?viewers=${encodeURIComponent(w.id)}`).then((j) => setViewers((x) => ({ ...x, [w.id]: j.viewers }))).catch((e) => setMsg(e.message))} className="rounded-full border border-rule px-4 py-1.5 text-ink">Viewers not counted</button>
              </div>
            )}
            {viewers[w.id] && (
              <table className="mt-3 w-full text-xs"><thead><tr className="text-left text-slate"><th>Member</th><th>Verdict</th><th>Points</th><th>Why</th><th>Watched</th></tr></thead>
                <tbody>{viewers[w.id].map((r) => <tr key={r.uid} className="border-t border-rule"><td className="py-1">@{r.username || r.uid}</td><td>{r.verdict}</td><td>{r.points}</td><td>{r.reasons.join(", ")}</td><td>{r.watchMinutes} min</td></tr>)}</tbody></table>
            )}
            {w.prizes.length > 0 && (
              <table className="mt-4 w-full text-sm"><thead><tr className="text-left text-xs uppercase tracking-wide text-slate"><th>Prize</th><th>To</th><th>Amount</th><th>Status</th><th>Claim by</th><th /></tr></thead>
                <tbody>{w.prizes.map((p) => (
                  <tr key={p.id} className="border-t border-rule">
                    <td className="py-2">{p.kind === "credit" ? "NotesApp Credit + gold ✔" : p.kind === "cash" ? "Cash" : "Bonus Credits + maroon ✔"}</td>
                    <td>@{p.username}</td><td>{naira(p.kobo)}{p.kind === "cash" ? ` (${naira(cashAfterVat(p.kobo, s.vatPct).netKobo)} after VAT)` : ""}</td><td>{PRIZE_STATUS_TEXT[p.status]}{v.standing[p.uid]?.length ? <span className="block text-xs text-crimson">Waits: {v.standing[p.uid].join("; ")}</span> : null}{p.holdUntil && p.kind === "cash" && p.status !== "paid" ? ` (hold to ${day(p.holdUntil)})` : ""}</td><td>{day(p.expiresAt)}</td>
                    <td className="space-x-2 text-right">
                      {v.can.money && p.kind !== "cash" && p.status === "ready" && <button disabled={busy} onClick={() => { if (window.confirm(`Grant ${naira(p.kobo)} to @${p.username}?`)) void act({ action: "grant", id: p.id }, "Granted."); }} className="font-bold text-crimson">Grant</button>}
                      {v.can.money && p.kind === "cash" && p.status === "ready" && <button disabled={busy} onClick={() => { if (window.confirm(`Approve ${naira(cashAfterVat(p.kobo, s.vatPct).netKobo)} cash (${naira(p.kobo)} less ${s.vatPct}% VAT) for @${p.username} into the payout ledger? It then waits in Payments for release to their bank.`)) void act({ action: "cash", id: p.id }, "Approved into the payout ledger. Release it in Payments."); }} className="font-bold text-crimson">Approve cash</button>}
                      {v.can.money && (p.status === "waiting_identity" || p.status === "ready") && <button disabled={busy} onClick={() => { const n = ask("Cancel this prize? Why?"); if (n) void act({ action: "cancel", id: p.id, note: n }, "Prize cancelled."); }} className="text-slate">Cancel</button>}
                    </td>
                  </tr>
                ))}</tbody></table>
            )}
          </div>
        ))}
      </section>

      <section className="mt-10" aria-labelledby="entrants">
        <h2 id="entrants" className="font-display text-2xl text-ink">Influencers enrolled ({v.entries.length})</h2>
        {v.entries.length === 0 ? <p className="mt-2 text-sm text-slate">Nobody has enrolled yet.</p> : (
          <table className="mt-3 w-full text-sm"><thead><tr className="text-left text-xs uppercase tracking-wide text-slate"><th>Member</th><th>Status</th><th>Views</th><th>New followers</th><th>Waiting</th><th>Held out</th><th>Counted</th><th /></tr></thead>
            <tbody>{v.entries.map((e) => (
              <tr key={e.uid} className="border-t border-rule">
                <td className="py-2">@{e.username}</td><td>{e.statusText}{e.reason ? ` (${e.reason})` : ""}</td><td>{e.views.toLocaleString("en-GB")}</td><td>{e.followers.toLocaleString("en-GB")} ({e.followersFlagged} flagged)</td><td>{e.followersPending}</td><td>{e.followersHeld}</td><td>{day(e.countedAt)}</td>
                <td className="space-x-2 text-right">{v.can.review && <>
                  <button disabled={busy} onClick={() => void act({ action: "recount", uid: e.uid }, `Counted @${e.username} again.`)} className="text-ink underline">Recount</button>
                  {e.status !== "paused" && e.status !== "disqualified" && <button disabled={busy} onClick={() => { const n = ask(`Pause @${e.username}? Why?`); if (n) void act({ action: "entry", who: e.uid, status: "paused", note: n }, "Paused."); }} className="text-slate">Pause</button>}
                  {e.status !== "disqualified" && <button disabled={busy} onClick={() => { const n = ask(`Disqualify @${e.username}? The reason is recorded and shown to them. Why?`); if (n) void act({ action: "entry", who: e.uid, status: "disqualified", note: n }, "Disqualified."); }} className="text-crimson">Disqualify</button>}
                  {(e.status === "paused" || e.status === "disqualified") && <button disabled={busy} onClick={() => void act({ action: "entry", who: e.uid, status: "restore" }, "Restored.")} className="text-ink underline">Restore</button>}
                </>}</td>
              </tr>
            ))}</tbody></table>
        )}
      </section>

      <section className="mt-10" aria-labelledby="log">
        <h2 id="log" className="font-display text-xl text-ink">Recent changes</h2>
        <ul className="mt-2 space-y-1 text-xs text-slate">{v.log.map((l, i) => <li key={i}>{day(l.at)} · {l.op} · {l.byUid === "system" ? "system" : l.byUid.slice(0, 6)}{typeof l.note === "string" && l.note ? ` · ${l.note}` : ""}</li>)}</ul>
      </section>
    </section>
  );
}
