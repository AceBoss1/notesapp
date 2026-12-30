import type { Firestore, Query } from "firebase-admin/firestore";
import { ttlCacheBy } from "./ttl-cache";
import { getAdminDb } from "./firebase-admin";
import { MEDIA_LIVE, streamPoster, type MediaPostDoc } from "./media-rules";
import { clockitHref } from "./clockit";
import { ACADEMY_LIVE } from "./courses";
import { getAcademy } from "./courses-server";
import { getMarket } from "./shop-directory";
import { isDiscoverable, type Community } from "./community";
import { isListedEvent, nextOccurrence, type EventDoc } from "./events";
import { placeKey, whereLine } from "./event-kit";
import type { LiveEventDoc } from "./live-tickets";
import { keptOffLists } from "./young";
import { r2PublicUrl } from "./r2";
import { WORK_LINE, roleText, workPostHref } from "./work-posts";
import { WORK_POSTS, viewWorkPost, type WorkPostDoc } from "./work-posts-server";
import {
  MIX_PER_KIND, cubeTopics, cutPage, dramaTopics, eventTopics, hashtagTopics, placeTopics,
  type MixItem, type MixPage, type MixSource,
} from "./feed-mix";

// The mixed feed's pages (lib/feed-mix.ts, /api/public/feed). Public posts only, the same for every reader, so one page serves
// everyone from the cache and the CDN; the reader's interests and follows are applied in their browser. Journals aren't here: the
// feed already has them all (/api/public/notes).
//
// What each kind shows, with the same checks as its own public lists:
//   NotesDrama   dramaSeries, published                          (index status + publishedAt, firestore.indexes.json)
//   ClockIt-Na   mediaPosts, ready videos for everyone            (index kind + status + createdAt)
//   Media        mediaPosts, ready picture posts for everyone     (the same index)
//   NotesCube    cubeVideos, public and published, not 18+, never a young owner's (index visibility + status + publishedAt)
//   Notes Live   liveEvents, scheduled or on now                  (one field: createdAt)
//   Events       events, public, listed and still to come         (one field: createdAt)
//   Work         workPosts, ready                               (index status + createdAt)
//   Market       storeItems on sale (lib/shop-directory.ts getMarket, kept a minute)
//   Academy      published courses (lib/courses-server.ts getAcademy, kept a minute)
// Creators who are suspended, in teen mode or kept off lists are left out, as on ClockIt-Na's public feeds.

type Owner = { username: string; name: string; avatar: string; isOrg: boolean; hidden: boolean };
const OWNER_TTL = 10 * 60_000;
const owners = new Map<string, { at: number; o: Owner }>();
async function ownersOf(db: Firestore, uids: string[], now = Date.now()): Promise<Map<string, Owner>> {
  if (owners.size > 5000) owners.clear();
  const want = Array.from(new Set(uids.filter(Boolean)));
  const missing = want.filter((u) => { const c = owners.get(u); return !c || now - c.at > OWNER_TTL; });
  for (let i = 0; i < missing.length; i += 100) {
    const docs = await db.getAll(...missing.slice(i, i + 100).map((u) => db.doc(`users/${u}`)));
    for (const d of docs) {
      const u = d.data() ?? {};
      owners.set(d.id, { at: now, o: {
        username: String(u.username ?? ""), name: String(u.displayName || u.username || ""), avatar: String(u.avatar ?? ""),
        isOrg: u.accountKind === "organisation",
        hidden: !d.exists || u.suspended === true || u.kid === true || keptOffLists(u),
      } });
    }
  }
  const out = new Map<string, Owner>();
  for (const u of want) { const c = owners.get(u); if (c) out.set(u, c.o); }
  return out;
}

const naira = (kobo: number) => (kobo > 0 ? `₦${Math.round(kobo / 100).toLocaleString("en-NG")}` : "Free");
const minutes = (sec: number | undefined) => (sec && sec > 0 ? `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}` : "");
const before = (q: Query, field: string, b: string | null) => (b ? q.where(field, "<", b) : q);
// A queried kind: its docs, whether it came back full, and the oldest time it read.
async function read(q: Query, field: string, b: string | null) {
  const snap = await before(q, field, b).orderBy(field, "desc").limit(MIX_PER_KIND).get();
  const docs = snap.docs.map((d) => ({ id: d.id, x: d.data() }));
  return { docs, full: docs.length === MIX_PER_KIND, oldest: docs.length ? String(docs[docs.length - 1].x[field] ?? "") : undefined };
}

async function dramas(db: Firestore, b: string | null): Promise<MixSource> {
  const r = await read(db.collection("dramaSeries").where("status", "==", "published"), "publishedAt", b);
  const who = await ownersOf(db, r.docs.map((d) => String(d.x.ownerUid ?? "")));
  const items: MixItem[] = [];
  for (const { id, x } of r.docs) {
    const o = who.get(String(x.ownerUid ?? ""));
    if (!o || o.hidden || !x.publishedAt) continue;
    if (typeof x.seasonOf === "string" && x.seasonOf) continue; // a later season shows under its Season 1 (lib/drama-server.ts seasonsOf)
    const eps = Array.isArray(x.episodes) ? x.episodes.length : 0;
    items.push({
      id: `drama:${id}`, kind: "drama", at: String(x.publishedAt), title: String(x.title ?? ""), text: String(x.logline ?? ""), cover: String(x.cover ?? ""),
      href: `/drama/${id}`, meta: eps ? `${eps} episode${eps === 1 ? "" : "s"}` : "", ownerUsername: o.username, ownerName: String(x.ownerName || o.name),
      ownerAvatar: o.avatar, ownerIsOrg: o.isOrg, topics: dramaTopics(String(x.genre ?? "")), views: Number(x.views ?? 0),
    });
  }
  return { items, full: r.full, oldest: r.oldest };
}

async function media(db: Firestore, kind: "video" | "pictures", b: string | null): Promise<MixSource> {
  const r = await read(db.collection("mediaPosts").where("kind", "==", kind).where("status", "==", "ready"), "createdAt", b);
  const rows = r.docs.map((d) => ({ id: d.id, p: d.x as MediaPostDoc })).filter(({ p }) => p.audience === "everyone");
  const who = await ownersOf(db, rows.map(({ p }) => p.ownerUid));
  const items: MixItem[] = [];
  for (const { id, p } of rows) {
    const o = who.get(p.ownerUid);
    if (!o || o.hidden) continue;
    const pictures = (p.pictures ?? []).filter((x) => x.marked !== false);
    if (kind === "video" ? !p.video : !pictures.length) continue;
    const base = { at: p.createdAt, text: "", ownerUsername: p.ownerUsername, ownerName: o.name, ownerAvatar: o.avatar, ownerIsOrg: o.isOrg, topics: hashtagTopics(p.caption), views: Number(p.viewCount ?? 0) };
    items.push(kind === "video"
      ? { ...base, ...(p.fullLive ? { text: "A live's highlight. The full live is on NotesCube." } : {}), id: `clockit:${id}`, kind: "clockit", title: p.caption, cover: streamPoster(p.video!.streamUid), href: clockitHref({ start: id }), meta: minutes(p.video!.durationSec) }
      : { ...base, id: `pictures:${id}`, kind: "pictures", title: p.caption, cover: r2PublicUrl(pictures[0].key), href: `/u/${p.ownerUsername}/media`, meta: pictures.length > 1 ? `${pictures.length} pictures` : "" });
  }
  return { items, full: r.full, oldest: r.oldest };
}

async function cube(db: Firestore, b: string | null): Promise<MixSource> {
  const r = await read(db.collection("cubeVideos").where("visibility", "==", "public").where("status", "==", "ready"), "publishedAt", b);
  const rows = r.docs.filter(({ x }) => !!x.publishedAt && x.young !== true && x.ageRestricted !== true);
  const who = await ownersOf(db, rows.map(({ x }) => String(x.channelUid ?? "")));
  const items: MixItem[] = [];
  for (const { id, x } of rows) {
    const o = who.get(String(x.channelUid ?? ""));
    if (!o || o.hidden) continue;
    items.push({
      id: `cube:${id}`, kind: "cube", at: String(x.publishedAt), title: String(x.title ?? ""), text: "",
      cover: String(x.thumbnail || (x.streamUid ? streamPoster(String(x.streamUid)) : "")), href: `/cube/watch/${id}`,
      meta: x.kind === "audio" ? `Audio · ${minutes(x.durationSec)}`.replace(/ · $/, "") : minutes(x.durationSec),
      ownerUsername: String(x.channelUsername || o.username), ownerName: String(x.channelName || o.name), ownerAvatar: o.avatar, ownerIsOrg: o.isOrg,
      topics: cubeTopics(String(x.category ?? ""), Array.isArray(x.tags) ? x.tags.map(String) : []), views: Number(x.views ?? 0),
    });
  }
  return { items, full: r.full, oldest: r.oldest };
}

async function lives(db: Firestore, b: string | null, now: Date): Promise<MixSource> {
  const r = await read(db.collection("liveEvents"), "createdAt", b);
  const rows = r.docs.map((d) => ({ id: d.id, e: d.x as LiveEventDoc }))
    .filter(({ e }) => e.status === "live" || (e.status === "scheduled" && Date.parse(e.startsAt) > now.getTime() - 6 * 3_600_000));
  const who = await ownersOf(db, rows.map(({ e }) => e.hostUid));
  const items: MixItem[] = [];
  for (const { id, e } of rows) {
    const o = who.get(e.hostUid);
    if (!o || o.hidden) continue;
    const when = new Date(e.startsAt).toLocaleString("en-NG", { timeZone: "Africa/Lagos", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
    items.push({
      id: `live:${id}`, kind: "live", at: e.createdAt, title: e.title, text: String(e.description ?? "").slice(0, 200), cover: e.poster ?? "", href: `/lives/${id}`,
      meta: e.status === "live" ? "Live now" : when, ownerUsername: e.hostUsername, ownerName: e.hostName || o.name, ownerAvatar: e.hostAvatar || o.avatar,
      ownerIsOrg: o.isOrg, topics: hashtagTopics(`${e.title} ${e.description ?? ""}`), views: 0,
    });
  }
  return { items, full: r.full, oldest: r.oldest };
}

async function events(db: Firestore, b: string | null, now: Date): Promise<MixSource> {
  const r = await read(db.collection("events"), "createdAt", b);
  const rows = r.docs.map((d) => ({ id: d.id, e: d.x as EventDoc })).filter(({ e }) => e.visibility === "public" && !e.cancelled);
  const cids = Array.from(new Set(rows.map(({ e }) => e.cid).filter((c): c is string => !!c)));
  const comms = cids.length ? await db.getAll(...cids.map((c) => db.doc(`communities/${c}`))) : [];
  const findable = new Set(comms.filter((c) => c.exists && isDiscoverable(c.data() as Community)).map((c) => c.id));
  const who = await ownersOf(db, rows.map(({ e }) => e.hostUid));
  const items: MixItem[] = [];
  for (const { id, e } of rows) {
    if (!isListedEvent(e, now, !!e.cid && findable.has(e.cid))) continue;
    const o = who.get(e.hostUid);
    if (!o || (o.hidden && !e.cid)) continue;
    const next = nextOccurrence(e, now);
    const w = { format: e.format ?? (e.place && e.liveUrl ? "hybrid" : e.liveUrl ? "online" : "in_person"), place: e.place, city: e.city, state: e.state, online: e.online ?? (e.liveUrl ? "link" : ""), link: e.liveUrl } as const;
    const where = placeKey(w);
    const day = next ? next.start.toLocaleString("en-NG", { timeZone: "Africa/Lagos", weekday: "short", day: "numeric", month: "short" }) : "";
    items.push({
      id: `event:${id}`, kind: "event", at: e.createdAt, title: e.title, text: String(e.description ?? "").slice(0, 200), cover: e.cover ?? "", href: `/events/${id}`,
      meta: [day, whereLine(w)].filter(Boolean).join(" · "), ownerUsername: e.cid ? "" : e.hostUsername, ownerName: e.cid ? e.communityName ?? e.hostName : e.hostName || o.name,
      ownerAvatar: e.cid ? "" : o.avatar, ownerIsOrg: !!e.cid || o.isOrg,
      topics: Array.from(new Set([...eventTopics(e.category), ...placeTopics({ region: where.region, city: where.city, state: e.state })])), views: 0,
    });
  }
  return { items, full: r.full, oldest: r.oldest };
}

// New-job posts (lib/work-posts.ts): always about careers, and whatever the member's #hashtags say.
async function workNews(db: Firestore, b: string | null): Promise<MixSource> {
  const r = await read(db.collection(WORK_POSTS).where("status", "==", "ready"), "createdAt", b);
  const rows = r.docs.map((d) => ({ id: d.id, p: d.x as WorkPostDoc }));
  const who = await ownersOf(db, rows.map(({ p }) => p.ownerUid));
  const items = await Promise.all(rows.map(async ({ id, p }): Promise<MixItem | null> => {
    const o = who.get(p.ownerUid);
    if (!o || o.hidden || !o.username) return null;
    const work = await viewWorkPost(db, id, p, { username: o.username, displayName: o.name, avatar: o.avatar });
    return {
      id: `work:${id}`, kind: "work", at: p.createdAt, title: `${o.name} ${WORK_LINE[p.kind]}: ${roleText(p)}`, text: p.words ?? "", cover: "", href: workPostHref(id), meta: "",
      ownerUsername: o.username, ownerName: o.name, ownerAvatar: o.avatar, topics: Array.from(new Set(["careers", ...hashtagTopics(p.words ?? "")])), views: 0, work,
    };
  }));
  return { items: items.filter((i): i is MixItem => !!i), full: r.full, oldest: r.oldest };
}

// Read whole and kept a minute by their own modules: the Market's items on sale and the Academy's courses.
async function market(b: string | null): Promise<MixSource> {
  const { items } = await getMarket();
  const cut = b ? Date.parse(b) : Infinity;
  return { full: false, items: items.filter((i) => (Date.parse(i.createdAt) || 0) < cut).map((i) => ({
    id: `shop:${i.id}`, kind: "shop" as const, at: i.createdAt, title: i.title, text: "", cover: i.image, href: i.href, meta: i.price,
    ownerUsername: i.sellerUsername, ownerName: i.sellerName, ownerAvatar: i.sellerAvatar, ownerIsOrg: i.sellerIsOrg, topics: i.topics, views: i.views,
  })) };
}
async function academy(b: string | null): Promise<MixSource> {
  if (!ACADEMY_LIVE) return { items: [], full: false };
  const cut = b ? Date.parse(b) : Infinity;
  return { full: false, items: (await getAcademy()).filter((c) => (Date.parse(c.publishedAt) || 0) < cut).map((c) => ({
    id: `course:${c.id}`, kind: "course" as const, at: c.publishedAt, title: c.title, text: c.summary, cover: c.cover, href: `/academy/${c.slug}`,
    meta: [naira(c.priceKobo), c.lessonCount ? `${c.lessonCount} lesson${c.lessonCount === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · "),
    ownerUsername: c.ownerUsername, ownerName: c.ownerName, ownerAvatar: c.ownerAvatar, ownerIsOrg: c.isOrg, topics: c.topics, views: c.views,
  })) };
}

// One kind failing (a missing index, a slow read) leaves it out of this page rather than failing the feed.
const safe = (p: Promise<MixSource>): Promise<MixSource> => p.catch((err) => { console.error("feed-mix", err); return { items: [], full: false }; });

export async function mixPage(db: Firestore, b: string | null, now = new Date()): Promise<MixPage> {
  const sources = await Promise.all([
    safe(dramas(db, b)),
    ...(MEDIA_LIVE ? [safe(media(db, "video", b)), safe(media(db, "pictures", b))] : []),
    safe(cube(db, b)), safe(lives(db, b, now)), safe(events(db, b, now)), safe(workNews(db, b)), safe(market(b)), safe(academy(b)),
  ]);
  return cutPage(sources);
}

// Kept five minutes per page, like the journals (/api/public/notes): one read set serves every reader on this server.
export const MIX_TTL_MS = 5 * 60_000;
export const cachedMixPage = ttlCacheBy<string, MixPage>(MIX_TTL_MS, (key) => mixPage(getAdminDb(), key || null), 200);
