// A member's other #NotesApp profiles against the Firestore emulator (lib/platform-links-server.ts; Adams, 22 Dec 2026), and on every
// surface that shows them: the #NotesApp profile's call, the ClockIt-Na profile, the NotesCube channel, the NotesDrama profile and a chat's
// contact info. A link shows only once there's something there (a ClockIt this viewer may see, a channel video, a published series), never
// to the surface you're on; a hidden profile (a teen's for someone they don't follow back, or a block) shows only the #NotesApp link; a
// suspended member or a child profile, nothing. Run: npm run test:platforms-server → "PLATFORM LINKS SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import type { MediaPostDoc } from "../../lib/media-rules";
import { CLOCKIT_PEEK, platformLinks, platformLinksFor } from "../../lib/platform-links-server";
import { relationOf } from "../../lib/media-server";
import { clockitProfile } from "../../lib/clockit-profile-server";
import { dramaProfile } from "../../lib/drama-profile-server";
import { getChannel } from "../../lib/cube/channels-server";
import { contactInfo } from "../../lib/contact-info-server";
import type { CubeViewer } from "../../lib/cube/rules";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const now = new Date("2026-12-22T10:00:00Z");
const at = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const deps = { publicUrl: (k: string) => `https://cdn.test/${k}` };

const clockit = (owner: { uid: string; username: string }, extra: Partial<MediaPostDoc> = {}): MediaPostDoc => ({
  ownerUid: owner.uid, ownerUsername: owner.username, kind: "video", caption: "Friday choreo", sound: "", status: "ready", audience: "everyone",
  video: { streamUid: "b".repeat(32), durationSec: 12, bytes: 1, uploadId: "0123456789abcdef", marked: true } as MediaPostDoc["video"],
  allowComments: true, allowShares: true, allowGifts: true, allowDownloads: false, pinned: false, createdAt: at(10), updatedAt: at(10), bytes: 1,
  viewCount: 0, downloadCount: 0, sharesCount: 0, commentsCount: 0, reactions: {}, reactionsCount: 0, giftsTotal: 0, giftsCount: 0, ...extra,
} as MediaPostDoc);
const series = (id: string, owner: { uid: string }, status: "published" | "draft") => db.doc(`dramaSeries/${id}`).set({
  title: id, logline: "", genre: "comedy", language: "en", characters: [], episodes: [{ title: "Ep 1", hook: "", scenes: [] }], ownerUid: owner.uid, ownerName: "x",
  idea: "", assist: "none", status, source: "story", createdAt: at(50), updatedAt: at(50), publishedAt: status === "published" ? at(50) : null, views: 0,
});
const cubeViewer = (p: { uid: string; username: string }): CubeViewer => ({ ...p, teen: false, kid: false, suspended: false, emailVerified: true });

const ada = { uid: "pl_ada", username: "adapl" };   // everything: ClockIts, a channel video, a published series
const bayo = { uid: "pl_bayo", username: "bayopl" }; // nothing anywhere but drafts and an empty channel
const chi = { uid: "pl_chi", username: "chipl" };    // ClockIts for followers only
const teen = { uid: "pl_teen", username: "teenpl" }; // everything, but a teen
const dami = { uid: "pl_dami", username: "damipl" }; // blocked by Ada
const keys = (l: { key: string }[]) => l.map((x) => x.key);

(async () => {
  for (const [u, extra] of [[ada, {}], [bayo, {}], [chi, {}], [teen, { teen: true }], [dami, {}]] as const) {
    await db.doc(`users/${u.uid}`).set({ username: u.username, displayName: u.username.toUpperCase(), ...extra });
    await db.doc(`usernames/${u.username}`).set({ uid: u.uid });
  }
  await db.doc("users/pl_gone").set({ username: "gonepl", displayName: "Gone", suspended: true });
  await db.doc("usernames/gonepl").set({ uid: "pl_gone" });
  await db.doc("users/pl_kid").set({ username: "kidpl", displayName: "Kid", kid: true });
  await db.doc("usernames/kidpl").set({ uid: "pl_kid" });
  const follow = (from: { uid: string }, to: { username: string }) => db.doc(`follows/${from.uid}_${to.username}`).set({ followerUid: from.uid, username: to.username, followedAt: at(5), mandatory: false });

  for (const who of [ada, teen, { uid: "pl_gone", username: "gonepl" }, { uid: "pl_kid", username: "kidpl" }]) {
    await db.doc(`mediaPosts/pl_v_${who.uid}`).set(clockit(who));
    await db.doc(`cubeChannels/${who.uid}`).set({ uid: who.uid, username: who.username, name: who.username, handle: who.username, avatar: "", verified: false, subscribers: 0, videos: 3, createdAt: at(100) });
    await series(`pl_s_${who.uid}`, who, "published");
  }
  // Bayo: a processing ClockIt, a picture post, an empty channel and a draft only.
  await db.doc("mediaPosts/pl_b1").set(clockit(bayo, { status: "processing" }));
  await db.doc("mediaPosts/pl_b2").set((({ video: _v, ...rest }) => ({ ...rest, kind: "pictures", pictures: [{ key: "x.jpg", bytes: 1 }] }))(clockit(bayo)));
  await db.doc(`cubeChannels/${bayo.uid}`).set({ uid: bayo.uid, username: bayo.username, name: "Bayo", handle: bayo.username, avatar: "", verified: false, subscribers: 0, videos: 0, createdAt: at(100) });
  await series("pl_s_bayo", bayo, "draft");
  // Chi: a ClockIt for followers only.
  await db.doc("mediaPosts/pl_c1").set(clockit(chi, { audience: "followers" }));
  // Ada blocked Dami.
  await db.doc(`dmBlocks/${ada.uid}_${dami.uid}`).set({ at: at(1) });

  const linksOf = async (viewer: { uid: string; username: string } | null, owner: { uid: string; username: string }, from: Parameters<typeof platformLinks>[3]) => {
    const u = (await db.doc(`users/${owner.uid}`).get()).data()!;
    return platformLinks(db, { ...owner, u }, await relationOf(db, viewer, owner, now), from);
  };

  // ── Shown only once there's something there; never the surface you're on ──
  assert.deepEqual(await linksOf(null, ada, "notesapp"), [
    { key: "clockit", href: "/clockit/u/adapl" }, { key: "cube", href: "/cube/channel/adapl" }, { key: "drama", href: "/drama/u/adapl" },
  ], "the #NotesApp profile: ClockIt-Na, NotesCube and NotesDrama, no link to itself");
  assert.deepEqual(keys(await linksOf(null, ada, "clockit")), ["notesapp", "cube", "drama"]);
  assert.deepEqual(keys(await linksOf(null, ada, "cube")), ["notesapp", "clockit", "drama"]);
  assert.deepEqual(keys(await linksOf(null, ada, "drama")), ["notesapp", "clockit", "cube"]);
  assert.deepEqual(keys(await linksOf(bayo, ada, "messages")), ["notesapp", "clockit", "cube", "drama"]);
  assert.deepEqual(keys(await linksOf(null, bayo, "notesapp")), [], "a processing ClockIt, a picture post, an empty channel and a draft: nothing");
  assert.deepEqual(keys(await linksOf(null, bayo, "drama")), ["notesapp"]);
  assert.deepEqual(keys(await linksOf(null, chi, "notesapp")), [], "followers-only ClockIts: not for someone signed out");
  await follow(bayo, chi);
  assert.deepEqual(keys(await linksOf(bayo, chi, "notesapp")), ["clockit"], "a follower sees them");
  assert.deepEqual(keys(await linksOf(chi, chi, "notesapp")), ["clockit"], "and so do you");
  assert.equal(CLOCKIT_PEEK, 10);

  // ── A hidden profile: only #NotesApp ──
  assert.deepEqual(keys(await linksOf(bayo, teen, "drama")), ["notesapp"], "a teen's, for someone they don't follow back");
  assert.deepEqual(keys(await linksOf(bayo, teen, "notesapp")), [], "and nothing on their #NotesApp profile");
  await follow(bayo, teen); await follow(teen, bayo);
  assert.deepEqual(keys(await linksOf(bayo, teen, "notesapp")), ["clockit", "cube", "drama"], "mutual followers see them");
  assert.deepEqual(keys(await linksOf(dami, ada, "drama")), ["notesapp"], "across a block: only #NotesApp");
  assert.deepEqual(keys(await linksOf(ada, dami, "notesapp")), [], "either way");

  // ── Suspended members and child profiles: nothing at all ──
  for (const who of [{ uid: "pl_gone", username: "gonepl" }, { uid: "pl_kid", username: "kidpl" }]) {
    for (const from of ["notesapp", "clockit", "cube", "drama", "messages"] as const) assert.deepEqual(await linksOf(null, who, from), [], `${who.username} from ${from}`);
  }

  // ── By username or uid (the #NotesApp profile's call and a chat) ──
  assert.deepEqual(keys(await platformLinksFor(db, null, { username: "@AdaPL" }, "notesapp", now)), ["clockit", "cube", "drama"]);
  assert.deepEqual(await platformLinksFor(db, null, { username: "gonepl" }, "notesapp", now), []);
  assert.deepEqual(await platformLinksFor(db, null, { username: "nobody-here" }, "notesapp", now), []);
  assert.deepEqual(await platformLinksFor(db, null, { username: "../x" }, "notesapp", now), []);
  assert.deepEqual(keys(await platformLinksFor(db, bayo, { uid: ada.uid }, "messages", now)), ["notesapp", "clockit", "cube", "drama"]);

  // ── On each surface ──
  const ck = await clockitProfile(db, null, ada.username, deps, now);
  assert.deepEqual(keys(ck.platforms), ["notesapp", "cube", "drama"], "ClockIt-Na profile");
  const ckTeen = await clockitProfile(db, chi, teen.username, deps, now);
  assert.equal(ckTeen.visible, false); assert.deepEqual(keys(ckTeen.platforms), ["notesapp"], "a hidden ClockIt-Na profile: only #NotesApp");
  const dp = await dramaProfile(db, null, ada.username, now);
  assert.deepEqual(keys(dp.platforms), ["notesapp", "clockit", "cube"], "NotesDrama profile");
  const ch = await getChannel(db, cubeViewer(bayo), ada.username, null);
  assert.deepEqual(keys(ch.platforms ?? []), ["notesapp", "clockit", "drama"], "NotesCube channel");
  assert.equal((await getChannel(db, null, ada.username, "t:2026-12-01T00:00:00.000Z|x")).platforms, undefined, "read with the first page only");
  await db.doc(`conversations/${ada.uid}_${bayo.uid}`).set({ participants: [ada.uid, bayo.uid], createdAt: at(10) });
  const info = await contactInfo(db, bayo.uid, `${ada.uid}_${bayo.uid}`);
  assert.deepEqual(keys(info.platforms ?? []), ["notesapp", "clockit", "cube", "drama"], "a chat's contact info");
  const back = await contactInfo(db, ada.uid, `${ada.uid}_${bayo.uid}`);
  assert.deepEqual(keys(back.platforms ?? []), ["notesapp"], "Bayo has nothing posted yet");

  console.log("PLATFORM LINKS SERVER OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
