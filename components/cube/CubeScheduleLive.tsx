"use client";

import Link from "@/components/IntentLink";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { uploadToR2 } from "@/lib/upload";
import { cubeApi } from "@/lib/cube/client";
import { cubeHref, formatStart } from "@/lib/cube/format";
import { useMainSiteUrl } from "@/lib/use-family-url";
import { useGoLive, useGoLiveWhy } from "@/components/lives/useGoLive";
import { CUBE_CATEGORIES, CUBE_DESCRIPTION_MAX, CUBE_LIVE_OPEN_EARLY_MS, CUBE_TITLE_MAX, type CubeCategory, type CubeVideoDoc } from "@/lib/cube/types";
import { CubeIcon } from "./icons";
import { CubeSignIn } from "./ui";
import { useMember } from "@/lib/member-client";
import { defaultStart, localInput, startProblem } from "./CubeVideoDetails";

// Schedule a live on NotesCube (Adams, 19 Dec 2026: "one should be able to schedule a live with a cover image and link is generated for the
// live so people can start liking commenting sharing and subscribing to the live"). /cube/studio/schedule-live makes one (POST
// /api/cube/studio/lives, lib/cube/upcoming-server.ts scheduleLive) and opens it in the studio, where ScheduledLiveManage shows its link,
// moves it, and from 15 minutes before its time goes live from it on Notes Live (/lives/start?to=cube&scheduled=<id>).

export default function CubeScheduleLive() {
  const { user } = useMember();
  const router = useRouter();
  const allowed = useGoLive();
  const why = useGoLiveWhy();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<CubeCategory>("Other");
  const [cover, setCover] = useState("");
  const [at, setAt] = useState(() => defaultStart());
  const [visibility, setVisibility] = useState<"public" | "unlisted">("public");
  const [busy, setBusy] = useState<"" | "cover" | "save">("");
  const [err, setErr] = useState("");

  if (user === null) return <CubeSignIn icon="studio" title="Schedule a live">Sign in to schedule a live on NotesCube.</CubeSignIn>;
  if (allowed === false) return <div className="mx-auto max-w-[720px] px-4 py-8"><h1 className="text-[22px] font-bold text-white">Schedule a live</h1><p className="mt-2 text-[14px] text-[#d6d6d6]">{why || "You can't go live right now."}</p></div>;

  const problem = !title.trim() ? "Give your live a title." : !cover ? "Add a cover picture." : startProblem(at);
  async function pickCover(f: File) {
    setBusy("cover"); setErr("");
    try { setCover(await uploadToR2(f, "media")); } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (problem) { setErr(problem); return; }
    setBusy("save"); setErr("");
    try {
      const r = await cubeApi<{ video: CubeVideoDoc }>("/api/cube/studio/lives", { body: { title: title.trim(), description, category, thumbnail: cover, startsAt: new Date(at).toISOString(), visibility }, signedIn: true });
      router.push(cubeHref.studioVideo(r.video.id));
    } catch (e2) {
      setErr((e2 as Error).message);
      setBusy("");
    }
  }

  return (
    <div className="mx-auto max-w-[900px] px-3 py-4 sm:px-6">
      <div className="mb-5 flex items-center gap-2">
        <Link href="/cube/studio" className="cube-iconbtn" aria-label="Back to Studio"><CubeIcon name="back" /></Link>
        <h1 className="text-[20px] font-bold text-white">Schedule a live</h1>
      </div>
      <p className="mb-5 text-[14px] text-[#d6d6d6]">You get a link straight away. People can like, comment, share, subscribe and tap Remind me before it starts. From 15 minutes before, you go live from it.</p>
      <form onSubmit={submit} className="grid gap-6 md:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-5">
          <div>
            <label htmlFor="cube-live-title" className="cube-label">Title (required)</label>
            <input id="cube-live-title" className="cube-input" value={title} maxLength={CUBE_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Sunday chat: your questions answered" />
          </div>
          <div>
            <label htmlFor="cube-live-desc" className="cube-label">Description</label>
            <textarea id="cube-live-desc" className="cube-input min-h-[120px] resize-y" value={description} maxLength={CUBE_DESCRIPTION_MAX} onChange={(e) => setDescription(e.target.value)} placeholder="What it's about, who's joining you" />
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="cube-live-at" className="cube-label">Date and time (your time)</label>
              <input id="cube-live-at" type="datetime-local" className="cube-input" value={at} min={localInput(new Date(Date.now() + 15 * 60_000).toISOString())} onChange={(e) => setAt(e.target.value)} />
              <p className="mt-1 text-[12px] text-[#a3a3a3]">{startProblem(at) || formatStart(new Date(at).toISOString())}</p>
            </div>
            <div>
              <label htmlFor="cube-live-cat" className="cube-label">Category</label>
              <select id="cube-live-cat" className="cube-input" value={category} onChange={(e) => setCategory(e.target.value as CubeCategory)}>
                {CUBE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>
          <fieldset>
            <legend className="cube-label">Who can find it</legend>
            <div className="flex flex-wrap gap-2">
              {([["public", "Public", "On your channel and in Coming up"], ["unlisted", "Unlisted", "Only people with the link"]] as const).map(([id, label, note]) => (
                <label key={id} className={`flex flex-1 cursor-pointer items-start gap-2 rounded-lg border p-2.5 ${visibility === id ? "border-[#d4a64a] bg-[#d4a64a]/10" : "border-[#2a2a2a] hover:bg-white/5"}`}>
                  <input type="radio" name="cube-live-vis" checked={visibility === id} onChange={() => setVisibility(id)} className="mt-1 accent-[#d4a64a]" />
                  <span><span className="block text-[14px] font-semibold text-white">{label}</span><span className="block text-[12px] text-[#a3a3a3]">{note}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        <aside className="space-y-4">
          <div>
            <p className="cube-label">Cover picture (required)</p>
            <span className="relative block aspect-video overflow-hidden rounded-lg bg-[#1d1d1d]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {cover ? <img src={cover} alt="Cover" className="h-full w-full object-cover" /> : <span className="cube-pattern flex h-full w-full items-center justify-center text-[12px] text-[#d4a64a]">16:9, 1280×720 is ideal</span>}
            </span>
            <label className="cube-btn cube-btn-ghost mt-2 cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-[#d4a64a]">
              {busy === "cover" ? "Uploading…" : cover ? "Change the cover" : "Upload a cover"}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy === "cover"} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) pickCover(f); }} />
            </label>
            <p className="mt-1 text-[11px] text-[#a3a3a3]">Shown on its page, on shared links, and as the poster while your video is off.</p>
          </div>
          {err && <p role="alert" className="rounded-lg bg-[#2a0f17] px-3 py-2 text-[13px] text-[#f1b5c3]">{err}</p>}
          <button type="submit" disabled={!!busy || !!problem} className="cube-btn cube-btn-maroon w-full">{busy === "save" ? "Scheduling…" : "Schedule the live"}</button>
          {problem && !err && <p className="text-[12px] text-[#a3a3a3]">{problem}</p>}
        </aside>
      </form>
    </div>
  );
}

// A scheduled live in the studio (/cube/studio/videos/<id> for kind "live"): its link to share, its time (move it), and Go live now from
// 15 minutes before. Its words, cover and visibility are changed with the same save as any video (POST /api/cube/studio/videos/[id]).
export function ScheduledLiveManage({ v, onSaved }: { v: CubeVideoDoc; onSaved: (v: CubeVideoDoc) => void }) {
  const [at, setAt] = useState(() => localInput(v.startsAt));
  const [title, setTitle] = useState(v.title);
  const [description, setDescription] = useState(v.description || "");
  const [visibility, setVisibility] = useState<"public" | "unlisted">(v.visibility === "unlisted" ? "unlisted" : "public");
  const [busy, setBusy] = useState<"" | "move" | "save" | "cover">("");
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const goLiveHref = useMainSiteUrl(`/lives/start?to=cube&scheduled=${encodeURIComponent(v.id)}`);
  const started = !!v.liveRoomId;
  const left = v.startsAt ? Date.parse(v.startsAt) - Date.now() : 0;
  const missed = !started && left < -6 * 3_600_000;
  const canGoLive = !started && !missed && left <= CUBE_LIVE_OPEN_EARLY_MS;
  const link = typeof location !== "undefined" ? `${location.origin}${cubeHref.watch(v.id)}` : cubeHref.watch(v.id);

  async function call(path: string, body: Record<string, unknown>, kind: "move" | "save" | "cover", ok: (nv: CubeVideoDoc) => string) {
    setBusy(kind); setMsg(null);
    try {
      const r = await cubeApi<{ video: CubeVideoDoc }>(path, { body, signedIn: true });
      onSaved(r.video);
      setMsg({ kind: "ok", text: ok(r.video) });
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy("");
    }
  }
  async function pickCover(f: File) {
    setBusy("cover"); setMsg(null);
    let url = "";
    try { url = await uploadToR2(f, "media"); } catch (e) { setMsg({ kind: "err", text: (e as Error).message }); setBusy(""); return; }
    await call(`/api/cube/studio/videos/${encodeURIComponent(v.id)}`, { thumbnail: url }, "cover", () => "Cover changed.");
  }
  async function copy() {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setMsg({ kind: "err", text: "Couldn't copy. Press and hold the link to copy it." }); }
  }
  const problem = startProblem(at);
  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,420px)_1fr]" data-cube-scheduled-live>
      <div className="space-y-3">
        <span className="relative block aspect-video overflow-hidden rounded-xl bg-[#1d1d1d]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {v.thumbnail ? <img src={v.thumbnail} alt="Cover" className="h-full w-full object-cover" /> : <span className="cube-pattern block h-full w-full" />}
          <span className="absolute left-2 top-2 rounded bg-[#7A0328] px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white">Live</span>
        </span>
        <label className="cube-btn cube-btn-ghost cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-[#d4a64a]">
          {busy === "cover" ? "Uploading…" : "Change the cover"}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) pickCover(f); }} />
        </label>
        <div className="cube-card p-4">
          <p className="text-[13px] font-semibold text-white">Its link</p>
          <p className="mt-1 break-all text-[13px] text-[#e8c77d]">{link}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={copy} className="cube-btn cube-btn-ghost"><CubeIcon name={copied ? "check" : "link"} size={16} /> {copied ? "Copied" : "Copy link"}</button>
            <Link href={cubeHref.watch(v.id)} className="cube-btn cube-btn-ghost"><CubeIcon name="play" size={16} /> Open its page</Link>
          </div>
          <p className="mt-2 text-[12px] text-[#a3a3a3]">{v.reminders ?? 0} {v.reminders === 1 ? "person has" : "people have"} set a reminder · {v.likes} {v.likes === 1 ? "like" : "likes"} · {v.comments} {v.comments === 1 ? "comment" : "comments"}</p>
        </div>
      </div>
      <div className="space-y-4">
        <div className="cube-card space-y-3 p-4">
          <p className="text-[13px] font-semibold text-white">{started ? "You went live from this" : missed ? "This live's time has passed" : `Live ${formatStart(v.startsAt)}`}</p>
          {started ? (
            <p className="text-[13px] text-[#d6d6d6]">Its page sends people into the live while it's on, and to the replay on NotesCube afterwards if you recorded it.</p>
          ) : (
            <>
              {canGoLive
                ? <a href={goLiveHref} className="cube-btn cube-btn-maroon" data-cube-golive-scheduled><CubeIcon name="live" size={18} /> Go live now</a>
                : !missed && <p className="text-[13px] text-[#a3a3a3]">Go live now unlocks 15 minutes before its time. People with a reminder hear about an hour before, and again as it starts.</p>}
              <div>
                <label htmlFor="cube-live-move" className="cube-label">{missed ? "Schedule it again for" : "Move it to"}</label>
                <input id="cube-live-move" type="datetime-local" className="cube-input" value={at} onChange={(e) => setAt(e.target.value)} />
                {at !== localInput(v.startsAt) && problem && <p className="mt-1 text-[12px] text-[#f1b5c3]">{problem}</p>}
              </div>
              <button type="button" disabled={!!busy || !!problem || at === localInput(v.startsAt) || missed} onClick={() => call(`/api/cube/studio/videos/${encodeURIComponent(v.id)}/schedule`, { startsAt: new Date(at).toISOString() }, "move", (nv) => `Moved to ${formatStart(nv.startsAt)}. People with a reminder were told.`)} className="cube-btn cube-btn-ghost">{busy === "move" ? "Moving…" : "Change time"}</button>
              {missed && <p className="text-[12px] text-[#a3a3a3]">A live that didn't start can't be moved. Schedule a new one from the studio.</p>}
            </>
          )}
        </div>
        <form className="cube-card space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); void call(`/api/cube/studio/videos/${encodeURIComponent(v.id)}`, { title: title.trim(), description, visibility }, "save", () => "Saved."); }}>
          <div>
            <label htmlFor="cube-live-edit-title" className="cube-label">Title</label>
            <input id="cube-live-edit-title" className="cube-input" value={title} maxLength={CUBE_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label htmlFor="cube-live-edit-desc" className="cube-label">Description</label>
            <textarea id="cube-live-edit-desc" className="cube-input min-h-[100px] resize-y" value={description} maxLength={CUBE_DESCRIPTION_MAX} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Who can find it">
            {(["public", "unlisted"] as const).map((o) => (
              <button key={o} type="button" aria-pressed={visibility === o} onClick={() => setVisibility(o)} className="cube-chip capitalize">{o}</button>
            ))}
          </div>
          <button type="submit" disabled={!!busy || !title.trim()} className="cube-btn cube-btn-gold">{busy === "save" ? "Saving…" : "Save"}</button>
        </form>
        {msg && <p role={msg.kind === "err" ? "alert" : "status"} className={`rounded-lg px-3 py-2 text-[13px] ${msg.kind === "err" ? "bg-[#2a0f17] text-[#f1b5c3]" : "bg-[#132016] text-[#a6e3b0]"}`}>{msg.text}</p>}
      </div>
    </div>
  );
}
