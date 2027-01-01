import type { Firestore } from "firebase-admin/firestore";
import { MediaError, relationOf, toView, type MediaDeps } from "./media-server";
import { mediaPageVisible, mediaVisible, type MediaPostDoc, type MediaPostView, type Relation } from "./media-rules";
import { hearsOnlyFromFollowed } from "./young";
import { tellSave } from "./clockit-notices-server";
import { getPlace } from "./member-place-server";
import { nearestFirst, placeShort, rings, type PublicPlace } from "./member-place";
import {
  PAGE_SIZE, POOL_SIZE, REMIX_PILE_MAX, cursorOf, isPostId, offsetOf, markOwn, rankForYou, rankTrending, sortRemixes, startWith, withHidden, withSaved,
  type ClockitFeed, type RankInput, type RemixSort,
} from "./clockit";

// 👌 ClockIt-Na on the server (lib/clockit.ts has the rules, docs/CLOCKIT.md the plan). Every video is a Media video post
// (mediaPosts), read here with the same checks as the rest of Media: the post's audience, teen mode (a teen's videos never reach
// For you or Trending, only mutual followers), blocks either way, suspended creators, and processing or rejected videos.
type Person = { uid: string; username: string };
export type ClockitOwner = { uid: string; username: string; displayName: string; avatar: string };
export type ClockitItem = { post: MediaPostView; owner: ClockitOwner; why: string; following: boolean };
export type ClockitPage = { items: ClockitItem[]; next: string | null; feed: ClockitFeed; owner?: ClockitOwner };

type Row = RankInput & { ownerUsername: string; doc: MediaPostDoc };
const rowOf = (id: string, p: MediaPostDoc): Row => ({
  id, ownerUid: p.ownerUid, ownerUsername: p.ownerUsername, createdAt: p.createdAt, doc: p,
  viewCount: p.viewCount ?? 0, completeCount: p.completeCount ?? 0, reactionsCount: p.reactionsCount ?? 0, sharesCount: p.sharesCount ?? 0,
  remixCount: p.remixCount ?? 0, commentsCount: p.commentsCount ?? 0, giftsCount: p.giftsCount ?? 0,
});
const isClockit = (p: MediaPostDoc | undefined): p is MediaPostDoc => !!p && p.kind === "video" && p.status === "ready" && !!p.video;

// The creators a member follows (follows/{followerUid}_{username}), as usernames. At most 500: the Following feed is built from them.
async function followedUsernames(db: Firestore, uid: string): Promise<string[]> {
  const snap = await db.collection("follows").where("followerUid", "==", uid).limit(500).get();
  return snap.docs.map((d) => String(d.data().username ?? "")).filter(Boolean);
}
export async function hiddenFor(db: Firestore, uid: string | null): Promise<Set<string>> {
  if (!uid) return new Set();
  const d = (await db.doc(`clockitPrefs/${uid}`).get()).data();
  return new Set(Array.isArray(d?.hidden) ? d!.hidden.map(String) : []);
}

// Looks up creators once per request, and their relation to the viewer once each.
function people(db: Firestore, viewer: Person | null, now: Date) {
  const users = new Map<string, Record<string, unknown> | null>();
  const rels = new Map<string, Relation>();
  return {
    async load(uids: string[]) {
      const need = Array.from(new Set(uids.filter((u) => !users.has(u))));
      for (let i = 0; i < need.length; i += 100) {
        const snaps = await db.getAll(...need.slice(i, i + 100).map((u) => db.doc(`users/${u}`)));
        snaps.forEach((s) => users.set(s.id, (s.data() as Record<string, unknown> | undefined) ?? null));
      }
    },
    user: (uid: string) => users.get(uid) ?? null,
    async rel(owner: Person) {
      if (!rels.has(owner.uid)) rels.set(owner.uid, await relationOf(db, viewer, owner, now));
      return rels.get(owner.uid)!;
    },
  };
}
const ownerOf = (uid: string, u: Record<string, unknown>, username: string): ClockitOwner => ({
  uid, username: String(u.username ?? username), displayName: String(u.displayName ?? u.username ?? username), avatar: String(u.avatar ?? ""),
});

// remixesOf and sort: the Remixes feed (every remix of one video). pageSize: the pile asks for more than a page at once.
export type FeedInput = { level?: unknown; feed: ClockitFeed; cursor?: unknown; start?: unknown; username?: unknown; days?: number; remixesOf?: unknown; sort?: RemixSort; pageSize?: number };

export async function clockitFeed(db: Firestore, viewer: Person | null, input: FeedInput, deps: Pick<MediaDeps, "publicUrl">, now = new Date()): Promise<ClockitPage> {
  const offset = offsetOf(input.cursor);
  const start = offset === 0 && isPostId(input.start) ? input.start : null;
  const who = people(db, viewer, now);
  const hidden = await hiddenFor(db, viewer?.uid ?? null);
  let rows: (Row & { why: string })[] = [];
  let feedOwner: ClockitOwner | undefined;
  // Public feeds (For you, Trending) never show a teen's videos or a post for followers or subscribers only, even to someone who could
  // see it on the creator's page: those stay on the creator's page and in Following.
  let publicOnly = false;
  let followingSet = new Set<string>();

  if (input.feed === "following") {
    if (!viewer) throw new MediaError(401, "Sign in to see videos from people you follow.");
    const names = await followedUsernames(db, viewer.uid);
    followingSet = new Set(names);
    const docs: Row[] = [];
    for (let i = 0; i < names.length; i += 30) {
      const snap = await db.collection("mediaPosts").where("ownerUsername", "in", names.slice(i, i + 30)).limit(POOL_SIZE).get();
      snap.docs.forEach((d) => { const p = d.data() as MediaPostDoc; if (isClockit(p)) docs.push(rowOf(d.id, p)); });
    }
    rows = docs.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((r) => ({ ...r, why: `You follow @${r.ownerUsername}` }));
  } else if (input.feed === "creator") {
    const name = String(input.username ?? "").replace(/^@/, "").toLowerCase();
    if (!/^[a-z0-9._-]{1,40}$/.test(name)) throw new MediaError(404, "Profile not found.");
    const uid = String((await db.doc(`usernames/${name}`).get()).data()?.uid ?? "");
    await who.load(uid ? [uid] : []);
    const u = uid ? who.user(uid) : null;
    if (!u || u.suspended === true) throw new MediaError(404, "Profile not found.");
    feedOwner = ownerOf(uid, u, name);
    const rel = await who.rel(feedOwner);
    if (!mediaPageVisible(u, rel)) return { items: [], next: null, feed: input.feed, owner: feedOwner };
    const snap = await db.collection("mediaPosts").where("ownerUid", "==", uid).get();
    rows = snap.docs.map((d) => ({ id: d.id, p: d.data() as MediaPostDoc })).filter((x) => isClockit(x.p))
      .map((x) => rowOf(x.id, x.p)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((r) => ({ ...r, why: `@${feedOwner!.username}'s videos` }));
  } else if (input.feed === "remixes") {
    // Every remix of one video, wherever it was made (any kind), with the same checks as For you: a remix is seen here only by those who
    // could see it in a public feed.
    if (!isPostId(input.remixesOf)) throw new MediaError(404, "That video wasn't found.");
    publicOnly = true;
    const snap = await db.collection("mediaPosts").where("remixOf.id", "==", input.remixesOf).limit(POOL_SIZE).get();
    const pool = snap.docs.map((d) => rowOf(d.id, d.data() as MediaPostDoc)).filter((r) => isClockit(r.doc) && r.doc.audience === "everyone");
    rows = markOwn(sortRemixes(pool, input.sort ?? "top").map((r) => ({ ...r, why: `Remix of @${r.doc.remixOf?.ownerUsername ?? ""}` })), viewer?.uid ?? null);
  } else {
    publicOnly = true;
    const snap = await db.collection("mediaPosts").where("kind", "==", "video").where("status", "==", "ready").orderBy("createdAt", "desc").limit(POOL_SIZE).get();
    // Your own public videos stay in the pool (owner, 14 Dec 2026: ClockIt-Na showed "No videos yet" to its only creator while the
    // home feed showed his video). They rank like anyone's, without the follow boost, and say "Your video".
    const pool = snap.docs.map((d) => rowOf(d.id, d.data() as MediaPostDoc)).filter((r) => r.doc.audience === "everyone" && !!r.doc.video);
    if (input.feed === "trending") rows = rankTrending(pool, now, input.days ?? 7);
    else if (input.feed === "near") {
      if (!viewer) throw new MediaError(401, "Sign in and add your place to see videos near you.");
      rows = await nearOrder(db, viewer.uid, rankForYou(pool, now, new Set()), input.level);
    }
    else {
      const names = viewer ? await followedUsernames(db, viewer.uid) : [];
      followingSet = new Set(names);
      const followedUids = new Set(pool.filter((r) => followingSet.has(r.ownerUsername) && r.ownerUid !== viewer?.uid).map((r) => r.ownerUid));
      rows = rankForYou(pool, now, followedUids);
    }
    rows = markOwn(rows, viewer?.uid ?? null);
  }

  // Not interested: gone from every feed but the creator's own page.
  if (input.feed !== "creator") rows = rows.filter((r) => !hidden.has(r.id));

  // The video to open on: first, if this viewer may see it (any audience they're allowed, in any feed).
  let first: (Row & { why: string }) | null = null;
  if (start) {
    const s = (await db.doc(`mediaPosts/${start}`).get()).data() as MediaPostDoc | undefined;
    if (isClockit(s)) first = { ...rowOf(start, s), why: rows.find((r) => r.id === start)?.why ?? "" };
  }
  const ordered = startWith(rows, start, first);

  // Fill the page, checking each creator once: suspended, blocked either way, teen rules and the post's audience.
  const items: ClockitItem[] = [];
  let i = offset;
  const size = Math.max(1, Math.min(REMIX_PILE_MAX, input.pageSize ?? PAGE_SIZE));
  for (; i < ordered.length && items.length < size; ) {
    const batch = ordered.slice(i, i + size * 2);
    await who.load(batch.map((r) => r.ownerUid));
    for (const r of batch) {
      i++;
      const u = who.user(r.ownerUid);
      if (!u || u.suspended === true) continue;
      const owner = { uid: r.ownerUid, username: r.ownerUsername };
      const isStart = r.id === start && i === 1;
      if (publicOnly && !isStart && hearsOnlyFromFollowed(u)) continue;
      const rel = await who.rel(owner);
      if (!mediaPageVisible(u, rel) || !mediaVisible({ owner: u, audience: r.doc.audience, status: r.doc.status, rel })) continue;
      items.push({ post: toView(r.id, r.doc, viewer?.uid ?? null, deps), owner: ownerOf(r.ownerUid, u, r.ownerUsername), why: r.why, following: rel.viewerFollows && !rel.self });
      if (items.length >= size) break;
    }
  }
  return { items, next: i < ordered.length ? cursorOf(i) : null, feed: input.feed, ...(feedOwner ? { owner: feedOwner } : {}) };
}

// "Not interested": the post leaves this member's feeds (not the creator's own page). Undo takes it back.
export async function setNotInterested(db: Firestore, viewer: Person, id: unknown, on: boolean, now = new Date()): Promise<{ hidden: boolean }> {
  if (!isPostId(id)) throw new MediaError(400, "That video wasn't found.");
  const ref = db.doc(`clockitPrefs/${viewer.uid}`);
  await db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data();
    const list = on ? withHidden(cur?.hidden, id) : (Array.isArray(cur?.hidden) ? cur!.hidden.filter((x: unknown) => x !== id) : []);
    t.set(ref, { uid: viewer.uid, hidden: list, updatedAt: now.toISOString() }, { merge: true });
  });
  return { hidden: on };
}

// Saved (owner, 15 Dec 2026: "ClockIt-Na should too" have a save icon that appears in Saved): the bookmark on a video's rail keeps its id
// in clockitPrefs/{uid}.saved, server only, next to Not interested. Saved (/saved) lists them, newest first, with the same checks as the
// feed; a video that was deleted, made private or whose creator is blocked or suspended is left out (and stays on the list until it's back).
export async function setSaved(db: Firestore, viewer: Person, id: unknown, on: boolean, now = new Date()): Promise<{ saved: boolean }> {
  if (!isPostId(id)) throw new MediaError(400, "That video wasn't found.");
  const p = on ? (await db.doc(`mediaPosts/${id}`).get()).data() as MediaPostDoc | undefined : undefined;
  if (on && !isClockit(p)) throw new MediaError(404, "That video wasn't found.");
  const ref = db.doc(`clockitPrefs/${viewer.uid}`);
  // The creator hears that someone saved it, never who, and once per member per video: saveTold remembers the ones already told.
  const first = await db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data();
    const told = [cur?.saved, cur?.saveTold].some((l) => Array.isArray(l) && l.includes(id));
    t.set(ref, { uid: viewer.uid, saved: withSaved(cur?.saved, id, on), ...(on ? { saveTold: withSaved(cur?.saveTold, id, true) } : {}), updatedAt: now.toISOString() }, { merge: true });
    return on && !told;
  });
  if (first && p) await tellSave(db, viewer, id, p, now);
  return { saved: on };
}
export async function savedIds(db: Firestore, uid: string): Promise<string[]> {
  const d = (await db.doc(`clockitPrefs/${uid}`).get()).data();
  return Array.isArray(d?.saved) ? d!.saved.filter((x: unknown): x is string => typeof x === "string") : [];
}
export async function savedClockits(db: Firestore, viewer: Person, deps: Pick<MediaDeps, "publicUrl">, now = new Date()): Promise<{ ids: string[]; videos: ClockitTile[] }> {
  const ids = (await savedIds(db, viewer.uid)).reverse();
  if (!ids.length) return { ids, videos: [] };
  const who = people(db, viewer, now);
  const videos: ClockitTile[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const snaps = await db.getAll(...ids.slice(i, i + 100).map((id) => db.doc(`mediaPosts/${id}`)));
    const rows = snaps.map((s) => ({ id: s.id, p: s.data() as MediaPostDoc | undefined })).filter((r): r is { id: string; p: MediaPostDoc } => isClockit(r.p));
    await who.load(rows.map((r) => r.p.ownerUid));
    for (const { id, p } of rows) {
      const u = who.user(p.ownerUid);
      if (!u || u.suspended === true) continue;
      const rel = await who.rel({ uid: p.ownerUid, username: p.ownerUsername });
      if (!mediaPageVisible(u, rel) || !mediaVisible({ owner: u, audience: p.audience, status: p.status, rel })) continue;
      const v = toView(id, p, viewer.uid, deps);
      const owner = ownerOf(p.ownerUid, u, p.ownerUsername);
      videos.push({ id, cover: v.cover, durationSec: v.video?.durationSec ?? 0, viewCount: v.viewCount, caption: v.caption.slice(0, 120), username: owner.username, avatar: owner.avatar });
    }
  }
  return { ids, videos };
}

// Explore's and Trending's shelf: the first few trending videos, as tiles (no player needed).
import { shownPlaces, trendByPlace, type TrendPlaceQuery } from "./place-boards-server";
export type ClockitTile = { id: string; cover: string; durationSec: number; viewCount: number; caption: string; username: string; avatar: string };
export async function clockitShelf(db: Firestore, viewer: Person | null, days: number, deps: Pick<MediaDeps, "publicUrl">, now = new Date(), where?: TrendPlaceQuery): Promise<ClockitTile[]> {
  return (await clockitShelfNear(db, viewer, days, deps, now, where)).videos;
}
// Trending by place (Places part 5): with ?level=&country=&state=&city=, a bigger pool is read and narrowed to creators who show that
// place, carrying on wider with a note (lib/place-boards-server.ts trendByPlace). Without it, the period's top 12 as before.
export async function clockitShelfNear(db: Firestore, viewer: Person | null, days: number, deps: Pick<MediaDeps, "publicUrl">, now = new Date(), where?: TrendPlaceQuery) {
  const placed = !!where?.level;
  const want = placed ? 60 : 12;
  const out: (ClockitTile & { ownerUid: string })[] = [];
  let cursor: string | null = null;
  for (let pages = 0; pages < (placed ? 6 : 3) && out.length < want; pages++) {
    const page: ClockitPage = await clockitFeed(db, viewer, { feed: "trending", days, cursor }, deps, now);
    for (const it of page.items) out.push({ id: it.post.id, cover: it.post.cover, durationSec: it.post.video?.durationSec ?? 0, viewCount: it.post.viewCount, caption: it.post.caption.slice(0, 120), username: it.owner.username, avatar: it.owner.avatar, ownerUid: it.owner.uid });
    if (!page.next) break;
    cursor = page.next;
  }
  const strip = ({ ownerUid: _o, ...t }: ClockitTile & { ownerUid: string; nearNote?: string }) => t as ClockitTile & { nearNote?: string };
  if (!placed) return { videos: out.slice(0, 12).map(strip) };
  const shown = await shownPlaces(db, out.map((t) => t.ownerUid));
  const r = await trendByPlace(db, out, (t) => shown.get(t.ownerUid), where!, 12);
  return { videos: r.list.map(strip), placeLevels: r.placeLevels, ...(r.place ? { place: r.place } : {}) };
}
// The pile behind a video's 🔁 count: its remixes as tiles (each with its kind), most watched or newest, and how many there are in all.
export type RemixTile = ClockitTile & { kind: string };
export async function clockitRemixes(db: Firestore, viewer: Person | null, id: unknown, sort: RemixSort, deps: Pick<MediaDeps, "publicUrl">, now = new Date()): Promise<{ total: number; tiles: RemixTile[] }> {
  if (!isPostId(id)) throw new MediaError(404, "That video wasn't found.");
  const total = Number((await db.doc(`mediaPosts/${id}`).get()).data()?.remixCount ?? 0);
  const page = await clockitFeed(db, viewer, { feed: "remixes", remixesOf: id, sort, pageSize: REMIX_PILE_MAX }, deps, now);
  const tiles = page.items.map((it) => ({ id: it.post.id, cover: it.post.cover, durationSec: it.post.video?.durationSec ?? 0, viewCount: it.post.viewCount, caption: (it.post.title || it.post.caption).slice(0, 120), username: it.owner.username, avatar: it.owner.avatar, kind: it.post.remixOf?.kind ?? "sound" }));
  return { total: Math.max(total, tiles.length), tiles };
}
// Account deletion removes clockitPrefs/{uid} (Not interested and Saved) with the rest of Media (lib/account-server.ts).

// Near you: the viewer's own saved place (private) picks the rings; creators are matched by the place they show today, so older videos
// come up once their creator adds a place. Nearest first inside the chosen ring, then each wider ring, then everywhere else.
async function nearOrder<R extends Row & { why: string }>(db: Firestore, viewerUid: string, ranked: R[], level: unknown): Promise<R[]> {
  const mine = await getPlace(db, viewerUid);
  const wide = rings(mine, { teen: mine?.teen }).reverse();
  if (!wide.length) return [];
  const chosen = Math.max(0, wide.findIndex((r) => r.level === level));
  const order = wide.slice(0, chosen + 1).reverse();
  const uids = Array.from(new Set(ranked.map((r) => r.ownerUid))).filter(Boolean);
  const places = new Map<string, PublicPlace | undefined>();
  for (let i = 0; i < uids.length; i += 300) {
    const snaps = await db.getAll(...uids.slice(i, i + 300).map((u) => db.doc(`users/${u}`)));
    snaps.forEach((d) => places.set(d.id, d.data()?.teen === true ? undefined : (d.data()?.place as PublicPlace | undefined)));
  }
  return nearestFirst(ranked, (r) => places.get(r.ownerUid), order).map(({ item, ring }) => {
    const p = places.get(item.ownerUid);
    return { ...item, why: Number.isFinite(ring) && placeShort(p) ? `📍 ${placeShort(p)}` : item.why };
  });
}
