"use client";

import { useRef, useState } from "react";
import { audioTypeOf, cubeApi, putFile, readAudioLength, readVideoLength, sendVideoToStream } from "@/lib/cube/client";
import { CUBE_AUDIO_ACCEPT, CUBE_DEFAULT_LIMITS, CUBE_VIDEO_ACCEPT, cubeHref, isAudioFile, uploadProblem } from "@/lib/cube/format";
import { mainSiteUrl } from "@/lib/host";
import type { CubeUploadLimits, CubeVideoDoc } from "@/lib/cube/types";
import { CubeIcon } from "./icons";

// Replace video in the studio (owner, 2 Jan 2027; lib/cube/replace-server.ts): a new file behind the same link. The button opens a dialog
// that says what stays and what is made again; the new file uploads from here, then a box on the page follows it while Stream prepares it.
// The old file keeps playing until the new one takes its place.
export const REPLACE_STAYS = ["The link and QR code", "Title, description, thumbnail", "Views, likes, comments, gifts", "Playlists and Watch later"];
export const REPLACE_REMADE = ["Captions from what's said", "AI summary and chapters", "Length and ad breaks"];

type Start = { uploadUrl: string; protocol: "basic" | "tus" | "put"; video: CubeVideoDoc };

export default function CubeReplace({ v, limits, onChange }: { v: CubeVideoDoc; limits?: CubeUploadLimits; onChange: (v: CubeVideoDoc) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (v.kind === "live" || v.status !== "ready") return null;
  const audio = v.kind === "audio";
  const link = mainSiteUrl(typeof window !== "undefined" ? window.location.hostname : null, cubeHref.watch(v.id)).replace(/^https?:\/\//, ""); // the domain they are on (both ours)
  const cancel = async () => {
    setBusy(true);
    try { const r = await cubeApi<{ video: CubeVideoDoc }>(`/api/cube/studio/videos/${encodeURIComponent(v.id)}/replace`, { method: "DELETE", signedIn: true }); if (r?.video) onChange(r.video); }
    catch { /* the next look shows where it is */ }
    finally { setBusy(false); }
  };
  return (
    <section className="cube-card mb-6 p-4" aria-labelledby="cube-replace-h" data-cube-replace>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="cube-replace-h" className="text-[15px] font-semibold text-white">{audio ? "Audio file" : "Video file"}</h2>
          <p className="mt-0.5 truncate text-[13px] text-[#a3a3a3]">Link <span className="font-medium text-[#eee]">{link}</span></p>
          {v.replacedAt && !v.replace && <p className="mt-0.5 text-[12px] text-[#8f8f8f]">Replaced {new Date(v.replacedAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}</p>}
        </div>
        {!v.replace && (
          <button type="button" onClick={() => setOpen(true)} className="cube-focus inline-flex items-center gap-2 rounded-full border border-[#d4a64a] px-4 py-2 text-[14px] font-semibold text-[#d4a64a] hover:bg-[#d4a64a14]">
            <CubeIcon name="switch" size={18} /> Replace {audio ? "audio" : "video"}
          </button>
        )}
      </div>
      {v.replace && (
        <div className="mt-3 rounded-xl border border-[#d4a64a55] bg-[#d4a64a12] p-3" role="status" aria-live="polite" data-cube-replace-status>
          <p className="text-[14px] font-semibold text-white">{v.replace.stage === "uploading" ? "New file uploading" : `New file processing${typeof v.replace.pct === "number" ? ` · ${Math.round(v.replace.pct)}%` : ""}`}</p>
          <div className="my-2 h-1.5 overflow-hidden rounded-full bg-white/15"><div className={`h-full rounded-full bg-[#d4a64a] ${typeof v.replace.pct === "number" ? "" : "w-1/3 animate-pulse"}`} style={typeof v.replace.pct === "number" ? { width: `${Math.max(4, v.replace.pct)}%` } : undefined} /></div>
          <p className="text-[12px] leading-relaxed text-[#cfcfcf]">
            Viewers still see the current {audio ? "audio" : "video"}. When the new one is ready it takes its place on the same link, and the old file is deleted.{" "}
            <button type="button" onClick={cancel} disabled={busy} className="cube-focus underline">Cancel replace</button>
          </p>
        </div>
      )}
      {v.replaceFailed && !v.replace && <p className="mt-3 rounded-xl border border-[#7A032855] bg-[#2a0f17] p-3 text-[13px] text-[#f1b5c3]" role="alert">{v.replaceFailed}</p>}
      {open && <ReplaceDialog v={v} limits={limits ?? CUBE_DEFAULT_LIMITS} onClose={() => setOpen(false)} onStarted={(nv) => onChange(nv)} />}
    </section>
  );
}

function ReplaceDialog({ v, limits, onClose, onStarted }: { v: CubeVideoDoc; limits: CubeUploadLimits; onClose: () => void; onStarted: (v: CubeVideoDoc) => void }) {
  const audio = v.kind === "audio";
  const [file, setFile] = useState<File | null>(null);
  const [duration, setDuration] = useState(0);
  const [notify, setNotify] = useState(false);
  const [problem, setProblem] = useState("");
  const [pct, setPct] = useState<number | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function choose(f: File | undefined) {
    if (!f) return;
    setProblem("");
    const type = audioTypeOf(f), isAudio = isAudioFile(type);
    if (isAudio !== audio) { setProblem(audio ? "Choose an audio file: this is an audio upload." : "Choose a video file: this is a video upload."); return; }
    const d = isAudio ? await readAudioLength(f) : await readVideoLength(f);
    const why = uploadProblem({ type: isAudio ? type : f.type, size: f.size, durationSec: d }, limits);
    if (why) { setProblem(why); return; }
    setFile(f); setDuration(Number.isFinite(d) ? d : 0);
  }

  async function replace() {
    if (!file) return;
    setProblem(""); setPct(0);
    const contentType = audio ? audioTypeOf(file) : file.type;
    try {
      const r = await cubeApi<Start>(`/api/cube/studio/videos/${encodeURIComponent(v.id)}/replace`, { body: { durationSec: Math.ceil(duration), size: file.size, contentType, notify }, signedIn: true });
      if (!r?.uploadUrl) throw new Error("NotesCube couldn't start the upload. Try again.");
      const up = r.protocol === "put" ? putFile(r.uploadUrl, file, contentType, (x) => setPct(Math.floor(x * 100))) : sendVideoToStream(r.uploadUrl, file, (x) => setPct(Math.floor(x * 100)), r.protocol);
      stop.current = up.cancel;
      onStarted(r.video);
      await up.done;
      if (r.protocol === "put") {
        const f = await cubeApi<{ video: CubeVideoDoc }>(`/api/cube/studio/videos/${encodeURIComponent(v.id)}/replace/finish`, { method: "POST", signedIn: true });
        if (f?.video) onStarted(f.video);
      }
      onClose();
    } catch (e) {
      const err = e as Error;
      if (err.name === "TusCancelledError" || err.message === "Upload cancelled.") return;
      setProblem(err.message); setPct(null);
    } finally { stop.current = null; }
  }

  // Closing mid-upload stops it and drops what was started, so the old file simply stays.
  const close = () => {
    if (stop.current) { stop.current(); cubeApi(`/api/cube/studio/videos/${encodeURIComponent(v.id)}/replace`, { method: "DELETE", signedIn: true }).then((r) => { const nv = (r as { video?: CubeVideoDoc })?.video; if (nv) onStarted(nv); }).catch(() => {}); }
    onClose();
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-labelledby="cube-replace-dlg" onClick={(e) => { if (e.target === e.currentTarget && pct === null) close(); }}>
      <div className="max-h-[92vh] w-full max-w-[520px] overflow-y-auto rounded-2xl border border-[#2f2f2f] bg-[#1c1c1c] p-5 sm:p-6">
        <h2 id="cube-replace-dlg" className="text-[19px] font-bold text-white">Replace {audio ? "audio" : "video"}</h2>
        <p className="mt-1 text-[13px] text-[#bbb]">Upload a new file for &ldquo;{v.title}&rdquo;. The link stays the same.</p>
        <input ref={input} type="file" accept={audio ? `${CUBE_AUDIO_ACCEPT},.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac` : CUBE_VIDEO_ACCEPT} className="sr-only" onChange={(e) => choose(e.target.files?.[0])} />
        <button type="button" onClick={() => input.current?.click()} disabled={pct !== null} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); choose(e.dataTransfer.files?.[0]); }}
          className="cube-focus my-4 block w-full rounded-2xl border-2 border-dashed border-[#444] p-5 text-center text-[14px] text-[#ccc] hover:border-[#d4a64a]">
          <span className="mx-auto mb-1 block w-fit text-[#d4a64a]"><CubeIcon name="upload" size={26} /></span>
          {file ? <><b className="text-white">{file.name}</b><span className="mt-1 block text-[12px] text-[#999]">Choose another file</span></>
            : <>Drop {audio ? "an audio file" : "a video"} here or <b className="text-[#d4a64a]">choose a file</b><span className="mt-1 block text-[12px] text-[#999]">{audio ? "MP3, M4A, WAV, OGG or FLAC" : "Up to 4 hours · MP4, MOV, WebM"}</span></>}
        </button>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#888]">Stays</p>
            <ul className="mt-1 space-y-1 text-[13px] text-[#eee]">{REPLACE_STAYS.map((s) => <li key={s}><span className="font-bold text-[#6fcf97]" aria-hidden>✓ </span>{s}</li>)}</ul></div>
          <div><p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#888]">Made again</p>
            <ul className="mt-1 space-y-1 text-[13px] text-[#eee]">{(audio ? ["Length"] : REPLACE_REMADE).map((s) => <li key={s}><span className="font-bold text-[#d4a64a]" aria-hidden>↻ </span>{s}</li>)}</ul></div>
        </div>
        {v.publishedAt && v.visibility === "public" && (
          <label className="mt-4 flex cursor-pointer items-start gap-2 text-[13px] text-[#ddd]">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#d4a64a]" />
            Tell subscribers the {audio ? "audio" : "video"} was updated
          </label>
        )}
        {problem && <p className="mt-3 text-[13px] text-[#f1b5c3]" role="alert">{problem}</p>}
        {pct !== null && <div className="mt-4" role="status" aria-live="polite"><div className="h-1.5 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-[#d4a64a]" style={{ width: `${pct}%` }} /></div><p className="mt-1 text-[12px] text-[#aaa]">Uploading the new file · {pct}%. Keep this page open.</p></div>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={close} className="cube-focus rounded-full border border-white/25 px-4 py-2 text-[14px] font-semibold text-white hover:bg-white/10">Cancel</button>
          <button type="button" onClick={replace} disabled={!file || pct !== null} className="cube-focus rounded-full bg-[#7A0328] px-4 py-2 text-[14px] font-semibold text-white hover:bg-[#8e0530] disabled:opacity-50">Replace</button>
        </div>
      </div>
    </div>
  );
}
