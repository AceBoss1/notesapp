// NFC for the digital contact card (owner, 21 Dec 2026: NFC cards and stickers for /cc/<username>). A tag holds one NDEF URL record,
// the card's address with ?s=nfc (so a visit from a tap can be told apart from a scan of the QR code or the printed card). Writing it
// from the browser uses Web NFC (NDEFReader: Chrome on Android only); everywhere else the member is told to write the same address with
// the NFC Tools app, or to order a #NotesApp NFC card (lib/merch.ts MERCH_CARDS). Pure and client-safe (tests/cards/nfc-card.test.ts).
import { CC_PATH } from "./contact-card";

export type CardSource = "nfc" | "print" | "qr";
// https://www.notesapp.name.ng/cc/ada?s=nfc. `base` is the main site on the visitor's domain (lib/use-family-url.ts useMainSiteUrl),
// or SITE_URL on the server.
export function cardUrl(base: string, username: string, source: CardSource): string {
  const u = String(username).trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{0,40}$/.test(u)) throw new Error("Not a username.");
  return `${base.replace(/\/+$/, "")}${CC_PATH}/${encodeURIComponent(u)}?s=${source}`;
}
export const nfcCardUrl = (base: string, username: string) => cardUrl(base, username, "nfc");

// What NDEFReader.write() is given: one URL record.
export const ndefMessageFor = (url: string) => ({ records: [{ recordType: "url" as const, data: url }] });

// The bytes a tag stores for that message (NFC Forum URI record type): the prefix code that stands for "https://www." or "https://",
// then the rest of the address. Used to say which tag is big enough; the browser does its own encoding.
const URI_PREFIXES: [number, string][] = [[0x02, "https://www."], [0x01, "http://www."], [0x04, "https://"], [0x03, "http://"]];
export function uriPayload(url: string): Uint8Array {
  const [code, prefix] = URI_PREFIXES.find(([, p]) => url.startsWith(p)) ?? [0x00, ""];
  const rest = new TextEncoder().encode(url.slice(prefix.length));
  const out = new Uint8Array(rest.length + 1);
  out[0] = code; out.set(rest, 1);
  return out;
}
// The whole NDEF message for one URI record: header, type length, payload length, type "U", payload. A short record (SR) when the
// payload is under 256 bytes, else a 4-byte length.
export function ndefUriRecord(url: string): Uint8Array {
  const payload = uriPayload(url);
  const short = payload.length < 256;
  const head = short ? [0xd1, 0x01, payload.length, 0x55] : [0xc1, 0x01, (payload.length >>> 24) & 255, (payload.length >>> 16) & 255, (payload.length >>> 8) & 255, payload.length & 255, 0x55];
  const out = new Uint8Array(head.length + payload.length);
  out.set(head, 0); out.set(payload, head.length);
  return out;
}
// What it takes on a Type 2 tag (NTAG21x): the NDEF TLV (tag, length, message) and the terminator TLV.
export function tagBytes(url: string): number {
  const n = ndefUriRecord(url).length;
  return n + (n < 255 ? 2 : 4) + 1;
}
// User memory of the common NTAG chips, in bytes. Our cards and stickers use NTAG213 or bigger.
export const TAGS = [{ name: "NTAG213", bytes: 144 }, { name: "NTAG215", bytes: 504 }, { name: "NTAG216", bytes: 888 }] as const;
export const smallestTag = (url: string) => TAGS.find((t) => tagBytes(url) <= t.bytes)?.name ?? null;

// Whether this browser can write a tag, and if not, why: shown as plain words, never as a button that can't work.
export type NfcSupport = "ready" | "ios" | "desktop" | "android-browser" | "insecure";
export function nfcSupport(env: { hasNDEFReader: boolean; userAgent: string; secure: boolean; touchPoints?: number }): NfcSupport {
  const ua = env.userAgent;
  // iPadOS reports itself as a Mac; a Mac has no touch points.
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (env.touchPoints ?? 0) > 1);
  if (ios) return "ios";
  if (env.hasNDEFReader) return env.secure ? "ready" : "insecure";
  return /Android/.test(ua) ? "android-browser" : "desktop";
}
export const NFC_SUPPORT_TEXT: Record<Exclude<NfcSupport, "ready">, string> = {
  ios: "iPhones can read NFC tags but a website can't write one on an iPhone.",
  desktop: "Computers can't write NFC tags from a browser.",
  "android-browser": "This browser can't write NFC tags. Open this page in Chrome on your Android phone.",
  insecure: "Writing NFC tags needs a secure (https) page.",
};

// What went wrong while writing, from the DOMException's name (Web NFC spec).
export function nfcErrorText(e: unknown): string {
  const name = e && typeof e === "object" && "name" in e ? String((e as { name: unknown }).name) : "";
  switch (name) {
    case "AbortError": return "Stopped. Nothing was written.";
    case "NotAllowedError": return "NFC permission was refused. Allow NFC for this site in Chrome's site settings, then try again.";
    case "NotSupportedError": return "This phone has no NFC, or NFC is off. Turn on NFC in your phone's settings, then try again.";
    case "NotReadableError": return "Chrome couldn't use NFC just now. Close other apps that use NFC, then try again.";
    case "NetworkError": return "The tag moved away before it finished, or it's locked (read-only). Hold it still on the back of your phone and try again, or use a new tag.";
    case "SyntaxError": return "The address couldn't be written to this tag.";
    default: return "The tag wasn't written. Try again, or use a new tag.";
  }
}
