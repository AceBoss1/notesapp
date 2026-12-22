import type { Firestore, Query } from "firebase-admin/firestore";
import { DramaError, readSeries } from "./drama-server";
import { cleanCounts, reactionKey, totalOf } from "./drama-reactions";
import type { DramaSeries } from "./drama";
import { dramaOwner } from "./drama-profile-server";
import {
  addCompare, compareDays, datesToBars, pctOf, periodDays, periodStarts, sumDays, DRAMA_NOT_RECORDED,
  type Compare, type DayBar, type DramaPeriod,
} from "./drama-profile";

// Your NotesDrama analytics (/drama/analytics; components/drama/DramaCreatorAnalytics.tsx). Only the signed-in creator sees their own:
// the API answers 401 signed out and 403 for anyone asking about someone else. A period of 7, 28 or 60 days, each against the same length
// of time just before it. Every figure is one NotesApp already records; what isn't recorded is left out and said in words:
// - per series, a day at a time: dramaStats/{seriesId}.days (lib/drama-server.ts): series opened, episode plays, new viewers, episodes
//   finished, unlock ads, unlocks, your share of paid unlocks and My list saves;
// - per episode: dramaStats eps, all-time totals only (episodes aren't counted day by day);
// - new followers: follows (username, followedAt), count() for the totals;
// - reactions and comments: dramaReactions/{key}/dramaReacts and /dramaComments by createdAt, counted on your most reacted pages (capped);
// - gifts: your share after #NotesApp's commission (ledger, as ClockIt-Na's analytics read it), from everywhere on #NotesApp.
type Person = { uid: string; username: string };

export type DramaMetric = { key: string; label: string; now: number; before: number; money?: boolean };
export type DramaSeriesStat = {
  id: string; title: string; cover: string; status: DramaSeries["status"]; season: number; episodes: number;
  opens: Compare; plays: Compare; people: Compare; completes: Compare; unlocks: Compare; adViews: Compare; earnedKobo: Compare; saves: Compare;
  allOpens: number; allPeople: number; finishedPct: number; // all time: viewers who reached the last episode, of all viewers
  reactions: number; comments: number; // all time, on the cover page and every episode
};
export type DramaEpisodeStat = {
  seriesId: string; seriesTitle: string; season: number; ep: number; title: string;
  plays: number; viewers: number; completes: number; finishPct: number; reachPct: number; adUnlocks: number; paid: number; reactions: number; comments: number;
};
export type DramaCreatorAnalytics = {
  owner: { uid: string; username: string; displayName: string };
  period: { days: DramaPeriod; first: string; last: string };
  metrics: DramaMetric[];
  daily: { plays: DayBar[]; opens: DayBar[]; people: DayBar[] };
  series: DramaSeriesStat[]; seriesCount: number; seriesCapped: boolean;
  episodes: DramaEpisodeStat[];
  followers: { total: number; added: Compare; daily: DayBar[]; dailyCapped: boolean };
  engagement: { reactions: Compare; comments: Compare; pagesCounted: number; pagesAll: number };
  earnings: { unlocksKobo: Compare; giftsKobo: Compare; adViews: Compare; paidUnlocks: Compare };
  notRecorded: string;
};

export const ANALYTICS_SERIES = 50; // series read (the newest first); each is one dramaStats document
export const ENGAGEMENT_PAGES = 24; // reaction pages counted by period (4 count() queries each), the most reacted first
const FOLLOW_DATES = 3000; // follows read for the daily chart (the totals are count()s)
const REACTION_PAGES = 400;
const LEDGER_ROWS = 3000;

const count = (q: Query) => q.count().get().then((s) => s.data().count);

// The owner check: signed in (the route answers 401 before this), and asking about yourself. `username` is optional; given, it must be yours.
export async function dramaCreatorAnalytics(db: Firestore, caller: Person, username: string | null, days: DramaPeriod, now = new Date()): Promise<DramaCreatorAnalytics> {
  const meDoc = (await db.doc(`users/${caller.uid}`).get()).data();
  if (!meDoc || meDoc.suspended === true) throw new DramaError(403, "Your account can't see analytics right now.");
  const myName = String(meDoc.username ?? caller.username ?? "");
  if (username) {
    const asked = await dramaOwner(db, username);
    if (!asked || asked.uid !== caller.uid) throw new DramaError(403, "Analytics are only for the creator themselves.");
  }
  const me = { uid: caller.uid, username: myName };
  const p = periodDays(now, days);
  const w = periodStarts(now, days);

  // ── Series and their day-by-day figures ──
  const snap = await db.collection("dramaSeries").where("ownerUid", "==", me.uid).limit(ANALYTICS_SERIES + 1).get();
  const all = snap.docs.map((d) => readSeries(d.id, d.data())).filter((s): s is DramaSeries => !!s && s.ownerUid === me.uid)
    .sort((a, b) => (b.publishedAt ?? b.updatedAt).localeCompare(a.publishedAt ?? a.updatedAt));
  const series = all.slice(0, ANALYTICS_SERIES);
  const stats = series.length ? await db.getAll(...series.map((s) => db.doc(`dramaStats/${s.id}`))) : [];
  const docs = stats.map((s) => s.data() ?? {});
  const maps = docs.map((d) => (d.days ?? {}) as Record<string, Record<string, unknown>>);

  // ── Reactions and comments: all-time per page, and by period on the most reacted pages ──
  const pagesSnap = await db.collection("dramaReactions").where("ownerUid", "==", me.uid).limit(REACTION_PAGES).get();
  const pages = pagesSnap.docs.map((d) => ({ id: d.id, seriesId: String(d.data().seriesId ?? ""), ep: Number(d.data().ep) || 0, reactions: totalOf(cleanCounts(d.data().counts)), comments: Math.max(0, Number(d.data().commentsCount) || 0) }))
    .filter((x) => x.id === reactionKey(x.seriesId, x.ep));
  const byPage = new Map(pages.map((x) => [x.id, x]));
  const busiest = pages.slice().sort((a, b) => b.reactions + b.comments - (a.reactions + a.comments)).filter((x) => x.reactions + x.comments > 0).slice(0, ENGAGEMENT_PAGES);
  const windowed = await Promise.all(busiest.map(async (x) => {
    const r = db.collection(`dramaReactions/${x.id}/dramaReacts`), c = db.collection(`dramaReactions/${x.id}/dramaComments`);
    const [rn, rb, cn, cb] = await Promise.all([
      count(r.where("createdAt", ">=", w.from)), count(r.where("createdAt", ">=", w.before).where("createdAt", "<", w.from)),
      count(c.where("createdAt", ">=", w.from)), count(c.where("createdAt", ">=", w.before).where("createdAt", "<", w.from)),
    ]);
    return { reactions: { now: rn, before: rb }, comments: { now: cn, before: cb } };
  }));

  const seriesRows: DramaSeriesStat[] = series.map((s, i) => {
    const m = maps[i], d = docs[i];
    const eps = (d.eps ?? {}) as Record<string, Record<string, unknown>>;
    const last = Number(eps[String(s.episodes.length - 1)]?.completes) || 0;
    const onPages = pages.filter((x) => x.seriesId === s.id);
    return {
      id: s.id, title: s.title || "Untitled", cover: s.cover ?? "", status: s.status, season: s.seasonOf ? s.season ?? 2 : 1, episodes: s.episodes.length,
      opens: compareDays(m, p, "opens"), plays: compareDays(m, p, "plays"), people: compareDays(m, p, "people"), completes: compareDays(m, p, "completes"),
      unlocks: compareDays(m, p, ["adUnlocks", "paidEpisodes", "paidParts"]), adViews: compareDays(m, p, "adViews"), earnedKobo: compareDays(m, p, "earnedKobo"), saves: compareDays(m, p, "saves"),
      allOpens: Number(d.opens) || 0, allPeople: Number(d.people) || 0, finishedPct: pctOf(last, Number(d.people) || 0),
      reactions: onPages.reduce((n, x) => n + x.reactions, 0), comments: onPages.reduce((n, x) => n + x.comments, 0),
    };
  });
  // The most watched in the period first, then the most watched ever.
  seriesRows.sort((a, b) => b.plays.now - a.plays.now || b.allPeople - a.allPeople || b.allOpens - a.allOpens);

  // ── Every episode, all time (dramaStats eps) ──
  const episodes: DramaEpisodeStat[] = [];
  series.forEach((s, i) => {
    const eps = (docs[i].eps ?? {}) as Record<string, Record<string, unknown>>;
    const first = Number(eps["0"]?.viewers) || 0;
    s.episodes.forEach((e, n) => {
      const x = eps[String(n)] ?? {};
      const viewers = Number(x.viewers) || 0, completes = Number(x.completes) || 0;
      const pg = byPage.get(reactionKey(s.id, n + 1));
      episodes.push({
        seriesId: s.id, seriesTitle: s.title || "Untitled", season: s.seasonOf ? s.season ?? 2 : 1, ep: n + 1, title: e.title || `Episode ${n + 1}`,
        plays: Number(x.plays) || 0, viewers, completes, finishPct: pctOf(completes, viewers), reachPct: pctOf(viewers, first),
        adUnlocks: Number(x.adUnlocks) || 0, paid: Number(x.paid) || 0, reactions: pg?.reactions ?? 0, comments: pg?.comments ?? 0,
      });
    });
  });

  // ── Followers ──
  const fol = db.collection("follows").where("username", "==", me.username || "-");
  const [total, fNow, fBefore, recent] = await Promise.all([
    count(fol),
    count(fol.where("followedAt", ">=", w.from)),
    count(fol.where("followedAt", ">=", w.before).where("followedAt", "<", w.from)),
    fol.where("followedAt", ">=", w.from).select("followedAt").limit(FOLLOW_DATES).get(),
  ]);

  // ── Gifts: your share after commission, anywhere on #NotesApp (ledger, kind "gift", not refunded) ──
  const ledger = await db.collection("ledger").where("publisherUid", "==", me.uid).where("createdAt", ">=", w.before).limit(LEDGER_ROWS).get();
  let gNow = 0, gBefore = 0;
  for (const d of ledger.docs) {
    const l = d.data();
    if (l.kind !== "gift" || l.status === "refunded") continue;
    const at = String(l.createdAt ?? "");
    if (at >= w.from) gNow += Number(l.netKobo) || 0; else gBefore += Number(l.netKobo) || 0;
  }

  const sum = (key: string | string[]) => addCompare(maps.map((m) => compareDays(m, p, key)));
  const opens = sum("opens"), plays = sum("plays"), people = sum("people"), completes = sum("completes"), earned = sum("earnedKobo"), adViews = sum("adViews");
  const unlocks = sum(["adUnlocks", "paidEpisodes", "paidParts"]), paid = sum(["paidEpisodes", "paidParts"]), saves = sum("saves");
  const reactions = addCompare(windowed.map((x) => x.reactions)), comments = addCompare(windowed.map((x) => x.comments));
  const followers = { now: fNow, before: fBefore };
  const metric = (key: string, label: string, c: Compare, money = false): DramaMetric => ({ key, label, now: c.now, before: c.before, ...(money ? { money } : {}) });
  const daySum = (key: string) => p.now.map((day) => ({ day, n: maps.reduce((n, m) => n + sumDays(m, [day], key), 0) }));
  return {
    owner: { uid: me.uid, username: me.username, displayName: String(meDoc.displayName || me.username) },
    period: { days, first: p.now[0], last: p.now[p.now.length - 1] },
    metrics: [
      metric("opens", "Series opened", opens), metric("plays", "Episode plays", plays), metric("people", "New viewers", people),
      metric("completes", "Episodes finished", completes), metric("followers", "New followers", followers), metric("reactions", "Reactions", reactions),
      metric("comments", "Comments", comments), metric("saves", "My list saves", saves), metric("unlocks", "Unlocks", unlocks),
      metric("earned", "Earned from unlocks", earned, true), metric("gifts", "Gifts earned", { now: gNow, before: gBefore }, true),
    ],
    daily: { plays: daySum("plays"), opens: daySum("opens"), people: daySum("people") },
    series: seriesRows, seriesCount: all.length, seriesCapped: all.length > ANALYTICS_SERIES,
    episodes,
    followers: { total, added: followers, daily: datesToBars(recent.docs.map((d) => String(d.data().followedAt ?? "")), p.now), dailyCapped: recent.size >= FOLLOW_DATES },
    engagement: { reactions, comments, pagesCounted: busiest.length, pagesAll: pages.filter((x) => x.reactions + x.comments > 0).length },
    earnings: { unlocksKobo: earned, giftsKobo: { now: gNow, before: gBefore }, adViews, paidUnlocks: paid },
    notRecorded: DRAMA_NOT_RECORDED,
  };
}
