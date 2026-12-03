import { FieldValue, type Firestore, type Transaction } from "firebase-admin/firestore";
import type { RoomDoc } from "../rooms";
import { CubeError, type CubeViewer } from "./rules";
import { lagosDay, snapVideo, type CubeVideoStored } from "./core-server";

// NotesCube analytics for creators (owner, 3 Dec 2026: "both needs a comprehensive analytics"). Running counts, kept as things happen:
//   cubeStats/{channelUid}        days.<YYYYMMDD>: views, members, guests, watchSec, likes, comments, subs, unsubs, gifts, giftKobo;
//                                 sources.<source>: views by where the viewer came from
//   cubeVideoStats/{videoId}      channelUid; the same days and sources for one video; ret.<0..19>: viewers reaching each 5% of it
// Server only (firestore.rules). Nothing in them names a viewer: counts only. Watch time and retention come from signed-in viewers'
// progress reports (guests don't report), so they are "from members" on the page.
export const CUBE_SOURCES = ["home", "trending", "search", "channel", "subscriptions", "library", "upnext", "live", "external"] as const;
export type CubeSource = (typeof CUBE_SOURCES)[number];
export const CUBE_SOURCE_LABEL: Record<CubeSource, string> = {
  home: "NotesCube Home", trending: "Trending", search: "Search", channel: "Channel pages", subscriptions: "Subscriptions", library: "Library and history",
  upnext: "Up next", live: "Lives", external: "Links from outside NotesCube",
};
// Where a view came from, from the page that sent the viewer (document.referrer) and NotesCube's own address. Pure.
export function trafficSource(referrer: unknown, selfHost: string): CubeSource {
  let u: URL;
  try { u = new URL(String(referrer ?? "")); } catch { return "external"; }
  if (u.host !== selfHost) return "external";
  const p = u.pathname.replace(/^\/cube(?=\/|$)/, "") || "/";
  if (p === "/") return u.searchParams.get("tab") === "trending" ? "trending" : "home";
  if (p.startsWith("/search")) return "search";
  if (p.startsWith("/channel/") || p.startsWith("/@")) return "channel";
  if (p.startsWith("/subscriptions")) return "subscriptions";
  if (p.startsWith("/library") || p.startsWith("/history")) return "library";
  if (p.startsWith("/watch/")) return "upnext";
  if (p.startsWith("/live/")) return "live";
  return "home";
}
export const cleanSource = (v: unknown): CubeSource => (CUBE_SOURCES as readonly string[]).includes(String(v)) ? (v as CubeSource) : "external";

type Day = Partial<Record<"views" | "members" | "guests" | "watchSec" | "likes" | "comments" | "subs" | "unsubs" | "gifts" | "giftKobo", number>>;
const inc = (o: Record<string, number | undefined>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v).map(([k, v]) => [k, FieldValue.increment(v!)]));
function patch(day: string, d: Day, extra: Record<string, unknown> = {}) {
  return { days: { [day]: inc(d) }, ...extra };
}
type Writer = { set: (ref: FirebaseFirestore.DocumentReference, data: Record<string, unknown>, o: { merge: true }) => unknown };
function write(w: Writer | Firestore, ref: FirebaseFirestore.DocumentReference, data: Record<string, unknown>) {
  return "batch" in w ? ref.set(data, { merge: true }) : (w as Writer).set(ref, data, { merge: true });
}
export function bumpCube(w: Firestore | Transaction, db: Firestore, channelUid: string, videoId: string | null, d: Day, now = new Date(), source?: CubeSource) {
  const day = lagosDay(now);
  const src = source ? { sources: { [source]: FieldValue.increment(1) } } : {};
  const out: unknown[] = [write(w as Writer | Firestore, db.doc(`cubeStats/${channelUid}`), patch(day, d, src))];
  if (videoId) out.push(write(w as Writer | Firestore, db.doc(`cubeVideoStats/${videoId}`), patch(day, { ...d, subs: undefined, unsubs: undefined }, { channelUid, ...src })));
  return Promise.all(out.map((x) => Promise.resolve(x)));
}

// Watch time and retention from one progress report: the stretch watched since the last report (at most 2 minutes, so a jump or a tab
// left open doesn't count as watching), and each 5% mark of the video passed for the first time this sitting.
export function watchDelta(prev: { positionSec?: number; watchedAt?: string } | undefined, pos: number, durationSec: number, now: Date): { sec: number; buckets: number[] } {
  const fresh = prev && typeof prev.positionSec === "number" && prev.watchedAt && now.getTime() - Date.parse(prev.watchedAt) < 6 * 3_600_000;
  const from = fresh ? prev!.positionSec! : 0;
  const sec = Math.max(0, Math.min(120, Math.round(pos - from)));
  if (!(durationSec > 0) || pos <= from) return { sec, buckets: [] };
  const b = (x: number) => Math.min(19, Math.floor((x / durationSec) * 20));
  const start = fresh && from > 0 ? b(from) + 1 : 0;
  const end = b(pos);
  return { sec, buckets: Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => start + i) };
}
export async function recordWatch(db: Firestore, v: CubeVideoStored, prev: { positionSec?: number; watchedAt?: string } | undefined, pos: number, now = new Date()) {
  if (v.status !== "ready" || !v.publishedAt) return;
  const { sec, buckets } = watchDelta(prev, pos, Number(v.durationSec ?? 0), now);
  if (!sec && !buckets.length) return;
  const day = lagosDay(now);
  await Promise.all([
    db.doc(`cubeStats/${v.channelUid}`).set(patch(day, { watchSec: sec }), { merge: true }),
    db.doc(`cubeVideoStats/${v.id}`).set(patch(day, { watchSec: sec }, { channelUid: v.channelUid, ...(buckets.length ? { ret: Object.fromEntries(buckets.map((b) => [String(b), FieldValue.increment(1)])) } : {}) }), { merge: true }),
  ]);
}

// ── Reading: the studio's Analytics ──
export type CubeDayRow = { day: string; views: number; watchMin: number; likes: number; comments: number; subs: number; unsubs: number; gifts: number; giftKobo: number };
export type CubeVideoRow = { id: string; title: string; thumbnail?: string; durationSec: number; publishedAt?: string; visibility: string; views: number; watchMin: number; avgSec: number; avgPct: number; likes: number; comments: number; gifts: number; allViews: number };
export type CubeAnalytics = {
  channel: { subscribers: number; videos: number; name: string };
  period: { days: number; from: string; to: string };
  totals: { views: number; watchMin: number; avgSec: number; members: number; guests: number; likes: number; comments: number; subsGained: number; subsLost: number; gifts: number; giftKobo: number };
  previous: { views: number; watchMin: number; subsNet: number };
  days: CubeDayRow[];
  sources: { source: CubeSource; label: string; views: number }[];
  top: CubeVideoRow[];
  video?: CubeVideoRow & { retention: number[]; days: CubeDayRow[]; sources: { source: CubeSource; label: string; views: number }[] };
  last48h: number;
  lives: { id: string; title: string; startedAt: string; minutes: number; peak: number; status: string }[];
};
const num = (v: unknown) => Number(v) || 0;
const dayKey = (d: Date) => lagosDay(d);
function rows(days: Record<string, Record<string, unknown>>, keys: string[]): CubeDayRow[] {
  return keys.map((k) => {
    const x = days[k] ?? {};
    return { day: k, views: num(x.views), watchMin: Math.round(num(x.watchSec) / 6) / 10, likes: num(x.likes), comments: num(x.comments), subs: num(x.subs), unsubs: num(x.unsubs), gifts: num(x.gifts), giftKobo: num(x.giftKobo) };
  });
}
const sum = (r: CubeDayRow[], k: keyof CubeDayRow) => r.reduce((a, x) => a + (Number(x[k]) || 0), 0);
const isoOf = (k: string) => `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}`;

export async function cubeAnalytics(db: Firestore, me: CubeViewer, o: { days?: unknown; video?: unknown } = {}, now = new Date()): Promise<CubeAnalytics> {
  if (me.kid) throw new CubeError(403, "The studio isn't part of a child profile.");
  const span = [7, 28, 90, 365].includes(Number(o.days)) ? Number(o.days) : 28;
  const keys = Array.from({ length: span }, (_, i) => dayKey(new Date(now.getTime() - (span - 1 - i) * 86_400_000)));
  const prevKeys = Array.from({ length: span }, (_, i) => dayKey(new Date(now.getTime() - (2 * span - 1 - i) * 86_400_000)));
  const [cs, ch, vids, rooms] = await Promise.all([
    db.doc(`cubeStats/${me.uid}`).get(), db.doc(`cubeChannels/${me.uid}`).get(),
    db.collection("cubeVideos").where("channelUid", "==", me.uid).limit(300).get(),
    db.collection("communityRooms").where("hostUid", "==", me.uid).limit(100).get().catch(() => null),
  ]);
  const c = cs.data() ?? {};
  const cdays = (c.days ?? {}) as Record<string, Record<string, unknown>>;
  const days = rows(cdays, keys), prev = rows(cdays, prevKeys);
  const watchMin = sum(days, "watchMin"), views = sum(days, "views");
  const members = keys.reduce((a, k) => a + num(cdays[k]?.members), 0), guests = keys.reduce((a, k) => a + num(cdays[k]?.guests), 0);
  const videos = vids.docs.map((d) => snapVideo(d)!).filter((v) => v.status !== "removed");
  const vstats = videos.length ? await db.getAll(...videos.map((v) => db.doc(`cubeVideoStats/${v.id}`))) : [];
  const vrow = (v: CubeVideoStored, s: Record<string, unknown>): CubeVideoRow => {
    const r = rows((s.days ?? {}) as Record<string, Record<string, unknown>>, keys);
    const vv = sum(r, "views"), wm = Math.round(sum(r, "watchMin") * 10) / 10;
    const avgSec = vv ? Math.round((wm * 60) / vv) : 0;
    return {
      id: v.id, title: v.title, thumbnail: v.thumbnail, durationSec: num(v.durationSec), publishedAt: v.publishedAt, visibility: v.visibility, views: vv, watchMin: wm, avgSec,
      avgPct: v.durationSec ? Math.min(100, Math.round((avgSec / num(v.durationSec)) * 100)) : 0, likes: sum(r, "likes"), comments: sum(r, "comments"), gifts: sum(r, "gifts"), allViews: num(v.views),
    };
  };
  const all = videos.map((v, i) => ({ v, s: vstats[i]?.data() ?? {} }));
  const top = all.map(({ v, s }) => vrow(v, s)).filter((r) => r.views || r.allViews || r.publishedAt).sort((a, b) => b.views - a.views || b.allViews - a.allViews).slice(0, 25);
  const srcOf = (m: Record<string, unknown> | undefined) => CUBE_SOURCES.map((k) => ({ source: k, label: CUBE_SOURCE_LABEL[k], views: num(m?.[k]) })).filter((x) => x.views).sort((a, b) => b.views - a.views);
  let video: CubeAnalytics["video"];
  if (typeof o.video === "string" && o.video) {
    const hit = all.find((x) => x.v.id === o.video);
    if (!hit) throw new CubeError(404, "That video wasn't found.");
    const ret = (hit.s.ret ?? {}) as Record<string, unknown>;
    const r0 = num(ret["0"]) || Math.max(0, ...Array.from({ length: 20 }, (_, b) => num(ret[String(b)])));
    video = {
      ...vrow(hit.v, hit.s), retention: Array.from({ length: 20 }, (_, b) => (r0 ? Math.round((num(ret[String(b)]) / r0) * 1000) / 10 : 0)),
      days: rows((hit.s.days ?? {}) as Record<string, Record<string, unknown>>, keys), sources: srcOf(hit.s.sources as Record<string, unknown>),
    };
  }
  const today = dayKey(now), yday = dayKey(new Date(now.getTime() - 86_400_000));
  const lives = (rooms?.docs ?? []).map((d) => ({ id: d.id, r: d.data() as RoomDoc })).filter((x) => x.r.profile?.cube === true)
    .map(({ id, r }) => ({ id, title: r.title, startedAt: r.createdAt, minutes: Math.max(1, Math.round((Date.parse(r.endedAt ?? now.toISOString()) - Date.parse(r.createdAt)) / 60_000)), peak: num(r.peak) || num(r.listening), status: r.status }))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 10);
  const cc = ch.data() ?? {};
  return {
    channel: { subscribers: num(cc.subscribers), videos: num(cc.videos), name: String(cc.name ?? "") },
    period: { days: span, from: isoOf(keys[0]), to: isoOf(keys[keys.length - 1]) },
    totals: { views, watchMin: Math.round(watchMin * 10) / 10, avgSec: views ? Math.round((watchMin * 60) / views) : 0, members, guests, likes: sum(days, "likes"), comments: sum(days, "comments"), subsGained: sum(days, "subs"), subsLost: sum(days, "unsubs"), gifts: sum(days, "gifts"), giftKobo: sum(days, "giftKobo") },
    previous: { views: sum(prev, "views"), watchMin: Math.round(sum(prev, "watchMin") * 10) / 10, subsNet: sum(prev, "subs") - sum(prev, "unsubs") },
    days, sources: srcOf(c.sources as Record<string, unknown>), top, ...(video ? { video } : {}),
    last48h: num(cdays[today]?.views) + num(cdays[yday]?.views), lives,
  };
}
