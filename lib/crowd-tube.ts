// The crowd watches our YouTube live on our own page (owner, 30 Dec 2026: "everyone views the YouTube live from our #NigeriaDecides2027
// page"; "Allow the views to double count"; samples approved the same day: "Build it"). Pure and client-safe; the server side is in
// lib/crowd-server.ts, the player components/crowd/TubePlayer.tsx, the switch Admin → Election coverage.
//
// YouTube's rules (developers.google.com/youtube/terms) shape it: YouTube's own player, nothing in front of it, no copy of its video, and
// its numbers beside ours, never added to them. A video that starts by itself isn't counted as a view, so people tap play.
import { youtubeVideoId } from "./platform-comments";

// The switch and the video, kept with the election list. id stays when it's switched off, so it can be switched back on in one tap.
export type Tube = { on: boolean; id: string };
// Where these viewers are counted (liveCrowds/_election): they watch YouTube, whichever live of ours is on.
export const TUBE_CROWD = "_election";
// What the page reads (live/on.json). n: playing it on NotesApp. y: watching on YouTube, as YouTube says (none when it doesn't).
// s: one page in this many says it's still watching. at, yAt: when each was counted.
// p: how many of n are on NotesCube and on ClockIt-Na; the rest are on the election's page. l: likes given on our pages.
export type TubeNow = { id: string; s: number; n?: number; at?: string; y?: number; yAt?: string; p?: PlaceCounts; l?: number };
export type CrowdPlace = "cube" | "clockit";
export type PlaceCounts = { cube: number; clockit: number };
export const crowdPlace = (v: unknown): CrowdPlace | undefined => (v === "cube" || v === "clockit" ? v : undefined);
// What each place says beside its number: its own viewers on NotesCube and ClockIt-Na, everyone on the election's page.
export const placeCount = (t: TubeNow, place?: CrowdPlace): number | undefined => (place ? t.p?.[place] : t.n);
// ClockIt-Na's own page for a live that's on YouTube's player.
export const clockitTubeHref = (id: string) => `/clockit/live/${encodeURIComponent(id)}`;
export const TUBE_TICK_MS = 10_000; // on.json gets new numbers at most this often
export const TUBE_ASK_MS = 60_000; // YouTube is asked at most this often: 1,440 of the 10,000 units a day
const TUBE_OLD_MS = 5 * 60_000; // a number older than this isn't shown

export const tubeCounts = (t: TubeNow, now = Date.now(), place?: CrowdPlace): { ours: number | null; youtube: number | null } => {
  const fresh = (n: number | undefined, at: string | undefined) => (typeof n === "number" && !!at && now - Date.parse(at) < TUBE_OLD_MS ? n : null);
  return { ours: fresh(placeCount(t, place), t.at), youtube: fresh(t.y, t.yAt) };
};

export function cleanTube(input: unknown): { ok: true; tube: Tube } | { ok: false; error: string } {
  const o = (input && typeof input === "object" ? input : {}) as { on?: unknown; link?: unknown; id?: unknown };
  const typed = String(o.link ?? o.id ?? "").trim(), id = youtubeVideoId(typed);
  if (typed && !id) return { ok: false, error: "Paste the live's own link: open it on YouTube, tap Share and copy the link. Your channel's address isn't enough." };
  if (o.on === true && !id) return { ok: false, error: "Paste the YouTube live's link first." };
  return { ok: true, tube: { on: o.on === true, id: id ?? "" } };
}

// What YouTube says about the video (Data API videos.list, 1 unit). null: YouTube doesn't have it, or it's private.
export type TubeCheck = { embeds: boolean; state: "live" | "soon" | "over"; viewers: number | null };
export function readTube(body: unknown): TubeCheck | null {
  const v = (body as { items?: Record<string, Record<string, unknown> | undefined>[] } | null)?.items?.[0];
  if (!v) return null;
  const d = v.liveStreamingDetails, n = Number(d?.concurrentViewers), c = v.snippet?.liveBroadcastContent;
  return { embeds: v.status?.embeddable !== false, state: c === "live" ? "live" : c === "upcoming" ? "soon" : "over", viewers: d?.concurrentViewers !== undefined && Number.isFinite(n) && n >= 0 ? n : null };
}
export const tubeSays = (c: TubeCheck | "nokey" | "unsure"): string =>
  c === "nokey" ? "Saved, but not checked: YOUTUBE_API_KEY isn't set. Press play below to make sure it plays here."
  : c === "unsure" ? "Saved, but YouTube didn't answer the check. Press play below to make sure it plays here."
  : c.state === "live" ? "Checked: it's live, and it can play on our pages."
  : c.state === "soon" ? "Checked: it can play on our pages. It hasn't started yet, so people see YouTube's waiting screen."
  : "Checked: it can play on our pages, but it isn't live. Paste the new link when you go live again.";
