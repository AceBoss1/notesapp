import type { Firestore } from "firebase-admin/firestore";
import { trendingScore, clockitHref } from "./clockit";
import { cubeWatchHref, listable } from "./cube/rules";
import type { CubeVideoStored } from "./cube/core-server";
import { MANDATORY_USERNAMES, SYNTHETIC_JOURNALS } from "./journals-directory";
import { streamPoster, type MediaPostDoc } from "./media-rules";
import { badgesOf } from "./name-badges";
import { visibilityOf } from "./social-graph";
import { storedSnapshot } from "./stat-cache";
import type { UserProfile } from "./users";
import { hearsOnlyFromFollowed, keptOffLists } from "./young";
import {
  SUGGEST_CHANNELS, SUGGEST_PEOPLE, SUGGEST_VIDEOS, isPersonal, suggestScore, whyOf, withDismissed,
  type Signals, type SuggestAnswer, type SuggestKind, type Suggested, type SuggestedVideo,
} from "./suggestions";

// Suggested accounts on the server (lib/suggestions.ts has the rules). Two parts, so it stays cheap in Firestore reads:
//
// 1. The pool: who has made public ClockIt-Na and NotesCube videos lately, the same for everyone, built from the newest POOL_CLOCKIT and
//    POOL_CUBE videos and kept POOL_MS in statCache/suggestPool, whatever server answers (lib/stat-cache.ts).
// 2. The member's own part, read when their list is loaded (the browser then keeps it an hour, lib/suggestions-client.ts): their follows,
//    who follows them, blocks both ways, what they dismissed, their NotesCube history (unless paused), and who up to FOF_PEOPLE of the
//    people they follow also follow.
//
// Checked fresh for everyone in the answer: the account (not suspended, a child profile, in teen mode or kept off lists) and each video
// (still public and ready). Blocked either way, already followed (or subscribed to) and dismissed people are left out. "Followed by @x"
// names only people whose own lists are open to the viewer (canViewList: both sides' "Show my followers and following" on).
export const POOL_MS = 3 * 3_600_000;
const POOL_CLOCKIT = 200, POOL_CUBE = 120, POOL_CREATORS = 120;
const FOF_PEOPLE = 30, FOF_FOLLOWS = 200, FOLLOWERS = 100, HISTORY = 30, FOLLOWS = 500;
const WEEK_MS = 7 * 86_400_000, WEEK_POPULAR_VIEWS = 10;

type PoolVideo = { id: string; at: string };
type PoolSide = { score: number; popular: "week" | "new" | null; videos: PoolVideo[] };
export type PoolCreator = { uid: string; username: string; clockit?: PoolSide; cube?: PoolSide };
// owners: every video read, to its creator, so "you watch their videos" needs no more reads.
export type SuggestPool = { creators: PoolCreator[]; owners: Record<string, string> };

type Seen = { id: string; uid: string; username: string; at: string; score: number; views: number };
function sideOf(rows: Seen[], now: Date): PoolSide {
  const week = rows.filter((r) => now.getTime() - Date.parse(r.at) < WEEK_MS);
  const views = week.reduce((n, r) => n + r.views, 0);
  return {
    // The week counts double, so someone posting now comes before someone who was popular a month ago.
    score: rows.reduce((n, r) => n + r.score, 0) + week.reduce((n, r) => n + r.score, 0),
    popular: views >= WEEK_POPULAR_VIEWS ? "week" : week.length ? "new" : null,
    videos: [...rows].sort((a, b) => b.at.localeCompare(a.at)).slice(0, SUGGEST_VIDEOS).map((r) => ({ id: r.id, at: r.at })),
  };
}

// A kind that can't be read (a missing index, a slow read) leaves the other one standing.
const orNone = <T>(p: Promise<T[]>): Promise<T[]> => p.catch((err) => { console.error("[suggestions]", err); return []; });

export async function buildPool(db: Firestore, now = new Date()): Promise<SuggestPool> {
  const [clockit, cube] = await Promise.all([
    orNone(db.collection("mediaPosts").where("kind", "==", "video").where("status", "==", "ready").orderBy("createdAt", "desc").limit(POOL_CLOCKIT).get().then((s) => s.docs
      .map((d) => ({ id: d.id, p: d.data() as MediaPostDoc })).filter(({ p }) => p.audience === "everyone" && !!p.video)
      .map(({ id, p }): Seen => ({ id, uid: p.ownerUid, username: p.ownerUsername, at: p.createdAt, score: trendingScore({ id, ownerUid: p.ownerUid, createdAt: p.createdAt, viewCount: p.viewCount ?? 0, completeCount: p.completeCount ?? 0, reactionsCount: p.reactionsCount ?? 0, sharesCount: p.sharesCount ?? 0, remixCount: p.remixCount ?? 0, commentsCount: p.commentsCount ?? 0, giftsCount: p.giftsCount ?? 0 }), views: p.viewCount ?? 0 })))),
    orNone(db.collection("cubeVideos").where("visibility", "==", "public").where("status", "==", "ready").orderBy("publishedAt", "desc").limit(POOL_CUBE).get().then((s) => s.docs
      .map((d) => ({ id: d.id, v: d.data() as CubeVideoStored })).filter(({ v }) => !v.ageRestricted && listable(v, null, now))
      .map(({ id, v }): Seen => ({ id, uid: v.channelUid, username: String((v as { channelUsername?: string }).channelUsername ?? ""), at: String(v.publishedAt), score: Number(v.views ?? 0) + 3 * Number(v.likes ?? 0), views: Number(v.views ?? 0) })))),
  ]);
  const by = new Map<string, { username: string; clockit: Seen[]; cube: Seen[] }>();
  const owners: Record<string, string> = {};
  for (const [side, rows] of [["clockit", clockit], ["cube", cube]] as const) for (const r of rows) {
    if (!r.uid) continue;
    owners[r.id] = r.uid;
    const c = by.get(r.uid) ?? { username: r.username, clockit: [], cube: [] };
    c.username ||= r.username;
    c[side].push(r);
    by.set(r.uid, c);
  }
  const creators = Array.from(by, ([uid, c]): PoolCreator => ({
    uid, username: c.username, ...(c.clockit.length ? { clockit: sideOf(c.clockit, now) } : {}), ...(c.cube.length ? { cube: sideOf(c.cube, now) } : {}),
  }));
  const total = (c: PoolCreator) => (c.clockit?.score ?? 0) + (c.cube?.score ?? 0);
  return { creators: creators.sort((a, b) => total(b) - total(a) || a.uid.localeCompare(b.uid)).slice(0, POOL_CREATORS), owners };
}
const pool = (db: Firestore, now: Date) => storedSnapshot(db, "suggestPool", POOL_MS, () => buildPool(db, now)).then((s) => s.data);

// Whether an account may be suggested to anyone at all.
export const suggestable = (u: Record<string, unknown> | undefined): u is Record<string, unknown> =>
  !!u && !!u.username && u.suspended !== true && u.kid !== true && !keptOffLists(u) && !hearsOnlyFromFollowed(u);

const SYNTHETIC = new Set(SYNTHETIC_JOURNALS.map((j) => j.username));
type Candidate = { uid?: string; username?: string; s: Signals; pool?: PoolCreator };
export type SuggestInput = { kind: SuggestKind; watched?: Map<string, number> };

export async function suggest(db: Firestore, viewerUid: string | null, input: SuggestInput, now = new Date(), loadPool: () => Promise<SuggestPool> = () => pool(db, now)): Promise<SuggestAnswer> {
  const channels = input.kind === "channels";
  const p = await loadPool();
  const inPool = new Map(p.creators.map((c) => [c.uid, c]));
  const uidByName = new Map(p.creators.map((c) => [c.username, c.uid]));

  const cands = new Map<string, Candidate>(); // by uid, or "@username" until the account is read
  const of = (uid: string | undefined, username?: string): Candidate => {
    const id = uid ?? (username ? uidByName.get(username) : undefined);
    const key = id ?? `@${username}`;
    let c = cands.get(key);
    if (!c) cands.set(key, (c = { uid: id, username, s: {}, ...(id && inPool.has(id) ? { pool: inPool.get(id) } : {}) }));
    return c;
  };
  for (const c of p.creators) if (!channels || c.cube) of(c.uid).s.popular = (channels ? c.cube : c.clockit ?? c.cube)?.popular ?? null;

  const following = new Set<string>(MANDATORY_USERNAMES);
  const hidden = new Set<string>(); // blocks both ways, dismissed, the viewer
  const subscribed = new Set<string>();
  const skip: string[] = [];
  if (viewerUid) {
    const me = (await db.doc(`users/${viewerUid}`).get()).data();
    // A child profile can't follow anyone, and a suspended member can't act.
    if (!me || me.suspended === true || me.kid === true) return { people: [], skip: [] };
    const myName = String(me.username ?? "");
    const [follows, followers, byMe, onMe, prefs, history, subs] = await Promise.all([
      db.collection("follows").where("followerUid", "==", viewerUid).limit(FOLLOWS).get(),
      myName ? db.collection("follows").where("username", "==", myName).limit(FOLLOWERS).get() : null,
      db.collection("dmBlocks").where("blocker", "==", viewerUid).get(),
      db.collection("dmBlocks").where("blocked", "==", viewerUid).get(),
      db.doc(`clockitPrefs/${viewerUid}`).get(),
      watchedOnCube(db, viewerUid),
      channels ? db.collection("cubeSubs").where("subscriberUid", "==", viewerUid).limit(FOLLOWS).get() : null,
    ]);
    hidden.add(viewerUid);
    const prefsDoc = prefs.data();
    skip.push(...byMe.docs.map((d) => String(d.data().blocked)), ...(Array.isArray(prefsDoc?.notSuggested) ? prefsDoc!.notSuggested.map(String) : []));
    skip.forEach((u) => hidden.add(u));
    onMe.docs.forEach((d) => hidden.add(String(d.data().blocker)));
    subs?.docs.forEach((d) => subscribed.add(String(d.data().channelUid)));
    const rows = follows.docs.map((d) => d.data());
    rows.forEach((r) => following.add(String(r.username)));

    if (channels) rows.forEach((r) => { const uid = uidByName.get(String(r.username)); if (uid && inPool.get(uid)?.cube) of(uid).s.youFollow = true; });
    followers?.docs.forEach((d) => { const uid = String(d.data().followerUid); if (!SYNTHETIC.has(uid) && (!channels || inPool.get(uid)?.cube)) of(uid).s.followsYou = true; });
    // Watched: their NotesCube history and their ClockIt-Na saves, from the videos already in the pool, and what this browser counted.
    const seen = new Map<string, number>();
    const saw = (uid: string | undefined, n = 1) => { if (uid) seen.set(uid, (seen.get(uid) ?? 0) + n); };
    history.forEach((id) => saw(p.owners[id]));
    if (Array.isArray(prefsDoc?.saved)) prefsDoc!.saved.forEach((id: unknown) => saw(p.owners[String(id)]));
    input.watched?.forEach((n, name) => saw(uidByName.get(name), n));
    seen.forEach((n, uid) => { if (inPool.has(uid) && (!channels || inPool.get(uid)!.cube)) of(uid).s.watched = n; });
    if (visibilityOf(me).showLists) await followedByMine(db, rows, (username, by) => {
      const uid = uidByName.get(username);
      if (channels && !(uid && inPool.get(uid)?.cube)) return;
      const s = of(uid, username).s;
      s.followedBy = [...(s.followedBy ?? []), by];
    });
  }

  // Best first, by ties to the viewer and then the pool's own order.
  const place = new Map(p.creators.map((c, i) => [c.uid, 1 - i / Math.max(1, p.creators.length)]));
  const ranked = Array.from(cands.values())
    .filter((c) => (c.uid ? !hidden.has(c.uid) && !subscribed.has(c.uid) : true) && (isPersonal(c.s) || !!c.pool))
    .filter((c) => channels || !following.has(c.username ?? c.pool?.username ?? ""))
    .filter((c) => !SYNTHETIC.has(c.username ?? ""))
    .map((c) => ({ c, score: suggestScore(c.s, c.uid ? place.get(c.uid) ?? 0 : 0) }))
    .sort((a, b) => b.score - a.score || String(a.c.uid ?? a.c.username).localeCompare(String(b.c.uid ?? b.c.username)))
    .map((x) => x.c);

  const want = channels ? SUGGEST_CHANNELS : SUGGEST_PEOPLE;
  const picked: { c: Candidate; uid: string; u: Record<string, unknown> }[] = [];
  const done = new Set<string>();
  for (let i = 0; i < ranked.length && picked.length < want && i < want * 5; i += want) {
    const batch = ranked.slice(i, i + want);
    const byUid = batch.filter((c) => c.uid), byName = batch.filter((c) => !c.uid && c.username);
    const [known, named] = await Promise.all([
      byUid.length ? db.getAll(...byUid.map((c) => db.doc(`users/${c.uid}`))) : [],
      byName.length ? db.collection("users").where("username", "in", byName.map((c) => c.username)).get().then((s) => s.docs) : [],
    ]);
    const docs = new Map([...known, ...named].map((d) => [d.id, d.data() as Record<string, unknown> | undefined]));
    const nameToUid = new Map(named.map((d) => [String(d.data().username), d.id]));
    for (const c of batch) {
      const uid = c.uid ?? nameToUid.get(c.username ?? "");
      const u = uid ? docs.get(uid) : undefined;
      if (!uid || done.has(uid) || hidden.has(uid) || subscribed.has(uid) || !suggestable(u) || picked.length >= want) continue;
      if (!channels && following.has(String(u.username))) continue;
      done.add(uid);
      picked.push({ c, uid, u });
    }
  }
  const videos = await videosOf(db, picked.map((x) => x.c.pool), channels, now);
  const chans = channels && picked.length ? await db.getAll(...picked.map((x) => db.doc(`cubeChannels/${x.uid}`))) : [];
  const people = picked.map(({ c, uid, u }, i): Suggested => ({
    uid, username: String(u.username), name: String(u.displayName || u.username), avatar: String(u.avatar ?? ""), ...(u.accountKind === "organisation" ? { isOrg: true } : {}),
    badges: JSON.parse(JSON.stringify(badgesOf({ ...u, uid } as unknown as UserProfile))),
    why: whyOf(c.s, input.kind), ...(c.s.followsYou ? { followsYou: true } : {}), ...(channels ? { subscribers: Number(chans[i]?.data()?.subscribers ?? 0) } : {}),
    videos: videos[i],
  }));
  // Someone suggested only for their videos needs one that can still be seen.
  return { people: people.filter((x, i) => x.videos.length > 0 || (!channels && !!(picked[i].c.s.followsYou || picked[i].c.s.followedBy?.length))), skip };
}

// The ids of the NotesCube videos they watched last; nothing while their history is paused.
async function watchedOnCube(db: Firestore, uid: string): Promise<string[]> {
  if ((await db.doc(`cubeHistory/${uid}`).get()).data()?.paused === true) return [];
  const snap = await db.collection(`cubeHistory/${uid}/items`).orderBy("watchedAt", "desc").limit(HISTORY).get();
  return snap.docs.map((d) => d.id);
}

// Who the people you follow also follow: up to FOF_PEOPLE of them (the ones you followed last), only those whose lists are open.
async function followedByMine(db: Firestore, follows: FirebaseFirestore.DocumentData[], add: (username: string, by: string) => void) {
  const names = follows.filter((r) => !SYNTHETIC.has(String(r.username))).sort((a, b) => String(b.followedAt ?? "").localeCompare(String(a.followedAt ?? ""))).slice(0, FOF_PEOPLE).map((r) => String(r.username));
  if (!names.length) return;
  const open = new Map<string, string>();
  (await db.collection("users").where("username", "in", names).get()).docs.forEach((d) => { const u = d.data(); if (suggestable(u) && visibilityOf(u).showLists) open.set(d.id, String(u.username)); });
  if (!open.size) return;
  const rows = (await db.collection("follows").where("followerUid", "in", Array.from(open.keys())).limit(FOF_FOLLOWS).get()).docs.map((d) => d.data());
  // The same name first each time: in the order you followed them.
  rows.map((r) => ({ to: String(r.username), by: open.get(String(r.followerUid)) ?? "" })).sort((a, b) => names.indexOf(a.by) - names.indexOf(b.by))
    .forEach((r) => { if (r.by && r.by !== r.to) add(r.to, r.by); });
}

// Each one's newest public videos, read again so one that was deleted or made private since the pool was built doesn't show.
async function videosOf(db: Firestore, who: (PoolCreator | undefined)[], channels: boolean, now: Date): Promise<SuggestedVideo[][]> {
  const plan = who.map((c) => {
    if (channels) return (c?.cube?.videos ?? []).slice(0, 2).map((v) => ({ ...v, col: "cubeVideos" as const }));
    const clockit = (c?.clockit?.videos ?? []).map((v) => ({ ...v, col: "mediaPosts" as const }));
    return [...clockit, ...(c?.cube?.videos ?? []).map((v) => ({ ...v, col: "cubeVideos" as const }))].slice(0, SUGGEST_VIDEOS);
  });
  const flat = plan.flat();
  if (!flat.length) return plan.map(() => []);
  const docs = new Map((await db.getAll(...flat.map((v) => db.doc(`${v.col}/${v.id}`)))).map((d) => [d.ref.path, d.data()]));
  return plan.map((rows) => rows.flatMap((r): SuggestedVideo[] => {
    const d = docs.get(`${r.col}/${r.id}`);
    if (!d) return [];
    const fresh = now.getTime() - Date.parse(r.at) < 2 * 86_400_000 ? { fresh: true } : {};
    if (r.col === "mediaPosts") {
      const m = d as MediaPostDoc;
      if (m.kind !== "video" || m.status !== "ready" || m.audience !== "everyone" || !m.video) return [];
      return [{ id: r.id, cover: streamPoster(m.video.streamUid), href: clockitHref({ username: m.ownerUsername, start: r.id }), title: String(m.title || m.caption || "").slice(0, 80), ...fresh }];
    }
    const v = d as CubeVideoStored;
    if (v.ageRestricted || !listable(v, null, now)) return [];
    const cover = String(v.thumbnail || (v.streamUid ? streamPoster(String(v.streamUid)) : ""));
    return cover ? [{ id: r.id, cover, href: cubeWatchHref(r.id), title: String(v.title ?? "").slice(0, 80), ...fresh }] : [];
  }));
}

// ✕ on a suggestion: that person isn't suggested to this member again, anywhere. Kept with their other ClockIt-Na choices
// (clockitPrefs/{uid}, server only, removed with the account).
export async function dismissSuggestion(db: Firestore, uid: string, other: unknown, now = new Date()): Promise<{ dismissed: true }> {
  const id = String(other ?? "");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id) || id === uid) throw new Error("Pick someone else.");
  const ref = db.doc(`clockitPrefs/${uid}`);
  await db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data();
    t.set(ref, { uid, notSuggested: withDismissed(cur?.notSuggested, id), updatedAt: now.toISOString() }, { merge: true });
  });
  return { dismissed: true };
}
