"use client";
// Receives a live's programme for a page that is nobody in the live (lib/screen-link.ts): what to draw every two seconds, and the cameras and
// microphones over the relay, each camera in the size it's drawn at. It keeps the last picture and tries again by itself when the internet
// drops, and starts a new connection when the old one has failed.
import { useEffect, useRef, useState } from "react";
import { sizesFor, type ViewSize } from "@/lib/picture-size";
import { OFFLINE_AFTER_MS, SCREEN_MOST, SCREEN_POLL_MS } from "@/lib/screen-link";
import type { ScreenState } from "@/lib/screen-link-server";

type Pull = { uid: string; key: string };
type RelayRes = { offer?: RTCSessionDescriptionInit | null; renegotiate?: boolean; tracks?: { uid: string; mid: string; two?: true }[] };
export type Program = { state: ScreenState | null; videos: Record<string, MediaStream>; sounds: Record<string, MediaStream>; offline: boolean; ended: string };

// solo: the camera this screen shows on its own (lib/screen-link.ts shownOn), so that one is asked for at its full size.
export function useProgram(key: string, solo: string | null): Program {
  const [state, setState] = useState<ScreenState | null>(null), [videos, setVideos] = useState<Record<string, MediaStream>>({}), [sounds, setSounds] = useState<Record<string, MediaStream>>({});
  const [offline, setOffline] = useState(false), [ended, setEnded] = useState("");
  const soloRef = useRef(solo); soloRef.current = solo;
  useEffect(() => {
    let over = false, timer = 0, heardAt = Date.now(), link: ReturnType<typeof connect> | null = null, ice: RTCIceServer[] | null = null;
    const call = async <T,>(body: Record<string, unknown>): Promise<T> => {
      const r = await fetch("/api/rooms/screen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, ...body }), cache: "no-store", signal: AbortSignal.timeout(10_000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.error || `failed (${r.status})`), { status: r.status });
      return j as T;
    };
    // One connection and everything on it. A failed one is thrown away whole, and the next look starts another.
    const connect = () => {
      const pc = new RTCPeerConnection({ bundlePolicy: "max-bundle", iceServers: ice ?? [] });
      const got = new Map<string, { uid: string; mid: string; video: boolean; two?: boolean; size?: ViewSize; sent?: number }>(), byMid = new Map<string, { uid: string; video: boolean }>();
      const seen = { v: new Map<string, MediaStream>(), a: new Map<string, MediaStream>() };
      const show = () => { if (over || link?.pc !== pc) return; setVideos(Object.fromEntries(seen.v)); setSounds(Object.fromEntries(seen.a)); };
      let fresh = true, queue: Promise<unknown> = Promise.resolve();
      const relay = async (b: Record<string, unknown>) => { const r = await call<RelayRes>({ action: "relay", ...b, ...(fresh ? { fresh: true } : {}) }); fresh = false; return r; };
      pc.ontrack = (e) => { const w = e.transceiver.mid ? byMid.get(e.transceiver.mid) : undefined; if (w) { seen[w.video ? "v" : "a"].set(w.uid, new MediaStream([e.track])); show(); } };
      const pull = async (add: Pull[], video: boolean, sizes: Record<string, ViewSize>, s: ScreenState) => {
        if (!add.length) return;
        const res = await relay({ op: "pull", uids: add.map((p) => p.uid), ...(video ? { video: true, sizes } : {}) });
        for (const t of res.tracks ?? []) { const p = add.find((x) => x.uid === t.uid); if (p) { got.set(p.key, { uid: t.uid, mid: t.mid, video, two: t.two, size: sizes[t.uid], sent: s.camSize[t.uid] }); byMid.set(t.mid, { uid: t.uid, video }); } }
        if (!res.offer) return;
        await pc.setRemoteDescription(res.offer);
        const a = await pc.createAnswer(); await pc.setLocalDescription(a);
        if (res.renegotiate) await relay({ op: "answer", answer: { type: a.type, sdp: a.sdp ?? "" } });
      };
      const sync = (s: ScreenState) => { queue = queue.then(async () => {
        if (over) return;
        const cams = s.videoPulls.map((p) => ({ uid: p.uid, key: `v:${p.key}` })), mics = s.pulls.map((p) => ({ uid: p.uid, key: `a:${p.key}` }));
        const want = new Set([...cams, ...mics].map((p) => p.key)), gone = [...got].filter(([k]) => !want.has(k));
        for (const [k, v] of gone) { got.delete(k); byMid.delete(v.mid); if (![...got.values()].some((x) => x.uid === v.uid && x.video === v.video)) seen[v.video ? "v" : "a"].delete(v.uid); }
        if (gone.length) { show(); await relay({ op: "close", mids: gone.map(([, v]) => v.mid) }); }
        const one = soloRef.current, most = SCREEN_MOST[s.use];
        const sizes: Record<string, ViewSize> = !s.sharp ? {} : one ? { [one]: most } : sizesFor(s.studio, s.stage.map((x) => x.uid), s.hostUid, 1920, most);
        await pull(mics.filter((p) => !got.has(p.key)), false, {}, s);
        await pull(cams.filter((p) => !got.has(p.key)), true, sizes, s);
        // Asked again when a camera is drawn at another size, or starts sending more than it did.
        const change = [...got.values()].filter((v) => v.video && v.two && ((v.size ?? "small") !== (sizes[v.uid] ?? "small") || ((s.camSize[v.uid] ?? 0) > (v.sent ?? 0) && (v.size ?? "small") !== "small")));
        if (change.length) { await relay({ op: "size", tracks: change.map((v) => ({ mid: v.mid, size: sizes[v.uid] ?? "small" })) }); for (const v of change) { v.size = sizes[v.uid]; v.sent = s.camSize[v.uid]; } }
      }).catch(() => {}); };
      return { pc, sync };
    };
    const look = async () => {
      try {
        const s = await call<ScreenState>({ action: "state" });
        if (over) return;
        heardAt = Date.now(); setOffline(false); setState(s);
        if (s.ended) { setEnded("The live has ended."); link?.pc.close(); link = null; setVideos({}); setSounds({}); return; }
        setEnded("");
        if (link && ["failed", "closed"].includes(link.pc.connectionState)) { link.pc.close(); link = null; }
        ice ??= (await call<{ iceServers: RTCIceServer[] }>({ action: "ice" }).catch(() => ({ iceServers: [] }))).iceServers; // for a hall whose network needs a way round
        if (over) return;
        link ??= connect();
        link.sync(s);
      } catch (e) {
        const status = (e as { status?: number }).status ?? 0;
        if (status === 404 || status === 403) { setEnded((e as Error).message); link?.pc.close(); link = null; setVideos({}); setSounds({}); return; }
        if (Date.now() - heardAt > OFFLINE_AFTER_MS) setOffline(true);
      }
    };
    const loop = async () => { await look(); if (!over) timer = window.setTimeout(loop, SCREEN_POLL_MS); };
    void loop();
    return () => { over = true; window.clearTimeout(timer); link?.pc.close(); };
  }, [key]);
  return { state, videos, sounds, offline, ended };
}
