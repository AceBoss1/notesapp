// Media Studio Pro: saved moments and quiet hours (docs/MEDIA_STUDIO_PRO.md "Saved moments"; owner, 30 Dec 2026: "their assistants can note the
// tag and time so it can be exported and edited and kept for low activity moment so we play it together with other highlights"). Sample
// approved the same day. Pure and client-safe; the server side is lib/studio-moments-server.ts.
//
// - A producer marks a moment on any camera, on air or backstage: about 30 seconds from before the tap and a minute after are kept.
// - Kept 30 days, to trim, download, or play again in quiet hours. What plays always says "Recorded earlier", with where and when.
// - A reel (the quiet-hours list playing) is on the room's studio object with the time it started: every screen works out for itself which
//   piece is playing, so it goes on through the night with nobody at the desk.
import { lagosDay } from "./studio-standby";

export const MOMENT_TAGS = ["Counting", "Long line", "Result read out", "Interview", "Trouble", "Good picture"] as const;
export const MOMENT_BEFORE_MS = 30_000, MOMENT_AFTER_MS = 60_000;
export const MOMENTS_MAX = 1000, REEL_MAX = 40, MOMENT_KEEP_DAYS = 30, MOMENT_SECONDS_MAX = 240;
export const TAG_MAX = 24, WHERE_MAX = 40, NOTE_MAX = 140;
// studioMoments/{id}, server-only. url "": only the tag and the time were noted. from/to: the seconds of the file that play.
export type MomentDoc = {
  hostUid: string; roomId: string; by: string; byName: string; url: string; camera: string; tag: string; where: string; note: string;
  at: string; seconds: number; from: number; to: number; size: number; created: string; keepUntil: string; shownAt?: string;
};
export type MomentRow = Omit<MomentDoc, "hostUid" | "roomId" | "by"> & { id: string };
export type ReelItem = { id: string; url: string; label: string; from: number; to: number };
export type StudioReel = { items: ReelItem[]; at: string; loop: boolean; by: string };

const line = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
export const cleanTag = (v: unknown) => line(v, TAG_MAX), cleanWhere = (v: unknown) => line(v, WHERE_MAX), cleanNote = (v: unknown) => line(v, NOTE_MAX);
// The part that plays, inside the file and at least two seconds long.
export function cleanTrim(from: unknown, to: unknown, seconds: number): { from: number; to: number } {
  const round = (x: number) => Math.round(x * 10) / 10, end = round(Math.max(0, seconds));
  let a = Number(from), b = Number(to);
  a = Number.isFinite(a) ? Math.min(Math.max(0, a), Math.max(0, end - 2)) : 0;
  b = Number.isFinite(b) && b > 0 ? Math.min(b, end) : end;
  return { from: round(a), to: round(Math.max(b, Math.min(end, a + 2))) };
}
export const lagosTime = (t: number) => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Africa/Lagos" }).format(t).replace(/\u202f/g, " ");
const dayText = (t: number) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" }).format(t);
// What viewers read over it: never without "Recorded earlier" and the time.
export function recordedLabel(m: Pick<MomentDoc, "at" | "where">, now = Date.now()): string {
  const t = Date.parse(m.at), when = `${lagosDay(t) === lagosDay(now) ? "" : `${dayText(t)}, `}${lagosTime(t)}`;
  return `Recorded earlier · ${m.where ? `${m.where}, ` : ""}${when}`;
}
export const lengthText = (s: number) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
export const playsFor = (m: Pick<MomentDoc, "from" | "to">) => Math.max(0, m.to - m.from);
export const reelSeconds = (r: Pick<StudioReel, "items">) => r.items.reduce((n, i) => n + playsFor(i), 0);
// Which piece is playing now, how far into the file, and how long until the next; null once a reel that doesn't repeat is over.
export function reelAt(r: StudioReel | null | undefined, now = Date.now()): { index: number; at: number; left: number; round: number } | null {
  const all = r ? reelSeconds(r) : 0;
  if (!r || all <= 0) return null;
  let s = Math.max(0, (now - Date.parse(r.at)) / 1000);
  const round = Math.floor(s / all);
  if (round > 0 && !r.loop) return null;
  s -= round * all;
  for (let i = 0; i < r.items.length; i++) { const d = playsFor(r.items[i]); if (s < d) return { index: i, at: r.items[i].from + s, left: d - s, round }; s -= d; }
  return { index: 0, at: r.items[0].from, left: playsFor(r.items[0]), round: round + 1 };
}
export const cleanReel = (v: unknown): StudioReel | null => {
  const r = v as StudioReel | null;
  return r && Array.isArray(r.items) && r.items.length && typeof r.at === "string" ? r : null;
};
export const momentFile = (m: Pick<MomentDoc, "at" | "tag" | "where" | "url">) => `${lagosDay(Date.parse(m.at))} ${lagosTime(Date.parse(m.at)).replace(":", "-")} ${m.where} ${m.tag}`.replace(/[^\w -]+/g, "").replace(/\s+/g, " ").trim() + (/\.mp4$/i.test(m.url) ? ".mp4" : ".webm");
