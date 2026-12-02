"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useMember } from "@/lib/member-client";
import { cubeApi, readVideoLength, sendVideoToStream } from "@/lib/cube/client";
import { CUBE_VIDEO_ACCEPT, cubeHref, formatDuration, titleFromFileName, uploadProblem } from "@/lib/cube/format";
import { CUBE_MAX_SECONDS, type CubeVideoDoc } from "@/lib/cube/types";
import { CubeIcon } from "./icons";
import { CubeSignIn } from "./ui";
import CubeVideoDetails, { detailsFrom } from "./CubeVideoDetails";
import { useStudio } from "./CubeStudio";

// Uploading to NotesCube at /cube/studio/upload (owner, 2 Dec 2026). The way Media does it (components/media/MediaStudio.tsx): the file
// is checked in the browser first (type, size, length: lib/cube/format.ts uploadProblem), then POST /api/cube/studio/upload gives a
// one-time Cloudflare Stream address and the browser sends the file straight there with a progress bar; our server never carries it.
// The details form opens at once, so the member writes the title and description while it uploads. Stream then processes the video;
// the page re-reads the studio every few seconds and Publish unlocks when the video is ready.
type Stage = "pick" | "checking" | "starting" | "uploading" | "uploaded" | "failed";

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
  const [videoId, setVideoId] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const cancel = useRef<(() => void) | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { data } = useStudio((d) => !!videoId && !d.videos.some((v) => v.id === videoId && (v.status === "ready" || v.status === "failed" || v.status === "removed")), 5000);
  const video: CubeVideoDoc | null = (videoId && data?.videos.find((v) => v.id === videoId)) || null;

  // Leaving mid-upload loses it: ask first.
  useEffect(() => {
    if (stage !== "uploading" && stage !== "starting") return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [stage]);

  if (user === null) return <CubeSignIn icon="upload" title="Upload to NotesCube">Sign in with your #NotesApp account to upload. Your account is your channel.</CubeSignIn>;

  async function choose(f: File | undefined) {
    if (!f) return;
    setProblem(""); setFile(f); setStage("checking");
    const d = f.type.startsWith("video/") ? await readVideoLength(f) : NaN;
    setDuration(Number.isFinite(d) ? d : 0);
    const why = uploadProblem({ type: f.type, size: f.size, durationSec: d });
    if (why) { setProblem(why); setStage("pick"); setFile(null); return; }
    setStage("starting");
    try {
      const r = await cubeApi<{ videoId: string; uploadUrl: string; protocol?: "basic" | "tus" }>("/api/cube/studio/upload", { body: { title: titleFromFileName(f.name), durationSec: Math.ceil(d), size: f.size, contentType: f.type }, signedIn: true });
      if (!r?.videoId || !r.uploadUrl) throw new Error("NotesCube couldn't start the upload. Try again.");
      setVideoId(r.videoId);
      setStage("uploading");
      const up = sendVideoToStream(r.uploadUrl, f, (x) => setPct(Math.round(x * 100)), r.protocol ?? "basic");
      cancel.current = up.cancel;
      await up.done;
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
    setStage("pick"); setFile(null); setPct(0); setVideoId(null); setProblem("");
  }

  const picking = stage === "pick" || stage === "checking";
  return (
    <div className="mx-auto max-w-[1200px] px-3 py-4 sm:px-6">
      <div className="mb-5 flex items-center gap-2">
        <Link href="/cube/studio" className="cube-iconbtn" aria-label="Back to Studio"><CubeIcon name="back" /></Link>
        <h1 className="text-[22px] font-bold text-white">Upload a video</h1>
      </div>

      {picking ? (
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); choose(e.dataTransfer.files?.[0]); }}
          className={`cube-card flex flex-col items-center px-4 py-14 text-center transition-colors sm:py-20 ${drag ? "!border-[#d4a64a] bg-[#d4a64a]/5" : ""}`}
        >
          <span className="cube-pattern flex h-24 w-24 items-center justify-center rounded-full text-[#d4a64a]"><CubeIcon name="upload" size={40} /></span>
          <p className="mt-5 text-[16px] font-semibold text-white">Drag and drop a video file to upload</p>
          <p className="mt-1 text-[13px] text-[#a3a3a3]">It stays private until you publish it.</p>
          <input ref={input} id="cube-file" type="file" accept={CUBE_VIDEO_ACCEPT} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; choose(f); }} disabled={stage === "checking"} />
          <label htmlFor="cube-file" className={`cube-btn cube-btn-gold mt-6 cursor-pointer focus-within:outline focus-within:outline-2 ${stage === "checking" ? "pointer-events-none opacity-60" : ""}`}
            tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.current?.click(); } }}>
            {stage === "checking" ? "Checking the video…" : "Select a file"}
          </label>
          {problem && <p role="alert" className="mt-4 max-w-md text-[14px] text-[#f1b5c3]">{problem}</p>}
          <ul className="mt-8 space-y-1 text-[12px] text-[#7d7d7d]">
            <li>MP4, MOV, WebM or MKV · up to 30 GB · up to {CUBE_MAX_SECONDS / 3600} hours long</li>
            <li>Long-form only for now: Shorts are coming later.</li>
            <li>Only upload videos you made or have the rights to.</li>
          </ul>
        </div>
      ) : (
        <>
          <div className="cube-card mb-6 p-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <CubeIcon name="play" size={20} className="text-[#d4a64a]" />
              <p className="min-w-0 flex-1 truncate text-[14px] text-white">{file?.name}</p>
              <p className="text-[12px] text-[#8f8f8f]">{file ? fmtBytes(file.size) : ""}{duration ? ` · ${formatDuration(duration)}` : ""}</p>
              {(stage === "uploading" || stage === "starting") && <button type="button" onClick={reset} className="cube-btn text-[13px] text-[#d6d6d6] hover:bg-white/10">Cancel</button>}
              {stage === "failed" && <button type="button" onClick={reset} className="cube-btn cube-btn-ghost text-[13px]">Choose another file</button>}
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#232323]" role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <div className={`h-full rounded-full transition-[width] motion-reduce:transition-none ${stage === "failed" ? "bg-[#9b1035]" : "bg-gradient-to-r from-[#7A0328] to-[#d4a64a]"}`} style={{ width: `${stage === "starting" ? 2 : pct}%` }} />
            </div>
            <p className="mt-2 text-[12px] text-[#a3a3a3]" role="status" aria-live="polite">
              {stage === "starting" ? "Starting the upload…" : stage === "uploading" ? `Uploading ${pct}%` : stage === "uploaded" ? (video?.status === "ready" ? "Uploaded and processed." : "Uploaded. Stream is processing your video…") : problem}
            </p>
          </div>
          {stage !== "failed" && (
            <CubeVideoDetails
              videoId={videoId}
              video={video ?? (videoId ? { status: stage === "uploaded" ? "processing" : "uploading", durationSec: Math.round(duration), visibility: "private" } : null)}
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
