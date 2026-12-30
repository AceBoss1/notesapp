"use client";
// The phone's own test (docs/ELECTION_OBSERVERS.md): opens the back camera, listens while the person speaks, and times a small upload. Nothing
// it sees or hears leaves the phone: only the picture's size, whether there was sound, and the speed are saved.
import { useEffect, useRef, useState } from "react";
import { field } from "@/components/community/api";
import { auth } from "@/lib/firebase";
import { LEVEL_LABEL, LIVE_HEIGHT, LIVE_MBPS, SPEED_BYTES, levelOf, type Equipment } from "@/lib/election-observers";

type Found = Pick<Equipment, "camera" | "sound" | "mbps">;
export type Tester = (video: HTMLVideoElement | null, say: (s: string) => void) => Promise<Found>;

async function upload(): Promise<number> {
  const block = new Uint8Array(SPEED_BYTES);
  for (let i = 0; i < block.length; i += 65_536) crypto.getRandomValues(block.subarray(i, Math.min(i + 65_536, block.length))); // random, so nothing on the way can squeeze it
  const u = auth.currentUser;
  const send = async (body: BodyInit) => {
    const t = performance.now();
    const r = await fetch("/api/election/observers/speed", { method: "POST", body, headers: { "Content-Type": "application/octet-stream", ...(u ? { Authorization: `Bearer ${await u.getIdToken()}` } : {}) } });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "The speed test didn't finish. Try again.");
    return (performance.now() - t) / 1000;
  };
  const trip = await send(new Uint8Array(1)); // the wait alone, taken off below
  const secs = await send(block);
  return (SPEED_BYTES * 8) / 1_000_000 / Math.max(0.05, secs - Math.min(trip, secs * 0.8));
}
async function listen(stream: MediaStream): Promise<boolean> {
  const ctx = new AudioContext();
  try {
    await ctx.resume();
    const a = ctx.createAnalyser();
    a.fftSize = 2048;
    ctx.createMediaStreamSource(stream).connect(a);
    const buf = new Float32Array(a.fftSize);
    let loud = 0;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 100));
      a.getFloatTimeDomainData(buf);
      if (Math.sqrt(buf.reduce((n, x) => n + x * x, 0) / buf.length) > 0.015) loud++;
    }
    return loud >= 5; // about half a second of speech in four
  } finally { void ctx.close(); }
}
const realTest: Tester = async (video, say) => {
  const out: Found = { camera: 0, sound: false, mbps: 0 };
  let cam: MediaStream | null = null, mic: MediaStream | null = null;
  try {
    say("Opening your camera…");
    try {
      cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (video) { video.srcObject = cam; await video.play().catch(() => {}); }
      const s = cam.getVideoTracks()[0].getSettings();
      out.camera = Math.min(s.width ?? 0, s.height ?? 0);
    } catch { /* no camera, or it was refused: the result says so */ }
    say("Say your name and your town out loud…");
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: true }); out.sound = await listen(mic); } catch { /* the same for the microphone */ }
    say("Testing your sending speed…");
    out.mbps = Math.round((await upload()) * 10) / 10;
    return out;
  } finally {
    [cam, mic].forEach((m) => m?.getTracks().forEach((t) => t.stop()));
    if (video) video.srcObject = null;
  }
};

export default function PhoneTest({ saved, onSave, test = realTest }: { saved?: Equipment; onSave: (b: Record<string, unknown>) => Promise<boolean>; test?: Tester }) {
  const video = useRef<HTMLVideoElement>(null), alive = useRef(true);
  const [phone, setPhone] = useState(saved?.phone ?? ""), [power, setPower] = useState(saved?.power ?? false), [sim, setSim] = useState(saved?.sim ?? false);
  const [found, setFound] = useState<Found | null>(saved ? { camera: saved.camera, sound: saved.sound, mbps: saved.mbps } : null);
  const [doing, setDoing] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const run = async () => {
    setErr(""); setFound(null); setDoing("Starting…");
    try { const f = await test(video.current, (s) => { if (alive.current) setDoing(s); }); if (alive.current) setFound(f); } catch (e) { if (alive.current) setErr(e instanceof Error ? e.message : "The test didn't finish. Try again."); } finally { if (alive.current) setDoing(""); }
  };
  const level = levelOf(found ? { ...found, at: "", phone, power, sim } : null);
  const rows: [string, string, string, boolean][] = found ? [
    ["Camera", found.camera >= LIVE_HEIGHT ? "Good" : found.camera ? "Low" : "Didn't open", found.camera ? "The picture is big enough for the show" : "Allow the camera in your browser, then test again", found.camera >= LIVE_HEIGHT],
    ["Sound", found.sound ? "Good" : "Not heard", found.sound ? "We could hear your voice" : "Allow the microphone, speak louder, then test again", found.sound],
    ["Sending speed", `${found.mbps} Mbps`, `Live video needs ${LIVE_MBPS} or more`, found.mbps >= LIVE_MBPS],
  ] : [];
  return (
    <div className="space-y-3" data-phone-test>
      <p className="text-sm text-slate">Use the phone and the network you&apos;ll report with. It takes about a minute. Nothing you film or say here is sent or kept.</p>
      <label className="block text-xs font-bold">Your phone<input value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={60} placeholder="e.g. Tecno Camon 30" className={`${field} mt-1 font-normal`} /></label>
      <div className={`relative overflow-hidden rounded-xl bg-black ${doing || !found ? "" : "hidden"}`}>
        <video ref={video} muted playsInline className="aspect-video w-full object-cover" />
        <p className="absolute inset-0 flex items-end justify-center p-3 text-center text-sm font-semibold text-white" role="status">{doing || "Your camera shows here"}</p>
      </div>
      {rows.map(([a, b, c, ok]) => (
        <div key={a} className="flex items-start justify-between gap-3 rounded-xl border border-rule bg-card p-3">
          <span><b className="block text-sm text-ink">{a}</b><span className="text-xs text-slate">{c}</span></span>
          <span className={`shrink-0 font-ui text-sm font-bold ${ok ? "text-green-700" : "text-red-700"}`}>{b}</span>
        </div>
      ))}
      <button type="button" disabled={!!doing || busy} onClick={() => void run()} className={`${found ? "btn-ghost" : "btn-primary"} w-full disabled:opacity-50`}>{doing ? "Testing…" : found ? "Test again" : "Start the test"}</button>
      {err && <p className="text-sm font-semibold text-red-700" role="alert">{err}</p>}
      {found && (
        <>
          <label className="flex items-start gap-2 text-sm text-ink"><input type="checkbox" checked={power} onChange={(e) => setPower(e.target.checked)} className="mt-1" />I have a power bank and its cable</label>
          <label className="flex items-start gap-2 text-sm text-ink"><input type="checkbox" checked={sim} onChange={(e) => setSim(e.target.checked)} className="mt-1" />I have a second SIM on another network</label>
          <p className="rounded-xl bg-crimson/5 p-3 text-sm text-ink"><b className="block">You can send: {LEVEL_LABEL[level!].toLowerCase()}</b>{level === "video" ? "Your phone is ready for live video." : "That still helps. Many reports need only a voice, a photo or a few words."}</p>
          <button type="button" disabled={busy} onClick={async () => { setBusy(true); await onSave({ ...found, phone, power, sim }); if (alive.current) setBusy(false); }} className="btn-primary w-full disabled:opacity-50">{busy ? "Saving…" : "Save this result"}</button>
        </>
      )}
    </div>
  );
}
