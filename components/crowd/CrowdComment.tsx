"use client";

import { useEffect, useState, type FormEvent } from "react";
import { CROWD_COMMENT_MAX, cleanCrowdComment } from "@/lib/crowd-comments";
import type { CrowdPlace } from "@/lib/crowd-tube";
import { ELECTION_PATH } from "@/lib/election-page";

// The comment box on the crowd's page (lib/crowd-comments.ts). What people write goes to the live's own chat, where the team picks what goes
// on air. Typing is open to all; sending needs an account, asked for only then, and the words are kept for when they come back.
export type OwnComment = { id: string; name: string; text: string };
const KEY = "na-crowd-comment";
export default function CrowdComment({ id, page = false, place, member, sample = false, onSent }: { id: string; page?: boolean; place?: CrowdPlace; member: () => Promise<boolean>; sample?: boolean; onSent: (c: OwnComment) => void }) {
  const [text, setText] = useState("");
  useEffect(() => { try { const kept = sessionStorage.getItem(KEY); if (kept) setText((t) => t || kept); } catch { /* no storage */ } }, []);
  const [says, setSays] = useState("");
  const [join, setJoin] = useState(""); // where to come back to, once they were asked to join
  const [busy, setBusy] = useState(false);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const c = cleanCrowdComment(text);
    if (!c.ok) { setSays(c.error); return; }
    if (sample) { onSent({ id: `s${text}`, name: "You", text: c.text }); setText(""); setSays("Sent."); return; }
    setBusy(true); setSays("");
    try {
      if (!(await member().catch(() => false))) { try { sessionStorage.setItem(KEY, c.text); } catch { /* they'll type it again */ } setJoin(encodeURIComponent(place ? window.location.pathname : page ? ELECTION_PATH : `/watch/${id}`)); return; }
      const { auth } = await import("@/lib/firebase");
      const r = await fetch("/api/lives/crowd", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.currentUser?.getIdToken()}` }, body: JSON.stringify({ action: "comment", id, text: c.text, ...(place ? { src: place } : {}) }) });
      const j = (await r.json().catch(() => ({}))) as Partial<OwnComment> & { shown?: boolean; error?: string };
      if (!r.ok || !j.id) { setSays(j.error || "That didn't go through. Try again."); return; }
      if (j.shown) onSent({ id: j.id, name: j.name ?? "You", text: j.text ?? c.text });
      setSays(j.shown ? "Sent to the live." : "Sent to the live's team. Comments from under-18s aren't shown here.");
      setText(""); try { sessionStorage.removeItem(KEY); } catch { /* nothing kept */ }
    } catch { setSays("That didn't go through. Check your connection and try again."); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={(e) => void send(e)} className="mt-3" data-crowd-comment>
      <div className="flex gap-2">
        <label htmlFor="crowd-comment" className="sr-only">Your comment</label>
        <input id="crowd-comment" value={text} onChange={(e) => { setText(e.target.value); setSays(""); }} maxLength={CROWD_COMMENT_MAX} placeholder="Say something" autoComplete="off" enterKeyHint="send" className="min-w-0 flex-1 rounded-full bg-white px-4 py-2.5 text-base text-[#1A1210] placeholder:text-[#1A1210]/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white" />
        <button type="submit" disabled={busy || !text.trim()} className="rounded-full bg-white px-4 py-2.5 font-ui text-sm font-bold text-[#1A1210] disabled:opacity-50">{busy ? "Sending…" : "Send"}</button>
      </div>
      {join && <p className="mt-2 text-sm text-white/85" role="status">Comments are for members. <a href={`/signup?next=${join}`} className="font-bold underline">Join free</a> or <a href={`/login?next=${join}`} className="font-bold underline">sign in</a>, and your words will be here when you&apos;re back.</p>}
      {says && <p className="mt-2 text-sm text-white/85" role="status">{says}</p>}
    </form>
  );
}
