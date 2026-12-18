"use client";

import { keepOnlyVp8, type MediaKind } from "@/lib/e2ee-frame";

// The browser side of end-to-end encryption on the relay (lib/e2ee-frame.ts, lib/e2ee-keys.ts), shared by 1:1 calls (CallManager) and
// group calls (GroupCall). It hands every sending and receiving track of the relay connection to the frame worker (e2ee.worker.ts).
//
// Which browsers: those with RTCRtpScriptTransform (Safari and iOS 15.4+, Firefox 117+, Chrome and Edge 141+) or with the older Chromium
// createEncodedStreams() (Chrome, Android, Edge and Samsung Internet since about 2020, the Android app's WebView included). A browser
// with neither never sends media through the relay unencrypted: it can't join a call on the relay, and a call it's in stays phone to
// phone (which is end-to-end encrypted by WebRTC itself).

export type E2eeMode = "script" | "streams";
type ScriptTransformCtor = new (worker: Worker, options?: unknown, transfer?: Transferable[]) => unknown;
type WithStreams = { createEncodedStreams?: () => { readable: ReadableStream; writable: WritableStream } };

export function e2eeSupport(): E2eeMode | null {
  if (typeof window === "undefined" || typeof Worker === "undefined" || !globalThis.crypto?.subtle) return null;
  if (typeof (window as unknown as { RTCRtpScriptTransform?: unknown }).RTCRtpScriptTransform === "function") return "script";
  if (typeof RTCRtpSender !== "undefined" && "createEncodedStreams" in RTCRtpSender.prototype) return "streams";
  return null;
}

// The relay connection's settings: the older Chromium way needs encoded streams switched on when the connection is made.
export const e2eeConfig = (mode: E2eeMode): RTCConfiguration => (mode === "streams" ? ({ encodedInsertableStreams: true } as RTCConfiguration) : {});

export class FrameCrypto {
  private worker: Worker;
  constructor(public mode: E2eeMode) {
    this.worker = new Worker(new URL("./e2ee.worker.ts", import.meta.url), { type: "module", name: "call-e2ee" });
  }
  private attach(target: RTCRtpSender | RTCRtpReceiver, options: { op: "encrypt" | "decrypt"; kind: MediaKind }) {
    if (this.mode === "script") {
      const Ctor = (window as unknown as { RTCRtpScriptTransform: ScriptTransformCtor }).RTCRtpScriptTransform;
      (target as unknown as { transform: unknown }).transform = new Ctor(this.worker, options);
      return;
    }
    const s = (target as unknown as WithStreams).createEncodedStreams?.();
    if (!s) throw new Error("This browser can't encrypt calls.");
    this.worker.postMessage({ type: "stream", readable: s.readable, writable: s.writable, options }, [s.readable as unknown as Transferable, s.writable as unknown as Transferable]);
  }
  // Right after the track is added (before the offer), so no frame leaves unencrypted.
  encrypt(sender: RTCRtpSender, kind: MediaKind) { this.attach(sender, { op: "encrypt", kind }); }
  // In ontrack, straight away.
  decrypt(receiver: RTCRtpReceiver, kind: MediaKind) { this.attach(receiver, { op: "decrypt", kind }); }
  // A media key (32 bytes) under its key id; send: start sealing my frames with it (the previous one still opens late frames).
  setKey(keyId: number, raw: Uint8Array, send = true) {
    const copy = new Uint8Array(raw).buffer;
    this.worker.postMessage({ type: "key", keyId, raw: copy, send }, [copy]);
  }
  close() { this.worker.terminate(); }
}

// On the relay, video is VP8 only (the frame format's clear header is VP8's): set on the transceiver where the browser can, otherwise
// trim the offer (sendOffer) before it's used.
export function preferVp8(t: RTCRtpTransceiver): boolean {
  const caps = typeof RTCRtpSender !== "undefined" && RTCRtpSender.getCapabilities ? RTCRtpSender.getCapabilities("video") : null;
  const vp8 = (caps?.codecs ?? []).filter((c) => /^video\/(vp8|rtx)$/i.test(c.mimeType));
  if (!vp8.some((c) => /vp8/i.test(c.mimeType)) || typeof t.setCodecPreferences !== "function") return false;
  try { t.setCodecPreferences(vp8); return true; } catch { return false; }
}
export const vp8Offer = (o: RTCSessionDescriptionInit): RTCSessionDescriptionInit => ({ type: o.type, sdp: keepOnlyVp8(o.sdp ?? "") });
