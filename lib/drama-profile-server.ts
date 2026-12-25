import type { Firestore, Query } from "firebase-admin/firestore";
import { relationOf } from "./media-server";
import { mediaPageVisible, type Relation } from "./media-rules";
import { hearsOnlyFromFollowed } from "./young";
import { visibilityOf } from "./social-graph";
import { receivedGifts } from "./gift-earnings-server";
import { giftSenders, type GiftSender } from "./clockit-profile-server";
import { giftKinds, giftTotal, type GiftKind } from "./clockit-profile";
import { platformLinks } from "./platform-links-server";
import type { PlatformLink } from "./platform-links";
import { viewTotals } from "./view-totals-server";
import { DramaError, readSeries } from "./drama-server";
import { totalOf, cleanCounts } from "./drama-reactions";
import type { DramaSeries } from "./drama";
import { compareDays, draftSeries, groupShows, latestEpisodes, periodDays, periodStarts, publicSeries, type Compare, type EpisodeRow, type Show } from "./drama-profile";

// NotesDrama creator profiles on the server (lib/drama-profile.ts has the rules). Everything is read with the checks the ClockIt-Na profile
// and #NotesApp profiles already use, nothing new:
// - who may see it: no profile for a suspended member or a child profile (no username); a teen's (or anyone who hears only from people
//   they follow) only for themselves and people they follow back; nothing across a block (lib/media-rules.ts mediaPageVisible);
// - the series: published ones only, for everyone; drafts for their creator alone (on Drafts);
// - followers and following: the counts as on every profile; the lists themselves through lib/follows-server.ts listFollows
//   (lib/clockit-profile-server.ts clockitPeople), with both sides' privacy;
// - gifts: lib/gift-earnings-server.ts receivedGifts (teen mode decided there), kinds and counts with no money; the latest gifters with
//   "A fan" for anonymous gifts (lib/clockit-profile-server.ts giftSenders);
// - the fans leaderboard is the #NotesApp Top fans board (/api/fans/board), read by the page itself.
type Person = { uid: string; username: string };

export type DramaShowSeason = { id: string; season: number; title: string; cover: string; episodes: number };
export type DramaShow = {
  id: string; title: string; logline: string; genre: string; cover: string; episodes: number; views: number; publishedAt: string;
  status: "draft" | "published"; seasons: DramaShowSeason[]; // Season 1 first, when the show has more than one
};
export type DramaWeek = { days: number; views: Compare; plays: Compare; followers: Compare; earnedKobo: Compare };
export type DramaProfile = {
  owner: { uid: string; username: string; displayName: string; avatar: string; bio: string; isOrg: boolean };
  self: boolean;
  signedIn: boolean;
  visible: boolean; // false: a teen's profile for someone they don't follow back, or a block: only the details and Follow
  lists: boolean; // their followers and following lists are public (or they're yours)
  rel: { youFollow: boolean; followsYou: boolean };
  // views: the times their series were opened (dramaSeries.views, as in their total views, lib/view-totals.ts); reactions: reactions on their series and episodes. Both
  // null when the profile isn't visible to this viewer.
  counts: { followers: number; following: number | null; series: number; episodes: number; views: number | null; reactions: number | null };
  shows: DramaShow[];
  episodes: EpisodeRow[];
  drafts: DramaShow[]; // your own profile only
  gifts: { kinds: GiftKind[]; total: number } | null; // null: kept from this viewer (teen mode)
  // Their other #NotesApp profiles (lib/platform-links.ts): the #NotesApp profile always; ClockIt-Na and the NotesCube channel once there's
  // something there, and only when this profile is visible to the viewer.
  platforms: PlatformLink[];
  week?: DramaWeek; // your own profile only
};

export const SERIES_READ = 100; // a creator's series read for the profile (a show of 20 seasons is 20 of them)
const REACTION_PAGES = 400; // reaction pages (a series' cover page and each episode) read for the Reactions count

const username0 = (raw: string) => String(raw ?? "").replace(/^@/, "").trim().toLowerCase();
export async function dramaOwner(db: Firestore, raw: string): Promise<{ uid: string; username: string; u: Record<string, unknown> } | null> {
  const name = username0(raw);
  if (!/^[a-z0-9._-]{1,40}$/.test(name)) return null;
  const uid = String((await db.doc(`usernames/${name}`).get()).data()?.uid ?? "");
  const u = uid ? (await db.doc(`users/${uid}`).get()).data() : undefined;
  if (!u || u.suspended === true || u.kid === true) return null;
  return { uid, username: String(u.username ?? name), u };
}

const showOf = (sh: Show<DramaSeries>): DramaShow => {
  const r = sh.root;
  const all = [r, ...sh.seasons];
  return {
    id: r.id, title: r.title || "Untitled", logline: String(r.logline ?? "").slice(0, 200), genre: String(r.genre ?? ""), cover: r.cover ?? "",
    episodes: all.reduce((n, s) => n + s.episodes.length, 0), views: all.reduce((n, s) => n + (Number(s.views) || 0), 0),
    publishedAt: r.publishedAt ?? r.updatedAt ?? "", status: r.status,
    seasons: sh.seasons.length ? all.map((s, i) => ({ id: s.id, season: i === 0 ? 1 : s.season ?? i + 1, title: s.title, cover: s.cover ?? "", episodes: s.episodes.length })) : [],
  };
};

// A creator's NotesDrama profile, as this viewer may see it.
export async function dramaProfile(db: Firestore, viewer: Person | null, username: string, now = new Date()): Promise<DramaProfile> {
  const found = await dramaOwner(db, username);
  if (!found) throw new DramaError(404, "Profile not found.");
  const { uid, u } = found;
  const owner = { uid, username: found.username };
  const rel: Relation = await relationOf(db, viewer, owner, now);
  const self = rel.self;
  const vis = visibilityOf(u);
  const visible = mediaPageVisible(u, rel);
  const count = (q: Query) => q.count().get().then((s) => s.data().count);
  const [followers, following] = await Promise.all([
    count(db.collection("follows").where("username", "==", owner.username)),
    self || vis.showLists ? count(db.collection("follows").where("followerUid", "==", uid)) : Promise.resolve(null),
  ]);
  const base: DramaProfile = {
    owner: { ...owner, displayName: String(u.displayName ?? owner.username), avatar: String(u.avatar ?? ""), bio: String(u.bio ?? "").slice(0, 400), isOrg: u.accountKind === "organisation" },
    self, signedIn: rel.signedIn, visible, lists: self || vis.showLists,
    rel: { youFollow: !self && rel.viewerFollows, followsYou: !self && rel.followsViewer },
    counts: { followers, following, series: 0, episodes: 0, views: null, reactions: null },
    shows: [], episodes: [], drafts: [], gifts: null,
    platforms: [],
  };
  if (!visible) {
    base.platforms = await platformLinks(db, { uid, username: owner.username, u }, rel, "drama");
    return base;
  }

  const [seriesSnap, platforms, gifts, reactions, seen] = await Promise.all([
    db.collection("dramaSeries").where("ownerUid", "==", uid).limit(SERIES_READ).get(),
    platformLinks(db, { uid, username: owner.username, u }, rel, "drama"),
    /^[a-z0-9_-]{2,30}$/.test(owner.username) ? receivedGifts(db, viewer, owner.username, now).catch(() => null) : Promise.resolve(null),
    db.collection("dramaReactions").where("ownerUid", "==", uid).limit(REACTION_PAGES).get(),
    viewTotals(db, uid, now),
  ]);
  const all = seriesSnap.docs.map((d) => readSeries(d.id, d.data())).filter((s): s is DramaSeries => !!s && s.ownerUid === uid);
  const published = publicSeries(all);
  const shows = groupShows(published);
  base.shows = shows.map(showOf);
  base.episodes = latestEpisodes(shows);
  base.drafts = groupShows(draftSeries(all, self)).map(showOf);
  const ids = new Set(published.map((s) => s.id));
  base.counts.series = shows.length;
  base.counts.episodes = published.reduce((n, s) => n + s.episodes.length, 0);
  base.counts.views = seen ? seen.parts.drama : published.reduce((n, s) => n + (Number(s.views) || 0), 0);
  base.counts.reactions = reactions.docs.reduce((n, d) => (ids.has(String(d.data().seriesId ?? "")) ? n + totalOf(cleanCounts(d.data().counts)) : n), 0);

  base.platforms = platforms;

  if (gifts) {
    const kinds = giftKinds([...gifts.rows, ...gifts.archived.rows]);
    base.gifts = { kinds, total: giftTotal(kinds) };
  }
  if (self) base.week = await dramaWeek(db, owner, all.map((s) => s.id), now);
  return base;
}

// Your last 7 days against the 7 before (the card on your own profile; the full picture is /drama/analytics): series opened, episode
// plays, new followers and your share of paid unlocks. Only for you.
export const WEEK_SERIES = 50;
export async function dramaWeek(db: Firestore, me: Person, seriesIds: string[], now = new Date()): Promise<DramaWeek> {
  const p = periodDays(now, 7);
  const ids = seriesIds.slice(0, WEEK_SERIES);
  const stats = ids.length ? await db.getAll(...ids.map((id) => db.doc(`dramaStats/${id}`))) : [];
  const maps = stats.map((s) => (s.data()?.days ?? {}) as Record<string, Record<string, unknown>>);
  const add = (key: string) => maps.reduce((a, m) => { const c = compareDays(m, p, key); return { now: a.now + c.now, before: a.before + c.before }; }, { now: 0, before: 0 });
  const w = periodStarts(now, 7);
  const fol = db.collection("follows").where("username", "==", me.username);
  const count = (q: Query) => q.count().get().then((s) => s.data().count);
  const [fNow, fBefore] = await Promise.all([count(fol.where("followedAt", ">=", w.from)), count(fol.where("followedAt", ">=", w.before).where("followedAt", "<", w.from))]);
  return { days: 7, views: add("opens"), plays: add("plays"), followers: { now: fNow, before: fBefore }, earnedKobo: add("earnedKobo") };
}

// ── Gifts the creator has been sent (the Gifts list) ──
export type DramaGifts = { owner: { uid: string; username: string; displayName: string }; kinds: GiftKind[]; total: number; recent: GiftSender[] };
const RECENT_GIFTS = 15;
export async function dramaGifts(db: Firestore, viewer: Person | null, username: string, now = new Date()): Promise<DramaGifts | null> {
  const found = await dramaOwner(db, username);
  if (!found || !/^[a-z0-9_-]{2,30}$/.test(found.username)) return null;
  const { uid, u } = found;
  const rel = await relationOf(db, viewer, { uid, username: found.username }, now);
  if (!mediaPageVisible(u, rel)) return null;
  const view = await receivedGifts(db, viewer, found.username, now); // the teen-mode rule lives there
  if (!view) return null;
  const kinds = giftKinds([...view.rows, ...view.archived.rows]);
  const recentSnap = await db.collection("gifts").where("toUid", "==", uid).orderBy("createdAt", "desc").limit(RECENT_GIFTS).get();
  const recent = await giftSenders(db, viewer, recentSnap.docs.map((d) => d.data()));
  return { owner: { uid, username: found.username, displayName: String(u.displayName || found.username) }, kinds, total: giftTotal(kinds), recent };
}

// ── The link preview (the page's title, description and picture) ──
// Public facts only: the name, @username, picture and bio their #NotesApp profile shows, and how many series they've published. A member
// who hears only from people they follow (teen mode) gets the plain card: no bio and no picture.
export type DramaProfilePreview = { title: string; description: string; image?: string; username: string };
export async function dramaProfilePreview(db: Firestore, username: string): Promise<DramaProfilePreview | null> {
  const found = await dramaOwner(db, username);
  if (!found) return null;
  const { u, uid } = found;
  const name = String(u.displayName || found.username);
  const young = hearsOnlyFromFollowed(u);
  const n = young ? 0 : (await db.collection("dramaSeries").where("ownerUid", "==", uid).where("status", "==", "published").count().get().catch(() => null))?.data().count ?? 0;
  const bio = young ? "" : String(u.bio ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
  const description = bio || `${name}'s short drama series on NotesDrama${n ? `: ${n} series` : ""}.`;
  const image = !young && typeof u.avatar === "string" && /^https:\/\//.test(u.avatar) ? u.avatar : undefined;
  return { title: `${name} (@${found.username}) on NotesDrama`, description, ...(image ? { image } : {}), username: found.username };
}

// Whoever is looking, if signed in (from the request's ID token): their uid and @username, for the same checks as everywhere.
export async function dramaViewer(db: Firestore, token: string | undefined, verify: (t: string) => Promise<{ uid: string }>): Promise<Person | null> {
  if (!token) return null;
  try {
    const me = await verify(token);
    const u = (await db.doc(`users/${me.uid}`).get()).data();
    return { uid: me.uid, username: String(u?.username ?? "") };
  } catch { return null; }
}
