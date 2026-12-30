"use client";
// An input feed's own connection to the relay (lib/studio-crew.ts RoomInput; docs/MEDIA_STUDIO_PRO.md "Callers"): a WhatsApp tab, a drone's
// screen, this computer's sound or a phone line, sent as an extra seat beside the person's own. The same steps as a person's connection
// (components/community/AudioRoom.tsx), every one checked by our server, with `seat` saying which seat it is for.
import { capi } from "@/components/community/api";
import { cropPixels, isFullCrop, type Crop, type InputKind } from "@/lib/studio-crew";
import { ROOM_BEAT_MS, pullsFor, type RoomDoc } from "@/lib/rooms";
import { videoEncoding } from "@/lib/rooms-live";
import { CAM_SIZE_EVERY_MS, sentSize, sharpEncodings, type Approved, type SentRow } from "@/lib/picture-size";

type RelayRes = { answer?: RTCSessionDescriptionInit; offer?: RTCSessionDescriptionInit | null; renegotiate?: boolean; tracks?: { uid: string; mid: string }[] };
type Added = { seat: string; label: string; iceServers: RTCIceServer[]; video: { on: boolean; kbps: number; fps: number; height: number; sharp?: Approved } };
export type InputLink = { seat: string; label: string; stop: (tell?: boolean) => void; dropVideo: () => void; hear: (r: RoomDoc) => void; mute: (on: boolean) => void };

export async function openInput(o: {
  roomId: string; kind: InputKind | "hidden"; label: string; code?: string; audio?: MediaStreamTrack | null; video?: MediaStreamTrack | null; height?: number;
  start?: Record<string, unknown>; // a seat made another way (someone going on hidden)
  onEnd: (why: string) => void; onHear?: (streams: MediaStream[]) => void;
}): Promise<InputLink> {
  const a = await capi<Added>("/api/community/rooms", o.start ?? { action: "input_add", id: o.roomId, kind: o.kind, label: o.label, code: o.code });
  const pc = new RTCPeerConnection({ iceServers: a.iceServers, bundlePolicy: "max-bundle" });
  let fresh = true, over = false, queue: Promise<unknown> = Promise.resolve();
  const serial = <T,>(fn: () => Promise<T>): Promise<T> => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };
  const relay = async (body: Record<string, unknown>) => {
    const r = await capi<RelayRes>("/api/community/rooms", { action: "relay", id: o.roomId, seat: a.seat, ...body, ...(fresh ? { fresh: true } : {}) });
    fresh = false;
    return r;
  };
  const stop = (why = "", tell = true) => {
    if (over) return;
    over = true; clearInterval(beat); clearInterval(measuring); pc.close();
    o.audio?.stop(); o.video?.stop();
    if (tell) void capi("/api/community/rooms", { action: "input_remove", id: o.roomId, seat: a.seat }).catch(() => {});
    o.onEnd(why);
  };
  const push = (track: MediaStreamTrack, op: "push" | "video") => serial(async () => {
    // In a live approved for 720p a feed goes up in several sizes, like a camera (never 1080p: these are shared screens and calls).
    const two = op === "video" && a.video.sharp ? sharpEncodings(a.video, o.height ?? 0, { big: true, full: false }) : null;
    const tx = pc.addTransceiver(track, two ? { direction: "sendonly", sendEncodings: two } : op === "video" ? { direction: "sendonly", sendEncodings: [{ ...videoEncoding({ videoKbps: a.video.kbps, videoFps: a.video.fps }), scaleResolutionDownBy: Math.max(1, (o.height ?? a.video.height) / a.video.height) }] } : { direction: "sendonly" });
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const r = await relay({ op, offer: { type: offer.type, sdp: offer.sdp ?? "" }, mid: tx.mid });
    if (r.answer) await pc.setRemoteDescription(r.answer);
  });
  // A phone that carries calls plays the show on its speaker, so the person on the call hears the host.
  const heard = new Map<string, { mid: string; stream?: MediaStream }>(), byMid = new Map<string, string>();
  const tell = () => o.onHear?.([...heard.values()].flatMap((h) => (h.stream ? [h.stream] : [])));
  pc.ontrack = (e) => { const k = e.transceiver.mid ? byMid.get(e.transceiver.mid) : undefined, h = k ? heard.get(k) : undefined; if (h) { h.stream = new MediaStream([e.track]); tell(); } };
  pc.onconnectionstatechange = () => { if (pc.connectionState === "failed") stop("This feed lost its connection. Add it again."); };
  const hear = (r: RoomDoc) => {
    if (over || !o.onHear) return;
    void serial(async () => {
      if (over) return;
      const want = pullsFor(r, a.seat), keys = new Set(want.map((w) => w.key));
      const gone = [...heard].filter(([k]) => !keys.has(k));
      for (const [k, h] of gone) { heard.delete(k); byMid.delete(h.mid); }
      if (gone.length) { tell(); await relay({ op: "close", mids: gone.map(([, h]) => h.mid) }).catch(() => {}); }
      const add = want.filter((w) => !heard.has(w.key));
      if (!add.length) return;
      const res = await relay({ op: "pull", uids: add.map((w) => w.uid) }).catch(() => null);
      if (!res?.tracks?.length || !res.offer) return;
      for (const t of res.tracks) { const w = add.find((x) => x.uid === t.uid); if (w) { heard.set(w.key, { mid: t.mid }); byMid.set(t.mid, w.key); } }
      await pc.setRemoteDescription(res.offer);
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      if (res.renegotiate) await relay({ op: "answer", answer: { type: ans.type, sdp: ans.sdp ?? "" } });
    }).catch(() => {});
  };
  const beat = setInterval(() => {
    capi<{ live: boolean }>("/api/community/rooms", { action: "beat", id: o.roomId, seat: a.seat }).then((x) => { if (!x.live) stop("", false); }).catch((e) => { if (/removed/i.test(String(e?.message))) stop("The producer removed this feed.", false); });
  }, ROOM_BEAT_MS);
  // What it's really sending, for the producer (lib/picture-size.ts): told once it has said the same thing twice.
  let sent: number | null = null, told: number | null = null;
  const measuring = setInterval(() => { if (o.video && a.video.sharp) void (async () => {
    const rows: SentRow[] = [];
    (await pc.getStats()).forEach((x) => { if (x.type === "outbound-rtp" && x.kind === "video") rows.push(x as SentRow); });
    const size = sentSize(rows), steady = size !== null && size === sent;
    sent = size;
    if (steady && size !== told) { await capi("/api/community/rooms", { action: "sharp", op: "sent", id: o.roomId, seat: a.seat, size }); told = size; }
  })().catch(() => {}); }, CAM_SIZE_EVERY_MS);
  try {
    if (o.audio) await push(o.audio, "push");
    if (o.video) await push(o.video, "video");
  } catch (e) { stop(); throw e; }
  // "Stop sharing" in the browser's own bar, or a microphone unplugged.
  for (const t of [o.audio, o.video]) t?.addEventListener("ended", () => stop("The sharing stopped."));
  return { seat: a.seat, label: a.label, stop: (tell = true) => stop("", tell), dropVideo: () => o.video?.stop(), hear, mute: (on) => { if (o.audio) o.audio.enabled = !on; } };
}

// The shared picture, trimmed to the frame the person drew. In Chrome and Edge the frames themselves are cut (it keeps going while another
// tab is in front, as it is when they answer the WhatsApp call); elsewhere the picture is redrawn on a canvas.
type Processor = { readable: ReadableStream<VideoFrame> };
type Generator = MediaStreamTrack & { writable: WritableStream<VideoFrame> };
export function croppedTrack(track: MediaStreamTrack, crop: () => Crop): MediaStreamTrack {
  const w = window as unknown as { MediaStreamTrackProcessor?: new (i: { track: MediaStreamTrack }) => Processor; MediaStreamTrackGenerator?: new (i: { kind: "video" }) => Generator };
  if (w.MediaStreamTrackProcessor && w.MediaStreamTrackGenerator) {
    const out = new w.MediaStreamTrackGenerator({ kind: "video" });
    const cut = new TransformStream<VideoFrame, VideoFrame>({
      transform(frame, ctl) {
        const c = crop();
        if (isFullCrop(c)) { ctl.enqueue(frame); return; }
        const v = frame.visibleRect, p = cropPixels(c, frame.displayWidth, frame.displayHeight);
        try {
          const next = new VideoFrame(frame, { visibleRect: { x: (v?.x ?? 0) + p.x, y: (v?.y ?? 0) + p.y, width: p.width, height: p.height }, displayWidth: p.width, displayHeight: p.height });
          frame.close(); ctl.enqueue(next);
        } catch { ctl.enqueue(frame); }
      },
    });
    void new w.MediaStreamTrackProcessor({ track }).readable.pipeThrough(cut).pipeTo(out.writable).catch(() => {});
    track.addEventListener("ended", () => { out.stop(); out.dispatchEvent(new Event("ended")); });
    const stop = out.stop.bind(out);
    out.stop = () => { track.stop(); stop(); };
    return out;
  }
  const video = document.createElement("video"), canvas = document.createElement("canvas"), g = canvas.getContext("2d")!;
  video.muted = true; video.playsInline = true; video.srcObject = new MediaStream([track]); void video.play().catch(() => {});
  const draw = () => {
    if (!video.videoWidth) return;
    const p = cropPixels(crop(), video.videoWidth, video.videoHeight);
    if (canvas.width !== p.width || canvas.height !== p.height) { canvas.width = p.width; canvas.height = p.height; }
    g.drawImage(video, p.x, p.y, p.width, p.height, 0, 0, p.width, p.height);
  };
  const t = window.setInterval(draw, 40);
  const out = canvas.captureStream(25).getVideoTracks()[0], stop = out.stop.bind(out);
  out.stop = () => { window.clearInterval(t); track.stop(); stop(); };
  track.addEventListener("ended", () => { window.clearInterval(t); out.dispatchEvent(new Event("ended")); });
  return out;
}
