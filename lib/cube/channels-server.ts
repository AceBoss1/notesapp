import { FieldPath, type Firestore } from "firebase-admin/firestore";
import { bumpCube } from "./analytics-server";
import type { CubeChannel, CubeVideoView } from "./types";
import { CUBE_PAGE, CubeError, listable, subscribeRefusal, timeCursor, type CubeViewer } from "./rules";
import { bellFrom, between, byPublished, channelFromProfile, ensureChannel, orIndexless, snapVideo, toChannel, type CubeChannelStored, type CubeVideoStored } from "./core-server";
const channelHrefOf = (username: string) => `/cube/channel/${encodeURIComponent(username)}`;
import { cards } from "./feed-server";
import { relationOf } from "../media-server";
import { platformLinks } from "../platform-links-server";
import type { PlatformLink } from "../platform-links";
import { viewTotals } from "../view-totals-server";

// Channels and subscriptions (owner, 2 Dec 2026). A channel page exists for every member with a username; its cubeChannels doc is made
// on first use (the studio, an upload, or someone subscribing). cubeSubs/{subscriberUid}_{channelUid} holds { subscriberUid, channelUid,
// at, bell }; the channel's `subscribers` moves with it in one transaction.

async function channelUid(db: Firestore, username: unknown): Promise<string> {
  const u = String(username ?? "").replace(/^@/, "").trim().toLowerCase();
  if (!/^[a-z0-9._-]{1,40}$/.test(u)) throw new CubeError(404, "Channel not found.");
  const claim = (await db.doc(`usernames/${u}`).get()).data();
  const uid = String(claim?.uid ?? "");
  if (!uid) throw new CubeError(404, "Channel not found.");
  return uid;
}

// The channel, as this viewer may see it: never a suspended account's or a child profile's (no username), never across a block, and a
// young owner's only for themselves and people they follow back (like their Media page).
async function channelFor(db: Firestore, viewer: CubeViewer | null, username: unknown): Promise<{ channel: CubeChannelStored; young: boolean; user: Record<string, unknown> }> {
  const uid = await channelUid(db, username);
  const [u, c] = await db.getAll(db.doc(`users/${uid}`), db.doc(`cubeChannels/${uid}`));
  const user = u.data();
  if (!user || user.suspended === true || user.kid === true || !user.username) throw new CubeError(404, "Channel not found.");
  const fresh = channelFromProfile(uid, user);
  const stored = c.data() as CubeChannelStored | undefined;
  // Name, picture and ✔ always as the profile says now, even before the doc catches up (ensureChannel syncs it on the creator's next visit).
  const channel: CubeChannelStored = stored ? { ...stored, ...fresh } : { ...fresh, subscribers: 0, videos: 0, createdAt: String(user.createdAt ?? new Date(0).toISOString()) };
  const rel = await between(db, viewer, { uid, username: fresh.username });
  if (rel.blocked || (fresh.young && !(viewer && (viewer.uid === uid || rel.mutual)))) throw new CubeError(404, "Channel not found.");
  return { channel, young: !!fresh.young, user };
}

export async function getChannel(
  db: Firestore, viewer: CubeViewer | null, username: unknown, cursor: unknown,
): Promise<{ channel: CubeChannel; videos: CubeVideoView[]; next?: string; me?: { subscribed: boolean; bell: boolean }; platforms?: PlatformLink[]; views?: number }> {
  const { channel, user } = await channelFor(db, viewer, username);
  const c = timeCursor(cursor);
  // With the first page: their other #NotesApp profiles (lib/platform-links.ts: #NotesApp, ClockIt-Na and NotesDrama), read alongside it.
  const platforms = c ? Promise.resolve(undefined) : relationOf(db, viewer, { uid: channel.uid, username: channel.username })
    .then((rel) => platformLinks(db, { uid: channel.uid, username: channel.username, u: user }, rel, "cube")).catch(() => [] as PlatformLink[]);
  const seen = c ? Promise.resolve(null) : viewTotals(db, channel.uid); // views on all their videos (lib/view-totals.ts)
  const pageOf = await orIndexless("channel page", async () => {
    let q = db.collection("cubeVideos").where("channelUid", "==", channel.uid).where("visibility", "==", "public").where("status", "==", "ready")
      .orderBy("publishedAt", "desc").orderBy(FieldPath.documentId(), "desc");
    if (c) q = q.startAfter(c.at, c.id);
    return (await q.limit(CUBE_PAGE).get()).docs.map((d) => snapVideo(d)!);
  }, async () => {
    // Without the index: the channel's videos by its uid alone (at most 500), then the same filter, order and page in memory.
    const all = (await db.collection("cubeVideos").where("channelUid", "==", channel.uid).limit(500).get()).docs.map((d) => snapVideo(d)!)
      .filter((v) => v && v.visibility === "public" && v.status === "ready").sort(byPublished);
    const from = c ? all.filter((v) => byPublished(v, { publishedAt: c.at, id: c.id }) > 0) : all;
    return from.slice(0, CUBE_PAGE);
  });
  // A young owner's page is already limited to people they follow back (channelFor), so their videos list here (young: false); 18+ still
  // follows the viewer.
  const vids = pageOf.filter((v) => listable({ ...v, young: false }, viewer));
  const last = pageOf.length ? pageOf[pageOf.length - 1] : null;
  let me: { subscribed: boolean; bell: boolean } | undefined;
  if (viewer) {
    const s = await db.doc(`cubeSubs/${viewer.uid}_${channel.uid}`).get();
    me = { subscribed: s.exists, bell: s.exists && s.data()?.bell === true };
  }
  const [links, total] = await Promise.all([platforms, seen]);
  return {
    channel: toChannel(channel), videos: await cards(db, vids, viewer),
    ...(pageOf.length >= CUBE_PAGE && last ? { next: `t:${last.publishedAt}|${last.id}` } : {}), ...(me ? { me } : {}), ...(links ? { platforms: links } : {}), ...(total?.parts.cube ? { views: total.parts.cube } : {}),
  };
}

// Subscribe or not, with the bell or not. Subscribing again only changes the bell; the counter moves only when subscribed changes.
export async function subscribe(
  db: Firestore, viewer: CubeViewer, username: unknown, input: { subscribed?: unknown; bell?: unknown }, now = new Date(),
): Promise<{ subscribed: boolean; bell: boolean; subscribers: number }> {
  if (typeof input.subscribed !== "boolean") throw new CubeError(400, "Subscribe or unsubscribe.");
  if (input.bell !== undefined && typeof input.bell !== "boolean") throw new CubeError(400, "The bell is on or off.");
  const { channel } = await channelFor(db, viewer, username);
  const why = subscribeRefusal(viewer, channel.uid);
  if (why) throw new CubeError(403, why);
  if (input.subscribed) await ensureChannel(db, channel.uid, now);
  const sref = db.doc(`cubeSubs/${viewer.uid}_${channel.uid}`), cref = db.doc(`cubeChannels/${channel.uid}`);
  let fresh = false;
  const out = await db.runTransaction(async (t) => {
    fresh = false;
    const [s, c] = await Promise.all([t.get(sref), t.get(cref)]);
    let subscribers = Number(c.data()?.subscribers ?? 0);
    if (!input.subscribed) {
      if (s.exists) { t.delete(sref); subscribers = Math.max(0, subscribers - 1); if (c.exists) t.update(cref, { subscribers }); bumpCube(t, db, channel.uid, null, { unsubs: 1 }, now); }
      return { subscribed: false, bell: false, subscribers };
    }
    const bell = typeof input.bell === "boolean" ? input.bell : s.data()?.bell === true;
    t.set(sref, { subscriberUid: viewer.uid, channelUid: channel.uid, at: String(s.data()?.at ?? now.toISOString()), bell });
    if (!s.exists) { subscribers += 1; t.update(cref, { subscribers }); bumpCube(t, db, channel.uid, null, { subs: 1 }, now); fresh = true; }
    return { subscribed: true, bell, subscribers };
  });
  // The creator hears about a new subscriber (Adams, 17 Dec 2026: "no notifications"); turning the bell on or off doesn't ring again.
  if (fresh) await bellFrom(db, viewer, channel.uid, "subscribe", (n) => `${n} subscribed to your NotesCube channel`, channelHrefOf(viewer.username), now);
  return out;
}

// The Subscriptions tab: the channels (newest subscriptions first, at most 200) and their latest public videos (at most 50, read 30
// channels per query, Firestore's "in" limit).
export async function mySubscriptions(db: Firestore, viewer: CubeViewer): Promise<{ channels: CubeChannel[]; videos: CubeVideoView[] }> {
  const subs = await db.collection("cubeSubs").where("subscriberUid", "==", viewer.uid).limit(200).get();
  const rows = subs.docs.map((d) => d.data()).sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")));
  const uids = rows.map((r) => String(r.channelUid ?? "")).filter(Boolean);
  if (!uids.length) return { channels: [], videos: [] };
  const [chans, users] = await Promise.all([db.getAll(...uids.map((u) => db.doc(`cubeChannels/${u}`))), db.getAll(...uids.map((u) => db.doc(`users/${u}`)))]);
  const ok = uids.filter((_, i) => chans[i].exists && users[i].exists && users[i].data()?.suspended !== true);
  const channels = chans.filter((c, i) => ok.includes(uids[i]) && c.exists).map((c) => toChannel(c.data() as CubeChannelStored));
  const vids: CubeVideoStored[] = [];
  for (let i = 0; i < ok.length; i += 30) {
    const some = ok.slice(i, i + 30);
    vids.push(...await orIndexless("subscriptions", async () => (await db.collection("cubeVideos").where("channelUid", "in", some).where("visibility", "==", "public").where("status", "==", "ready")
      .orderBy("publishedAt", "desc").limit(50).get()).docs.map((d) => snapVideo(d)!), async () => (await db.collection("cubeVideos").where("channelUid", "in", some).limit(500).get()).docs
      .map((d) => snapVideo(d)!).filter((v) => v && v.visibility === "public" && v.status === "ready").sort(byPublished).slice(0, 50)));
  }
  const latest = vids.filter((v) => listable(v, viewer)).sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt))).slice(0, 50);
  return { channels, videos: await cards(db, latest, viewer) };
}
