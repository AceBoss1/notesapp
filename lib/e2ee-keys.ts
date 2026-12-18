import { safetyCode } from "./calls";
import { fromB64, toB64 } from "./e2ee-frame";

// How the people in a call on the relay agree on the media key (lib/e2ee-frame.ts), without our server ever seeing it. Pure and
// client-safe (WebCrypto); the server only checks shapes and passes things on (lib/group-calls-server.ts, lib/calls-server.ts).
//
// - Each person in the call makes an ECDH P-256 key pair on their own device for this call (the private half can't leave the browser)
//   and sends the public half to the server, which puts it on the call (`e2ee`: uid → public key).
// - One-to-one: both phones derive the same media key from their pair (ECDH, then HKDF with the call's id). No key travels at all.
// - A group: the key leader (the smallest uid among the people in the call with a key: lib/group-calls.ts keyLeader) makes a random
//   media key and sends it to each other person wrapped (AES-GCM) with the key only those two can derive (ECDH + HKDF), through the
//   server. When someone joins or leaves the leader makes a new one (a rekey, with the next key id), so a newcomer can't hear what was
//   said before and someone who left can't hear what's said after.
// - The safety code on the relay comes from the two people's public keys: if both screens show the same code, nobody swapped a key.
// This is simpler than MLS (the IETF group key standard): there is no post-compromise security beyond the next rekey, and a device that
// is itself compromised during the call can read it, as with any end-to-end encryption.

const subtle = () => globalThis.crypto.subtle;
const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;
export const PUB_BYTES = 65; // an uncompressed P-256 point: 0x04, x, y
export const MEDIA_KEY_BYTES = 32;
const te = new TextEncoder();

// A public key as the server stores it: base64 of the raw 65-byte point.
export function isPublicKey(s: unknown): s is string {
  if (typeof s !== "string" || s.length < 80 || s.length > 100 || !/^[A-Za-z0-9+/]+=*$/.test(s)) return false;
  try { const b = fromB64(s); return b.length === PUB_BYTES && b[0] === 4; } catch { return false; }
}
// A wrapped key and its IV as the server stores them (base64, bounded).
export const isWrapped = (s: unknown): s is string => typeof s === "string" && s.length >= 40 && s.length <= 120 && /^[A-Za-z0-9+/]+=*$/.test(s);
export const isWrapIv = (s: unknown): s is string => typeof s === "string" && s.length === 16 && /^[A-Za-z0-9+/]+=*$/.test(s);

export type Identity = { privateKey: CryptoKey; pub: string };
export async function newIdentity(): Promise<Identity> {
  const kp = (await subtle().generateKey(CURVE, false, ["deriveBits"])) as CryptoKeyPair;
  return { privateKey: kp.privateKey, pub: toB64(await subtle().exportKey("raw", kp.publicKey)) };
}

async function shared(priv: CryptoKey, theirPub: string): Promise<ArrayBuffer> {
  if (!isPublicKey(theirPub)) throw new Error("Not a public key.");
  const pk = await subtle().importKey("raw", fromB64(theirPub), CURVE, false, []);
  return subtle().deriveBits({ name: "ECDH", public: pk }, priv, 256);
}
async function hkdf(ikm: ArrayBuffer, salt: string, info: string, length = 256): Promise<ArrayBuffer> {
  const base = await subtle().importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return subtle().deriveBits({ name: "HKDF", hash: "SHA-256", salt: te.encode(salt), info: te.encode(info) }, base, length);
}

// One-to-one: the media key both phones derive (key id 0).
export async function pairMediaKey(priv: CryptoKey, theirPub: string, callId: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await hkdf(await shared(priv, theirPub), `notesapp-call:${callId}`, "notesapp call e2ee media v1"));
}

// A group: the key that wraps the media key for one other person (both of them derive it; nobody else can).
export async function pairWrapKey(priv: CryptoKey, theirPub: string, callId: string): Promise<CryptoKey> {
  const raw = await hkdf(await shared(priv, theirPub), `notesapp-call:${callId}`, "notesapp call e2ee wrap v1");
  return subtle().importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
export const newMediaKey = (): Uint8Array<ArrayBuffer> => globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(MEDIA_KEY_BYTES)));
// What a wrapped key is bound to: this call, this key id, who made it and who it's for (so it can't be replayed elsewhere).
export const shareAad = (callId: string, epoch: number, by: string, to: string) => `notesapp-call-e2ee|${callId}|${epoch}|${by}|${to}`;

export async function wrapMediaKey(wrapKey: CryptoKey, raw: Uint8Array, aad: string): Promise<{ wrapped: string; iv: string }> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const sealed = await subtle().encrypt({ name: "AES-GCM", iv, additionalData: te.encode(aad) }, wrapKey, new Uint8Array(raw));
  return { wrapped: toB64(sealed), iv: toB64(iv) };
}
// Throws when it wasn't wrapped for this pair, this call and this key id.
export async function unwrapMediaKey(wrapKey: CryptoKey, wrapped: string, iv: string, aad: string): Promise<Uint8Array<ArrayBuffer>> {
  const raw = new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: fromB64(iv), additionalData: te.encode(aad) }, wrapKey, fromB64(wrapped)));
  if (raw.length !== MEDIA_KEY_BYTES) throw new Error("Not a media key.");
  return raw;
}

// The safety code on the relay: the same 12 digits on both phones, from both public keys (lib/calls.ts safetyCode).
export const relaySafetyCode = (a: string, b: string) => safetyCode(`P-256 ${a}`, `P-256 ${b}`);
