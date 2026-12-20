"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/moments-client";
import { buildIcs, icsFileName } from "@/lib/my-calendar";
import { CALL_MINUTES, TOPIC_MAX, canJoin, defaultLocalStart, endsAt, localInputValue, kindWord, phaseOf, rsvpCounts, type ScheduledCallCard } from "@/lib/scheduled-calls";
import type { CallKind } from "@/lib/calls";

// Schedule a call from a chat (its ⋯ menu) or from one message (that message's menu: the call then answers it). `target` is where the
// card goes: the other person (one-to-one) or the group.
export function ScheduleCallDialog({ target, withName, replyTo, onDone, onClose }: {
  target: { toUid: string } | { conversationId: string };
  withName: string;
  replyTo?: { id: string; text: string };
  onDone: () => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<CallKind>("video");
  const [when, setWhen] = useState(() => defaultLocalStart());
  const [minutes, setMinutes] = useState<number>(30);
  const [topic, setTopic] = useState(() => (replyTo?.text ?? "").replace(/\s+/g, " ").trim().slice(0, TOPIC_MAX));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The picker gives a wall-clock time with no zone: read it in this browser's own zone (Date's local parse), then send it as UTC.
  const start = when ? new Date(when) : null;
  const zone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ""; } })();
  async function save() {
    if (!start || Number.isNaN(start.getTime())) { setError("Choose a day and a time for the call."); return; }
    setBusy(true); setError("");
    try {
      await api("/api/calls/schedule", { body: { action: "create", ...target, kind, startsAt: start.toISOString(), minutes, topic, ...(replyTo ? { replyToId: replyTo.id } : {}) } });
      onDone();
      onClose();
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't schedule the call."); }
    finally { setBusy(false); }
  }
  const pill = (on: boolean) => `flex-1 rounded-full border px-4 py-2 font-ui text-sm font-semibold ${on ? "border-crimson bg-crimson text-white" : "border-rule bg-card text-ink hover:border-crimson"}`;
  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-ink/30 sm:items-center" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Schedule a call" className="w-full max-w-md rounded-t-3xl bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl text-ink">Schedule a call</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full text-xl hover:bg-paper">×</button>
        </div>
        <p className="mt-1 text-sm text-slate">With {withName}. Everyone in the chat sees it at their own local time and gets a reminder before it starts.</p>
        <div className="mt-4 flex gap-2" role="radiogroup" aria-label="Voice or video">
          <button type="button" role="radio" aria-checked={kind === "audio"} onClick={() => setKind("audio")} className={pill(kind === "audio")}>📞 Voice</button>
          <button type="button" role="radio" aria-checked={kind === "video"} onClick={() => setKind("video")} className={pill(kind === "video")}>🎥 Video</button>
        </div>
        <label className="mt-4 block font-ui text-xs font-semibold text-slate">
          Day and time{zone ? ` (${zone.replace(/_/g, " ")})` : ""}
          <input type="datetime-local" value={when} min={localInputValue(new Date())} onChange={(e) => setWhen(e.target.value)}
            className="mt-1 block w-full rounded-xl border border-rule bg-paper px-3 py-2.5 text-[15px] text-ink outline-none focus:border-crimson/40" />
        </label>
        <label className="mt-3 block font-ui text-xs font-semibold text-slate">
          How long
          <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="mt-1 block w-full rounded-xl border border-rule bg-paper px-3 py-2.5 text-[15px] text-ink outline-none focus:border-crimson/40">
            {CALL_MINUTES.map((m) => <option key={m} value={m}>{m < 60 ? `${m} minutes` : m === 60 ? "1 hour" : m === 90 ? "1 hour 30 minutes" : `${m / 60} hours`}</option>)}
          </select>
        </label>
        <label className="mt-3 block font-ui text-xs font-semibold text-slate">
          What it&apos;s about (optional)
          <input type="text" value={topic} maxLength={TOPIC_MAX} onChange={(e) => setTopic(e.target.value)} placeholder="Catch-up, project review…"
            className="mt-1 block w-full rounded-xl border border-rule bg-paper px-3 py-2.5 text-[15px] text-ink outline-none focus:border-crimson/40" />
        </label>
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
        <button type="button" disabled={busy || !when} onClick={save} className="btn-primary mt-5 w-full !py-3 text-sm disabled:opacity-50">{busy ? "Scheduling…" : "Schedule and post in the chat"}</button>
      </div>
    </div>,
    document.body,
  );
}

// "Tue 22 Dec, 3:00 – 3:30 PM GMT+1", in this browser's own time zone and language.
function localWhen(c: ScheduledCallCard): string {
  const s = new Date(c.startsAt), e = new Date(endsAt(c));
  try {
    const day = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" }).format(s);
    const t = (d: Date, zone: boolean) => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", ...(zone ? { timeZoneName: "short" } : {}) }).format(d);
    return `${day}, ${t(s, false)} – ${t(e, true)}`;
  } catch { return s.toString(); }
}

function downloadIcs(c: ScheduledCallCard, cid: string, withName: string) {
  const title = `${kindWord(c.kind)} with ${withName}${c.topic ? `: ${c.topic}` : ""}`;
  const ics = buildIcs([{ id: `call:${c.id}`, kind: "plan", title, feedTitle: title, start: c.startsAt, end: endsAt(c), where: "#NotesApp Messages", href: `/messages/${cid}` }],
    { now: new Date(), host: window.location.host, siteUrl: window.location.origin });
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = icsFileName({ title });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5_000);
}

// The card in the conversation. `mine`: the reader sent it (the bubble is crimson). `withName`: who it's with, from the reader's side
// (the other person, or the group's name). `onJoin` starts the ordinary call.
export function ScheduledCallView({ call, cid, uid, mine, withName, onJoin, onError }: {
  call: ScheduledCallCard; cid: string; uid: string; mine: boolean; withName: string;
  onJoin: (kind: CallKind) => void; onError: (msg: string) => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  // Join appears (and the card moves on) without a reload: a tick every 30 seconds while it's still to come or on.
  useEffect(() => {
    if (phaseOf(call, now) === "over" || call.status === "cancelled") return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [call, now]);
  const phase = phaseOf(call, now);
  const organiser = call.by === uid;
  const answer = call.rsvp?.[uid];
  const counts = rsvpCounts(call);
  async function act(body: Record<string, unknown>) {
    setBusy(true);
    try { await api("/api/calls/schedule", { body: { ...body, id: call.id } }); }
    catch (e) { onError(e instanceof Error ? e.message : "Couldn't do that."); }
    finally { setBusy(false); }
  }
  const sub = mine ? "text-white/80" : "text-slate";
  const btn = mine
    ? "rounded-full border border-white/50 px-3 py-1.5 font-ui text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-50"
    : "rounded-full border border-rule bg-card px-3 py-1.5 font-ui text-xs font-semibold text-ink hover:border-crimson hover:text-crimson disabled:opacity-50";
  const on = mine ? "rounded-full bg-white px-3 py-1.5 font-ui text-xs font-bold text-crimson" : "rounded-full bg-crimson px-3 py-1.5 font-ui text-xs font-bold text-white";
  const status = phase === "cancelled" ? "Cancelled" : phase === "over" ? "Finished" : phase === "now" ? "On now" : phase === "soon" ? "Starting soon" : "Scheduled";
  return (
    <div className="min-w-[15rem]">
      <p className={`flex items-center gap-1.5 font-ui text-[11px] font-bold uppercase tracking-wide ${phase === "now" || phase === "soon" ? (mine ? "text-white" : "text-[#2FA36B]") : sub}`}>
        <span aria-hidden="true">📅</span>{status} · {kindWord(call.kind)}
      </p>
      <p className={`mt-1 font-ui text-[15px] font-bold leading-snug ${phase === "cancelled" ? "line-through opacity-70" : ""}`}>{call.topic || `${kindWord(call.kind)} with ${withName}`}</p>
      <p className={`mt-0.5 text-sm ${phase === "cancelled" ? "line-through opacity-70" : ""}`}>{localWhen(call)}</p>
      <p className={`mt-0.5 text-xs ${sub}`}>
        {call.booked ? (organiser ? "You booked it" : `${call.byName.split(" ")[0]} booked it from your link`) : organiser ? "You scheduled it" : `${call.byName.split(" ")[0]} scheduled it`}
        {call.group ? ` · ${counts.yes} going${counts.no ? `, ${counts.no} can't` : ""}` : !organiser && answer ? ` · You ${answer === "yes" ? "accepted" : "declined"}` : organiser && Object.values(call.rsvp ?? {})[0] ? ` · ${Object.values(call.rsvp ?? {})[0] === "yes" ? "Accepted" : "Declined"}` : ""}
      </p>
      {phase !== "cancelled" && phase !== "over" && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {canJoin(phase) && <button type="button" onClick={() => onJoin(call.kind)} className="rounded-full bg-[#2FA36B] px-4 py-1.5 font-ui text-xs font-bold text-white hover:bg-[#29925F]">{call.kind === "video" ? "🎥" : "📞"} Join</button>}
          {!organiser && (
            <>
              <button type="button" disabled={busy || answer === "yes"} aria-pressed={answer === "yes"} onClick={() => act({ action: "rsvp", answer: "yes" })} className={answer === "yes" ? on : btn}>{answer === "yes" ? "✓ Going" : "Accept"}</button>
              <button type="button" disabled={busy || answer === "no"} aria-pressed={answer === "no"} onClick={() => act({ action: "rsvp", answer: "no" })} className={answer === "no" ? on : btn}>{answer === "no" ? "Can't make it" : "Decline"}</button>
            </>
          )}
          <button type="button" onClick={() => downloadIcs(call, cid, withName)} className={btn} title="Download it for Google Calendar, Apple Calendar or Outlook">Add to calendar</button>
          {organiser && <button type="button" disabled={busy} onClick={() => { if (confirm("Cancel this call? Everyone in the chat will be told.")) void act({ action: "cancel" }); }} className={btn}>Cancel call</button>}
        </div>
      )}
    </div>
  );
}
