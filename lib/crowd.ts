// The crowd page (owner, 30 Dec 2026: YouTube, Facebook and LinkedIn carry the crowd, and "our pages hold say 100k views max at a time";
// samples approved the same day). Pure and client-safe; the server side is lib/crowd-server.ts, the page components/lives/CrowdPage.tsx.
//
// A live on the election list (lib/election-coverage.ts) also goes out as an ordinary delayed stream (HLS): the room recorder cuts the
// programme into short files in three sizes and sound only, our server writes them and their playlists to the public bucket, and
// Cloudflare's own network hands them out. A viewer's phone never opens a relay connection and never asks our server for the video, so the
// picture costs the same for ten people as for a hundred thousand. They watch some seconds behind; callers, guests on stage and
// producers stay on the relay.
//
//   live/{id}/{size}/{n}.ts        one piece, never changed (kept an hour)
//   live/{id}/{size}.m3u8          the newest pieces of one size · live/{id}/master.m3u8: every size, for the player to choose
//   live/{id}/now.json             what the page shows: on or ended, the title, how many watch, the comments, where else it's live
//
// Watching is counted from the pages' own word, one page in `sample` of them (a hundred thousand pages can't all call home).

import type { PromoCard } from "./crowd-promos";
import type { ChatSource } from "./live-destinations";

export const CROWD_MAX = 100_000; // watching in NotesApp at once
export const CROWD_GUESTS_MAX = 95_000; // people without an account stop here, so members still find room
export const CROWD_SEGMENT_SECONDS = 4;
export const CROWD_WINDOW = 8; // pieces in a playlist (about half a minute)
export const CROWD_KEEP = 60; // pieces kept in the bucket behind the newest, for a phone that fell behind; older ones are deleted
export const CROWD_NOW_MS = 8_000; // now.json is written at most this often
export const CROWD_QUIET_MS = 45_000; // no new piece for this long: the page says it's reconnecting and points to the other channels
export const CROWD_BEAT_MS = 60_000;
export const CROWD_CHAT = 30;

export const CROWD_SIZES = ["high", "mid", "low", "sound"] as const;
export type CrowdSize = (typeof CROWD_SIZES)[number];
export const isCrowdSize = (v: unknown): v is CrowdSize => (CROWD_SIZES as readonly unknown[]).includes(v);
// bandwidth: what the player reads to choose one (the picture and the sound together, a little over what the recorder makes).
export const CROWD_SIZE: Record<CrowdSize, { width: number; height: number; bandwidth: number; codecs: string }> = {
  high: { width: 1280, height: 720, bandwidth: 2_000_000, codecs: "avc1.64001f,mp4a.40.2" },
  mid: { width: 854, height: 480, bandwidth: 900_000, codecs: "avc1.64001f,mp4a.40.2" },
  low: { width: 426, height: 240, bandwidth: 330_000, codecs: "avc1.64001f,mp4a.40.2" },
  sound: { width: 0, height: 0, bandwidth: 72_000, codecs: "mp4a.40.2" },
};

// ── Where else the live is on ──
export const CROWD_CHANNELS = ["youtube", "facebook", "linkedin"] as const;
export type CrowdChannel = (typeof CROWD_CHANNELS)[number];
export const CHANNEL_NAME: Record<CrowdChannel, string> = { youtube: "YouTube", facebook: "Facebook", linkedin: "LinkedIn" };
export type CrowdLinks = Partial<Record<CrowdChannel, string>>;
const CHANNEL_HOSTS: Record<CrowdChannel, RegExp> = {
  youtube: /^(www\.|m\.)?youtube\.com$|^youtu\.be$/, facebook: /^(www\.|m\.|web\.)?facebook\.com$|^fb\.watch$/, linkedin: /^([a-z]{2,3}\.)?linkedin\.com$/,
};
// Links a super admin typed: each on its own platform, over https. Empty takes one off.
export function cleanLinks(input: unknown): { ok: true; links: CrowdLinks } | { ok: false; error: string } {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const links: CrowdLinks = {};
  for (const k of CROWD_CHANNELS) {
    const s = String(o[k] ?? "").trim();
    if (!s) continue;
    let u: URL | null = null;
    try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { /* not a link */ }
    if (!u || s.length > 300 || u.username || u.password || u.port || !CHANNEL_HOSTS[k].test(u.hostname.toLowerCase())) return { ok: false, error: `Paste the ${CHANNEL_NAME[k]} link where people watch.` };
    u.protocol = "https:";
    links[k] = u.toString();
  }
  return { ok: true, links };
}
export const linkList = (l: CrowdLinks | undefined): { kind: CrowdChannel; name: string; url: string }[] =>
  CROWD_CHANNELS.flatMap((k) => (l?.[k] ? [{ kind: k, name: CHANNEL_NAME[k], url: l[k]! }] : []));

// ── The pieces and their playlists ──
// base: where this part's numbering starts (a new recording part counts from 1 again; the playlist's numbers only ever go up).
// low: the 720p list shows this piece from the 480p files (our side is under strain, or the 720p one didn't come), so a player on 720p carries
// on with no break. turns: how often the 720p list has changed over within a part before this piece (its players are told of each change).
export type CrowdPiece = { n: number; d: number; part: number; low?: true; turns?: number };
export type CrowdState = { rid: string; part: number; base: number; last: number; pieces: CrowdPiece[]; sizes: CrowdSize[]; nowAt?: string; pieceAt?: string; sample?: number };
export const crowdKey = (id: string, name: string) => `live/${id}/${name}`;
export const pieceKey = (id: string, size: CrowdSize, n: number) => crowdKey(id, `${size}/${n}.ts`);

// The next state after a piece from the recorder, or null when it was already taken (sent twice) or is from a part that's over.
// low: every viewer is on 480p for now (lib/picture-size.ts).
export function takePiece(s: CrowdState | null, p: { rid: string; seq: number; d: number; sizes: CrowdSize[]; low?: boolean }): { state: CrowdState; piece: CrowdPiece; drop: number | null } | null {
  const fresh = !s || s.rid !== p.rid;
  const base = fresh ? s?.last ?? 0 : s.base, part = fresh ? (s?.part ?? 0) + 1 : s.part;
  const n = base + p.seq;
  if (s && n <= s.last) return null;
  // A size that was there in this part stays on the list: when 720p stops coming, its players get the 480p pieces.
  const had = fresh ? [] : s?.sizes ?? [], sizes = CROWD_SIZES.filter((x) => p.sizes.includes(x) || (x === "high" && had.includes(x) && p.sizes.includes("mid")));
  const low = sizes.includes("high") && p.sizes.includes("mid") && (!!p.low || !p.sizes.includes("high"));
  const prev = s?.pieces[s.pieces.length - 1], turns = (prev?.turns ?? 0) + (prev && prev.part === part && !!prev.low !== low ? 1 : 0);
  const piece: CrowdPiece = { n, d: p.d, part, ...(low ? { low } : {}), ...(turns ? { turns } : {}) };
  const pieces = [...(s?.pieces ?? []), piece].slice(-CROWD_WINDOW);
  return { state: { rid: p.rid, part, base, last: n, pieces, sizes, ...(s?.nowAt ? { nowAt: s.nowAt } : {}), ...(s?.sample ? { sample: s.sample } : {}) }, piece, drop: n > CROWD_KEEP ? n - CROWD_KEEP : null };
}

export function mediaPlaylist(s: CrowdState, size: CrowdSize, ended = false): string {
  const list = s.pieces;
  const first = list[0], high = size === "high", turns = high ? first?.turns ?? 0 : 0;
  const out = ["#EXTM3U", "#EXT-X-VERSION:3", `#EXT-X-TARGETDURATION:${Math.max(CROWD_SEGMENT_SECONDS, ...list.map((p) => Math.ceil(p.d)))}`,
    `#EXT-X-MEDIA-SEQUENCE:${first?.n ?? 0}`, `#EXT-X-DISCONTINUITY-SEQUENCE:${(first?.part ?? 1) - 1 + turns}`];
  let prev: CrowdPiece | null = null;
  for (const p of list) {
    // A new part, or a piece that never came: the clock starts again, and the player is told.
    if (prev && (prev.part !== p.part || (high && !!prev.low !== !!p.low))) out.push("#EXT-X-DISCONTINUITY");
    out.push(`#EXTINF:${p.d.toFixed(3)},`, `${high && p.low ? "mid" : size}/${p.n}.ts`);
    prev = p;
  }
  if (ended) out.push("#EXT-X-ENDLIST");
  return out.join("\n") + "\n";
}
// Middle first: a player starts with the first one listed until it has measured the phone's connection.
export function masterPlaylist(sizes: CrowdSize[]): string {
  const order = (["mid", "high", "low", "sound"] as CrowdSize[]).filter((s) => sizes.includes(s));
  return ["#EXTM3U", "#EXT-X-VERSION:3", ...order.flatMap((s) => {
    const x = CROWD_SIZE[s];
    return [`#EXT-X-STREAM-INF:BANDWIDTH=${x.bandwidth}${x.width ? `,RESOLUTION=${x.width}x${x.height}` : ""},CODECS="${x.codecs}"`, `${s}.m3u8`];
  })].join("\n") + "\n";
}

// What the recorder sends for one piece: 4 bytes (the length of the JSON), the JSON { seq, d, sizes: [[size, bytes], …] }, then the bytes.
export type PieceUpload = { seq: number; d: number; files: { size: CrowdSize; bytes: Uint8Array }[] };
export function readPiece(raw: Uint8Array): PieceUpload | null {
  if (raw.byteLength < 6) return null;
  const n = new DataView(raw.buffer, raw.byteOffset, 4).getUint32(0);
  if (n < 2 || n > 2_000 || 4 + n > raw.byteLength) return null;
  let h: { seq?: unknown; d?: unknown; sizes?: unknown };
  try { h = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + n))); } catch { return null; }
  const seq = Number(h.seq), d = Number(h.d);
  if (!Number.isInteger(seq) || seq < 1 || seq > 1_000_000 || !(d > 0 && d <= 30) || !Array.isArray(h.sizes) || !h.sizes.length || h.sizes.length > CROWD_SIZES.length) return null;
  const files: PieceUpload["files"] = [];
  let at = 4 + n;
  for (const x of h.sizes as unknown[]) {
    if (!Array.isArray(x) || !isCrowdSize(x[0]) || !Number.isInteger(x[1]) || (x[1] as number) < 1 || files.some((f) => f.size === x[0]) || at + (x[1] as number) > raw.byteLength) return null;
    files.push({ size: x[0], bytes: raw.subarray(at, at + (x[1] as number)) });
    at += x[1] as number;
  }
  return at === raw.byteLength ? { seq, d, files } : null;
}

// ── How many are watching ──
// One page in `sample` says "still here", and stands for that many. Everyone answers while the crowd is small, so a small count is exact.
export const sampleFor = (watching: number) => (watching < 500 ? 1 : watching < 5_000 ? 10 : watching < 25_000 ? 40 : watching <= CROWD_MAX ? 100 : watching < 500_000 ? 500 : watching < 2_000_000 ? 2_000 : 10_000);
export const SAMPLES = [1, 10, 40, 100, 500, 2_000, 10_000] as const; // past 100: only a crowd on YouTube's player (lib/crowd-tube.ts) has no limit
export const cleanSample = (v: unknown) => ((SAMPLES as readonly unknown[]).includes(v) ? (v as number) : 1);

// ── What the page shows ──
export type CrowdLine = { id: string; name: string; text: string; src?: ChatSource; ev?: true };
export type CrowdNow = {
  v: 1; id: string; status: "live" | "ended"; title: string; tag: string; poster: string;
  host: { name: string; username: string; avatar: string };
  watching: number; sample: number; at: string;
  callIn: boolean; // the show takes callers from everyone (lib/studio-crew.ts)
  chat: CrowdLine[]; pinned: string; links: CrowdLinks;
  invite: boolean; promos: PromoCard[]; // lib/crowd-promos.ts
  low?: true; // everyone is on 480p for now
};
// The link people share: the election address, whichever of ours they're on.
export const crowdLink = (site: string, id: string) => `${site}/watch/${encodeURIComponent(id)}`;
// Whether someone arriving now gets in. Someone watching already is never put out.
export type CrowdDoor = "in" | "full" | "ended";
export const crowdDoor = (n: Pick<CrowdNow, "status" | "watching">, member: boolean): CrowdDoor =>
  (n.status === "ended" ? "ended" : n.watching >= (member ? CROWD_MAX : CROWD_GUESTS_MAX) ? "full" : "in");
export const crowdQuiet = (n: Pick<CrowdNow, "status" | "at">, now = Date.now()) => n.status === "live" && now - Date.parse(n.at) > CROWD_QUIET_MS;
