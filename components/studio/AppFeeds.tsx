"use client";
// Feeds that an app on a phone sends (lib/studio-feeds-server.ts), in the producer's studio: whether the picture arrives, its QR code, the
// frame round what viewers see, and Remove. Every producer sees them, since no computer of ours is sending.
import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { capi } from "@/components/community/api";
import { FULL_CROP, feedState, sendsItself, type Crop, type RoomInput } from "@/lib/studio-crew";
import { CropBar, CropFrame } from "./InputFeeds";
import { ring } from "./StudioShell";

type Code = { key: string; url: string; label: string; address?: string };
type Row = { seat: string; f: RoomInput; state: "waiting" | "on" | "lost"; stream?: MediaStream };
const TEXT = { waiting: "waiting for the phone", on: "picture arriving", lost: "picture stopped" }, DOT = { waiting: "#F5B83D", on: "#35C27A", lost: "#E5122F" };

export function FeedCodeSheet({ code, state, onNew, onClose, busy, err }: { code: Code | null; state: Row["state"]; onNew: () => void; onClose: () => void; busy?: boolean; err?: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => { if (code) QRCode.toDataURL(code.url, { margin: 1, width: 260, color: { dark: "#1A1210", light: "#ffffff" } }).then(setSrc).catch(() => setSrc("")); }, [code]);
  return (
    <div className="fixed inset-0 z-[150] flex items-end justify-center bg-black/60 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Connect the phone" onClick={onClose}>
      <div className="max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-2xl bg-white p-5 text-ink shadow-2xl" onClick={(e) => e.stopPropagation()} data-feed-code>
        <p className="font-ui text-lg font-bold">Connect {code?.label ?? "the phone"}</p>
        <p className="mt-1 text-sm text-ink/70">Scan this with the phone that flies the drone. It opens the steps, with nothing to type and no account needed.</p>
        <div className="mx-auto mt-3 flex h-[260px] w-[260px] items-center justify-center rounded-xl bg-white ring-1 ring-ink/10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {src ? <img src={src} alt="QR code for the flying phone" width={260} height={260} /> : <span className="text-xs text-ink/50">{err || "Making the code…"}</span>}
        </div>
        <p className="mt-3 flex items-center gap-2 rounded-xl bg-ink/[0.06] px-3 py-2 font-ui text-sm font-semibold" role="status"><span className="h-2 w-2 rounded-full" style={{ background: DOT[state] }} />{state === "on" ? "The picture is arriving" : state === "lost" ? "The picture stopped. The phone can start again" : "Waiting for the phone"}</p>
        {code?.address && <p className="mt-2 rounded-xl bg-ink/[0.06] px-3 py-2 text-xs">Flying with a DJI controller that has its own screen? Type this in DJI Fly:<span className="mt-1 block break-all font-mono text-sm font-bold" data-rtmp>{code.address}</span></p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={!code} onClick={() => { if (code) void navigator.clipboard?.writeText(code.url); }} className="rounded-full bg-ink px-4 py-2 font-ui text-sm font-bold text-white">Copy the link</button>
          <button type="button" disabled={busy} onClick={onNew} className="rounded-full bg-ink/10 px-4 py-2 font-ui text-sm font-semibold disabled:opacity-50">New code</button>
          <button type="button" onClick={onClose} className="ml-auto px-2 py-2 font-ui text-sm text-ink/60">Done</button>
        </div>
        <p className="mt-2 text-xs text-ink/55">A new code ends this one and cuts whoever is sending with it.</p>
      </div>
    </div>
  );
}

export function AppFeedsView({ rows, onCode, onFrame, onRemove }: { rows: Row[]; onCode: (r: Row) => void; onFrame: (r: Row) => void; onRemove: (r: Row) => void }) {
  const b = `rounded-full bg-white/15 px-2.5 py-1 font-ui font-semibold disabled:opacity-40 ${ring}`;
  if (!rows.length) return null;
  return (
    <div className="mt-2 space-y-1.5 rounded-lg bg-white/[0.06] px-3 py-2 text-xs" data-app-feeds>
      <p className="font-ui font-bold">Sent from a phone</p>
      {rows.map((r) => (
        <div key={r.seat} className="flex flex-wrap items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: DOT[r.state] }} /><span className="mr-auto min-w-0"><b>{r.f.label}</b> <span className="text-white/60">· {TEXT[r.state]}{r.f.crop ? " · trimmed" : ""}</span></span>
          <button type="button" onClick={() => onFrame(r)} disabled={!r.stream} className={b}>Frame</button>
          <button type="button" onClick={() => onCode(r)} className={b}>QR code</button>
          <button type="button" onClick={() => onRemove(r)} className={b}>Remove</button>
        </div>
      ))}
    </div>
  );
}

export default function AppFeeds({ roomId, room, videos, open, onOpened, flash }: {
  roomId: string; room: { inputs?: Record<string, RoomInput>; videoOn?: Record<string, string> }; videos: Record<string, MediaStream>;
  open: string; onOpened: () => void; flash: (m: string) => void; // open: a feed just added, whose code to show at once
}) {
  const rows: Row[] = Object.entries(room.inputs ?? {}).filter(([, f]) => sendsItself(f.kind)).map(([seat, f]) => ({ seat, f, state: feedState(room, seat), stream: videos[seat] }));
  const any = rows.length > 0;
  const [codeFor, setCodeFor] = useState(""), [code, setCode] = useState<Code | null>(null), [frame, setFrame] = useState(""), [crop, setCrop] = useState<Crop>(FULL_CROP), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const step = useCallback(<T,>(b: Record<string, unknown>) => capi<T>("/api/community/rooms", { id: roomId, ...b }), [roomId]);
  // Nothing on the phone tells us it's still sending: the server asks, at most every 15 seconds however many producers are here.
  useEffect(() => { if (!any) return; const f = () => void step({ action: "feed_check" }).catch(() => {}); f(); const t = setInterval(f, 20_000); return () => clearInterval(t); }, [any, step]);
  const show = useCallback(async (seat: string, fresh = false) => {
    setCodeFor(seat); setErr(""); setBusy(true); if (!fresh) setCode(null);
    try { setCode(await step<Code>({ action: "feed_code", seat, fresh })); } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't make a code."); } finally { setBusy(false); }
  }, [step]);
  const here = !!open && !!room.inputs?.[open];
  useEffect(() => { if (here) { void show(open); onOpened(); } }, [here, open, show, onOpened]);
  const f = rows.find((r) => r.seat === frame), c = rows.find((r) => r.seat === codeFor);
  const save = async () => { setBusy(true); try { await step({ action: "feed_crop", seat: frame, crop }); setFrame(""); } catch (e) { flash(e instanceof Error ? e.message : "Couldn't save the frame."); } finally { setBusy(false); } };
  return (
    <>
      <AppFeedsView rows={rows} onCode={(r) => void show(r.seat)} onFrame={(r) => { setCrop(r.f.crop ?? FULL_CROP); setFrame(r.seat); }}
        onRemove={(r) => { if (confirm(`Remove ${r.f.label}? Its code stops working.`)) void step({ action: "input_remove", seat: r.seat }).catch((e) => flash(e instanceof Error ? e.message : "Couldn't remove it.")); }} />
      {c && <FeedCodeSheet code={code} state={c.state} busy={busy} err={err} onNew={() => void show(c.seat, true)} onClose={() => setCodeFor("")} />}
      {f?.stream && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/60 p-3" role="dialog" aria-modal="true" aria-label="Move the frame" onClick={() => setFrame("")}>
          <div className="w-full max-w-xl rounded-2xl bg-white p-5 text-ink" onClick={(e) => e.stopPropagation()}>
            <p className="mb-3 font-ui text-lg font-bold">What viewers see of {f.f.label}</p>
            <CropFrame stream={f.stream} crop={crop} onCrop={setCrop} /><CropBar onCrop={setCrop} />
            <div className="mt-3 flex gap-2 font-ui text-sm font-bold"><button type="button" disabled={busy} onClick={() => void save()} className="rounded-full bg-crimson px-4 py-2.5 text-white disabled:opacity-50">Use this frame</button><button type="button" onClick={() => setFrame("")} className="px-2 font-normal text-ink/60">Cancel</button></div>
          </div>
        </div>
      )}
    </>
  );
}
