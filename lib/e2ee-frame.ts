// End-to-end encryption of call media on our relay (owner, 18 Dec 2026: "can't the calls on Cloudflare be encrypted end to end?").
// Cloudflare's relay (an SFU) only forwards frames, so each phone encrypts every audio and video frame before it leaves and decrypts
// every frame it receives, with a key only the people in the call have (lib/e2ee-keys.ts). The relay sees ciphertext; its own DTLS
// encryption is a second layer on the way. This file is the frame format, pure and client-safe (WebCrypto exists in browsers, workers
// and Node, so tests run in Node); the browser side is components/calls/e2ee.worker.ts and components/calls/e2ee-client.ts.
//
// An encrypted frame:  [ clear header (n bytes) ][ AES-GCM ciphertext + 16-byte tag ][ IV (12) ][ n (1) ][ keyId (1) ]
// - The clear header: a video frame's first bytes stay readable so the browser's packetizer and depacketizer, which look at them, don't
//   corrupt the picture (VP8: 10 bytes of a key frame, 1 byte of a delta frame). Audio (Opus) is encrypted whole. The header, n and the
//   key id are authenticated (AES-GCM additional data), so none can be changed on the way. On the relay, video is sent as VP8 only
//   (keepOnlyVp8 / setCodecPreferences), so these lengths always fit the codec.
// - The IV: 8 random bytes chosen by each sender for each key (its salt), then a 4-byte frame counter. Each sending track has its own
//   salt, so two senders sharing a key never reuse an IV (64-bit salts: a clash is astronomically unlikely), and a sender that reloads
//   or rejoins picks a new salt.
// - The key id: which key sealed the frame. Keys change when someone joins or leaves (a rekey); receivers keep the previous key for a
//   few seconds, so frames sealed just before the change still play.

export type MediaKind = "audio" | "video";
export const IV_BYTES = 12;
export const SALT_BYTES = 8;
export const TAG_BYTES = 16;
export const TRAILER_BYTES = IV_BYTES + 2;
export const VP8_KEY_CLEAR = 10;
export const VP8_DELTA_CLEAR = 1;
export const MAX_COUNTER = 0xffffffff; // past this a sender picks a new salt
export const KEEP_OLD_KEY_MS = 10_000; // how long a replaced key still decrypts late frames

const subtle = () => globalThis.crypto.subtle;
const bytes = (n: number) => new Uint8Array(new ArrayBuffer(n));

// How many leading bytes stay in clear: none for audio; for VP8 video, 10 of a key frame and 1 of a delta frame (never more than the frame).
export function clearBytes(kind: MediaKind, isKeyFrame: boolean, length: number): number {
  if (kind === "audio") return 0;
  return Math.max(0, Math.min(length, isKeyFrame ? VP8_KEY_CLEAR : VP8_DELTA_CLEAR));
}

export const newSalt = (): Uint8Array<ArrayBuffer> => globalThis.crypto.getRandomValues(bytes(SALT_BYTES));

// The frame's IV: the sender's salt, then the counter (big-endian).
export function makeIv(salt: Uint8Array, counter: number): Uint8Array<ArrayBuffer> {
  if (salt.length !== SALT_BYTES) throw new Error("salt must be 8 bytes");
  if (!Number.isInteger(counter) || counter < 0 || counter > MAX_COUNTER) throw new Error("counter out of range");
  const iv = bytes(IV_BYTES);
  iv.set(salt, 0);
  new DataView(iv.buffer).setUint32(SALT_BYTES, counter);
  return iv;
}

// The data AES-GCM authenticates besides the ciphertext: the clear header, its length and the key id.
function aad(header: Uint8Array, keyId: number): Uint8Array<ArrayBuffer> {
  const a = bytes(header.length + 2);
  a.set(header, 0); a[header.length] = header.length; a[header.length + 1] = keyId;
  return a;
}

export function packFrame(header: Uint8Array, sealed: Uint8Array, iv: Uint8Array, keyId: number): Uint8Array<ArrayBuffer> {
  if (header.length > 255) throw new Error("header too long");
  if (iv.length !== IV_BYTES) throw new Error("IV must be 12 bytes");
  if (!Number.isInteger(keyId) || keyId < 0 || keyId > 255) throw new Error("key id must be a byte");
  const out = bytes(header.length + sealed.length + TRAILER_BYTES);
  out.set(header, 0);
  out.set(sealed, header.length);
  out.set(iv, header.length + sealed.length);
  out[out.length - 2] = header.length;
  out[out.length - 1] = keyId;
  return out;
}

// The parts of an encrypted frame, or null when it can't be one (too short, or a header longer than the frame).
export function parseFrame(data: Uint8Array): { header: Uint8Array; sealed: Uint8Array; iv: Uint8Array; keyId: number } | null {
  if (data.length < TRAILER_BYTES + TAG_BYTES) return null;
  const keyId = data[data.length - 1], n = data[data.length - 2];
  const end = data.length - TRAILER_BYTES;
  if (n > end - TAG_BYTES) return null;
  return { header: data.subarray(0, n), sealed: data.subarray(n, end), iv: data.subarray(end, end + IV_BYTES), keyId };
}

// A media key (32 random bytes, from lib/e2ee-keys.ts) as an AES-256-GCM key that can't be read back out.
export const importFrameKey = (raw: Uint8Array): Promise<CryptoKey> =>
  subtle().importKey("raw", new Uint8Array(raw), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);

export async function encryptFrame(key: CryptoKey, data: Uint8Array, o: { kind: MediaKind; isKeyFrame: boolean; keyId: number; iv: Uint8Array }): Promise<Uint8Array<ArrayBuffer>> {
  const n = clearBytes(o.kind, o.isKeyFrame, data.length);
  const header = data.slice(0, n), body = data.slice(n);
  const sealed = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv: new Uint8Array(o.iv), additionalData: aad(header, o.keyId), tagLength: TAG_BYTES * 8 }, key, body));
  return packFrame(header, sealed, o.iv, o.keyId);
}

// The frame as it was before encryption, or null: unknown key, not an encrypted frame, or tampered with (the tag doesn't match).
// A receiver drops such frames rather than playing them.
export async function decryptFrame(keyFor: (keyId: number) => CryptoKey | undefined, data: Uint8Array): Promise<Uint8Array<ArrayBuffer> | null> {
  const p = parseFrame(data);
  if (!p) return null;
  const key = keyFor(p.keyId);
  if (!key) return null;
  try {
    const body = new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: new Uint8Array(p.iv), additionalData: aad(p.header, p.keyId), tagLength: TAG_BYTES * 8 }, key, new Uint8Array(p.sealed)));
    const out = bytes(p.header.length + body.length);
    out.set(p.header, 0); out.set(body, p.header.length);
    return out;
  } catch {
    return null;
  }
}

// ── Video codec on the relay ──
// Only VP8 is sent on the relay (the clear header lengths above are VP8's). Browsers that can set codec preferences do so on the
// transceiver; for the others the offer is trimmed to VP8 (and its retransmission payload) before it's used. A description without VP8
// is left alone.
export function keepOnlyVp8(sdp: string): string {
  const nl = sdp.includes("\r\n") ? "\r\n" : "\n";
  const lines = sdp.split(/\r?\n/);
  const sections: string[][] = [];
  for (const l of lines) { if (l.startsWith("m=") || !sections.length) sections.push([]); sections[sections.length - 1].push(l); }
  return sections.map((sec) => {
    const m = /^m=video (\S+) (\S+) (.*)$/.exec(sec[0] ?? "");
    if (!m) return sec.join(nl);
    const names = new Map<string, string>();
    const apt = new Map<string, string>();
    for (const l of sec) {
      const r = /^a=rtpmap:(\d+) ([^/\s]+)/.exec(l); if (r) names.set(r[1], r[2].toUpperCase());
      const f = /^a=fmtp:(\d+) .*\bapt=(\d+)/.exec(l); if (f) apt.set(f[1], f[2]);
    }
    const vp8 = [...names].filter(([, n]) => n === "VP8").map(([pt]) => pt);
    if (!vp8.length) return sec.join(nl);
    const keep = new Set([...vp8, ...[...apt].filter(([pt, a]) => vp8.includes(a) && names.get(pt) === "RTX").map(([pt]) => pt)]);
    const order = m[3].split(/\s+/).filter((pt) => keep.has(pt));
    return [`m=video ${m[1]} ${m[2]} ${order.join(" ")}`, ...sec.slice(1).filter((l) => {
      const pt = /^a=(?:rtpmap|fmtp|rtcp-fb):(\d+)[\s/]/.exec(l)?.[1];
      return !pt || keep.has(pt);
    })].join(nl);
  }).join(nl);
}

// ── Base64, for keys travelling through our server ──
export function toB64(b: ArrayBuffer | Uint8Array): string {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = "";
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s);
}
export function fromB64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const u = bytes(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
