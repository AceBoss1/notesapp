"use client";
// Media Studio Pro Phase 2 (docs/MEDIA_STUDIO_PRO.md): bring in comments from the creator's own YouTube and Facebook lives. #NotesApp,
// ClockIt-Na and NotesCube comments are already in the chat, each with its mark; this card adds the two outside platforms. The server reads
// them with our keys (lib/platform-comments-server.ts); until a key is set, the card says so and never shows them as connected.
import { useEffect, useState } from "react";
import { CHAT_SOURCE_STYLE } from "@/lib/live-destinations";
import { capi } from "@/components/community/api";
import { ring } from "./StudioShell";

type Status = { youtube: boolean; facebook: boolean };
const LABEL = { youtube: "YouTube", facebook: "Facebook" } as const;
const HINT = { youtube: "youtube.com/live/… or youtu.be/…", facebook: "facebook.com/yourpage/videos/…" } as const;

export default function PlatformComments({ connected, onConnect, status: given }: {
  connected: { youtube?: string; facebook?: string }; // the connected video's id, if any
  onConnect: (platform: "youtube" | "facebook", link: string) => Promise<unknown>;
  status?: Status; // given in the try-out; otherwise asked of the server
}) {
  const [status, setStatus] = useState<Status | null>(given ?? null);
  useEffect(() => {
    if (given) return;
    capi("/api/lives", { action: "comments_status" }).then((s) => setStatus(s as Status)).catch(() => setStatus({ youtube: false, facebook: false }));
  }, [given]);
  const [link, setLink] = useState({ youtube: "", facebook: "" });
  const [busy, setBusy] = useState(""), [err, setErr] = useState("");
  const go = async (p: "youtube" | "facebook", value: string) => {
    setBusy(p); setErr("");
    try { await onConnect(p, value); setLink((l) => ({ ...l, [p]: "" })); } catch (e) { setErr(e instanceof Error ? e.message : "That didn't work."); } finally { setBusy(""); }
  };
  return (
    <div className="space-y-2 text-xs" data-platform-comments>
      <p className="font-ui text-sm font-bold">Comments from other platforms</p>
      <p className="text-white/55">#NotesApp, ClockIt-Na and NotesCube comments are already here. Paste your own live&apos;s link to bring its comments in too.</p>
      {(["youtube", "facebook"] as const).map((p) => {
        const on = !!connected[p];
        const ready = status?.[p];
        return (
          <div key={p} className="rounded-lg bg-white/[0.04] p-2.5" data-platform={p}>
            <div className="flex items-center gap-2">
              <span className={`rounded px-1.5 py-0.5 font-ui text-[10px] font-extrabold ${CHAT_SOURCE_STYLE[p]}`}>{LABEL[p]}</span>
              <span className="min-w-0 flex-1 truncate text-white/70">
                {on ? "Comments are coming in" : status === null ? "Checking…" : ready ? "Not connected" : p === "facebook" ? "Switches on once Meta approves #NotesApp" : "Not switched on for #NotesApp yet"}
              </span>
              {on && <button type="button" disabled={busy === p} onClick={() => void go(p, "")} className={`rounded-full bg-white/10 px-2.5 py-1 font-ui text-[11px] font-bold ${ring}`}>Stop</button>}
            </div>
            {!on && ready && (
              <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (link[p].trim()) void go(p, link[p]); }}>
                <input value={link[p]} onChange={(e) => setLink({ ...link, [p]: e.target.value })} placeholder={HINT[p]} aria-label={`Your ${LABEL[p]} live's link`}
                  className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none" />
                <button disabled={!link[p].trim() || busy === p} className={`rounded-full bg-white px-3 py-1.5 font-ui text-[11px] font-bold text-ink disabled:opacity-40 ${ring}`}>Connect</button>
              </form>
            )}
          </div>
        );
      })}
      {err && <p className="text-[#FF8A8A]" role="alert">{err}</p>}
    </div>
  );
}
