"use client";
// The phone's own recording of its camera (lib/camera-recordings.ts): full quality, no graphics. "server": pieces go straight to our
// private bucket while it records, so nothing fills the phone. "phone": kept on this phone (in the browser's private storage where it can,
// so a long show doesn't fill the memory) and saved to the phone's files when it stops.
import { useEffect, useRef, useState } from "react";
import { capi } from "@/components/community/api";
import { CAMREC_PART_BYTES, camRecExt, camRecType, type CamRecWhere } from "@/lib/camera-recordings";

export type CamRecState = { on: boolean; where: CamRecWhere; bytes: number; error: string; saved: { url: string; name: string } | null };

const pickType = () => {
  if (typeof MediaRecorder === "undefined") return "";
  for (const t of ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4;codecs=avc1,mp4a", "video/mp4"]) if (MediaRecorder.isTypeSupported(t)) return t;
  return "";
};

export function useCameraRecorder({ roomId, active, where, cam, mic, label }: { roomId: string; active: boolean; where: CamRecWhere; cam: MediaStream | null; mic: MediaStream | null; label: string }): CamRecState & { dismiss: () => void } {
  const [st, setSt] = useState<CamRecState>({ on: false, where, bytes: 0, error: "", saved: null });
  const labelRef = useRef(label); labelRef.current = label;
  useEffect(() => {
    if (!active || !cam || !cam.getVideoTracks().length) return;
    const mime = pickType();
    if (!mime) { setSt((s) => ({ ...s, error: "This phone's browser can't record. Use Chrome or Safari." })); return; }
    const type = camRecType(mime);
    const stream = new MediaStream([...cam.getVideoTracks(), ...(mic?.getAudioTracks() ?? [])]);
    let rec: MediaRecorder;
    try { rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 }); }
    catch { setSt((s) => ({ ...s, error: "This phone couldn't start recording." })); return; }
    const started = Date.now();
    let stopped = false, bytes = 0;
    // "server": pieces wait here until there's enough for one, then go up one at a time.
    let recId = "", part = 0, buf: Blob[] = [], bufBytes = 0, chain: Promise<void> = Promise.resolve(), failed = false;
    // "phone": the browser's private storage where it can, else memory.
    let file: FileSystemWritableFileStream | null = null, fileHandle: FileSystemFileHandle | null = null;
    const mem: Blob[] = [];
    const name = `${(labelRef.current || "camera").replace(/[^\w-]+/g, "-").slice(0, 40)}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.${camRecExt(type)}`;
    const send = (last: boolean) => {
      if (!bufBytes || failed || !recId) return;
      if (!last && bufBytes < CAMREC_PART_BYTES) return;
      const blob = new Blob(buf, { type }); buf = []; bufBytes = 0;
      const n = ++part;
      chain = chain.then(async () => {
        if (failed) return;
        try {
          const { url } = await capi<{ url: string }>("/api/community/rooms", { action: "camrec", id: roomId, op: "part", recId, n, bytes: blob.size });
          for (let i = 0; ; i++) {
            const r = await fetch(url, { method: "PUT", body: blob }).catch(() => null);
            if (r?.ok) break;
            if (i >= 3) throw new Error("A piece didn't go up. Check the internet; the recording keeps going on the next piece.");
            await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
          }
        } catch (e) { failed = true; setSt((s) => ({ ...s, error: e instanceof Error ? e.message : "The recording stopped going up." })); }
      });
    };
    rec.ondataavailable = (e) => {
      if (!e.data.size) return;
      bytes += e.data.size; setSt((s) => ({ ...s, bytes }));
      if (where === "server") { buf.push(e.data); bufBytes += e.data.size; send(false); }
      else if (file) void file.write(e.data).catch(() => { mem.push(e.data); });
      else mem.push(e.data);
    };
    rec.onstop = () => {
      if (where === "server") {
        send(true);
        void chain.then(async () => { if (recId) await capi("/api/community/rooms", { action: "camrec", id: roomId, op: "done", recId, seconds: Math.round((Date.now() - started) / 1000) }).catch(() => {}); });
      } else {
        void (async () => {
          let blob: Blob;
          if (file && fileHandle) { await file.close().catch(() => {}); blob = await fileHandle.getFile(); if (mem.length) blob = new Blob([blob, ...mem], { type }); }
          else blob = new Blob(mem, { type });
          setSt((s) => ({ ...s, on: false, saved: { url: URL.createObjectURL(blob), name } }));
        })();
      }
    };
    void (async () => {
      try {
        if (where === "server") {
          recId = (await capi<{ recId: string }>("/api/community/rooms", { action: "camrec", id: roomId, op: "start", type })).recId;
        } else {
          try {
            const dir = await navigator.storage?.getDirectory?.();
            if (dir) { fileHandle = await dir.getFileHandle(name, { create: true }); file = await fileHandle.createWritable(); }
          } catch { file = null; fileHandle = null; }
        }
        if (stopped) return;
        rec.start(4000);
        setSt({ on: true, where, bytes: 0, error: "", saved: null });
      } catch (e) { setSt((s) => ({ ...s, on: false, error: e instanceof Error ? e.message : "Recording didn't start." })); }
    })();
    return () => { stopped = true; if (rec.state !== "inactive") rec.stop(); setSt((s) => ({ ...s, on: false })); };
  }, [active, cam, mic, where, roomId]);
  return { ...st, dismiss: () => setSt((s) => { if (s.saved) URL.revokeObjectURL(s.saved.url); return { ...s, saved: null, error: "" }; }) };
}
