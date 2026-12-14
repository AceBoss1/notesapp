import type { DocumentData, Firestore, QueryDocumentSnapshot } from "firebase-admin/firestore";
import { storedSnapshot } from "./stat-cache";
import { toMillis } from "./dates";
import { clockitHref } from "./clockit";
import { nextOccurrence, type EventDoc } from "./events";
import { SONGS } from "./songs";
import {
  count, dailyFrom, hours, lastDays, plural, summarise,
  type ContentProductKey, type ProductStats, type StatRow,
} from "./content-products";

// Server side of Admin → Content's product pages (lib/content-products.ts). Each product's numbers come from what the app already
// stores, read with only the fields they need, and are kept as a snapshot in statCache/content_<key> for an hour (lib/stat-cache.ts),
// like Traction: opening a page costs one read; "Refresh now" counts again. Counts only: no personal data beyond the @username or name
// already shown on the item itself.
//
//   Journals      notes          status, date, author, viewCount, likeCount, premium
//   NotesDrama    dramaSeries    status, createdAt, views, genre, seasonOf (a later season), prices; dramaSales (unlocks sold)
//   ClockIt-Na    mediaPosts     kind "video": status, audience, createdAt, viewCount, completeCount, comments, reactions, shares, remixes;
//                                kind "pictures" for the Media picture posts beside it
//   NotesCube     cubeVideos     status, visibility, kind (audio), createdAt, views, likes, comments, durationSec; cubeChannels, cubeSubs
//   Notes Live    liveEvents     status, createdAt, startsAt, sold; liveTickets
//   Events        events         createdAt, startsAt/endsAt/repeat (coming up), going, interested, cancelled, cid; eventRsvps
//   Notes Market  storeItems     sellable, kind, createdAt; storeStats (views, saves); storeOrders
//   Academy       courses        status, createdAt, viewCount, enrolCount, lessonCount, free; certificates
//   Sounds        house songs (lib/songs.ts) and sounds (artist songs); songTotals (plays, posts, moments); songPlays (plays a day)

export const CONTENT_STATS_MAX_AGE_MS = 60 * 60_000;
const DAY = 86_400_000;
type Doc = QueryDocumentSnapshot<DocumentData>;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const at = (d: DocumentData, ...fields: string[]) => { for (const f of fields) { const t = toMillis(d[f]); if (t > 0) return t; } return 0; };
const sum = (docs: Doc[], f: string) => docs.reduce((s, d) => s + num(d.get(f)), 0);
const handle = (username: unknown, name?: unknown) => (str(username) ? `@${str(username)}` : str(name));
const kount = async (db: Firestore, c: string) => (await db.collection(c).count().get()).data().count;

// The top and recent lists show who made each item; rows that only know an account id get its @username here (at most ten reads).
async function fillNames(db: Firestore, s: ProductStats, owners: Map<string, string>): Promise<ProductStats> {
  const rows = [...s.top, ...s.recent].filter((r) => !r.by && owners.get(r.id));
  const uids = Array.from(new Set(rows.map((r) => owners.get(r.id)!)));
  if (!uids.length) return s;
  const docs = await db.getAll(...uids.map((u) => db.doc(`users/${u}`)));
  const name = new Map<string, string>(docs.map((d) => [d.id, handle(d.get("username"), d.get("displayName"))]));
  for (const r of rows) r.by = name.get(owners.get(r.id)!) ?? "";
  return s;
}

async function journals(db: Firestore, now: number): Promise<ProductStats> {
  const docs = (await db.collection("notes").select("title", "slug", "status", "date", "authorUid", "writerUid", "authorUsername", "author", "viewCount", "likeCount", "premium").get()).docs;
  const rows: StatRow[] = docs.map((d) => {
    const x = d.data();
    return { id: d.id, title: str(x.title), at: at(x, "date"), live: x.status === "published", status: x.status === "published" ? "Published" : "Draft",
      owner: str(x.authorUid) || str(x.writerUid) || str(x.authorUsername) || str(x.author), by: handle(x.authorUsername, x.author), score: num(x.viewCount), href: x.slug ? `/journals/${x.slug}` : "" };
  });
  return summarise("journals", rows, now, { extra: [
    { label: "Likes", value: count(sum(docs, "likeCount")) },
    { label: "For subscribers only", value: plural(docs.filter((d) => d.get("premium") === true || !!d.get("minTier")).length, "journal", "journals") },
  ] });
}

async function drama(db: Firestore, now: number): Promise<ProductStats> {
  const [snap, sales] = await Promise.all([
    db.collection("dramaSeries").select("title", "ownerUid", "ownerName", "status", "createdAt", "publishedAt", "views", "genre", "seasonOf", "prices").get(),
    kount(db, "dramaSales").catch(() => 0),
  ]);
  const docs = snap.docs;
  const owners = new Map<string, string>();
  const rows: StatRow[] = docs.map((d) => {
    const x = d.data();
    owners.set(d.id, str(x.ownerUid));
    return { id: d.id, title: str(x.title), at: at(x, "createdAt"), live: x.status === "published", status: x.status === "published" ? "Published" : "Draft",
      owner: str(x.ownerUid), by: str(x.ownerName), score: num(x.views), href: `/drama/${d.id}` };
  });
  const genres = new Map<string, number>();
  for (const d of docs) if (d.get("status") === "published") { const g = str(d.get("genre")) || "other"; genres.set(g, (genres.get(g) ?? 0) + 1); }
  const topGenres = Array.from(genres).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([g, n]) => `${g} (${n})`).join(", ");
  return fillNames(db, summarise("drama", rows, now, { extra: [
    { label: "Later seasons (Season 2 and on)", value: count(docs.filter((d) => !!d.get("seasonOf")).length) },
    { label: "Series with paid unlocks", value: count(docs.filter((d) => num(d.get("prices")?.episodeKobo) > 0 || num(d.get("prices")?.partKobo) > 0).length) },
    { label: "Unlocks sold", value: count(sales) },
    ...(topGenres ? [{ label: "Top genres (published)", value: topGenres }] : []),
  ] }), owners);
}

async function clockit(db: Firestore, now: number): Promise<ProductStats> {
  const [videos, pictures] = await Promise.all([
    db.collection("mediaPosts").where("kind", "==", "video")
      .select("ownerUid", "ownerUsername", "caption", "status", "audience", "createdAt", "viewCount", "completeCount", "commentsCount", "reactionsCount", "sharesCount", "remixOf").get(),
    db.collection("mediaPosts").where("kind", "==", "pictures").select("status", "createdAt", "viewCount").get(),
  ]);
  const docs = videos.docs;
  const label: Record<string, string> = { ready: "Ready", processing: "Processing", rejected: "Rejected" };
  const rows: StatRow[] = docs.map((d) => {
    const x = d.data();
    return { id: d.id, title: str(x.caption).slice(0, 120), at: at(x, "createdAt"), live: x.status === "ready", status: label[str(x.status)] ?? (str(x.status) || "Unknown"),
      owner: str(x.ownerUid), by: handle(x.ownerUsername), score: num(x.viewCount), href: clockitHref({ start: d.id }) };
  });
  const pics = pictures.docs, picsNew30 = pics.filter((d) => now - at(d.data(), "createdAt") < 30 * DAY).length;
  return summarise("clockit", rows, now, { extra: [
    { label: "Ready and for everyone (not followers or subscribers only)", value: count(docs.filter((d) => d.get("status") === "ready" && d.get("audience") === "everyone").length) },
    { label: "Watched to the end", value: count(sum(docs, "completeCount")) },
    { label: "Comments", value: count(sum(docs, "commentsCount")) },
    { label: "Reactions", value: count(sum(docs, "reactionsCount")) },
    { label: "Shares", value: count(sum(docs, "sharesCount")) },
    { label: "Remixes", value: count(docs.filter((d) => !!d.get("remixOf")).length) },
    { label: "Media picture posts (same limits)", value: `${count(pics.length)}, ${count(picsNew30)} in 30 days, ${count(sum(pics, "viewCount"))} views` },
  ] });
}

async function cube(db: Firestore, now: number): Promise<ProductStats> {
  const [snap, channels, subs] = await Promise.all([
    db.collection("cubeVideos").select("title", "channelUid", "channelUsername", "channelName", "status", "visibility", "kind", "createdAt", "views", "likes", "comments", "durationSec").get(),
    kount(db, "cubeChannels").catch(() => 0), kount(db, "cubeSubs").catch(() => 0),
  ]);
  const docs = snap.docs;
  const owners = new Map<string, string>();
  const label: Record<string, string> = { ready: "Ready", processing: "Processing", uploading: "Uploading", failed: "Failed", removed: "Removed" };
  const rows: StatRow[] = docs.map((d) => {
    const x = d.data();
    owners.set(d.id, str(x.channelUid));
    const ready = x.status === "ready";
    const status = ready && x.visibility !== "public" ? (x.visibility === "unlisted" ? "Ready, unlisted" : "Ready, private") : (label[str(x.status)] ?? (str(x.status) || "Unknown"));
    return { id: d.id, title: str(x.title), at: at(x, "createdAt"), live: ready && x.visibility === "public", status,
      owner: str(x.channelUid), by: handle(x.channelUsername, x.channelName), score: num(x.views), href: `/cube/watch/${d.id}` };
  });
  const ready = docs.filter((d) => d.get("status") === "ready");
  return fillNames(db, summarise("cube", rows, now, { extra: [
    { label: "Audio uploads", value: count(docs.filter((d) => d.get("kind") === "audio").length) },
    { label: "Ready to watch, in all", value: hours(sum(ready, "durationSec")) },
    { label: "Likes", value: count(sum(docs, "likes")) },
    { label: "Comments", value: count(sum(docs, "comments")) },
    { label: "Channels", value: count(channels) },
    { label: "Subscriptions", value: count(subs) },
  ] }), owners);
}

async function lives(db: Firestore, now: number): Promise<ProductStats> {
  const [snap, tickets] = await Promise.all([
    db.collection("liveEvents").select("title", "hostUid", "hostUsername", "hostName", "status", "createdAt", "startsAt", "sold").get(),
    kount(db, "liveTickets").catch(() => 0),
  ]);
  const docs = snap.docs;
  const label: Record<string, string> = { scheduled: "Scheduled", live: "On now", ended: "Ended", cancelled: "Cancelled" };
  const rows: StatRow[] = docs.map((d) => {
    const x = d.data();
    return { id: d.id, title: str(x.title), at: at(x, "createdAt"), live: x.status === "live" || x.status === "scheduled", status: label[str(x.status)] ?? (str(x.status) || "Unknown"),
      owner: str(x.hostUid), by: handle(x.hostUsername, x.hostName), score: num(x.sold), href: `/lives/${d.id}` };
  });
  const ended = docs.filter((d) => d.get("status") === "ended");
  const cancelled = docs.filter((d) => d.get("status") === "cancelled").length;
  const inNext7 = docs.filter((d) => d.get("status") === "scheduled" && toMillis(d.get("startsAt")) - now < 7 * DAY && toMillis(d.get("startsAt")) > now).length;
  return summarise("lives", rows, now, { extra: [
    { label: "Starting in the next 7 days", value: count(inNext7) },
    { label: "Tickets (every ticket record, refunds included)", value: count(tickets) },
    { label: "Tickets sold per ended live", value: ended.length ? (sum(ended, "sold") / ended.length).toFixed(1) : "–" },
    { label: "Cancelled (by the host, no-shows or staff)", value: count(cancelled) },
  ] });
}

async function events(db: Firestore, now: number): Promise<ProductStats> {
  const [snap, rsvps] = await Promise.all([
    db.collection("events").select("title", "hostUid", "hostUsername", "hostName", "cid", "communityName", "createdAt", "startsAt", "endsAt", "repeat", "repeatUntil", "cancelled", "visibility", "going", "interested", "category").get(),
    kount(db, "eventRsvps").catch(() => 0),
  ]);
  const docs = snap.docs;
  const today = new Date(now);
  const rows: StatRow[] = docs.map((d) => {
    const x = d.data() as EventDoc & DocumentData;
    const next = x.cancelled ? null : (() => { try { return nextOccurrence(x, today); } catch { return null; } })();
    const status = x.cancelled ? "Cancelled" : next ? (x.visibility === "public" ? "Coming up, public" : "Coming up, members only") : "Over";
    return { id: d.id, title: str(x.title), at: at(x, "createdAt"), live: !!next, status,
      owner: str(x.hostUid), by: x.cid ? str(x.communityName) : handle(x.hostUsername, x.hostName), score: num(x.going), href: `/events/${d.id}` };
  });
  return summarise("events", rows, now, { extra: [
    { label: "Going, in all", value: count(sum(docs, "going")) },
    { label: "Interested, in all", value: count(sum(docs, "interested")) },
    { label: "Replies (going, interested and requests)", value: count(rsvps) },
    { label: "Hosted by a community", value: count(docs.filter((d) => !!d.get("cid")).length) },
    { label: "Repeating", value: count(docs.filter((d) => { const r = d.get("repeat"); return !!r && r !== "none"; }).length) },
  ] });
}

async function market(db: Firestore, now: number): Promise<ProductStats> {
  const [items, stats, orders] = await Promise.all([
    db.collection("storeItems").select("title", "ownerUid", "sellable", "kind", "createdAt").get(),
    db.collection("storeStats").select("views", "favs").get(),
    db.collection("storeOrders").select("status").get(),
  ]);
  const st = new Map<string, { views: number; favs: number }>(stats.docs.map((d) => [d.id, { views: num(d.get("views")), favs: num(d.get("favs")) }]));
  const owners = new Map<string, string>();
  const rows: StatRow[] = items.docs.map((d) => {
    const x = d.data();
    owners.set(d.id, str(x.ownerUid));
    const on = x.sellable === true;
    return { id: d.id, title: str(x.title), at: at(x, "createdAt"), live: on, status: on ? (x.kind === "digital" ? "On sale, digital" : "On sale, physical") : "Not for sale here",
      owner: str(x.ownerUid), by: "", score: st.get(d.id)?.views ?? 0, href: `/shop/${d.id}` };
  });
  const byStatus = new Map<string, number>();
  for (const o of orders.docs) { const s = str(o.get("status")) || "unknown"; byStatus.set(s, (byStatus.get(s) ?? 0) + 1); }
  return fillNames(db, summarise("market", rows, now, { extra: [
    { label: "Saves (hearts)", value: count(Array.from(st.values()).reduce((s, v) => s + v.favs, 0)) },
    { label: "Shops with items on sale", value: count(new Set(rows.filter((r) => r.live).map((r) => r.owner)).size) },
    { label: "Orders", value: count(orders.size) },
    ...(byStatus.size ? [{ label: "Orders by status", value: Array.from(byStatus).sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s} ${count(n)}`).join(", ") }] : []),
  ] }), owners);
}

async function academy(db: Firestore, now: number): Promise<ProductStats> {
  const [snap, certs] = await Promise.all([
    db.collection("courses").select("title", "slug", "ownerUid", "ownerUsername", "ownerName", "status", "free", "createdAt", "viewCount", "enrolCount", "lessonCount").get(),
    kount(db, "certificates").catch(() => 0),
  ]);
  const docs = snap.docs;
  const rows: StatRow[] = docs.map((d) => {
    const x = d.data();
    const pub = x.status === "published";
    return { id: d.id, title: str(x.title), at: at(x, "createdAt"), live: pub, status: pub ? (x.free === false ? "Published, paid" : "Published, free") : "Draft",
      owner: str(x.ownerUid), by: handle(x.ownerUsername, x.ownerName), score: num(x.viewCount), href: x.slug ? `/academy/${x.slug}` : "" };
  });
  return summarise("academy", rows, now, { extra: [
    { label: "Learners enrolled, in all", value: count(sum(docs, "enrolCount")) },
    { label: "Lessons in published courses", value: count(sum(docs.filter((d) => d.get("status") === "published"), "lessonCount")) },
    { label: "Certificates issued", value: count(certs) },
  ] });
}

async function sounds(db: Firestore, now: number): Promise<ProductStats> {
  const since = lastDays(now)[0];
  const [artistSongs, totals, plays, artists] = await Promise.all([
    db.collection("sounds").select("title", "artist", "ownerUid", "ownerUsername", "status", "createdAt").get(),
    db.collection("songTotals").select("total", "posts", "moments").get(),
    db.collection("songPlays").where("day", ">=", since).select("day", "total").get(),
    kount(db, "soundArtists").catch(() => 0),
  ]);
  const t = new Map<string, { get(field: string): unknown }>(totals.docs.map((d) => [d.id, d]));
  const label: Record<string, string> = { approved: "Artist song, live", pending: "Artist song, waiting for review", rejected: "Artist song, not approved", removed: "Artist song, taken down" };
  const rows: StatRow[] = [
    ...SONGS.map((s) => ({ id: s.id, title: s.title, at: 0, live: true, status: "House song", owner: s.ownerUsername, by: `@${s.ownerUsername}`, score: num(t.get(s.id)?.get("total")), href: `/sounds/${s.id}` })),
    ...artistSongs.docs.map((d) => {
      const x = d.data();
      return { id: d.id, title: `${str(x.title)}${x.artist ? ` · ${str(x.artist)}` : ""}`, at: at(x, "createdAt"), live: x.status === "approved", status: label[str(x.status)] ?? (str(x.status) || "Unknown"),
        owner: str(x.ownerUid), by: handle(x.ownerUsername), score: num(t.get(d.id)?.get("total")), href: x.status === "approved" ? `/sounds/${d.id}` : "" };
    }),
  ];
  const daily = dailyFrom(plays.docs.map((d) => ({ day: str(d.get("day")), n: num(d.get("total")) })), now);
  const plays7 = daily.slice(-7).reduce((s, d) => s + d.n, 0), plays30 = daily.reduce((s, d) => s + d.n, 0);
  return summarise("sounds", rows, now, { daily, extra: [
    { label: "Plays in the last 7 days", value: count(plays7) },
    { label: "Plays in the last 30 days", value: count(plays30) },
    { label: "Posts and moments using a song", value: `${plural(sum(totals.docs, "posts"), "post", "posts")} and ${plural(sum(totals.docs, "moments"), "moment", "moments")}` },
    { label: "Artist applications", value: count(artists) },
  ] });
}

const GATHER: Record<ContentProductKey, (db: Firestore, now: number) => Promise<ProductStats>> = { journals, drama, clockit, cube, lives, events, market, academy, sounds };

export async function gatherContentStats(db: Firestore, key: ContentProductKey, now = Date.now()): Promise<ProductStats> {
  return GATHER[key](db, now);
}

// A product's numbers as last counted (at most an hour old), or counted now with fresh.
export async function storedContentStats(db: Firestore, key: ContentProductKey, fresh = false): Promise<{ data: ProductStats; asOf: string }> {
  return storedSnapshot(db, `content_${key}`, CONTENT_STATS_MAX_AGE_MS, () => gatherContentStats(db, key), { fresh });
}

