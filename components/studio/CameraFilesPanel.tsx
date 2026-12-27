"use client";
// Media Studio Pro: every camera's own recording (lib/camera-recordings.ts). The producers switch it on (on our server or on each
// phone) and download each camera's file for 30 days. Download only for now (owner, 27 Dec 2026); trimming and sending a part to an
// editor come later as a paid service.
import { useCallback, useEffect, useState } from "react";
import { capi } from "@/components/community/api";
import { CAMREC_KEEP_DAYS, allowanceBytes, daysLeft, gb, type CamRecSetting, type CamRecView } from "@/lib/camera-recordings";

export type CameraFilesProps = {
  files: CamRecView[]; allowanceGb: number; used: number; camRec: CamRecSetting | null; live: boolean;
  busy?: boolean; error?: string; now?: number; pageHref?: string;
  onSet?: (on: boolean, where: "server" | "phone") => void; onDownload: (id: string) => void;
};

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "");
const dur = (s?: number) => { if (!s) return ""; const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h} h ${m} min` : `${m} min`; };

export default function CameraFilesPanel({ files, allowanceGb, used, camRec, live, busy, error, now = Date.now(), pageHref, onSet, onDownload }: CameraFilesProps) {
  const on = !!camRec?.on, where = camRec?.where ?? "server";
  const ready = files.filter((f) => f.status === "ready");
  const firstKeep = ready.map((f) => f.keepUntil).filter(Boolean).sort()[0];
  const left = daysLeft(firstKeep, now);
  const pct = Math.min(100, Math.round((used / Math.max(1, allowanceBytes(allowanceGb))) * 100));
  return (
    <div className="space-y-3 p-3 font-ui text-xs text-white" data-camera-files>
      {onSet && (
        <div className="rounded-xl border border-white/10 bg-white/5 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="font-bold">Record every camera</p>
            <button type="button" role="switch" aria-checked={on} disabled={busy || !live} onClick={() => onSet(!on, where)}
              className={`relative h-6 w-11 rounded-full transition ${on ? "bg-[#25D366]" : "bg-white/20"} disabled:opacity-50`}>
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition ${on ? "left-[1.4rem]" : "left-0.5"}`} />
            </button>
          </div>
          <p className="mt-1 text-white/60">Each camera keeps its own full-quality file, without graphics, so an editor can cut the angles together later.</p>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {([["server", "On our server", `Nothing fills the phones. ${allowanceGb} GB for this show on your plan.`], ["phone", "On each phone", "Saved on the camera's own phone when it stops. Nothing is uploaded."]] as const).map(([k, t, d]) => (
              <button key={k} type="button" disabled={busy || !live} onClick={() => onSet(on, k)} aria-pressed={where === k}
                className={`rounded-lg border p-2 text-left ${where === k ? "border-[#25D366] bg-[#25D366]/10" : "border-white/10 bg-black/20"} disabled:opacity-50`}>
                <span className="block font-bold">{t}</span><span className="mt-0.5 block text-[10px] text-white/60">{d}</span>
              </button>
            ))}
          </div>
          {!live && <p className="mt-2 text-white/50">You switch it on once the live has started.</p>}
        </div>
      )}
      {(ready.length > 0 || where === "server") && (
        <div className="rounded-xl border border-[#25D366]/40 bg-[#25D366]/10 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="font-bold">{firstKeep ? `Kept until ${when(firstKeep)}` : `Kept ${CAMREC_KEEP_DAYS} days after the show`}</p>
            {firstKeep && <p className="font-bold text-[#25D366]">{left} {left === 1 ? "day" : "days"} left</p>}
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-white/10"><div className="h-full rounded-full bg-[#25D366]" style={{ width: `${firstKeep ? Math.round((left / CAMREC_KEEP_DAYS) * 100) : 100}%` }} /></div>
          <p className="mt-2 text-white/70">Then every camera&apos;s file is deleted for good: download what you want to keep. The programme (what viewers saw) stays on your live as usual.</p>
        </div>
      )}
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-bold">Every camera <span className="font-normal text-white/50">{files.length} {files.length === 1 ? "file" : "files"} · {gb(used)} of {allowanceGb} GB</span></p>
      </div>
      <div className="h-1 rounded-full bg-white/10"><div className={`h-full rounded-full ${pct > 90 ? "bg-[#E5122F]" : "bg-[#FFD23F]"}`} style={{ width: `${pct}%` }} /></div>
      {files.length === 0 && <p className="text-white/50">{on && where === "server" ? "Files appear here as the cameras record." : "No camera files on our server for this show."}</p>}
      <ul className="space-y-1.5">
        {files.map((f) => (
          <li key={f.id} className="flex items-center gap-2 rounded-lg bg-white/5 p-2" data-camera-file={f.id}>
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold">{f.label ? `${f.label} · ${f.name}` : f.name}</p>
              <p className="text-white/60">{f.status === "ready" ? `${dur(f.seconds)} · ${gb(f.size)}` : f.status === "recording" ? `Recording · ${gb(f.size)} so far` : "This file couldn't be put together"}</p>
              {f.status === "recording" && <div className="mt-1 h-1 w-full rounded-full bg-white/10"><div className="h-full w-1/2 animate-pulse rounded-full bg-[#FFD23F]" /></div>}
            </div>
            {f.status === "ready" && (
              <button type="button" onClick={() => onDownload(f.id)} className="shrink-0 rounded-lg bg-white/10 px-3 py-2 font-bold hover:bg-white/20" aria-label={`Download ${f.label || f.name}`}>Download</button>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="text-[#FF8A8A]" role="alert">{error}</p>}
      <p className="text-white/50">Only you and your producers see these. Big files download best on Wi-Fi.{pageHref && <> <a href={pageHref} className="underline">Open them after the show</a></>}</p>
    </div>
  );
}

// The live version: loads this show's files and keeps them fresh.
export function CameraFiles({ roomId, canSet }: { roomId: string; canSet: boolean }) {
  const [d, setD] = useState<Omit<CameraFilesProps, "onDownload" | "onSet"> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const r = await capi<{ files: CamRecView[]; allowanceGb: number; used: number; camRec: CamRecSetting | null; status: string }>("/api/community/rooms", { action: "camrec", id: roomId, op: "list" });
      setD({ files: r.files, allowanceGb: r.allowanceGb, used: r.used, camRec: r.camRec, live: r.status === "live" });
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't load the camera files."); }
  }, [roomId]);
  useEffect(() => { void load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  if (!d) return <p className="p-3 font-ui text-xs text-white/60">{error || "Loading the camera files…"}</p>;
  return <CameraFilesPanel {...d} busy={busy} error={error} pageHref={canSet ? `/studio/recordings/${encodeURIComponent(roomId)}` : undefined}
    onSet={canSet ? async (on, where) => { setBusy(true); setError(""); try { await capi("/api/community/rooms", { action: "camrec", id: roomId, op: "set", on, where }); await load(); } catch (e) { setError(e instanceof Error ? e.message : "Couldn't change that."); } setBusy(false); } : undefined}
    onDownload={async (recId) => { setError(""); try { const { url } = await capi<{ url: string }>("/api/community/rooms", { action: "camrec", id: roomId, op: "url", recId }); window.location.assign(url); } catch (e) { setError(e instanceof Error ? e.message : "Couldn't start the download."); } }} />;
}
