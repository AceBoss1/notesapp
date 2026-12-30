"use client";
// A viewing centre's receive-only connection to the live (docs/VIEWING_CENTRES.md): the stage's cameras and microphones from our relay, pulled as
// they come and go, the way the recorder's page does it (app/rooms/record/[id]/RecorderPage.tsx). It never sends. Each microphone plays in an
// element of its own, so the hall's sound can go off at once while our own volunteer is on air.
import type { ViewSize } from "@/lib/picture-size";

export type Pull = { uid: string; key: string };
type RelayRes = { offer?: RTCSessionDescriptionInit | null; renegotiate?: boolean; tracks?: { uid: string; mid: string; kind?: "video"; two?: true }[] };
export type ScreenLink = { sync: (pulls: Pull[], videoPulls: Pull[], sizes: Record<string, ViewSize>) => void; sound: (hush: boolean, gains: Record<string, number>) => void; dead: () => boolean; bad: () => Promise<boolean>; stop: () => void };

export function openScreenLink({ post, onVideos, ice }: { ice: RTCIceServer[]; post: (b: Record<string, unknown>) => Promise<unknown>; onVideos: (v: Record<string, MediaStream>) => void }): ScreenLink {
  const pc = new RTCPeerConnection({ bundlePolicy: "max-bundle", iceServers: ice });
  const cams = new Map<string, MediaStream>(), mics = new Map<string, HTMLAudioElement>();
  const midToUid = new Map<string, string>(), pulled = new Map<string, { uid: string; mid: string; video: boolean; two?: true; size?: ViewSize }>(); // two: a camera that comes in several sizes
  let fresh = true, over = false, quiet = false, failed = 0, gains: Record<string, number> = {};
  const level = (uid: string, a: HTMLAudioElement) => { a.volume = Math.min(1, gains[uid] ?? 1); a.muted = quiet || gains[uid] === 0; }; // the producer's mixer, and anyone they muted
  const show = () => { if (!over) onVideos(Object.fromEntries(cams)); };
  const drop = (uid: string) => { const a = mics.get(uid); if (a) { a.pause(); a.srcObject = null; mics.delete(uid); } };
  pc.ontrack = (e) => {
    const uid = e.transceiver?.mid ? midToUid.get(e.transceiver.mid) : undefined;
    if (!uid || over) return;
    const stream = new MediaStream([e.track]);
    if (e.track.kind === "video") { cams.set(uid, stream); show(); e.track.onended = () => { if (cams.get(uid) === stream) { cams.delete(uid); show(); } }; return; }
    drop(uid);
    const a = new Audio(); a.srcObject = stream; level(uid, a); a.autoplay = true; mics.set(uid, a); void a.play().catch(() => {});
  };
  const relay = async (b: Record<string, unknown>) => { const r = await post({ action: "relay", ...b, ...(fresh ? { fresh: true } : {}) }) as RelayRes; fresh = false; return r; };
  const pullSome = async (add: Pull[], video: boolean, sizes: Record<string, ViewSize> = {}) => {
    if (!add.length || over) return;
    const res = await relay({ op: "pull", uids: add.map((a) => a.uid), ...(video ? { video: true, sizes } : {}) });
    if (!res?.tracks?.length || over) return;
    for (const t of res.tracks) { const w = add.find((a) => a.uid === t.uid); if (w) { pulled.set(w.key, { uid: t.uid, mid: t.mid, video, two: t.two, size: sizes[t.uid] }); midToUid.set(t.mid, t.uid); } }
    if (!res.offer) return;
    await pc.setRemoteDescription(res.offer);
    const a = await pc.createAnswer(); await pc.setLocalDescription(a);
    if (res.renegotiate) await relay({ op: "answer", answer: { type: a.type, sdp: a.sdp ?? "" } });
  };
  // The size each camera is worth for how large it's drawn now. One that still comes smaller than asked is asked for again every half minute.
  let asked = 0;
  const resize = async (sizes: Record<string, ViewSize>) => {
    const again = Date.now() - asked > 30_000, of = (u: string) => sizes[u] ?? "small", now = (u: string) => { const t = cams.get(u)?.getVideoTracks()[0]?.getSettings(); return Math.min(t?.width ?? 9999, t?.height ?? 9999); };
    const change = [...pulled.values()].filter((v) => v.two && ((v.size ?? "small") !== of(v.uid) || (again && v.size !== "small" && now(v.uid) < (v.size === "full" ? 900 : 600))));
    if (!change.length) return;
    asked = Date.now();
    await relay({ op: "size", tracks: change.map((v) => ({ mid: v.mid, size: of(v.uid) })) });
    for (const v of change) v.size = of(v.uid);
  };
  let queue: Promise<unknown> = Promise.resolve(), busy = false;
  const sync: ScreenLink["sync"] = (pulls, videoPulls, sizes) => {
    if (busy || over) return; // the next look, two seconds on, brings what changed meanwhile
    busy = true;
    queue = queue.then(async () => {
      const want = [...pulls.map((p) => ({ ...p, key: `a:${p.key}` })), ...videoPulls.map((p) => ({ ...p, key: `v:${p.key}` }))], keys = new Set(want.map((p) => p.key));
      const gone = [...pulled].filter(([k]) => !keys.has(k));
      for (const [k, x] of gone) { pulled.delete(k); midToUid.delete(x.mid); if (x.video) { cams.delete(x.uid); show(); } else drop(x.uid); }
      if (gone.length) await relay({ op: "close", mids: gone.map(([, x]) => x.mid) }).catch(() => {});
      const add = want.filter((p) => !pulled.has(p.key));
      await pullSome(add.filter((p) => p.key.startsWith("a:")), false);
      await pullSome(add.filter((p) => p.key.startsWith("v:")), true, sizes);
      await resize(sizes);
      failed = 0;
    }).catch(() => { failed++; }).finally(() => { busy = false; });
  };
  // Whether the last few seconds went badly: a connection that broke, pictures that stopped, or more than one packet in twelve lost.
  let last = { frames: 0, lost: 0, got: 0, cams: 0 };
  const bad = async () => {
    if (over) return false;
    if (failed >= 3 || ["failed", "closed", "disconnected"].includes(pc.connectionState)) return true;
    const now = { frames: 0, lost: 0, got: 0, cams: cams.size };
    (await pc.getStats()).forEach((s) => { if (s.type !== "inbound-rtp") return; now.lost += s.packetsLost ?? 0; now.got += s.packetsReceived ?? 0; if (s.kind === "video") now.frames += s.framesDecoded ?? 0; });
    const was = last; last = now;
    if (!was.cams || was.cams !== now.cams || !now.cams) return false; // someone has just come or gone: nothing to compare yet
    const lost = now.lost - was.lost, got = now.got - was.got;
    return now.frames - was.frames <= 0 || lost / Math.max(1, lost + got) > 1 / 12;
  };
  return {
    sync, bad,
    sound: (hush, g) => { quiet = hush; gains = g; mics.forEach((a, uid) => level(uid, a)); },
    dead: () => failed >= 3 || pc.connectionState === "failed" || pc.connectionState === "closed",
    stop: () => { over = true; mics.forEach((a) => { a.pause(); a.srcObject = null; }); mics.clear(); cams.clear(); pc.close(); },
  };
}
