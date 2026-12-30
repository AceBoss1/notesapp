"use client";
// A producer's two links to the finished picture (lib/screen-link.ts): for an event's LED screen, and for OBS on the way to YouTube, Facebook or
// LinkedIn at 1080p. Each is private: whoever has it sees the programme.
import { useCallback, useEffect, useState } from "react";
import { capi } from "@/components/community/api";
import { OBS_KBPS, obsUpload } from "@/lib/screen-link";

type Link = { key: string; url: string; open: boolean };
const USES = [
  { use: "obs", title: "Picture for OBS, 1080p", hint: "OBS sends it on to YouTube, Facebook or LinkedIn. Names and titles are sharp; 720p cameras are enlarged." },
  { use: "screen", title: "LED screen at an event, 1080p", hint: "Open it on the event's computer. Cameras can be plugged in there too, and they carry on if its internet drops." },
] as const;

export default function ScreensSheet({ roomId, onClose }: { roomId: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[150] flex items-end justify-center bg-black/60 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Screens" onClick={onClose}>
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 text-ink shadow-2xl" onClick={(e) => e.stopPropagation()} data-screens>
        <div className="flex items-start justify-between gap-3"><p className="font-ui text-lg font-bold">Screens</p><button type="button" onClick={onClose} className="rounded-full bg-ink/10 px-3 py-1.5 font-ui text-xs font-semibold">Close</button></div>
        <p className="mt-1 text-sm text-ink/70">Private links to the finished picture, with its sound. Whoever has one can watch, so send it only to the person running that computer. They end with the live.</p>
        {USES.map((u) => <OneScreen key={u.use} roomId={roomId} {...u} />)}
      </div>
    </div>
  );
}

function OneScreen({ roomId, use, title, hint }: { roomId: string; use: "obs" | "screen"; title: string; hint: string }) {
  const [link, setLink] = useState<Link | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false), [copied, setCopied] = useState(false);
  const get = useCallback(async (fresh = false) => {
    setBusy(true); setErr("");
    try { setLink(await capi<Link>("/api/community/rooms", { action: "screen_link", id: roomId, use, fresh })); } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't make the link."); } finally { setBusy(false); }
  }, [roomId, use]);
  const has = !!link;
  useEffect(() => { if (!has) return; const t = setInterval(() => void get(), 15_000); return () => clearInterval(t); }, [has, get]);
  const copy = async () => { if (!link) return; try { await navigator.clipboard.writeText(link.url); setCopied(true); setTimeout(() => setCopied(false), 2_000); } catch { window.prompt("Copy this link", link.url); } };
  const b = "rounded-full px-4 py-2 font-ui text-sm font-bold disabled:opacity-50";
  return (
    <section className="mt-4 border-t border-ink/10 pt-4" data-screen-use={use}>
      <h3 className="font-ui font-bold">{title}</h3>
      <p className="mt-0.5 text-sm text-ink/70">{hint}</p>
      {!link ? <button type="button" disabled={busy} onClick={() => void get()} className={`${b} mt-3 bg-crimson text-white`}>Get the link</button> : (
        <>
          <p className="mt-3 flex items-center gap-2 font-ui text-sm font-semibold" role="status"><span className="h-2 w-2 rounded-full" style={{ background: link.open ? "#35C27A" : "#F5B83D" }} />{link.open ? "Open on a screen now" : "Not open anywhere yet"}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => void copy()} className={`${b} bg-ink text-white`}>{copied ? "Copied" : "Copy the link"}</button>
            <button type="button" disabled={busy} onClick={() => { if (confirm("Make a new link? The old one stops working at once.")) void get(true); }} className={`${b} bg-ink/10`}>New link</button>
          </div>
          {use === "obs" && (
            <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm">
              <li>In OBS, add a <b>Browser</b> source and paste the link. Width <b>1920</b>, height <b>1080</b>.</li>
              <li>Tick <b>Control audio via OBS</b>, and leave <b>Shutdown source when not visible</b> off.</li>
              <li>In Settings, set the video to <b>1920x1080</b> at 30 frames and the bitrate to <b>{OBS_KBPS.toLocaleString("en-GB")}</b>, then paste the platform&apos;s stream key.</li>
              <li>That computer needs about <b>{obsUpload(1)} Mbps</b> of upload for one platform, or <b>{obsUpload(3)} Mbps</b> for three, best by cable.</li>
            </ol>
          )}
        </>
      )}
      {err && <p className="mt-2 text-sm text-crimson" role="alert">{err}</p>}
    </section>
  );
}
