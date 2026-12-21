"use client";

import { useEffect, useRef, useState } from "react";
import { cubeApi } from "@/lib/cube/client";
import { formatDuration } from "@/lib/cube/format";
import type { CubeChapter, CubeVideoDoc, CubeVideoView } from "@/lib/cube/types";
import { CubeIcon } from "./icons";
import type { PlayerControl } from "./CubePlayer";

// Under the player (Adams, 17 Dec 2026: "Do 1 to 3"): the AI summary of what the video covers and its chapters, made from the video's
// captions by lib/cube/ai-server.ts. A chapter jumps the player there. While they're still being made (video.aiPending), the page asks
// POST /api/cube/videos/[id]/ai every 20 seconds (only while the tab is open and showing), which also moves the work along; they appear
// here when ready. The captions themselves are in the player's own CC button.
export function useAiNudge(video: Pick<CubeVideoView, "id" | "aiPending">, onReady: (r: { summary?: string; chapters?: CubeChapter[] }) => void) {
  const cb = useRef(onReady);
  cb.current = onReady;
  useEffect(() => {
    if (!video.aiPending) return;
    let live = true, tries = 0;
    let t: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      if (!live || tries++ > 45) return;
      if (document.visibilityState === "visible") {
        const r = await cubeApi<{ pending?: boolean; summary?: string; chapters?: CubeChapter[] }>(`/api/cube/videos/${encodeURIComponent(video.id)}/ai`, { method: "POST" }).catch(() => null);
        if (!live) return;
        if (r && r.pending === false) { cb.current({ summary: r.summary, chapters: r.chapters }); return; }
      }
      t = setTimeout(tick, 20_000);
    };
    t = setTimeout(tick, 1500);
    return () => { live = false; if (t) clearTimeout(t); };
  }, [video.id, video.aiPending]);
}

export default function CubeAiSummary({ video, control, onReady }: {
  video: CubeVideoView; control: PlayerControl | null; onReady: (r: { summary?: string; chapters?: CubeChapter[] }) => void;
}) {
  const [all, setAll] = useState(false);
  const [current, setCurrent] = useState<number | undefined>();
  useAiNudge(video, onReady);
  const hasChapters = !!video.chapters?.length;
  // Which chapter is playing, read once a second while there are chapters to mark.
  useEffect(() => {
    if (!control || !hasChapters) return;
    const t = setInterval(() => setCurrent(control.time()), 1000);
    return () => clearInterval(t);
  }, [control, hasChapters]);
  const onSeek = control ? (sec: number) => control.seek(sec) : undefined;
  const chapters = video.chapters ?? [];
  if (!video.summary && !chapters.length) {
    if (!video.aiPending) return null;
    return (
      <p className="mt-4 flex items-center gap-2 rounded-xl bg-[#1a1a1a] p-3 text-[13px] text-[#a3a3a3]">
        <CubeIcon name="clock" size={16} /> A summary and chapters are being made from this video&rsquo;s words. They&rsquo;ll show here.
      </p>
    );
  }
  const at = typeof current === "number" ? chapters.reduce((n, c, i) => (c.t <= current ? i : n), -1) : -1;
  const shown = all ? chapters : chapters.slice(0, 6);
  return (
    <section aria-labelledby="cube-ai-summary" className="mt-4 rounded-xl bg-[#1a1a1a] p-3 text-[14px] text-[#e5e5e5]">
      <h2 id="cube-ai-summary" className="flex items-center gap-2 font-semibold text-white"><CubeIcon name="sparkle" size={16} /> Summary</h2>
      {video.summary && <p className="mt-1 leading-relaxed">{video.summary}</p>}
      {chapters.length > 0 && (
        <>
          <h3 className="mt-3 text-[13px] font-semibold text-white">Chapters</h3>
          <ol className="mt-1 grid gap-0.5">
            {shown.map((c, i) => (
              <li key={`${c.t}-${i}`}>
                <button type="button" onClick={() => onSeek?.(c.t)} disabled={!onSeek} aria-current={i === at ? "step" : undefined}
                  className={`cube-focus flex w-full items-baseline gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-[#262626] disabled:cursor-default ${i === at ? "bg-[#262626]" : ""}`}>
                  <span className="w-14 shrink-0 font-mono text-[12px] text-[#e8c77d]">{formatDuration(c.t)}</span>
                  <span className="min-w-0 break-words">{c.title}</span>
                </button>
              </li>
            ))}
          </ol>
          {chapters.length > 6 && <button type="button" onClick={() => setAll((a) => !a)} aria-expanded={all} className="cube-focus mt-1 rounded text-[13px] font-semibold text-white">{all ? "Show fewer" : `All ${chapters.length} chapters`}</button>}
        </>
      )}
      <p className="mt-2 text-[11px] text-[#8f8f8f]">Made by Nana AI from the video&rsquo;s words. It can get things wrong.</p>
    </section>
  );
}

// The studio's card for one video: its summary and chapters as viewers see them, still being made, or why there are none, and the
// creator's switch to hide them (POST /api/cube/studio/videos/[id] { aiOff }). The captions are in the player's CC button either way.
export function StudioAiCard({ video, onSaved }: { video: CubeVideoDoc; onSaved: (v: CubeVideoDoc) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [extra, setExtra] = useState<{ summary?: string; chapters?: CubeChapter[] } | null>(null);
  useAiNudge(video, (r) => setExtra(r));
  if (video.kind === "audio" || video.status !== "ready") return null;
  const summary = extra?.summary ?? video.summary, chapters = extra?.chapters ?? video.chapters ?? [];
  const pending = video.aiPending && !extra;
  async function toggle(off: boolean) {
    setBusy(true); setErr("");
    try {
      const r = await cubeApi<{ video: CubeVideoDoc }>(`/api/cube/studio/videos/${encodeURIComponent(video.id)}`, { body: { aiOff: off }, signedIn: true });
      onSaved(r.video);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <section aria-labelledby="studio-ai" className="cube-card mt-6 p-4 text-[14px] text-[#e5e5e5]">
      <h2 id="studio-ai" className="flex items-center gap-2 text-[16px] font-semibold text-white"><CubeIcon name="sparkle" size={18} /> Captions, summary and chapters</h2>
      <p className="mt-1 text-[13px] text-[#a3a3a3]">NotesCube writes English captions for every video (the CC button in the player), then an AI summary and chapters from them.</p>
      {pending ? <p className="mt-3 text-[13px] text-[#a3a3a3]">Still being made. This can take a few minutes for a long video.</p>
        : summary || chapters.length ? (
          <div className="mt-3">
            {summary && <p className="leading-relaxed">{summary}</p>}
            {chapters.length > 0 && <ol className="mt-2 grid gap-0.5 text-[13px]">{chapters.map((c, i) => <li key={`${c.t}-${i}`}><span className="mr-3 font-mono text-[#e8c77d]">{formatDuration(c.t)}</span>{c.title}</li>)}</ol>}
          </div>
        ) : <p className="mt-3 text-[13px] text-[#a3a3a3]">No summary for this video: it has too few spoken words, or it was uploaded before summaries started.</p>}
      <label className="mt-4 flex items-center gap-2 text-[14px]">
        <input type="checkbox" checked={!video.aiOff} disabled={busy} onChange={(e) => toggle(!e.target.checked)} className="h-4 w-4 accent-[#d4a64a]" />
        Show the summary and chapters on the watch page
      </label>
      {err && <p role="alert" className="mt-2 text-[13px] text-[#f1b5c3]">{err}</p>}
    </section>
  );
}
