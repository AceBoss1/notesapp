import type { DocumentData, Firestore, Query } from "firebase-admin/firestore";
import { MediaError, relationOf, toView, type MediaDeps } from "./media-server";
import { clockitPinOf, mediaPageVisible, mediaVisible, type MediaPostDoc, type Relation } from "./media-rules";
import { hearsOnlyFromFollowed, keptOffLists } from "./young";
import { visibilityOf, canViewList, type FollowPage, type ListedPerson } from "./social-graph";
import { FollowError, listFollows, visibilityFor, whoIs } from "./follows-server";
import { replaysFor } from "./media-replays";
import { receivedGifts } from "./gift-earnings-server";
import { platformLinks } from "./platform-links-server";
import type { PlatformLink } from "./platform-links";
import { viewTotals } from "./view-totals-server";
import {
  A_FAN, FRIENDS_SCAN, friendsOf, giftKinds, giftTotal, gifterShown, mostGifted, orderVideos, sumLikes, weekWindows,
  type GiftKind, type GiftedClockit,
} from "./clockit-profile";

// 👌 ClockIt-Na profiles on the server (lib/clockit-profile.ts has the rules, docs/CLOCKIT.md the plan). Everything is read with the same
// checks as the rest of Media and #NotesApp profiles, nothing new:
// - the creator's videos: mediaPageVisible and mediaVisible (teen mode: mutual followers only; blocks either way; a post's audience), as
//   on their Media and ClockIt-Na's creator feed (lib/clockit-server.ts);
// - followers and following: lib/follows-server.ts listFollows (both sides must have lists switched on; your own always);
// - gifts: lib/gift-earnings-server.ts receivedGifts (a member kept off lists shows them only to themselves and people they follow), with
//   the money left out;
// - the fans leaderboard isn't here: the page reads the Top fans board itself (/api/fans/board, lib/fans-server.ts fanBoard).
type Person = { uid: string; username: string };

const isClockit = (p: MediaPostDoc | undefined): p is MediaPostDoc => !!p && p.kind === "video" && p.status === "ready" && !!p.video;

export type ProfileTile = {
  id: string; cover: string; durationSec: number; viewCount: number; likes: number; caption: string;
  pinned: boolean; pinnedAt?: string; createdAt: string; audience: string; highlight: boolean;
  username?: string; avatar?: string; // on Remixes: whose remix it is
  remixKind?: string;
};
export type LiveTile = { id: string; kind: "replay" | "highlight"; title: string; poster: string; durationSec: number; href: string; createdAt: string };
export type SoundTile = { id: string; title: string; cover: string; uses: number; durationSec: number };
export type ClockitAnalytics = {
  days: number;
  views: { now: number; before: number }; // first views by signed-in members, on your newest ClockIts
  followers: { now: number; before: number }; // new followers
  giftsKobo: { now: number; before: number }; // your share of gifts (after #NotesApp's commission), anywhere on #NotesApp
};
export type ClockitProfile = {
  owner: { uid: string; username: string; displayName: string; avatar: string; bio: string; isOrg: boolean };
  self: boolean;
  signedIn: boolean;
  visible: boolean; // false: a teen's profile for someone they don't follow back, or a block: only the details and Follow
  lists: boolean; // their followers and following lists are public (or they're yours)
  rel: { youFollow: boolean; followsYou: boolean };
  counts: { followers: number; following: number | null; likes: number; clockits: number; views: number | null }; // views: on all their ClockIts (lib/view-totals.ts); null when not visible
  videos: ProfileTile[]; // pinned first, then the newest
  lives: LiveTile[];
  remixes: ProfileTile[];
  sounds: SoundTile[];
  gifts: { kinds: GiftKind[]; total: number } | null; // null: kept from this viewer (teen mode)
  analytics?: ClockitAnalytics; // your own profile only
  // Their other #NotesApp profiles (lib/platform-links.ts): the #NotesApp profile always; their NotesCube channel and NotesDrama profile
  // once there's something there, and only when this profile is visible to the viewer.
  platforms: PlatformLink[];
};

const tileOf = (id: string, p: MediaPostDoc, viewerUid: string | null, deps: Pick<MediaDeps, "publicUrl">): ProfileTile => {
  const v = toView(id, p, viewerUid, deps);
  return {
    id, cover: v.cover, durationSec: v.video?.durationSec ?? 0, viewCount: v.viewCount, likes: v.reactionsCount, caption: (v.title || v.caption).slice(0, 120),
    ...((pin) => ({ pinned: pin.on, ...(pin.at ? { pinnedAt: pin.at } : {}) }))(clockitPinOf(p)), createdAt: p.createdAt, audience: p.audience, highlight: !!p.fullLive?.cubeVideoId,
  };
};

async function ownerByUsername(db: Firestore, raw: string) {
  const name = String(raw ?? "").replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9._-]{1,40}$/.test(name)) return null;
  const uid = String((await db.doc(`usernames/${name}`).get()).data()?.uid ?? "");
  const u = uid ? (await db.doc(`users/${uid}`).get()).data() : undefined;
  if (!u || u.suspended === true) return null;
  return { uid, username: String(u.username ?? name), u };
}

// The profile: the creator, the counts, and every tab's tiles (a creator's ClockIts are one query, as on their Media).
export async function clockitProfile(db: Firestore, viewer: Person | null, username: string, deps: Pick<MediaDeps, "publicUrl">, now = new Date()): Promise<ClockitProfile> {
  const found = await ownerByUsername(db, username);
  if (!found) throw new MediaError(404, "Profile not found.");
  const { uid, u } = found;
  const owner = { uid, username: found.username };
  const rel: Relation = await relationOf(db, viewer, owner, now);
  const self = rel.self;
  const vis = visibilityOf(u);
  const visible = mediaPageVisible(u, rel);
  const [followers, following] = await Promise.all([
    db.collection("follows").where("username", "==", owner.username).count().get().then((s) => s.data().count),
    self || vis.showLists ? db.collection("follows").where("followerUid", "==", uid).count().get().then((s) => s.data().count) : Promise.resolve(null),
  ]);
  const base: ClockitProfile = {
    owner: { ...owner, displayName: String(u.displayName ?? owner.username), avatar: String(u.avatar ?? ""), bio: String(u.bio ?? "").slice(0, 400), isOrg: u.accountKind === "organisation" },
    self, signedIn: rel.signedIn, visible, lists: self || vis.showLists,
    rel: { youFollow: !self && rel.viewerFollows, followsYou: !self && rel.followsViewer },
    counts: { followers, following, likes: 0, clockits: 0, views: null },
    videos: [], lives: [], remixes: [], sounds: [], gifts: null, platforms: [],
  };
  if (!visible) {
    base.platforms = await platformLinks(db, { uid, username: owner.username, u }, rel, "clockit");
    return base;
  }

  const viewerUid = viewer?.uid ?? null;
  const [mine, replays, remixSnap, soundSnap, gifts, platforms, seen] = await Promise.all([
    db.collection("mediaPosts").where("ownerUid", "==", uid).get(),
    replaysFor(db, uid).catch(() => []),
    db.collection("mediaPosts").where("remixOf.ownerUid", "==", uid).limit(200).get(),
    db.collection("sounds").where("ownerUid", "==", uid).get(),
    /^[a-z0-9_-]{2,30}$/.test(owner.username) ? receivedGifts(db, viewer, owner.username, now).catch(() => null) : Promise.resolve(null),
    platformLinks(db, { uid, username: owner.username, u }, rel, "clockit"),
    viewTotals(db, uid, now),
  ]);
  base.platforms = platforms;

  // Their ClockIts: ready videos this viewer may see (yours: all of them, with who each is for).
  const docs = mine.docs.map((d) => ({ id: d.id, p: d.data() as MediaPostDoc }))
    .filter((x) => isClockit(x.p) && mediaVisible({ owner: u, audience: x.p.audience, status: x.p.status, rel }));
  const videos = orderVideos(docs.map((x) => tileOf(x.id, x.p, viewerUid, deps)));
  base.videos = videos;
  base.counts.likes = sumLikes(videos);
  base.counts.clockits = videos.length;
  base.counts.views = seen ? seen.parts.clockit : null;

  // Lives: their listed replays (as on their Media) and the highlights of their lives that came to ClockIt-Na.
  base.lives = [
    ...replays.map((r) => ({ id: r.id, kind: "replay" as const, title: r.title, poster: r.poster, durationSec: r.durationSec, href: r.href, createdAt: r.createdAt })),
    ...videos.filter((v) => v.highlight).map((v) => ({ id: v.id, kind: "highlight" as const, title: v.caption || "Highlight", poster: v.cover, durationSec: v.durationSec, href: "", createdAt: v.createdAt })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  // Remixes of their ClockIts by others, with the Remixes feed's checks (a public feed: for everyone, never a teen's, a suspended
  // creator's or someone blocked either way).
  const remixRows = remixSnap.docs.map((d) => ({ id: d.id, p: d.data() as MediaPostDoc })).filter((x) => isClockit(x.p) && x.p.audience === "everyone" && x.p.ownerUid !== uid);
  const remixers = new Map<string, Record<string, unknown> | null>();
  const need = Array.from(new Set(remixRows.map((x) => x.p.ownerUid)));
  for (let i = 0; i < need.length; i += 100) {
    const snaps = await db.getAll(...need.slice(i, i + 100).map((x) => db.doc(`users/${x}`)));
    snaps.forEach((s) => remixers.set(s.id, (s.data() as Record<string, unknown> | undefined) ?? null));
  }
  const remixes: ProfileTile[] = [];
  for (const x of remixRows.sort((a, b) => b.p.createdAt.localeCompare(a.p.createdAt))) {
    const ru = remixers.get(x.p.ownerUid);
    if (!ru || ru.suspended === true || hearsOnlyFromFollowed(ru)) continue;
    const rr = await relationOf(db, viewer, { uid: x.p.ownerUid, username: x.p.ownerUsername }, now);
    if (rr.blocked) continue;
    remixes.push({ ...tileOf(x.id, x.p, viewerUid, deps), username: String(ru.username ?? x.p.ownerUsername), avatar: String(ru.avatar ?? ""), ...(x.p.remixOf?.kind ? { remixKind: x.p.remixOf.kind } : {}) });
    if (remixes.length >= 60) break;
  }
  base.remixes = remixes;

  // Sounds: their Original sounds in NotesApp Sounds (lib/original-sounds.ts), the most used first.
  const originals = soundSnap.docs.map((d) => ({ id: d.id, s: d.data() })).filter((x) => x.s.origin === "original" && x.s.status === "approved");
  const totals = originals.length ? await db.getAll(...originals.map((x) => db.doc(`songTotals/${x.id}`))) : [];
  const uses = new Map(totals.map((t) => [t.id, Number(t.data()?.posts ?? 0) + Number(t.data()?.moments ?? 0)]));
  base.sounds = originals
    .map((x) => ({ id: x.id, title: String(x.s.title ?? "Original sound"), cover: x.s.coverKey ? deps.publicUrl(String(x.s.coverKey)) : "", uses: uses.get(x.id) ?? 0, durationSec: Number(x.s.durationSec ?? 0) }))
    .sort((a, b) => b.uses - a.uses || a.title.localeCompare(b.title));

  // Gifts: the kinds and how many of each (no money here).
  if (gifts) {
    const kinds = giftKinds([...gifts.rows, ...gifts.archived.rows]);
    base.gifts = { kinds, total: giftTotal(kinds) };
  }

  if (self) base.analytics = await clockitAnalytics(db, owner, docs.map((x) => x.id), now);
  return base;
}

// Your last 7 days against the 7 before: views on your newest ClockIts, new followers and gifts earned. Only for you.
const ANALYTICS_POSTS = 50;
export async function clockitAnalytics(db: Firestore, me: Person, postIds: string[], now = new Date()): Promise<ClockitAnalytics> {
  const w = weekWindows(now);
  const ids = postIds.slice(0, ANALYTICS_POSTS);
  const counts = (q: Query) => q.count().get().then((s) => s.data().count);
  const views = await Promise.all(ids.map(async (id) => {
    const col = db.collection(`mediaPosts/${id}/views`);
    const [a, b] = await Promise.all([counts(col.where("at", ">=", w.from)), counts(col.where("at", ">=", w.before).where("at", "<", w.from))]);
    return { a, b };
  }));
  const fol = db.collection("follows").where("username", "==", me.username);
  const [fNow, fBefore, ledger] = await Promise.all([
    counts(fol.where("followedAt", ">=", w.from)),
    counts(fol.where("followedAt", ">=", w.before).where("followedAt", "<", w.from)),
    db.collection("ledger").where("publisherUid", "==", me.uid).where("createdAt", ">=", w.before).get(),
  ]);
  let gNow = 0, gBefore = 0;
  for (const d of ledger.docs) {
    const l = d.data();
    if (l.kind !== "gift" || l.status === "refunded") continue;
    const at = String(l.createdAt ?? "");
    if (at >= w.from) gNow += Number(l.netKobo) || 0; else gBefore += Number(l.netKobo) || 0;
  }
  return {
    days: 7,
    views: { now: views.reduce((n, v) => n + v.a, 0), before: views.reduce((n, v) => n + v.b, 0) },
    followers: { now: fNow, before: fBefore },
    giftsKobo: { now: gNow, before: gBefore },
  };
}

// ── Gifts the creator has been sent (the Gifts list) ──
export type GiftSender = { name: string; username?: string; avatar?: string; animId?: string; giftName: string; quantity: number; at: string; where: "clockit" | "live" | "profile" | "other"; mediaId?: string; caption?: string };
export type ClockitGifts = {
  owner: { uid: string; username: string; displayName: string };
  kinds: GiftKind[]; total: number;
  topClockits: (GiftedClockit & { cover: string; caption: string })[];
  recent: GiftSender[];
};
const RECENT_GIFTS = 15;
const GIFT_SCAN = 500; // gifts on ClockIts read to find the most gifted ones
export async function clockitGifts(db: Firestore, viewer: Person | null, username: string, deps: Pick<MediaDeps, "publicUrl">, now = new Date()): Promise<ClockitGifts | null> {
  const found = await ownerByUsername(db, username);
  if (!found || !/^[a-z0-9_-]{2,30}$/.test(found.username)) return null;
  const { uid, u } = found;
  const rel = await relationOf(db, viewer, { uid, username: found.username }, now);
  if (!mediaPageVisible(u, rel)) return null;
  const view = await receivedGifts(db, viewer, found.username, now); // the teen-mode rule lives there
  if (!view) return null;
  const kinds = giftKinds([...view.rows, ...view.archived.rows]);
  const [recentSnap, onClockits] = await Promise.all([
    db.collection("gifts").where("toUid", "==", uid).orderBy("createdAt", "desc").limit(RECENT_GIFTS).get(),
    db.collection("gifts").where("toUid", "==", uid).where("context", "==", "media").limit(GIFT_SCAN).get(),
  ]);

  // The most gifted ClockIts this viewer may see.
  const top = mostGifted(onClockits.docs.map((d) => d.data() as { mediaId?: string; animId?: string; quantity?: number }), 6);
  const posts = top.length ? await db.getAll(...top.map((t) => db.doc(`mediaPosts/${t.id}`))) : [];
  const topClockits: ClockitGifts["topClockits"] = [];
  posts.forEach((s, i) => {
    const p = s.data() as MediaPostDoc | undefined;
    if (!isClockit(p) || p.ownerUid !== uid || !mediaVisible({ owner: u, audience: p.audience, status: p.status, rel })) return;
    const t = tileOf(s.id, p, viewer?.uid ?? null, deps);
    if (topClockits.length < 3) topClockits.push({ ...top[i], cover: t.cover, caption: t.caption });
  });

  // The latest gifters: "A fan" for anonymous gifts and for members kept off lists whom the viewer doesn't follow.
  const rows = recentSnap.docs.map((d) => d.data());
  const captions = new Map<string, string>();
  const mediaIds = Array.from(new Set(rows.map((r) => String(r.mediaId ?? "")).filter(Boolean)));
  if (mediaIds.length) {
    (await db.getAll(...mediaIds.map((m) => db.doc(`mediaPosts/${m}`)))).forEach((s) => {
      const p = s.data() as MediaPostDoc | undefined;
      if (p && p.ownerUid === uid && mediaVisible({ owner: u, audience: p.audience, status: p.status, rel })) captions.set(s.id, String(p.title || p.caption || "").slice(0, 80));
    });
  }
  const recent = await giftSenders(db, viewer, rows, captions);
  return { owner: { uid, username: found.username, displayName: String(u.displayName || found.username) }, kinds, total: giftTotal(kinds), topClockits, recent };
}

// Gifts (rows of gifts/{ref}) as a public list shows who sent them: "A fan" for anonymous gifts, and for members kept off lists (teen
// mode) whom the viewer doesn't follow. No money. captions: the visible ClockIts' captions by id. Shared with NotesDrama's profile
// (lib/drama-profile-server.ts).
export async function giftSenders(db: Firestore, viewer: Person | null, rows: DocumentData[], captions: Map<string, string> = new Map()): Promise<GiftSender[]> {
  const senders = Array.from(new Set(rows.map((r) => String(r.fromUid ?? "")).filter(Boolean)));
  const users = senders.length ? await db.getAll(...senders.map((s) => db.doc(`users/${s}`))) : [];
  const byUid = new Map(users.map((s) => [s.id, s.data()]));
  const follows = viewer?.username && senders.length ? await db.getAll(...senders.map((s) => db.doc(`follows/${viewer.uid}_${String(byUid.get(s)?.username ?? "-")}`))) : [];
  const followed = new Set(follows.filter((f) => f.exists).map((f) => f.id.slice(viewer!.uid.length + 1)));
  return rows.map((r) => {
    const su = byUid.get(String(r.fromUid ?? ""));
    const shown = !!su && su.suspended !== true && gifterShown({ anonymous: r.anonymous === true, keptOff: keptOffLists(su), viewerFollows: followed.has(String(su.username ?? "")), self: viewer?.uid === r.fromUid });
    const where: GiftSender["where"] = r.context === "media" ? "clockit" : r.context === "live" || r.liveId ? "live" : r.context === "profile" ? "profile" : "other";
    const caption = r.mediaId ? captions.get(String(r.mediaId)) : undefined;
    return {
      name: shown ? String(su!.displayName || su!.username) : A_FAN,
      ...(shown ? { username: String(su!.username ?? ""), avatar: String(su!.avatar ?? "") } : {}),
      ...(r.animId ? { animId: String(r.animId) } : {}), giftName: String(r.animName || (r.animId ? r.animId : "A gift")), quantity: Number(r.quantity) || 1,
      at: String(r.createdAt ?? ""), where, ...(caption !== undefined ? { mediaId: String(r.mediaId), caption } : {}),
    };
  });
}

// ── Followers, following and friends, each row with Follow / Follow back ──
export type PersonRow = ListedPerson & { you: boolean; youFollow: boolean; followsYou: boolean };
export type PeoplePage = { people: PersonRow[]; next: string | null; total: number | null; capped?: boolean };

// Whether the viewer follows each person, and each follows the viewer.
async function withRelations(db: Firestore, viewer: Person, people: ListedPerson[]): Promise<PersonRow[]> {
  if (!people.length) return [];
  const claims = await db.getAll(...people.map((p) => db.doc(`usernames/${p.username}`)));
  const uids = claims.map((c) => String(c.data()?.uid ?? ""));
  const refs = people.flatMap((p, i) => [db.doc(`follows/${viewer.uid}_${p.username}`), db.doc(`follows/${uids[i] || "-"}_${viewer.username || "-"}`)]);
  const snaps = await db.getAll(...refs);
  return people.map((p, i) => ({
    ...p, you: p.username === viewer.username,
    youFollow: snaps[i * 2].exists, followsYou: !!uids[i] && !!viewer.username && snaps[i * 2 + 1].exists,
  }));
}

export async function clockitPeople(db: Firestore, viewer: Person, username: string, list: "followers" | "following" | "friends", after: string | null): Promise<PeoplePage> {
  if (list !== "friends") {
    const page: FollowPage = await listFollows(db, viewer.uid, list, username, after);
    return { people: await withRelations(db, viewer, page.people), next: page.next, total: page.total };
  }
  // Friends: of the first FRIENDS_SCAN accounts they follow, the ones who follow them back. The same privacy as the lists.
  const target = await whoIs(db, username);
  if (!target || !target.uid) throw new FollowError(404, "We couldn't find that account.");
  const me = await visibilityFor(db, viewer.uid);
  const decision = canViewList({ self: target.uid === viewer.uid, viewerShowLists: me.vis.showLists, targetShowLists: target.vis.showLists });
  if (!decision.ok) {
    throw new FollowError(403, decision.reason === "viewer-off"
      ? "You have your own lists switched off, so you can't see other people's. Turn them on in your message settings to see them."
      : `@${target.username} keeps their followers and following private.`, decision.reason);
  }
  const snap = await db.collection("follows").where("followerUid", "==", target.uid).limit(FRIENDS_SCAN + 1).get();
  const names = snap.docs.slice(0, FRIENDS_SCAN).map((d) => String(d.data().username ?? "")).filter(Boolean);
  if (!names.length) return { people: [], next: null, total: 0 };
  const claims = await db.getAll(...names.map((n) => db.doc(`usernames/${n}`)));
  const uids = claims.map((c) => String(c.data()?.uid ?? ""));
  const back = await db.getAll(...names.map((_, i) => db.doc(`follows/${uids[i] || "-"}_${target.username}`)));
  const backSet = new Set(names.filter((_, i) => !!uids[i] && back[i].exists));
  const users = await db.getAll(...names.filter((n) => backSet.has(n)).map((n) => db.doc(`users/${uids[names.indexOf(n)]}`)));
  const people: ListedPerson[] = users.map((s) => s.data()).filter((x): x is DocumentData => !!x && x.suspended !== true && !!x.username)
    .map((x) => ({ username: String(x.username), displayName: String(x.displayName ?? "Member"), avatar: String(x.avatar ?? ""), isOrg: x.accountKind === "organisation", channel: false }));
  const friends = friendsOf(people, backSet);
  return { people: await withRelations(db, viewer, friends), next: null, total: friends.length, ...(snap.docs.length > FRIENDS_SCAN ? { capped: true } : {}) };
}
