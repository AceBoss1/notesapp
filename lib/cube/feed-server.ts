import { FieldPath, type Firestore, type Query } from "firebase-admin/firestore";
import type { CubeChannel, CubeVideoView } from "./types";
import {
  CUBE_FEED_WINDOW, CUBE_PAGE, CUBE_SEARCH_WINDOW, channelScore, isCategory, listable, offsetCursor, page, queryWords, rankHome, rankLatest, rankTrending,
  searchScore, timeCursor, type CubeViewer,
} from "./rules";
import { MEANING_MIN, blendSearch, nearest } from "./ai";
import { meaningPool, queryVector, type CubeAiDeps } from "./ai-server";
import { getPlace } from "../member-place-server";
import { nearestFirst, placeShort, rings, type PublicPlace } from "../member-place";
import { between, byPublished, channelFromProfile, lagosDay, orIndexless, ownersOf, snapVideo, toChannel, toView, type CubeChannelStored, type CubeVideoStored } from "./core-server";

// NotesCube's feeds and search (owner, 2 Dec 2026). A scaffold's approach, on purpose:
//   home      the newest CUBE_FEED_WINDOW public videos (by publishedAt), ranked in memory by engagement × a light decay (rules.ts homeScore)
//   trending  the CUBE_FEED_WINDOW most recently viewed public videos (lastViewedAt), ranked by views today + yesterday (≈ 48 hours)
//   latest    newest first with a real Firestore cursor, so it pages through everything
// Home and trending page through their ranked window with an offset cursor and end with it (200 videos ≈ 8 pages); past that size the
// next step is a ranked collection written by a cron. Blocks aren't applied to feeds (they are on the watch page, comments and
// subscribing); suspended owners are dropped per page. Indexes: firestore.indexes.json (cubeVideos visibility + status [+ category] +
// publishedAt / lastViewedAt; searchTerms + visibility + status).
export type FeedTab = "home" | "trending" | "latest" | "near";
const isTab = (t: unknown): t is FeedTab => t === "home" || t === "trending" || t === "latest" || t === "near";

function base(db: Firestore, category: string | null): Query {
  let q: Query = db.collection("cubeVideos").where("visibility", "==", "public").where("status", "==", "ready");
  if (category) q = q.where("category", "==", category);
  return q;
}

// The cards for one page: each video with its channel's public bits; videos whose owner is suspended or gone are left out.
export async function cards(db: Firestore, vids: CubeVideoStored[], viewer: Pick<CubeViewer, "uid"> | null): Promise<CubeVideoView[]> {
  const owners = await ownersOf(db, vids.map((v) => v.channelUid));
  return vids.flatMap((v) => {
    const o = owners.get(v.channelUid);
    return o && !o.hidden ? [toView(v, o.channel, viewer?.uid ?? null)] : [];
  });
}

export async function feed(
  db: Firestore, viewer: CubeViewer | null, input: { tab?: unknown; category?: unknown; cursor?: unknown; level?: unknown }, now = new Date(),
): Promise<{ videos: CubeVideoView[]; next?: string }> {
  const tab: FeedTab = isTab(input.tab) ? input.tab : "home";
  const category = isCategory(input.category) ? input.category : null;
  if (tab === "latest") return latest(db, viewer, category, input.cursor);
  const field = tab === "home" || tab === "near" ? "publishedAt" : "lastViewedAt";
  const win = await orIndexless(`${tab} feed`, async () => (await base(db, category).orderBy(field, "desc").limit(CUBE_FEED_WINDOW).get()).docs.map((d) => snapVideo(d)!),
    async () => (await base(db, category).limit(500).get()).docs.map((d) => snapVideo(d)!)
      .sort((a, b) => String(b[field] ?? "").localeCompare(String(a[field] ?? "")) || b.id.localeCompare(a.id)).slice(0, CUBE_FEED_WINDOW));
  const ok = win.filter((v) => listable(v, viewer));
  if (tab === "near") {
    // Near you (lib/member-place.ts): channels matched by the place their owner shows today, inside the viewer's chosen place first.
    if (!viewer) return { videos: [] };
    const mine = await getPlace(db, viewer.uid);
    const wide = rings(mine, { teen: mine?.teen }).reverse();
    if (!wide.length) return { videos: [] };
    const order = wide.slice(0, Math.max(0, wide.findIndex((r) => r.level === input.level)) + 1).reverse();
    const uids = Array.from(new Set(ok.map((v) => v.channelUid))).filter(Boolean);
    const places = new Map<string, PublicPlace | undefined>();
    for (let i = 0; i < uids.length; i += 300) {
      (await db.getAll(...uids.slice(i, i + 300).map((u) => db.doc(`users/${u}`)))).forEach((d) => places.set(d.id, d.data()?.teen === true ? undefined : d.data()?.place));
    }
    const near = nearestFirst(rankHome(ok, now), (v) => places.get(v.channelUid), order);
    const p = page(near.map((x) => x.item), offsetCursor(input.cursor));
    const vids = await cards(db, p.items, viewer);
    return { videos: vids.map((v) => ({ ...v, ...(placeShort(places.get(v.channelUid)) ? { place: placeShort(places.get(v.channelUid)) } : {}) })), ...(p.next ? { next: p.next } : {}) };
  }
  const ranked = tab === "home" ? rankHome(ok, now) : rankTrending(ok, lagosDay(now));
  const p = page(ranked, offsetCursor(input.cursor));
  return { videos: await cards(db, p.items, viewer), ...(p.next ? { next: p.next } : {}) };
}

// Newest first, through everything: Firestore's own cursor (publishedAt, then the id for ties). Videos a viewer may not list (18+ for a
// guest or teen, a young owner's) are skipped, so a page can be short; `next` still moves on.
async function latest(db: Firestore, viewer: CubeViewer | null, category: string | null, cursor: unknown): Promise<{ videos: CubeVideoView[]; next?: string }> {
  const c = timeCursor(cursor);
  const want = CUBE_PAGE * 2;
  const got = await orIndexless("latest feed", async () => {
    let q = base(db, category).orderBy("publishedAt", "desc").orderBy(FieldPath.documentId(), "desc");
    if (c) q = q.startAfter(c.at, c.id);
    return (await q.limit(want).get()).docs.map((d) => snapVideo(d)!);
  }, async () => {
    const all = (await base(db, category).limit(500).get()).docs.map((d) => snapVideo(d)!).sort(byPublished);
    return (c ? all.filter((v) => byPublished(v, { publishedAt: c.at, id: c.id }) > 0) : all).slice(0, want);
  });
  const picked: CubeVideoStored[] = [];
  let last: CubeVideoStored | null = null;
  for (const v of got) {
    last = v;
    if (listable(v, viewer)) picked.push(v);
    if (picked.length >= CUBE_PAGE) break;
  }
  const more = picked.length >= CUBE_PAGE ? true : got.length >= want;
  const videos = await cards(db, rankLatest(picked), viewer);
  return { videos, ...(more && last ? { next: `t:${last.publishedAt}|${last.id}` } : {}) };
}

// Search: the longest query word with array-contains (rules.ts searchTerms), every word scored in memory over a window of
// CUBE_SEARCH_WINDOW public videos; channels (never a young owner's, never a suspended one) come with the first page only.
// Smarter search (Adams, 17 Dec 2026: "Do 1 to 3"): with Workers AI set up (`ai`), videos that are about what was typed join the ones whose
// words match (lib/cube/ai.ts blendSearch): "how to start a farm" finds a video titled "Poultry business from zero" with no word in common.
export async function search(db: Firestore, viewer: CubeViewer | null, input: { q?: unknown; cursor?: unknown }, ai?: CubeAiDeps): Promise<{ videos: CubeVideoView[]; channels: CubeChannel[]; next?: string }> {
  const { all, key } = queryWords(input.q);
  if (!key) return { videos: [], channels: [] };
  const offset = offsetCursor(input.cursor);
  const found = await orIndexless("search", async () => (await db.collection("cubeVideos").where("searchTerms", "array-contains", key).where("visibility", "==", "public")
    .where("status", "==", "ready").limit(CUBE_SEARCH_WINDOW).get()).docs.map((d) => snapVideo(d)!), async () => (await db.collection("cubeVideos")
    .where("searchTerms", "array-contains", key).limit(500).get()).docs.map((d) => snapVideo(d)!)
    .filter((v) => v.visibility === "public" && v.status === "ready").slice(0, CUBE_SEARCH_WINDOW));
  const words = found
    .filter((v) => listable(v, viewer))
    .map((v) => ({ v, s: searchScore(v, { name: v.channelName, username: v.channelUsername }, all) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || (b.v.views ?? 0) - (a.v.views ?? 0) || a.v.id.localeCompare(b.v.id));
  const meaning = ai ? await meaningMatches(db, viewer, String(input.q ?? ""), ai).catch(() => []) : [];
  const scored = meaning.length ? blendSearch(words, meaning) : words.map((x) => x.v);
  const p = page(scored, offset);
  const channels = offset ? [] : await searchChannels(db, viewer, input.q, all, key);
  return { videos: await cards(db, p.items, viewer), channels, ...(p.next ? { next: p.next } : {}) };
}

// The videos closest in meaning to what was typed: at most 40 of the pool, read and held to the same rules as any search result.
async function meaningMatches(db: Firestore, viewer: CubeViewer | null, q: string, ai: CubeAiDeps): Promise<{ v: CubeVideoStored; sim: number }[]> {
  const qv = await queryVector(q, ai);
  if (!qv) return [];
  const near = nearest(qv, await meaningPool(db), 40, MEANING_MIN);
  if (!near.length) return [];
  const docs = await db.getAll(...near.map((n) => db.doc(`cubeVideos/${n.id}`)));
  const sim = new Map(near.map((n) => [n.id, n.sim]));
  return docs.map((d) => snapVideo(d)).filter((v): v is CubeVideoStored => !!v && v.visibility === "public" && v.status === "ready" && listable(v, viewer))
    .map((v) => ({ v, sim: sim.get(v.id) ?? 0 }));
}

// The channels for a search. Every member with a username has a channel (channels-server channelFor), but a cubeChannels doc is only
// made once they use the studio, upload or get a subscriber, so searching those docs alone left out everyone else (Adams, 17 Dec 2026:
// "people can't see other people's channels, only theirs"). So members are also found by their @username: the exact one
// (usernames/{name}) and up to 10 that start with what was typed (users.username, a single-field range, no index needed). Never a
// suspended account's, a child profile's (no username), a young owner's, or one blocked either way with the viewer.
const USERNAME = /^[a-z0-9._-]{1,40}$/;
export async function searchChannels(db: Firestore, viewer: CubeViewer | null, q: unknown, all: string[], key: string): Promise<CubeChannel[]> {
  const typed = String(q ?? "").trim().replace(/^@/, "").toLowerCase();
  const handle = USERNAME.test(typed) ? typed : USERNAME.test(key) ? key : "";
  const [cs, exact, prefix] = await Promise.all([
    db.collection("cubeChannels").where("searchTerms", "array-contains", key).limit(20).get(),
    handle ? db.doc(`usernames/${handle}`).get().catch(() => null) : Promise.resolve(null),
    handle ? db.collection("users").where("username", ">=", handle).where("username", "<", `${handle}\uf8ff`).limit(10).get().catch(() => null) : Promise.resolve(null),
  ]);
  const stored = new Map(cs.docs.map((d) => [d.id, d.data() as CubeChannelStored]));
  const uids = new Set<string>(stored.keys());
  const exactUid = String(exact?.data()?.uid ?? "");
  if (exactUid) uids.add(exactUid);
  prefix?.docs.forEach((d) => uids.add(d.id));
  if (!uids.size) return [];
  const ids = Array.from(uids);
  const missing = ids.filter((uid) => !stored.has(uid));
  const extra = missing.length ? await db.getAll(...missing.map((uid) => db.doc(`cubeChannels/${uid}`))) : [];
  extra.forEach((d) => { if (d.exists) stored.set(d.id, d.data() as CubeChannelStored); });
  const owners = await ownersOf(db, ids);
  const out: { c: CubeChannelStored; s: number }[] = [];
  for (const uid of ids) {
    const o = owners.get(uid);
    const user = o?.user;
    if (!o || o.hidden || o.young || !user || user.kid === true || !user.username) continue;
    const fresh = channelFromProfile(uid, user);
    const have = stored.get(uid);
    const c: CubeChannelStored = have ? { ...have, ...fresh } : { ...fresh, subscribers: 0, videos: 0, createdAt: String(user.createdAt ?? new Date(0).toISOString()) };
    // A username typed in full, or the start of one, finds that member even when the words don't (a username like "ada.lovelace").
    const named = handle && c.username.toLowerCase().startsWith(handle) ? (c.username.toLowerCase() === handle ? 2 : 1) : 0;
    const s = channelScore(c, all) + named;
    if (s > 0) out.push({ c, s });
  }
  const shown: CubeChannel[] = [];
  for (const { c } of out.sort((a, b) => b.s - a.s || (b.c.subscribers ?? 0) - (a.c.subscribers ?? 0) || a.c.uid.localeCompare(b.c.uid))) {
    if (shown.length >= 5) break;
    if (viewer && (await between(db, viewer, { uid: c.uid, username: c.username })).blocked) continue;
    shown.push(toChannel(c));
  }
  return shown;
}
