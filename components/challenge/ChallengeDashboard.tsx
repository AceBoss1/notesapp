"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { User } from "firebase/auth";
import type { Dashboard } from "@/lib/challenge-server";
import { cashAfterVat, naira, pct } from "@/lib/challenge";

type Candidate = { uid: string; username: string; name?: string; shares: number; likes: number; comments: number; watchMs: number };
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });

function Bar({ label, n, of, note }: { label: string; n: number; of: number; note?: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3"><span className="font-ui text-sm font-bold text-ink">{label}</span><span className="text-sm text-slate">{n.toLocaleString("en-NG")} / {of.toLocaleString("en-NG")}</span></div>
      <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-field" role="progressbar" aria-valuenow={pct(n, of)} aria-valuemin={0} aria-valuemax={100} aria-label={label}><div className="h-full rounded-full bg-crimson" style={{ width: `${pct(n, of)}%` }} /></div>
      {note && <p className="mt-1 text-xs text-slate">{note}</p>}
    </div>
  );
}

// The private dashboard (lib/challenge-server.ts dashboard): numbers only, never who wasn't counted or why.
export default function ChallengeDashboard({ user }: { user: User }) {
  const [d, setD] = useState<Dashboard | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState<string | null>(null);
  const [cands, setCands] = useState<Candidate[] | null>(null);
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const call = useCallback(async (path: string, body?: Record<string, unknown>) => {
    const r = await fetch(path, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${await user.getIdToken()}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Something went wrong");
    return j;
  }, [user]);
  const load = useCallback(() => call("/api/challenge?me=1").then(setD).catch((e) => setMsg(e.message)), [call]);
  useEffect(() => { void load(); }, [load]);
  const act = async (body: Record<string, unknown>, done?: string) => {
    setBusy(true); setMsg("");
    try { const j = await call("/api/challenge", body); if (j.url) { window.location.href = j.url; return; } setMsg(j.note || done || ""); await load(); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't do that."); }
    finally { setBusy(false); }
  };
  const openPicks = async (win: string) => {
    setPicking(win); setCands(null); setChosen({});
    try { setCands((await call(`/api/challenge?picks=${encodeURIComponent(win)}`)).picks); } catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't load the list."); }
  };
  const total = useMemo(() => Object.values(chosen).reduce((n, k) => n + k, 0), [chosen]);

  if (!d) return <p className="text-sm text-slate">{msg || "Loading…"}</p>;
  const s = d.settings;
  const e = d.entry;
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const waitingIdentity = d.prizes.some((p) => p.status === "waiting_identity");
  return (
    <div className="space-y-8">
      {msg && <p className="text-sm text-crimson" role="status">{msg}</p>}

      {!e && (
        <section className="card p-6">
          {d.open ? <>
            <h2 className="font-display text-2xl text-ink">Enrol</h2>
            <p className="mt-2 text-sm text-slate">Enrolling starts your count. Your views count from the start, all-time. Followers count when they are new to #NotesApp: they join after you enrol, through your invite link or by following you soon after signing up.</p>
            <button disabled={busy} onClick={() => act({ action: "enrol" }, "You're enrolled.")} className="mt-4 rounded-full bg-crimson px-6 py-3 font-ui text-sm font-bold text-white disabled:opacity-50">Enrol in the challenge</button>
          </> : <p className="text-sm text-slate">The challenge isn&apos;t open yet. This page will show your progress once it is.</p>}
        </section>
      )}

      {e && (
        <section className="card p-6" aria-labelledby="progress">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="progress" className="font-display text-2xl text-ink">Your progress</h2>
            <span className="rounded-full bg-field px-3 py-1 text-xs font-bold text-ink">{e.statusText}</span>
          </div>
          {e.reason && (e.status === "paused" || e.status === "disqualified") && <p className="mt-2 text-sm text-crimson">{e.reason}</p>}
          <div className="mt-4 space-y-4">
            <Bar label="All-time views" n={e.views} of={s.viewsBar} />
            <Bar label="New followers" n={e.followers} of={s.followersBar} note={e.followersPending ? `${e.followersPending.toLocaleString("en-NG")} more are waiting to be counted: a new account counts once it's ${s.accountAgeDays} days old with a verified email.` : undefined} />
          </div>
          {e.status === "unlocked" && <p className="mt-4 text-sm font-semibold text-ink">Your lives count now. Bring {s.liveBar.toLocaleString("en-NG")} registered members into one live, each watching at least {s.watchMinutes} minutes, to open the ₦1,000,000 giveaway. Start it anywhere: your profile, ClockIt-Na, NotesCube, Notes Live or a community room.</p>}
          {d.notCounted > 0 && <p className="mt-3 text-xs text-slate">{d.notCounted.toLocaleString("en-NG")} followers were not counted by our checks.</p>}
          <p className="mt-4 text-sm text-slate">Your invite link: <span className="font-mono text-ink">{origin}/r/{e.username}</span></p>
          <p className="mt-1 text-xs text-slate">Last counted {e.countedAt ? day(e.countedAt) : "not yet"}. <button disabled={busy} onClick={() => act({ action: "recount" }, "Counted again.")} className="font-semibold text-crimson underline disabled:opacity-50">Count again</button></p>
          <p className="mt-3 text-sm text-slate">This month: {d.month.taken} of {d.month.slots} paid places taken.</p>
        </section>
      )}

      {d.wins.length > 0 && (
        <section className="card p-6" aria-labelledby="wins">
          <h2 id="wins" className="font-display text-2xl text-ink">Your winning live</h2>
          {d.wins.map((w) => (
            <div key={w.id} className="mt-4 border-t border-rule pt-4">
              <p className="font-ui text-sm font-bold text-ink">{w.title || "Your live"} · {day(w.qualifiedAt)}</p>
              <p className="text-sm text-slate">{w.counted.toLocaleString("en-NG")} counted viewers{w.final ? "" : " so far (the final count comes shortly after the live ends)"}. {w.status === "review" ? "It's being reviewed; your prizes wait until it's cleared." : w.status === "waitlisted" ? "This month's paid places were already taken." : w.status === "cancelled" ? "This win was cancelled." : ""}</p>
              {w.status === "open" && w.final && !w.picked && <button onClick={() => openPicks(w.id)} className="mt-3 rounded-full bg-crimson px-5 py-2 font-ui text-sm font-bold text-white">Pick your followers (by {day(w.pickBy)})</button>}
              {w.picked && <p className="mt-2 text-sm text-ink">You&apos;ve picked your followers.</p>}
              {picking === w.id && (
                <div className="mt-4">
                  <p className="text-sm text-slate">Followers who watched at least {s.watchMinutes} minutes, most active at the end of your live first. Give each {naira(s.followerMinKobo)} to {naira(s.followerMaxKobo)}, up to {naira(s.followersPoolKobo)} in all. You can pick once.</p>
                  {cands === null ? <p className="mt-2 text-sm text-slate">Loading…</p> : cands.length === 0 ? <p className="mt-2 text-sm text-slate">Nobody can be picked from this live.</p> : (
                    <ul className="mt-3 max-h-96 space-y-2 overflow-y-auto">
                      {cands.map((c) => (
                        <li key={c.uid} className="flex items-center gap-3 text-sm">
                          <input type="checkbox" aria-label={`Pick @${c.username}`} checked={c.uid in chosen} onChange={(ev) => setChosen((x) => { const n = { ...x }; if (ev.target.checked) n[c.uid] = s.followerMinKobo; else delete n[c.uid]; return n; })} />
                          <span className="flex-1 text-ink">@{c.username || "member"} <span className="text-xs text-slate">{c.shares ? "shared · " : ""}{c.likes ? "liked · " : ""}{c.comments} comments · {Math.round(c.watchMs / 60_000)} min</span></span>
                          {c.uid in chosen && <label className="flex items-center gap-1 text-xs text-slate">₦<input type="number" min={s.followerMinKobo / 100} max={s.followerMaxKobo / 100} step={1000} value={chosen[c.uid] / 100} onChange={(ev) => setChosen((x) => ({ ...x, [c.uid]: Math.round(Number(ev.target.value) || 0) * 100 }))} className="w-24 rounded border border-rule px-2 py-1 text-ink" /></label>}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className={`mt-3 text-sm ${total > s.followersPoolKobo ? "text-crimson" : "text-ink"}`}>{Object.keys(chosen).length} picked · {naira(total)} of {naira(s.followersPoolKobo)}</p>
                  <button disabled={busy || !Object.keys(chosen).length || total > s.followersPoolKobo} onClick={() => { if (window.confirm(`Give ${naira(total)} in Bonus Credits to ${Object.keys(chosen).length} followers? You can only pick once.`)) void act({ action: "picks", win: w.id, picks: Object.entries(chosen).map(([uid, kobo]) => ({ uid, kobo })) }, "Your picks are saved. Each follower gets their share once their identity is checked."); }} className="mt-3 rounded-full bg-crimson px-5 py-2 font-ui text-sm font-bold text-white disabled:opacity-50">Save my picks</button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {d.prizes.length > 0 && (
        <section className="card p-6" aria-labelledby="prizes">
          <h2 id="prizes" className="font-display text-2xl text-ink">Your prizes</h2>
          <ul className="mt-3 space-y-3">
            {d.prizes.map((p) => (
              <li key={p.id} className="text-sm">
                <p className="font-ui font-bold text-ink">{naira(p.kobo)} · {p.kind === "credit" ? "NotesApp Credit and a free gold ✔ month" : p.kind === "cash" ? `Cash: ${naira(cashAfterVat(p.kobo, s.vatPct).netKobo)} to your bank account after ${s.vatPct}% VAT` : `Bonus Credits and a free maroon ✔ month${p.from ? `, from @${p.from}'s live` : ""}`}</p>
                <p className="text-slate">{p.statusText}{p.status === "waiting_identity" ? ` · ${p.daysLeft} day${p.daysLeft === 1 ? "" : "s"} left to claim` : ""}</p>
              </li>
            ))}
          </ul>
          {waitingIdentity && (
            <div className="mt-4">
              {d.identity === "passed" ? <p className="text-sm text-ink">Your identity is checked.</p> : <>
                <p className="text-sm text-slate">To claim, check your identity: your NIN and a face match, through our partner Dojah. There&apos;s no fee for the challenge.{d.identity === "started" ? " You've started a check; if it didn't finish, start again." : ""}</p>
                <button disabled={busy} onClick={() => act({ action: "identity" })} className="mt-3 rounded-full bg-crimson px-5 py-2 font-ui text-sm font-bold text-white disabled:opacity-50">Check my identity</button>
              </>}
            </div>
          )}
          {!d.inGoodStanding && <p className="mt-4 text-sm text-crimson">Your prizes wait while your account isn&apos;t in good standing (for example a suspension, paused posting or an open report). They&apos;re paid once that&apos;s cleared, within the claim window.</p>}
          <p className="mt-4 text-xs text-slate">Bonus Credits and NotesApp Credit go to your wallet. The cash is paid to the bank account in your payout settings, after the identity check and a {s.cashHoldDays}-day hold.</p>
        </section>
      )}
    </div>
  );
}
