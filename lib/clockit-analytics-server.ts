import type { Firestore, Query } from "firebase-admin/firestore";
import { MediaError, toView, type MediaDeps } from "./media-server";
import type { MediaPostDoc } from "./media-rules";
import type { RoomDoc } from "./rooms";
import type { ReplayDoc } from "./live-recording";
import { resultLine } from "./live-wars";
import {
  addCompare, byPeriodViews, cleanPeriod, dailyBars, leftOut, METRIC_LABEL, periodWindows, pickForAnalytics, watchedPct,
  type Compare, type DayBar, type Metric,
} from "./clockit-analytics";

// 👌 ClockIt-Na analytics on the server (lib/clockit-analytics.ts has the rules and says what isn't recorded). Only for the signed-in
// creator, about themselves: there is no way to ask for someone else's (a username that isn't yours is refused).
// Everything comes from what #NotesApp already keeps, read the way the profile's 7-day card reads it (clockitAnalytics):
// - views and "watched to the end": mediaPosts/{id}/views/{uid} (at; completed, completedAt), count() per ClockIt, on a capped set of
//   ClockIts (pickForAnalytics); the daily chart reads the period's view dates, at most DAILY_SCAN of them;
// - likes: mediaPosts/{id}/reactions/{uid} (at): reactions made in the period that still stand;
// - remixes: other members' ready remixes (mediaPosts remixOf.ownerUid + createdAt: the index in firestore.indexes.json);
// - followers: follows (username + followedAt), new follows only: an unfollow deletes the follow, so it can't be counted;
// - gifts on each ClockIt and live: gifts (toUid + createdAt); money: the ledger (publisherUid + createdAt), your share after #NotesApp's
//   commission, gifts and subscriptions, refunds left out;
// - lives: your lives from your profile (communityRooms hostUid), with who joined, the peak, gifts, the last war's result and the replay.
type Person = { uid: string; username: string };

export type StudioClockit = {
  id: string; caption: string; cover: string; createdAt: string; audience: string; durationSec: number;
  views: number; viewsBefore: number; allViews: number; // views in the period, the period before, and ever
  watchedPct: number | null; // of the period's viewers, how many watched to the end
  likes: number; allLikes: number; remixes: number; allRemixes: number; gifts: number;
};
export type StudioLive = {
  id: string; title: string; startedAt: string; minutes: number; status: "live" | "ended";
  viewers: number; peak: number; gifts: number; war: string | null; replay: { href: string; views: number } | null;
};
export type ClockitStudio = {
  owner: { uid: string; username: string; displayName: string };
  period: { days: number; from: string; to: string };
  metrics: Metric[]; // the Overview's figures; now/before null: not recorded (left out on the page)
  omitted: string[];
  daily: DayBar[]; dailyCapped: boolean; // views a day; capped: drawn from the first DAILY_SCAN views only
  clockits: StudioClockit[]; clockitCount: number; // every ClockIt read, most viewed in the period first; how many you have
  lives: StudioLive[];
  followers: { total: number; added: Compare; daily: DayBar[] };
  earnings: { giftsKobo: Compare; subscriptionsKobo: Compare | null; withdrawHref: string; payoutsHref: string };
};

const DAILY_SCAN = 3_000;
const FOLLOW_SCAN = 3_000;
const GIFT_SCAN = 3_000;
const REMIX_SCAN = 1_000;
const LEDGER_SCAN = 5_000;
const LIVES_SHOWN = 20;
const isClockit = (p: MediaPostDoc | undefined): p is MediaPostDoc => !!p && p.kind === "video" && p.status === "ready" && !!p.video;
const counts = (q: Query) => q.count().get().then((s) => s.data().count);

export async function clockitStudio(db: Firestore, viewer: Person | null, o: { days?: unknown; u?: unknown }, deps: Pick<MediaDeps, "publicUrl">, now = new Date()): Promise<ClockitStudio> {
  if (!viewer) throw new MediaError(401, "Sign in to see your analytics.");
  const asked = typeof o.u === "string" ? o.u.replace(/^@/, "").toLowerCase() : "";
  if (asked && asked !== viewer.username.toLowerCase()) throw new MediaError(403, "Only the creator sees their analytics.");
  if (!viewer.username) throw new MediaError(400, "Choose a username first (Edit profile).");
  const uid = viewer.uid;
  const days = cleanPeriod(o.days);
  const w = periodWindows(now, days);
  const inNow = (at: string) => at >= w.from && at <= w.to;
  const inBefore = (at: string) => at >= w.before && at < w.from;

  const u = (await db.doc(`users/${uid}`).get()).data() ?? {};
  const fol = db.collection("follows").where("username", "==", viewer.username);
  const [mine, remixSnap, giftSnap, ledger, rooms, replays, folTotal, folNow, folBefore, folDates] = await Promise.all([
    db.collection("mediaPosts").where("ownerUid", "==", uid).get(),
    db.collection("mediaPosts").where("remixOf.ownerUid", "==", uid).where("createdAt", ">=", w.from).limit(REMIX_SCAN).select("ownerUid", "status", "createdAt", "remixOf").get(),
    db.collection("gifts").where("toUid", "==", uid).where("createdAt", ">=", w.from).orderBy("createdAt", "desc").limit(GIFT_SCAN).select("mediaId", "liveId", "quantity", "createdAt").get(),
    db.collection("ledger").where("publisherUid", "==", uid).where("createdAt", ">=", w.before).limit(LEDGER_SCAN).select("kind", "status", "netKobo", "createdAt").get(),
    db.collection("communityRooms").where("hostUid", "==", uid).limit(100).get().catch(() => null),
    db.collection("replays").where("hostUid", "==", uid).limit(200).select("roomId", "status", "listed", "views").get().catch(() => null),
    counts(fol),
    counts(fol.where("followedAt", ">=", w.from)),
    counts(fol.where("followedAt", ">=", w.before).where("followedAt", "<", w.from)),
    fol.where("followedAt", ">=", w.from).limit(FOLLOW_SCAN).select("followedAt").get(),
  ]);

  // ── Your ClockIts, each read with count() (cheap: no documents), skipping ones nobody has ever viewed or liked ──
  const all = mine.docs.map((d) => ({ id: d.id, p: d.data() as MediaPostDoc })).filter((x) => isClockit(x.p));
  const picked = pickForAnalytics(all.map((x) => ({ ...x, createdAt: x.p.createdAt, viewCount: x.p.viewCount ?? 0 })));
  const remixNow = new Map<string, number>();
  for (const d of remixSnap.docs) {
    const r = d.data();
    if (r.ownerUid === uid || r.status !== "ready") continue;
    const at = String(r.createdAt ?? "");
    if (inNow(at)) { const of = String(r.remixOf?.id ?? ""); remixNow.set(of, (remixNow.get(of) ?? 0) + 1); }
  }
  const giftsOn = new Map<string, number>(), giftsLive = new Map<string, number>();
  for (const d of giftSnap.docs) {
    const g = d.data();
    const q = Math.max(1, Math.floor(Number(g.quantity) || 1));
    if (g.mediaId) giftsOn.set(String(g.mediaId), (giftsOn.get(String(g.mediaId)) ?? 0) + q);
    if (g.liveId) giftsLive.set(String(g.liveId), (giftsLive.get(String(g.liveId)) ?? 0) + q);
  }
  const rows = await Promise.all(picked.map(async ({ id, p }) => {
    const v = toView(id, p, uid, deps);
    const quiet = !(p.viewCount > 0) && !(p.reactionsCount > 0);
    const views = db.collection(`mediaPosts/${id}/views`), reacts = db.collection(`mediaPosts/${id}/reactions`);
    const [vNow, vBefore, done, lNow, lBefore] = quiet ? [0, 0, 0, 0, 0] : await Promise.all([
      counts(views.where("at", ">=", w.from)),
      counts(views.where("at", ">=", w.before).where("at", "<", w.from)),
      counts(views.where("completedAt", ">=", w.from)),
      counts(reacts.where("at", ">=", w.from)),
      counts(reacts.where("at", ">=", w.before).where("at", "<", w.from)),
    ]);
    const row: StudioClockit = {
      id, caption: (v.title || v.caption).slice(0, 120), cover: v.cover, createdAt: p.createdAt, audience: p.audience, durationSec: v.video?.durationSec ?? 0,
      views: vNow, viewsBefore: vBefore, allViews: p.viewCount ?? 0, watchedPct: watchedPct(done, vNow),
      likes: lNow, allLikes: p.reactionsCount ?? 0, remixes: remixNow.get(id) ?? 0, allRemixes: p.remixCount ?? 0, gifts: giftsOn.get(id) ?? 0,
    };
    return { row, likes: { now: lNow, before: lBefore } };
  }));
  const clockits = byPeriodViews(rows.map((r) => r.row));
  const viewsCmp = addCompare(clockits.map((c) => ({ now: c.views, before: c.viewsBefore })));
  const likesCmp = addCompare(rows.map((r) => r.likes));

  // The daily chart: the period's view dates, the most viewed ClockIts first, at most DAILY_SCAN.
  const dates: string[] = [];
  let capped = false;
  for (const c of clockits) {
    if (!c.views) continue;
    const room = DAILY_SCAN - dates.length;
    if (room <= 0) { capped = true; break; }
    const s = await db.collection(`mediaPosts/${c.id}/views`).where("at", ">=", w.from).limit(room).select("at").get();
    s.docs.forEach((d) => dates.push(String(d.data().at ?? "")));
    if (c.views > s.size) capped = true;
  }

  // ── Money: your share (after commission), gifts and subscriptions; refunds left out ──
  const giftsKobo: Compare = { now: 0, before: 0 }, subs: Compare = { now: 0, before: 0 };
  let anySubs = false;
  for (const d of ledger.docs) {
    const l = d.data();
    if (l.status === "refunded" || (l.kind !== "gift" && l.kind !== "subscription")) continue;
    const at = String(l.createdAt ?? ""), net = Number(l.netKobo) || 0;
    const into = l.kind === "gift" ? giftsKobo : subs;
    if (l.kind === "subscription") anySubs = true;
    if (inNow(at)) into.now += net; else if (inBefore(at)) into.before += net;
  }

  // ── Lives from your profile in the period ──
  const replayOf = new Map<string, { id: string; views: number }>();
  for (const d of replays?.docs ?? []) {
    const r = d.data() as Partial<ReplayDoc>;
    if (r.roomId && r.status === "ready") replayOf.set(String(r.roomId), { id: d.id, views: Number(r.views) || 0 });
  }
  const recent = (rooms?.docs ?? []).map((d) => ({ id: d.id, ref: d.ref, r: d.data() as RoomDoc }))
    .filter((x) => !!x.r.profile && inNow(String(x.r.createdAt ?? "")))
    .sort((a, b) => b.r.createdAt.localeCompare(a.r.createdAt)).slice(0, LIVES_SHOWN);
  const lives: StudioLive[] = await Promise.all(recent.map(async ({ id, ref, r }) => {
    const people = await counts(ref.collection("people")).catch(() => 0);
    const end = r.endedAt ?? now.toISOString();
    const rp = replayOf.get(id);
    const b = r.battle;
    return {
      id, title: r.title, startedAt: r.createdAt, minutes: Math.max(1, Math.round((Date.parse(end) - Date.parse(r.createdAt)) / 60_000)), status: r.status,
      viewers: Math.max(people + 1, r.peak ?? 1), peak: r.peak ?? 1, gifts: giftsLive.get(id) ?? 0,
      war: b && b.status === "done" ? resultLine(b, uid) : null,
      replay: rp ? { href: `/replays/${rp.id}`, views: rp.views } : null,
    };
  }));

  const metrics: Metric[] = [
    { key: "views", label: METRIC_LABEL.views, ...viewsCmp },
    { key: "watchTime", label: METRIC_LABEL.watchTime, now: null, before: null }, // not recorded
    { key: "followers", label: METRIC_LABEL.followers, now: folNow, before: folBefore },
    { key: "likes", label: METRIC_LABEL.likes, ...likesCmp },
    { key: "shares", label: METRIC_LABEL.shares, now: null, before: null }, // not recorded
    { key: "gifts", label: METRIC_LABEL.gifts, ...giftsKobo, money: true },
  ];
  return {
    owner: { uid, username: viewer.username, displayName: String(u.displayName || viewer.username) },
    period: { days, from: w.from, to: w.to },
    metrics, omitted: [...leftOut(metrics), "Where views came from"],
    daily: dailyBars(dates, now, days), dailyCapped: capped,
    clockits, clockitCount: all.length,
    lives,
    followers: { total: folTotal, added: { now: folNow, before: folBefore }, daily: dailyBars(folDates.docs.map((d) => String(d.data().followedAt ?? "")), now, days) },
    earnings: {
      giftsKobo, subscriptionsKobo: anySubs ? subs : null,
      withdrawHref: `/u/${encodeURIComponent(viewer.username)}?tab=gifts`, payoutsHref: "/profile/publishing",
    },
  };
}
