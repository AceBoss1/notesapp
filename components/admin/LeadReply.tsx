"use client";

import { useState } from "react";
import Link from "@/components/IntentLink";
import { LEAD_REPLY_MAX, type LeadReply, type LeadReplyAs, type LeadRoute } from "@/lib/lead-replies";

// Admin → Leads: answer one lead as the #NotesApp team or as yourself (lib/lead-replies.ts). Opening the box asks the server how each would
// reach them (Messages or email) and says so before anything is written; the sender's email never comes to the page. Earlier answers
// show above the box, with who sent them and how.
type Call = (body?: Record<string, unknown>, query?: string) => Promise<Record<string, unknown>>;
type Options = { team: LeadRoute; me: LeadRoute; member: boolean };

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function LeadReplies({ replies }: { replies?: LeadReply[] }) {
  if (!replies?.length) return null;
  return (
    <div className="mt-3 space-y-2" aria-label="Answers sent">
      {replies.map((r, i) => (
        <div key={`${r.at}-${i}`} className="ml-6 rounded-xl bg-crimson/5 px-3 py-2 text-sm">
          <p className="text-[11px] font-semibold text-slate">
            {r.as === "team" ? "#NotesApp team" : r.byName}{r.as === "team" ? ` · sent by ${r.byName}` : ""} · {r.via === "messages" ? "in Messages" : "by email"} · {when(r.at)}
            {r.via === "messages" && r.conversationId && (r.as === "team"
              ? <> · <Link href="/admin/official-inbox" className="text-crimson underline">#NotesApp inbox</Link></>
              : <> · <Link href={`/messages/${r.conversationId}`} className="text-crimson underline">Open chat</Link></>)}
          </p>
          <p className="mt-1 whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{r.text}</p>
        </div>
      ))}
    </div>
  );
}

export function LeadReplyBox({ leadId, call, onSent }: { leadId: string; call: Call; onSent: () => void }) {
  const [open, setOpen] = useState(false);
  const [opts, setOpts] = useState<Options | null>(null);
  const [as, setAs] = useState<LeadReplyAs>("team");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  async function start() {
    setOpen(true); setError(""); setNote("");
    try { setOpts((await call({ id: leadId, action: "reply_options" })) as unknown as Options); }
    catch (e) { setError(e instanceof Error ? e.message : "Couldn't check how to reach them."); }
  }
  async function send() {
    const route = opts?.[as];
    if (!text.trim() || busy || !route?.via) return;
    setBusy(true); setError(""); setNote("");
    try {
      const j = await call({ id: leadId, action: "reply", as, text });
      setText(""); setNote(String(j.note ?? "Sent.")); setOpen(false); onSent();
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't send that."); }
    finally { setBusy(false); }
  }

  if (!open) return (
    <div className="mt-2">
      <button onClick={() => void start()} className="border border-rule px-3 py-1.5 font-ui text-xs font-semibold hover:border-crimson">Reply</button>
      {note && <span className="ml-3 text-xs text-emerald-800" role="status">{note}</span>}
    </div>
  );
  const route = opts?.[as];
  return (
    <div className="mt-3 rounded-xl border border-rule p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label="Reply as">
        <span className="text-slate">Reply as</span>
        {([["team", "#NotesApp team"], ["me", "Me"]] as const).map(([k, label]) => (
          <button key={k} onClick={() => setAs(k)} aria-pressed={as === k}
            className={`rounded-full px-3 py-1 font-semibold ${as === k ? "bg-crimson text-paper" : "border border-rule text-ink"}`}>{label}</button>
        ))}
      </div>
      <p className={`mt-2 text-xs ${route && !route.via ? "text-red-700" : "text-slate"}`}>{opts ? route?.note : "Checking how this reaches them…"}</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={LEAD_REPLY_MAX} rows={4} disabled={!!route && !route.via}
        placeholder={as === "team" ? "Write as the #NotesApp team…" : "Write as yourself…"}
        className="mt-2 block w-full rounded-xl border border-rule bg-card px-3 py-2 text-sm outline-none focus:border-crimson disabled:opacity-50" />
      <div className="mt-2 flex items-center gap-3">
        <button onClick={() => void send()} disabled={busy || !text.trim() || !route?.via} className="btn-primary !px-5 !py-1.5 text-xs disabled:opacity-50">
          {busy ? "Sending…" : route?.via === "email" ? "Send email" : "Send"}
        </button>
        <button onClick={() => { setOpen(false); setError(""); }} className="text-xs text-slate underline">Cancel</button>
      </div>
      {error && <p className="mt-2 text-xs text-red-700" role="alert">{error}</p>}
    </div>
  );
}
