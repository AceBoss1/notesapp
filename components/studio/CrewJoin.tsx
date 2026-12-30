"use client";
// A volunteer's private link (/studio/join/<code>): who sent it, what it lets them do, their place, device and planned stops, then waiting for
// the host's yes, and "I'm ready to report" on the day. One #NotesApp account works for this and everything else (the one-account rule).
import { useCallback, useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import Avatar from "@/components/Avatar";
import { capi, field } from "@/components/community/api";
import { useSignedIn } from "@/components/lives/LivePlayer";
import { NIGERIAN_STATES } from "@/lib/merch";
import { CREW_ACCESS, accessLabel } from "@/lib/studio-crew";
import { ReporterBadgeCard } from "./ReporterBadge";
import type { InviteView } from "@/lib/studio-crew-server";

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Couldn't do that.");

export default function CrewJoin({ code }: { code: string }) {
  const user = useSignedIn();
  const [v, setV] = useState<InviteView | null>(null), [err, setErr] = useState("");
  const load = useCallback(() => capi<InviteView>(`/api/studio/crew?code=${encodeURIComponent(code)}`).then((r) => { setV(r); setErr(""); }).catch((e) => setErr(messageOf(e))), [code]);
  useEffect(() => { if (user === undefined) return; void load(); const t = setInterval(load, 20_000); return () => clearInterval(t); }, [load, user]);
  if (!v) return <p className="card p-6 text-sm text-slate">{err || "Opening your link…"}</p>;
  return <CrewJoinView v={v} code={code} signedIn={!!user} err={err} act={async (b) => { const r = await capi<{ url?: string }>("/api/studio/crew", { ...b, code }); if (r?.url) window.location.assign(r.url); else await load(); }} />;
}

export function CrewJoinView({ v, code, signedIn, err: loadErr, act }: { v: InviteView; code: string; signedIn: boolean; err: string; act: (b: Record<string, unknown>) => Promise<void> }) {
  const [state, setState] = useState(v.me?.state ?? ""), [place, setPlace] = useState(v.me?.place ?? ""), [device, setDevice] = useState(v.me?.device ?? ""), [stops, setStops] = useState(v.me?.stops ?? "");
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [edit, setEdit] = useState(false);
  const run = async (b: Record<string, unknown>) => { setBusy(true); setErr(""); try { await act(b); setEdit(false); } catch (e) { setErr(messageOf(e)); } finally { setBusy(false); } };
  const access = v.me?.access ?? v.access, info = CREW_ACCESS.find((a) => a.id === access)!;
  const lead = access === "lead" ? v.leads : "";
  const next = encodeURIComponent(`/studio/join/${code}`);
  const joined = v.me && v.me.status !== "out";
  const form = (
    <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); void run({ action: "join", state, place, device, stops }); }} data-join-form>
      <label className="block text-xs font-bold">State<select value={state} onChange={(e) => setState(e.target.value)} className={`${field} mt-1 font-normal`}><option value="">Choose your state</option>{NIGERIAN_STATES.map((s) => <option key={s}>{s}</option>)}<option>Outside Nigeria</option></select></label>
      <label className="block text-xs font-bold">{lead ? "Where you'll be, if you know" : "Where you'll be"}<input value={place} onChange={(e) => setPlace(e.target.value)} maxLength={60} placeholder="e.g. Polling unit 019, Mushin" className={`${field} mt-1 font-normal`} /></label>
      {!lead && <><label className="block text-xs font-bold">Your device, with its tag if it has one<input value={device} onChange={(e) => setDevice(e.target.value)} maxLength={40} placeholder="e.g. LAG-014, phone and tripod" className={`${field} mt-1 font-normal`} /></label>
      <label className="block text-xs font-bold">Moving around? Your planned stops<input value={stops} onChange={(e) => setStops(e.target.value)} maxLength={200} placeholder="e.g. 08:30 Unit 019, 11:00 Yaba, 14:00 collation centre" className={`${field} mt-1 font-normal`} /></label></>}
      <p className="text-xs text-slate">The host and the show&apos;s producers see this. They may say your place on air.</p>
      <button disabled={busy} className="btn-primary w-full">{busy ? "One moment…" : joined ? "Save" : v.approve ? "Ask to join" : "Join the team"}</button>
    </form>
  );
  return (
    <div className="card p-6" data-crew-join>
      <div className="flex items-center gap-3">
        <Avatar src={v.host.avatar} alt="" size={48} className="!h-12 !w-12 rounded-full" />
        <div><p className="font-ui text-lg font-bold text-ink">{joined ? `You're with ${v.host.name}'s team` : lead ? `${v.host.name} invited you to lead ${lead}` : `${v.host.name} invited you to report`}</p>{v.host.username && <p className="text-sm text-slate">@{v.host.username} · {v.label}</p>}</div>
      </div>
      <p className="mt-4 rounded-xl bg-paper p-3 text-sm text-ink"><b>{accessLabel(access, lead)}:</b> {info.hint.charAt(0).toLowerCase() + info.hint.slice(1)}.</p>
      {(err || loadErr) && <p className="mt-3 text-sm font-semibold text-red-700" role="alert">{err || loadErr}</p>}
      {v.why ? <p className="mt-4 text-sm text-ink" role="status">{v.why}</p>
        : !signedIn ? (
          <div className="mt-4">
            <Link href={`/signup?next=${next}`} className="btn-primary block w-full text-center">Create a free account to join</Link>
            <p className="mt-2 text-center text-xs text-slate">This also makes you a #NotesApp account, so one sign-in works everywhere.</p>
            <p className="mt-3 text-center text-sm">Already on #NotesApp? <Link href={`/login?next=${next}`} className="font-semibold text-crimson underline">Sign in</Link></p>
          </div>
        ) : !joined ? form
        : v.me!.status === "asked" ? (
          <div className="mt-4"><p className="font-ui text-base font-bold text-ink" role="status">Waiting for {v.host.name} to approve you</p><p className="mt-1 text-sm text-slate">You&apos;ll get a notification. You can close this page.</p>
            {edit ? form : <button type="button" onClick={() => setEdit(true)} className="mt-3 text-sm text-crimson underline">Change my details</button>}</div>
        ) : (
          <div className="mt-4 space-y-3">
            {lead && (v.live
              ? <Link href={`/studio/state/${v.live.id}`} className="btn-primary block w-full text-center" data-open-desk>Open the {lead} desk</Link>
              : <p className="rounded-xl border border-rule p-3 text-sm">Your {lead} desk opens here when the show is live: who is waiting, their updates, and who to ring.</p>)}
            {v.live && <Link href={`/live/${v.live.id}?line=1`} className={lead ? "block w-full rounded-full border border-rule px-4 py-2.5 text-center font-ui text-sm font-semibold" : "btn-primary block w-full text-center"} data-open-live>Open the live: {v.live.title}</Link>}
            {access !== "updates" && (
              <button type="button" disabled={busy} aria-pressed={v.me!.ready} onClick={() => void run({ action: "ready", on: !v.me!.ready })} className={`w-full rounded-xl border-2 px-4 py-3 text-left ${v.me!.ready ? "border-green-600 bg-green-50" : "border-rule bg-white"}`}>
                <b className="font-ui text-base">{v.me!.ready ? "✓ You're ready to report" : "I'm ready to report"}</b><span className="block text-xs text-slate">{v.me!.ready ? "Producers can call you up for the next 24 hours. Tap to stop." : "Tap when you're in place. Producers can then call you up for 24 hours."}</span>
              </button>
            )}
            <p className="text-sm text-slate">When {lead ? "someone in your state says they're in danger, you get a notification at once. When a producer calls you up," : "a producer calls you up,"} your phone rings like a NotesChat call. Allow notifications so it rings while your screen is off.</p>
            {edit ? form : <div className="rounded-xl border border-rule p-3 text-sm"><p><b>{v.me!.place || "No place set"}</b>{v.me!.state && `, ${v.me!.state}`}</p>{v.me!.device && <p className="text-slate">{v.me!.device}</p>}{v.me!.stops && <p className="text-slate">Stops: {v.me!.stops}</p>}<button type="button" onClick={() => setEdit(true)} className="mt-1 text-crimson underline">Change my details</button></div>}
          </div>
        )}
      {v.badge && signedIn && <ReporterBadgeCard b={v.badge} host={v.host.name} busy={busy} onCheck={() => void run({ action: "id_check" })} onShow={(on) => void run({ action: "badge_show", on })} />}
    </div>
  );
}
