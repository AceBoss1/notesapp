// Media Studio Pro: send a live to Facebook, YouTube or any stream address (owner, 27 Dec 2026: "Facebook and YouTube built in, but would
// they need a key from me?"; approved Phase 1 the same day). Pure: the setup page, the server and the tests share it. docs/MEDIA_STUDIO_PRO.md.
//
// Each host connects their own channels by pasting the stream key their channel gives them (YouTube Studio → Go live → Stream; Facebook
// Live Producer → Streaming software), or a stream address and key for anything else (X, TikTok, Twitch, their own server). A key only lets
// someone send video to that channel, and can be reset there at any time. Keys are kept encrypted on our server (streamKeys/{uid}, which no
// browser can read) and are only ever sent, signed, to the room recorder (services/room-recorder), which films the live as it does for a
// replay and sends the picture to every address chosen. So a live that goes out to one of these is always recorded; the setup says so.
//
// Later (docs/MEDIA_STUDIO_PRO.md): "Connect with YouTube / Facebook" sign-in buttons, once Google and Meta have reviewed our apps.

export type StreamKind = "facebook" | "youtube" | "custom";
export const STREAM_KINDS: StreamKind[] = ["facebook", "youtube", "custom"];
export const STREAM_LABEL: Record<StreamKind, string> = { facebook: "Facebook", youtube: "YouTube", custom: "Another stream address" };
// Where to find the key, word for word as the setup shows it.
export const STREAM_HELP: Record<StreamKind, string> = {
  facebook: "On Facebook: Live Producer → Streaming software → copy the stream key. Choose a persistent key to use the same one every time.",
  youtube: "On YouTube: YouTube Studio → Create → Go live → Stream → copy the stream key. The first time, YouTube can take up to 24 hours to switch live streaming on for your channel.",
  custom: "The stream address (rtmp:// or rtmps://) and key from the service: X, TikTok, Twitch, Kick, your own server or a venue's encoder.",
};
// The ingest addresses Facebook and YouTube give every encoder (their own documentation).
export const STREAM_URL: Record<Exclude<StreamKind, "custom">, string> = {
  youtube: "rtmp://a.rtmp.youtube.com/live2",
  facebook: "rtmps://live-api-s.facebook.com:443/rtmp",
};

// At most this many of these at once in one live (each one is another upload from the recorder).
export const STREAMS_MAX = 3;

// A stream key: letters, digits and the few marks keys use (Facebook's carry "?s_bl=1&…"). Never | [ ] \ or a space, which would break
// the recorder's list of addresses.
const KEY_RE = /^[A-Za-z0-9_\-?=&.:%+~]{8,300}$/;
export function cleanStreamKey(v: unknown): string | null {
  const k = String(v ?? "").trim();
  return KEY_RE.test(k) ? k : null;
}

// A stream address for "another stream address": rtmp(s)://host[:port]/path, on a public host. Our recorder opens it, so addresses inside
// a network (localhost, private and link-local ranges, cloud metadata) are refused.
export function cleanStreamUrl(v: unknown): string | null {
  const s = String(v ?? "").trim().replace(/\/+$/, "");
  if (s.length > 300 || /[\s|[\]\\]/.test(s)) return null;
  const m = /^(rtmps?):\/\/([A-Za-z0-9.-]+)(?::(\d{1,5}))?(\/[A-Za-z0-9_\-./~%=&?+:]*)?$/i.exec(s);
  if (!m) return null;
  const host = m[2].toLowerCase();
  if (m[3] && (Number(m[3]) < 1 || Number(m[3]) > 65535)) return null;
  if (!privateHostOk(host)) return null;
  return s;
}
function privateHostOk(host: string): boolean {
  if (!host.includes(".") || host.endsWith(".") || host.startsWith(".")) return false; // a name inside a network, like "localhost"
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp)$/.test(host) || host === "metadata.google.internal") return false;
  const ip = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!ip) return true;
  const [a, b] = [Number(ip[1]), Number(ip[2])];
  if ([ip[1], ip[2], ip[3], ip[4]].some((x) => Number(x) > 255)) return false;
  return !(a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224);
}

// What the setup shows for a saved key: never the key, only its last four.
export const maskKey = (key: string) => `••••${key.slice(-4)}`;
// The address the recorder sends to: the ingest address and the key, as the channels' own encoders join them.
export function streamTarget(kind: StreamKind, key: string, url?: string): string | null {
  const k = cleanStreamKey(key);
  const base = kind === "custom" ? cleanStreamUrl(url) : STREAM_URL[kind];
  return k && base ? `${base.replace(/\/+$/, "")}/${k}` : null;
}

// What the host sees of their saved channels (GET /api/lives?streams=1): ready is false until our recorder and the key store are set up,
// and nothing can be chosen before then.
export type StreamSaved = { saved: boolean; masked?: string; host?: string; savedAt?: string };
export type StreamsView = { ready: boolean; why?: string; channels: Record<StreamKind, StreamSaved> };

// The setup's choices, cleaned: only kinds the host has a saved key for, each once, at most STREAMS_MAX, and none when not ready.
export function cleanChosenStreams(v: unknown, saved: Partial<Record<StreamKind, boolean>>, ready: boolean): StreamKind[] {
  if (!ready || !Array.isArray(v)) return [];
  const out: StreamKind[] = [];
  for (const x of v) if (STREAM_KINDS.includes(x as StreamKind) && saved[x as StreamKind] && !out.includes(x as StreamKind)) out.push(x as StreamKind);
  return out.slice(0, STREAMS_MAX);
}
// "Also live on Facebook and YouTube" for the room and the summary.
export function streamsText(kinds: StreamKind[]): string {
  const names = kinds.map((k) => (k === "custom" ? "your stream address" : STREAM_LABEL[k]));
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
