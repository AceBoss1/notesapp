"use client";

import Link from "@/components/IntentLink";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useMember } from "@/lib/member-client";
import { audioTypeOf, clearResume, cubeApi, putFile, readAudioLength, readResume, readVideoLength, saveResume, sendVideoToStream, tusUploadedSoFar } from "@/lib/cube/client";
import type { TusState } from "@/lib/cube/tus";
import { CUBE_COVER_ACCEPT, CUBE_DEFAULT_LIMITS, CUBE_UPLOAD_ACCEPT, coverProblem, cubeHref, formatDuration, gbText, hoursText, isAudioFile, processingProgress, titleFromFileName, uploadProblem } from "@/lib/cube/format";
import type { CubeVideoDoc } from "@/lib/cube/types";
import { CubeIcon } from "./icons";
import { CubeSignIn } from "./ui";
import CubeVideoDetails, { detailsFrom } from "./CubeVideoDetails";
import { useStudio } from "./CubeStudio";

// Uploading to NotesCube at /cube/studio/upload (owner, 2 Dec 2026). The way Media does it (components/media/MediaStudio.tsx): the file
// is checked in the browser first (type, size, length: lib/cube/format.ts uploadProblem), then POST /api/cube/studio/upload gives a
// one-time Cloudflare Stream address and the browser sends the file straight there with a progress bar; our server never carries it.
// The details form opens at once, so the member writes the title and description while it uploads. Stream then processes the video;
// the page re-reads the studio every few seconds and Publish unlocks when the video is ready.
// Audio (owner, 3 Dec 2026: "can also be audio with cover image"): an MP3/M4A/WAV/OGG/FLAC file asks for its cover picture first (it is
// the picture on the card and while it plays), then both go straight to our storage (presigned PUTs) and …/finish checks them; no
// processing wait, Publish unlocks as soon as the files are checked.
type Stage = "pick" | "checking" | "cover" | "starting" | "uploading" | "uploaded" | "failed";

function fmtBytes(n: number) {
  return n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : n >= 1024 ** 2 ? `${Math.round(n / 1024 ** 2)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

export default function CubeUpload() {
  const { user } = useMember();
  const router = useRouter();
  const [stage, setStage] = useState<Stage>("pick");
  const [file, setFile] = useState<File | null>(null);
  const [duration, setDuration] = useState(0);
  const [problem, setProblem] = useState("");
  const [pct, setPct] = useState(0);
  // A big (tus) upload's connection: sending, reconnecting after a drop, or waiting for the device to come back online (Adams, 18 Dec
  // 2026: a 454 MB video sat at "Uploading 73%" for over an hour with nothing to say the connection had gone).
  const [net, setNet] = useState<TusState>("uploading");
  const [resumed, setResumed] = useState(false);
  const [big, setBig] = useState(false);
  const [videoId, setVideoId] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [audio, setAudio] = useState(false);
  const [cover, setCover] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState("");
  const coverInput = useRef<HTMLInputElement>(null);
  const cancel = useRef<(() => void) | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { data } = useStudio((d) => !!videoId && !d.videos.some((v) => v.id === videoId && (v.status === "ready" || v.status === "failed" || v.status === "removed")), 5000, `${videoId ?? ""}|${stage}`);
  const video: CubeVideoDoc | null = (videoId && data?.videos.find((v) => v.id === videoId)) || null;
  // Once the file is up, this bar carries on as Stream's own processing percentage (Adams, 15 Dec 2026: "% processed still not
  // showing"): it used to stop at a full bar with "Stream is processing your video…", and the percentage was only in the details below.
  const processing = stage === "uploaded" && !audio && video?.status !== "ready" ? processingProgress(video) : null;
  const barPct = stage === "starting" ? 2 : processing ? (processing.pct ?? 0) : pct;

  useEffect(() => {
    if (!cover) { setCoverPreview(""); return; }
    const u = URL.createObjectURL(cover);
    setCoverPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [cover]);

  // Leaving mid-upload loses it: ask first.
  useEffect(() => {
    if (stage !== "uploading" && stage !== "starting") return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [stage]);

  // Keep the screen on while a video uploads: a phone that sleeps mid-upload usually drops the connection.
  useEffect(() => {
    if (stage !== "uploading" || audio) return;
    type Lock = { release: () => Promise<void> };
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<Lock> } }).wakeLock;
    if (!wl) return;
    let lock: Lock | null = null, gone = false;
    const take = () => { if (document.visibilityState === "visible") wl.request("screen").then((l) => { if (gone) l.release().catch(() => {}); else lock = l; }).catch(() => {}); };
    take();
    document.addEventListener("visibilitychange", take);
    return () => { gone = true; document.removeEventListener("visibilitychange", take); lock?.release().catch(() => {}); };
  }, [stage, audio]);

  // The member's own limits (admins change them on Admin → Content → NotesCube); the usual ones until the studio has answered.
  const lim = data?.limits ?? CUBE_DEFAULT_LIMITS;
  if (user === null) return <CubeSignIn icon="upload" title="Upload to NotesCube">Sign in with your #NotesApp account to upload. Your account is your channel.</CubeSignIn>;

  async function choose(f: File | undefined) {
    if (!f) return;
    setProblem(""); setFile(f); setStage("checking");
    const type = audioTypeOf(f), isAudio = isAudioFile(type);
    const d = isAudio ? await readAudioLength(f) : f.type.startsWith("video/") ? await readVideoLength(f) : NaN;
    setDuration(Number.isFinite(d) ? d : 0);
    const why = uploadProblem({ type: isAudio ? type : f.type, size: f.size, durationSec: d }, lim);
    if (why) { setProblem(why); setStage("pick"); setFile(null); return; }
    setAudio(isAudio);
    if (isAudio) { setStage("cover"); return; }
    setStage("starting"); setNet("uploading"); setResumed(false); setPct(0);
    try {
      // The same big file picked again after the page closed (or after the upload stopped): carry on where Stream got to.
      const saved = readResume(f);
      const from = saved ? await tusUploadedSoFar(saved.uploadUrl, f.size) : null;
      if (saved && from === null) clearResume(f);
      let r: { videoId: string; uploadUrl: string; protocol?: "basic" | "tus" };
      if (saved && from !== null) {
        r = { videoId: saved.videoId, uploadUrl: saved.uploadUrl, protocol: "tus" };
        setResumed(true);
      } else {
        r = await cubeApi<{ videoId: string; uploadUrl: string; protocol?: "basic" | "tus" }>("/api/cube/studio/upload", { body: { title: titleFromFileName(f.name), durationSec: Math.ceil(d), size: f.size, contentType: f.type }, signedIn: true });
        if (!r?.videoId || !r.uploadUrl) throw new Error("NotesCube couldn't start the upload. Try again.");
        if (r.protocol === "tus") saveResume(f, { videoId: r.videoId, uploadUrl: r.uploadUrl });
      }
      setVideoId(r.videoId);
      setBig(r.protocol === "tus");
      setStage("uploading");
      const up = sendVideoToStream(r.uploadUrl, f, (x) => setPct(Math.floor(x * 100)), r.protocol ?? "basic", { start: from ?? 0, onState: setNet });
      cancel.current = up.cancel;
      await up.done;
      clearResume(f);
      setPct(100);
      setStage("uploaded");
    } catch (e) {
      const err = e as Error;
      if (err.name === "TusCancelledError" || err.message === "Upload cancelled.") return; // Cancel already put the page back
      // A link that ran out can't be carried on; anything else can, by picking the same file again (or Try again below).
      if (err.name === "TusGoneError") clearResume(f);
      setProblem(err.message);
      setStage("failed");
    } finally {
      cancel.current = null;
    }
  }

  // Audio: the cover is picked, so both files go up (the audio with the progress bar, the small cover alongside), then …/finish.
  async function startAudio() {
    const f = file;
    if (!f) return;
    const why = coverProblem(cover);
    if (why) { setProblem(why); return; }
    setProblem(""); setStage("starting");
    try {
      const type = audioTypeOf(f);
      const r = await cubeApi<{ videoId: string; uploadUrl: string; coverUrl: string }>("/api/cube/studio/upload", {
        body: { kind: "audio", title: titleFromFileName(f.name), durationSec: Math.ceil(duration), size: f.size, contentType: type, coverType: cover!.type, coverSize: cover!.size },
        signedIn: true,
      });
      if (!r?.videoId || !r.uploadUrl || !r.coverUrl) throw new Error("NotesCube couldn't start the upload. Try again.");
      setVideoId(r.videoId);
      setStage("uploading");
      const up = putFile(r.uploadUrl, f, type, (x) => setPct(Math.round(x * 100)));
      const pic = putFile(r.coverUrl, cover!, cover!.type);
      cancel.current = () => { up.cancel(); pic.cancel(); };
      await Promise.all([up.done, pic.done]);
      await cubeApi(`/api/cube/studio/videos/${r.videoId}/finish`, { body: {}, signedIn: true });
      setPct(100);
      setStage("uploaded");
    } catch (e) {
      setProblem((e as Error).message);
      setStage("failed");
    } finally {
      cancel.current = null;
    }
  }

  function reset() {
    cancel.current?.();
    setStage("pick"); setFile(null); setPct(0); setVideoId(null); setProblem(""); setAudio(false); setCover(null); setNet("uploading"); setResumed(false); setBig(false);
  }

  // Cancel in the middle: stop sending, and take the half-sent video out of the studio so it doesn't count as an upload still finishing.
  function cancelUpload() {
    const id = videoId, f = file;
    reset();
    if (f) clearResume(f);
    if (id) cubeApi(`/api/cube/studio/videos/${id}`, { method: "DELETE", signedIn: true }).catch(() => {});
  }

  const picking = stage === "pick" || stage === "checking";
  return (
    <div className="mx-auto max-w-[1200px] px-3 py-4 sm:px-6">
      <div className="mb-5 flex items-center gap-2">
        <Link href="/cube/studio" className="cube-iconbtn" aria-label="Back to Studio"><CubeIcon name="back" /></Link>
        <h1 className="text-[22px] font-bold text-white">{audio ? "Upload audio" : "Upload a video or audio"}</h1>
      </div>

      {picking ? (
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); choose(e.dataTransfer.files?.[0]); }}
          className={`cube-card flex flex-col items-center px-4 py-14 text-center transition-colors sm:py-20 ${drag ? "!border-[#d4a64a] bg-[#d4a64a]/5" : ""}`}
        >
          <span className="cube-pattern flex h-24 w-24 items-center justify-center rounded-full text-[#d4a64a]"><CubeIcon name="upload" size={40} /></span>
          <p className="mt-5 text-[16px] font-semibold text-white">Drag and drop a video or audio file to upload</p>
          <p className="mt-1 text-[13px] text-[#a3a3a3]">It stays private until you publish it.</p>
          <input ref={input} id="cube-file" type="file" accept={CUBE_UPLOAD_ACCEPT} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; choose(f); }} disabled={stage === "checking"} />
          <label htmlFor="cube-file" className={`cube-btn cube-btn-gold mt-6 cursor-pointer focus-within:outline focus-within:outline-2 ${stage === "checking" ? "pointer-events-none opacity-60" : ""}`}
            tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.current?.click(); } }}>
            {stage === "checking" ? "Checking the file…" : "Select a file"}
          </label>
          {problem && <p role="alert" className="mt-4 max-w-md text-[14px] text-[#f1b5c3]">{problem}</p>}
          <ul className="mt-8 space-y-1 text-[12px] text-[#7d7d7d]">
            <li>Video: MP4, MOV, WebM or MKV · up to {gbText(lim.maxBytes)} · up to {hoursText(lim.maxSeconds)} long</li>
            <li>Audio (podcasts, sermons, mixes): MP3, M4A, WAV, OGG or FLAC · up to 1 GB · with a cover picture</li>
            <li>Long-form only for now: Shorts are coming later.</li>
            <li>Only upload videos you made or have the rights to.</li>
          </ul>
        </div>
      ) : stage === "cover" ? (
        <div className="cube-card p-5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <CubeIcon name="headphones" size={20} className="text-[#d4a64a]" />
            <p className="min-w-0 flex-1 truncate text-[14px] text-white">{file?.name}</p>
            <p className="text-[12px] text-[#8f8f8f]">{file ? fmtBytes(file.size) : ""}{duration ? ` · ${formatDuration(duration)}` : ""}</p>
          </div>
          <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-center">
            <button type="button" onClick={() => coverInput.current?.click()} aria-label={cover ? "Change the cover picture" : "Choose a cover picture"}
              className="cube-focus relative flex aspect-square w-full max-w-[220px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-dashed border-[#3a3a3a] bg-[#1d1d1d] text-[#d4a64a] hover:border-[#d4a64a]">
              {coverPreview
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={coverPreview} alt="" className="h-full w-full object-cover" />
                : <span className="flex flex-col items-center gap-2 text-[13px]"><CubeIcon name="image" size={30} />Add a cover</span>}
            </button>
            <input ref={coverInput} type="file" accept={CUBE_COVER_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true"
              onChange={(e) => { const c = e.target.files?.[0] ?? null; e.target.value = ""; const why = coverProblem(c); setProblem(why); setCover(why ? null : c); }} />
            <div className="min-w-0">
              <p className="text-[16px] font-semibold text-white">Add a cover picture</p>
              <p className="mt-1 max-w-md text-[13px] text-[#a3a3a3]">Audio on NotesCube shows its cover on the card and while it plays. A square picture works best: JPEG, PNG or WebP, up to 5 MB.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" onClick={startAudio} disabled={!cover} className="cube-btn cube-btn-gold disabled:opacity-50">Upload audio</button>
                <button type="button" onClick={reset} className="cube-btn text-[13px] text-[#d6d6d6] hover:bg-white/10">Choose another file</button>
              </div>
              {problem && <p role="alert" className="mt-3 text-[14px] text-[#f1b5c3]">{problem}</p>}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="cube-card mb-6 p-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <CubeIcon name={audio ? "headphones" : "play"} size={20} className="text-[#d4a64a]" />
              <p className="min-w-0 flex-1 truncate text-[14px] text-white">{file?.name}</p>
              <p className="text-[12px] text-[#8f8f8f]">{file ? fmtBytes(file.size) : ""}{duration ? ` · ${formatDuration(duration)}` : ""}</p>
              {(stage === "uploading" || stage === "starting") && <button type="button" onClick={cancelUpload} className="cube-btn text-[13px] text-[#d6d6d6] hover:bg-white/10">Cancel</button>}
              {stage === "failed" && !audio && file && big && <button type="button" onClick={() => choose(file)} className="cube-btn cube-btn-gold text-[13px]">Try again</button>}
              {stage === "failed" && <button type="button" onClick={reset} className="cube-btn cube-btn-ghost text-[13px]">Choose another file</button>}
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#232323]" role="progressbar" aria-label={processing ? "Processing" : "Upload progress"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={barPct} data-bar={processing ? "processing" : "upload"}>
              <div className={`h-full rounded-full transition-[width] motion-reduce:transition-none ${stage === "failed" ? "bg-[#9b1035]" : "bg-gradient-to-r from-[#7A0328] to-[#d4a64a]"} ${processing && processing.pct === null ? "animate-pulse" : ""}`} style={{ width: `${processing && processing.pct === null ? 100 : barPct}%` }} />
            </div>
            <p className="mt-2 text-[12px] text-[#a3a3a3]" role="status" aria-live="polite">
              {stage === "starting" ? "Starting the upload…" : stage === "uploading" ? uploadingText(pct, net, resumed) : stage === "uploaded" ? (audio ? "Uploaded and checked." : video?.status === "ready" ? "Uploaded and processed." : video?.status === "failed" ? "Stream couldn't process this video." : `Uploaded. ${processing?.text ?? "Processing…"}`) : problem}
            </p>
            {stage === "uploading" && big && <p className="mt-1 text-[12px] text-[#7d7d7d]">Keep this page open. If it closes, choose the same file again and it carries on from where it stopped.</p>}
          </div>
          {stage !== "failed" && (
            <CubeVideoDetails
              videoId={videoId}
              video={video ?? (videoId ? { status: stage === "uploaded" ? (audio ? "ready" : "processing") : "uploading", durationSec: Math.round(duration), visibility: "private", ...(audio ? { kind: "audio" as const, thumbnail: coverPreview || undefined } : {}) } : null)}
              initial={detailsFrom({ title: file ? titleFromFileName(file.name) : "", visibility: "public" })}
              uploading={stage !== "uploaded"}
              onSaved={(_v, published) => { if (published && videoId) router.push(cubeHref.studioVideo(videoId)); }}
            />
          )}
        </>
      )}
    </div>
  );
}

function uploadingText(pct: number, net: TusState, resumed: boolean): string {
  if (net === "offline") return `You're offline. The upload carries on when you're back online (${pct}% sent).`;
  if (net === "reconnecting") return `The connection dropped. Reconnecting… (${pct}% sent)`;
  return resumed ? `Carrying on from where it stopped: ${pct}%` : `Uploading ${pct}%`;
}
