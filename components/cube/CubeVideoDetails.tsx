"use client";

import { useEffect, useState } from "react";
import { uploadToR2 } from "@/lib/upload";
import { cubeApi } from "@/lib/cube/client";
import { cubeHref, formatDuration, formatStart, parseTags, processingProgress } from "@/lib/cube/format";
import {
  CUBE_CATEGORIES, CUBE_DESCRIPTION_MAX, CUBE_TAGS_MAX, CUBE_TITLE_MAX, type CubeCategory, type CubeVideoDoc, type CubeVisibility,
} from "@/lib/cube/types";
import { CubeIcon } from "./icons";

// The details of a NotesCube video, for the upload page and the studio's Edit page (owner, 2 Dec 2026): title, description, tags,
// category, visibility, made for kids, 18+, comments on or off, and the thumbnail. Save writes them (POST /api/cube/studio/videos/[id]);
// Publish saves, then asks the server to publish (POST …/publish), which it does only once Stream has finished processing and the content
// checks pass, so the button waits for "ready" (`video.status`, which the page polls). A video already published just saves.
export type DetailsValue = {
  title: string; description: string; tags: string; category: CubeCategory; visibility: CubeVisibility;
  madeForKids: boolean; ageRestricted: boolean; commentsOff: boolean; thumbnail?: string;
};

export const detailsFrom = (v: Partial<CubeVideoDoc> & { title?: string }): DetailsValue => ({
  title: v.title || "", description: v.description || "", tags: (v.tags || []).join(", "), category: (v.category as CubeCategory) || "Other",
  visibility: v.visibility || "public", madeForKids: !!v.madeForKids, ageRestricted: !!v.ageRestricted, commentsOff: !!v.commentsOff, thumbnail: v.thumbnail,
});

const VISIBILITY: { id: CubeVisibility; label: string; note: string; icon: "globe" | "link" | "lock" }[] = [
  { id: "public", label: "Public", note: "Everyone can find and watch it", icon: "globe" },
  { id: "unlisted", label: "Unlisted", note: "Anyone with the link can watch", icon: "link" },
  { id: "private", label: "Private", note: "Only you can watch", icon: "lock" },
];

export default function CubeVideoDetails({ videoId, video, initial, uploading, onSaved }: {
  videoId: string | null; // null while the upload is still being set up: the form fills in, Save waits
  video: Pick<CubeVideoDoc, "status" | "durationSec" | "publishedAt" | "visibility" | "kind" | "processingPct" | "processingSince" | "processingFromPct" | "processingState"> & { thumbnail?: string; startsAt?: string; reminders?: number } | null;
  initial: DetailsValue;
  uploading?: boolean; // the file is still on its way to Stream
  onSaved?: (v: CubeVideoDoc | null, published: boolean) => void;
}) {
  const [d, setD] = useState<DetailsValue>(initial);
  const [busy, setBusy] = useState<"" | "save" | "publish" | "thumb">("");
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const set = <K extends keyof DetailsValue>(k: K, v: DetailsValue[K]) => { setD((x) => ({ ...x, [k]: v })); setDirty(true); };
  // Kids' videos: no comments and no 18+ (the server enforces this too).
  useEffect(() => { if (d.madeForKids && (d.ageRestricted || !d.commentsOff)) setD((x) => ({ ...x, ageRestricted: false, commentsOff: true })); }, [d.madeForKids, d.ageRestricted, d.commentsOff]);

  const published = !!video?.publishedAt;
  const ready = video?.status === "ready";
  const titleOk = d.title.trim().length > 0;
  // A premiere (Adams, 19 Dec 2026: "schedule a video drop date like a premiere"): published with a time instead of now. Its page and
  // link work at once (likes, comments, Remind me); it plays at its time. It needs a cover of its own and is public or unlisted.
  const [when, setWhen] = useState<"now" | "premiere">("now");
  const [premiereAt, setPremiereAt] = useState(() => defaultStart());
  const hasCover = !!(d.thumbnail || (video?.kind === "audio" && video?.thumbnail));
  const premiereProblem = when !== "premiere" ? "" : !hasCover ? "Upload a cover (thumbnail) for the premiere: it's what people see and share until it plays."
    : d.visibility === "private" ? "A premiere is public or unlisted, so people can find it before it plays." : startProblem(premiereAt);

  function body() {
    return {
      title: d.title.trim().slice(0, CUBE_TITLE_MAX), description: d.description.slice(0, CUBE_DESCRIPTION_MAX), tags: parseTags(d.tags, CUBE_TAGS_MAX),
      category: d.category, visibility: d.visibility, madeForKids: d.madeForKids, ageRestricted: d.ageRestricted, commentsOff: d.commentsOff,
      ...(d.thumbnail ? { thumbnail: d.thumbnail } : {}),
    };
  }

  async function save(publish: boolean) {
    if (!videoId || !titleOk) return;
    setBusy(publish ? "publish" : "save"); setMsg(null);
    try {
      let r = await cubeApi<{ video: CubeVideoDoc }>(`/api/cube/studio/videos/${encodeURIComponent(videoId)}`, { body: body(), signedIn: true });
      const premiere = publish && when === "premiere";
      if (publish) r = await cubeApi<{ video: CubeVideoDoc }>(`/api/cube/studio/videos/${encodeURIComponent(videoId)}/publish`, { method: "POST", body: premiere ? { startsAt: new Date(premiereAt).toISOString() } : {}, signedIn: true });
      setDirty(false);
      setMsg({ kind: "ok", text: premiere ? `Premiere scheduled for ${formatStart(r?.video?.startsAt)}. Share the link below: people can like, comment and set a reminder now.` : publish ? (d.visibility === "private" ? "Published privately. Only you can watch it." : "Published. Your video is live on NotesCube.") : "Saved." });
      onSaved?.(r?.video ?? null, publish);
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy("");
    }
  }

  async function pickThumb(file: File) {
    setBusy("thumb"); setMsg(null);
    try {
      set("thumbnail", await uploadToR2(file, "media"));
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy("");
    }
  }

  const audio = video?.kind === "audio";
  // Processing shows Stream's own percentage and, once there's enough to go on, about how long is left (owner, 14 Dec 2026).
  // A tick every 15s keeps "about N minutes left" current between the page's reads of the server.
  const [now, setNow] = useState(() => new Date());
  const processing = !uploading && !audio && video?.status === "processing";
  useEffect(() => {
    if (!processing) return;
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, [processing]);
  const progress = processing ? processingProgress(video, now) : null;
  const statusLine = uploading ? "Uploading… you can fill in the details meanwhile."
    : audio && video?.status === "ready" ? `Uploaded and checked${video.durationSec ? ` · ${formatDuration(video.durationSec)}` : ""}`
    : audio && video?.status === "failed" ? "This audio couldn't be used. Try uploading it again."
    : !video ? "Getting ready…"
    : video.status === "ready" ? `Processing done${video.durationSec ? ` · ${formatDuration(video.durationSec)}` : ""}`
    : video.status === "failed" ? "Stream couldn't process this video. Try uploading it again."
    : video.status === "removed" ? "This video was removed."
    : progress && (progress.pct !== null || video.processingState === "queued" || video.processingState === "downloading") ? `${progress.text} Publish unlocks when it's done.`
    : "Processing… Publish unlocks when it's done (usually a few minutes).";

  return (
    <form className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]" onSubmit={(e) => { e.preventDefault(); save(!published); }}>
      <div className="space-y-5">
        <div>
          <label htmlFor="cube-title" className="cube-label">Title (required)</label>
          <input id="cube-title" className="cube-input" value={d.title} maxLength={CUBE_TITLE_MAX} required onChange={(e) => set("title", e.target.value)} placeholder="Add a title that describes your video" aria-describedby="cube-title-count" />
          <p id="cube-title-count" className="mt-1 text-right text-[11px] text-[#6f6f6f]">{d.title.length}/{CUBE_TITLE_MAX}</p>
        </div>
        <div>
          <label htmlFor="cube-desc" className="cube-label">Description</label>
          <textarea id="cube-desc" className="cube-input min-h-[140px] resize-y" value={d.description} maxLength={CUBE_DESCRIPTION_MAX} onChange={(e) => set("description", e.target.value)} placeholder="Tell viewers about your video" />
          <p className="mt-1 text-right text-[11px] text-[#6f6f6f]">{d.description.length}/{CUBE_DESCRIPTION_MAX}</p>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="cube-tags" className="cube-label">Tags</label>
            <input id="cube-tags" className="cube-input" value={d.tags} onChange={(e) => set("tags", e.target.value)} placeholder="music, lagos, live" aria-describedby="cube-tags-help" />
            <p id="cube-tags-help" className="mt-1 text-[11px] text-[#7d7d7d]">Separate with commas, up to {CUBE_TAGS_MAX}.</p>
          </div>
          <div>
            <label htmlFor="cube-cat" className="cube-label">Category</label>
            <select id="cube-cat" className="cube-input" value={d.category} onChange={(e) => set("category", e.target.value as CubeCategory)}>
              {CUBE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>

        <fieldset>
          <legend className="cube-label">{audio ? "Cover picture" : "Thumbnail"}</legend>
          <div className="flex flex-wrap items-center gap-4">
            <span className={`relative block overflow-hidden rounded-lg bg-[#1d1d1d] ${audio ? "aspect-square w-32" : "aspect-video w-48"}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {d.thumbnail || video?.thumbnail ? <img src={d.thumbnail || video?.thumbnail} alt="Thumbnail" className="h-full w-full object-cover" /> : <span className="cube-pattern flex h-full w-full items-center justify-center text-[11px] text-[#d4a64a]">Stream picks one</span>}
            </span>
            <label className="cube-btn cube-btn-ghost cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-[#d4a64a]">
              {busy === "thumb" ? "Uploading…" : audio ? "Change the cover" : "Upload a thumbnail"}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy === "thumb"} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) pickThumb(f); }} />
            </label>
          </div>
          <p className="mt-1 text-[11px] text-[#7d7d7d]">{audio ? "Shown on the card and while the audio plays. A square picture works best." : "A 16:9 picture, 1280×720 is ideal. Without one, a frame from the video is used."}</p>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="cube-label">Audience</legend>
          <Toggle id="cube-kids" checked={d.madeForKids} onChange={(v) => set("madeForKids", v)} label="Made for kids" note="Comments are off and nothing is personalised on kids' videos." />
          <Toggle id="cube-18" checked={d.ageRestricted} disabled={d.madeForKids} onChange={(v) => set("ageRestricted", v)} label="Age-restricted (18+)" note="Hidden from guests, kids and teens." />
          <Toggle id="cube-comments" checked={!d.commentsOff} disabled={d.madeForKids} onChange={(v) => set("commentsOff", !v)} label="Allow comments" />
        </fieldset>
      </div>

      <aside className="space-y-5">
        <div className="cube-card p-4">
          <p className="text-[13px] font-semibold text-white">Status</p>
          <p className={`mt-1 flex items-start gap-2 text-[13px] ${video?.status === "failed" ? "text-[#e7a3b3]" : ready ? "text-[#a6e3b0]" : "text-[#e8c77d]"}`} role="status" aria-live="polite">
            {!ready && video?.status !== "failed" && <span className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" aria-hidden="true" />}
            {ready && <CubeIcon name="check" size={16} />}
            {statusLine}
          </p>
          {progress && progress.pct !== null && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#1d1d1d]" role="progressbar" aria-label="Processing" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.pct}>
              <div className="h-full rounded-full bg-gradient-to-r from-[#7A0328] to-[#d4a64a] transition-[width] motion-reduce:transition-none" style={{ width: `${Math.max(2, progress.pct)}%` }} />
            </div>
          )}
          {videoId && <p className="mt-3 truncate text-[12px] text-[#8f8f8f]">Link: <a className="cube-focus rounded text-[#e8c77d] hover:underline" href={cubeHref.watch(videoId)}>{cubeHref.watch(videoId)}</a></p>}
        </div>

        <fieldset className="cube-card p-4">
          <legend className="sr-only">Visibility</legend>
          <p className="mb-2 text-[13px] font-semibold text-white" aria-hidden="true">Visibility</p>
          <div className="space-y-2">
            {VISIBILITY.map((o) => (
              <label key={o.id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-2.5 ${d.visibility === o.id ? "border-[#d4a64a] bg-[#d4a64a]/10" : "border-[#2a2a2a] hover:bg-white/5"}`}>
                <input type="radio" name="cube-vis" value={o.id} checked={d.visibility === o.id} onChange={() => set("visibility", o.id)} className="mt-1 accent-[#d4a64a]" />
                <span>
                  <span className="flex items-center gap-1.5 text-[14px] font-semibold text-white"><CubeIcon name={o.icon} size={16} /> {o.label}</span>
                  <span className="block text-[12px] text-[#a3a3a3]">{o.note}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {!published && (
          <fieldset className="cube-card p-4" data-cube-when>
            <legend className="sr-only">When it goes out</legend>
            <p className="mb-2 text-[13px] font-semibold text-white" aria-hidden="true">When it goes out</p>
            <div className="space-y-2">
              {([["now", "Publish when I press Publish", "It plays as soon as it's published."], ["premiere", "Premiere at a set time", "Its page and link go up now, so people can like, comment, share, subscribe and tap Remind me. It plays at its time."]] as const).map(([id, label, note]) => (
                <label key={id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-2.5 ${when === id ? "border-[#d4a64a] bg-[#d4a64a]/10" : "border-[#2a2a2a] hover:bg-white/5"}`}>
                  <input type="radio" name="cube-when" value={id} checked={when === id} onChange={() => setWhen(id)} className="mt-1 accent-[#d4a64a]" />
                  <span><span className="block text-[14px] font-semibold text-white">{label}</span><span className="block text-[12px] text-[#a3a3a3]">{note}</span></span>
                </label>
              ))}
            </div>
            {when === "premiere" && (
              <div className="mt-3">
                <label htmlFor="cube-premiere-at" className="cube-label">Premiere date and time (your time)</label>
                <input id="cube-premiere-at" type="datetime-local" className="cube-input" value={premiereAt} min={localInput(new Date(Date.now() + 15 * 60_000).toISOString())} onChange={(e) => setPremiereAt(e.target.value)} />
                {premiereProblem ? <p className="mt-1 text-[12px] text-[#f1b5c3]">{premiereProblem}</p> : <p className="mt-1 text-[12px] text-[#a3a3a3]">{formatStart(new Date(premiereAt).toISOString())}</p>}
              </div>
            )}
          </fieldset>
        )}
        {published && video?.startsAt && video.status === "ready" && <PremiereCard videoId={videoId!} video={video} onSaved={(v) => onSaved?.(v, true)} />}

        {msg && <p role={msg.kind === "err" ? "alert" : "status"} className={`rounded-lg px-3 py-2 text-[13px] ${msg.kind === "err" ? "bg-[#2a0f17] text-[#f1b5c3]" : "bg-[#132016] text-[#a6e3b0]"}`}>{msg.text}</p>}

        <div className="flex flex-wrap gap-2">
          {published ? (
            <button type="submit" disabled={!videoId || !titleOk || !!busy || !dirty} className="cube-btn cube-btn-gold flex-1">{busy === "save" ? "Saving…" : dirty ? "Save changes" : "Saved"}</button>
          ) : (
            <>
              <button type="button" onClick={() => save(false)} disabled={!videoId || !titleOk || !!busy} className="cube-btn cube-btn-ghost">{busy === "save" ? "Saving…" : "Save draft"}</button>
              <button type="submit" disabled={!videoId || !titleOk || !!busy || !ready || uploading || !!premiereProblem} className="cube-btn cube-btn-maroon flex-1" title={!ready ? "Publish unlocks when processing is done" : undefined}>
                {busy === "publish" ? (when === "premiere" ? "Scheduling…" : "Publishing…") : when === "premiere" ? "Schedule premiere" : "Publish"}
              </button>
            </>
          )}
        </div>
        {!published && !ready && <p className="text-[12px] text-[#7d7d7d]">You can save a draft now and publish later from the studio.</p>}
      </aside>
    </form>
  );
}

function Toggle({ id, checked, onChange, label, note, disabled }: { id: string; checked: boolean; onChange: (v: boolean) => void; label: string; note?: string; disabled?: boolean }) {
  return (
    <div className={`flex items-start justify-between gap-4 ${disabled ? "opacity-50" : ""}`}>
      <label htmlFor={id} className="min-w-0">
        <span className="block text-[14px] text-white">{label}</span>
        {note && <span className="block text-[12px] text-[#8f8f8f]">{note}</span>}
      </label>
      <button id={id} type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={`cube-focus relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors motion-reduce:transition-none ${checked ? "bg-[#7A0328]" : "bg-[#3a3a3a]"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all motion-reduce:transition-none ${checked ? "left-[22px]" : "left-0.5"}`} />
      </button>
    </div>
  );
}

// ── Premieres and scheduled lives: picking a time ─────────────────────────────────────────────────────────────────────────────
// A datetime-local value ("2026-12-20T20:00") in this device's time zone, from an ISO time.
export function localInput(iso: string | undefined): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "";
  const d = new Date(t);
  return new Date(t - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
// Tomorrow at the next whole hour: the time the form starts on.
export function defaultStart(): string {
  const d = new Date(Date.now() + 86_400_000);
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return localInput(d.toISOString());
}
// The server checks again (lib/cube/rules.ts cleanStartsAt): at least 15 minutes ahead, at most 180 days.
export function startProblem(local: string): string {
  const t = Date.parse(local);
  if (!local || !Number.isFinite(t)) return "Pick a date and time.";
  if (t < Date.now() + 14 * 60_000) return "Pick a time at least 15 minutes from now.";
  if (t > Date.now() + 180 * 86_400_000) return "Pick a time within the next 180 days.";
  return "";
}

// A premiere that's scheduled: when it plays, move it, or release it now.
function PremiereCard({ videoId, video, onSaved }: { videoId: string; video: { startsAt?: string; reminders?: number }; onSaved: (v: CubeVideoDoc) => void }) {
  const waiting = !!video.startsAt && Date.parse(video.startsAt) > Date.now();
  const [at, setAt] = useState(() => localInput(video.startsAt));
  const [busy, setBusy] = useState<"" | "move" | "now">("");
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const problem = startProblem(at);
  async function go(body: Record<string, unknown>, kind: "move" | "now") {
    if (kind === "now" && !confirm("Release the premiere now? It starts playing for everyone straight away.")) return;
    setBusy(kind); setMsg(null);
    try {
      const r = await cubeApi<{ video: CubeVideoDoc }>(`/api/cube/studio/videos/${encodeURIComponent(videoId)}/schedule`, { body, signedIn: true });
      onSaved(r.video);
      setMsg({ kind: "ok", text: kind === "now" ? "Released. It's playing on NotesCube now." : `Moved to ${formatStart(r.video.startsAt)}. People with a reminder were told.` });
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy("");
    }
  }
  if (!waiting) return <div className="cube-card p-4 text-[13px] text-[#d6d6d6]"><p className="font-semibold text-white">Premiered</p><p className="mt-1">{formatStart(video.startsAt)}</p></div>;
  return (
    <div className="cube-card space-y-3 p-4" data-cube-premiere-card>
      <div>
        <p className="text-[13px] font-semibold text-white">Premiere</p>
        <p className="mt-1 text-[13px] text-[#e8c77d]">Plays {formatStart(video.startsAt)}{(video.reminders ?? 0) > 0 ? ` · ${video.reminders} waiting` : ""}</p>
      </div>
      <div>
        <label htmlFor="cube-premiere-move" className="cube-label">Move it to</label>
        <input id="cube-premiere-move" type="datetime-local" className="cube-input" value={at} onChange={(e) => setAt(e.target.value)} />
        {at !== localInput(video.startsAt) && problem && <p className="mt-1 text-[12px] text-[#f1b5c3]">{problem}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!!busy || !!problem || at === localInput(video.startsAt)} onClick={() => go({ startsAt: new Date(at).toISOString() }, "move")} className="cube-btn cube-btn-ghost">{busy === "move" ? "Moving…" : "Change time"}</button>
        <button type="button" disabled={!!busy} onClick={() => go({ now: true }, "now")} className="cube-btn cube-btn-maroon">{busy === "now" ? "Releasing…" : "Release now"}</button>
      </div>
      {msg && <p role={msg.kind === "err" ? "alert" : "status"} className={`rounded-lg px-3 py-2 text-[13px] ${msg.kind === "err" ? "bg-[#2a0f17] text-[#f1b5c3]" : "bg-[#132016] text-[#a6e3b0]"}`}>{msg.text}</p>}
    </div>
  );
}
