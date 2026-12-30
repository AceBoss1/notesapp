"use client";
// The last half minute of one camera, always in hand, so a moment marked just after it happened still has its beginning (lib/studio-moments.ts).
// A browser's recorder can't drop what it has already recorded, so two take turns: a new one starts every 30 seconds and the oldest stops,
// unless a moment is still being recorded on it. The kept part is cut out of the file afterwards without touching the picture.
import { cutWebm } from "@/lib/webm-cut";
import { MOMENT_AFTER_MS, MOMENT_BEFORE_MS } from "@/lib/studio-moments";

export type Kept = { file: Blob; type: string; seconds: number; from: number; to: number; before: number }; // before: the seconds from before the tap
type Rec = { r: MediaRecorder; at: number; parts: Blob[]; holds: number; done: Promise<Blob> };
const pickType = () => (typeof MediaRecorder === "undefined" ? "" : ["video/webm;codecs=vp8,opus", "video/webm;codecs=vp9,opus", "video/webm", "video/mp4"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "");
export type Roller = { mark: () => { at: number; before: number; kept: Promise<Kept> }; secondsHeld: () => number; close: () => void };

export function startRoller(video: MediaStreamTrack, audio: MediaStreamTrack | null): Roller | null {
  const mime = pickType();
  if (!mime) return null;
  const type = mime.split(";")[0], recs: Rec[] = [];
  let closed = false;
  const start = () => {
    if (closed || video.readyState !== "live") return;
    let r: MediaRecorder;
    try { r = new MediaRecorder(new MediaStream([video, ...(audio && audio.readyState === "live" ? [audio] : [])]), { mimeType: mime, videoBitsPerSecond: 2_500_000, videoKeyFrameIntervalDuration: 1000 } as MediaRecorderOptions); } catch { return; }
    const parts: Blob[] = [];
    r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    const done = new Promise<Blob>((ok) => { r.onstop = () => ok(new Blob(parts, { type })); });
    try { r.start(1000); } catch { return; }
    recs.push({ r, at: Date.now(), parts, holds: 0, done });
  };
  const end = (x: Rec) => { if (x.r.state !== "inactive") x.r.stop(); recs.splice(recs.indexOf(x), 1); };
  // Let go of the oldest once another has half a minute of its own.
  const tidy = () => { for (const x of [...recs]) if (!x.holds && (closed || recs.some((y) => y !== x && y.at > x.at && Date.now() - y.at >= MOMENT_BEFORE_MS))) end(x); };
  start();
  const turn = setInterval(() => { start(); tidy(); }, MOMENT_BEFORE_MS);
  const oldest = () => [...recs].sort((a, b) => a.at - b.at)[0];
  return {
    secondsHeld: () => { const x = oldest(); return x ? Math.min(MOMENT_BEFORE_MS, Date.now() - x.at) / 1000 : 0; },
    mark: () => {
      const at = Date.now(), x = recs.filter((y) => at - y.at >= MOMENT_BEFORE_MS).sort((a, b) => b.at - a.at)[0] ?? oldest();
      if (!x) return { at, before: 0, kept: Promise.reject(new Error("This camera isn't recording. Choose it again.")) };
      x.holds++;
      const startAt = Math.max(0, at - x.at - MOMENT_BEFORE_MS), before = Math.min(MOMENT_BEFORE_MS, at - x.at) / 1000;
      const kept = (async (): Promise<Kept> => {
        await Promise.race([new Promise((ok) => setTimeout(ok, MOMENT_AFTER_MS)), new Promise((ok) => video.addEventListener("ended", ok, { once: true })), x.done]);
        const endAt = Date.now() - x.at;
        x.holds--;
        // Another moment may still be recording on it: what's here so far is enough for this one.
        let blob: Blob;
        if (x.holds > 0 && x.r.state !== "inactive") { await new Promise((ok) => setTimeout(ok, 1200)); blob = new Blob(x.parts, { type }); } else { end(x); blob = await x.done; }
        if (type === "video/webm") {
          const cut = cutWebm(new Uint8Array(await blob.arrayBuffer()), startAt, endAt);
          if (cut) return { file: new Blob([cut.bytes as BlobPart], { type }), type, seconds: cut.ms / 1000, from: 0, to: cut.ms / 1000, before };
        }
        return { file: blob, type, seconds: endAt / 1000, from: startAt / 1000, to: endAt / 1000, before };
      })();
      return { at, before, kept };
    },
    close: () => { closed = true; clearInterval(turn); tidy(); },
  };
}
