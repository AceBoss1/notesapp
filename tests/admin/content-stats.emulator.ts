// Admin → Content product pages on the Firestore emulator (lib/content-stats-server.ts): each product's Analytics numbers come out of
// documents shaped like the app's own, with only the fields they need. Run: npm run test:admin-users
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();

(async () => {
  const S = await import("../../lib/content-stats-server");
  const { SONGS } = await import("../../lib/songs");
  const now = Date.parse("2026-12-14T12:00:00Z");
  const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();
  const set = (path: string, data: Record<string, unknown>) => db.doc(path).set(data);
  const extra = (s: { extra: { label: string; value: string }[] }, label: string) => s.extra.find((e) => e.label === label)?.value;

  await set("users/u1", { username: "ada", displayName: "Ada" });
  await set("users/u2", { username: "bayo", displayName: "Bayo" });

  // Journals: dates come in more than one shape.
  await set("notes/j1", { title: "One", slug: "one", status: "published", date: ago(2), author: "Ada", authorUsername: "ada", viewCount: 30, likeCount: 4 });
  await set("notes/j2", { title: "Two", slug: "two", status: "draft", date: Timestamp.fromMillis(now - 40 * 86_400_000), author: "Bayo", viewCount: 0, premium: true });
  const j = await S.gatherContentStats(db, "journals", now);
  assert.deepEqual([j.total, j.live, j.creators, j.score, j.new30, j.prev30], [2, 1, 2, 30, 1, 1]);
  assert.equal(j.top[0].href, "/journals/one");
  assert.equal(j.top[0].by, "@ada");
  assert.equal(extra(j, "Likes"), "4");
  assert.equal(extra(j, "For subscribers only"), "1 journal");

  // NotesDrama: names filled in from the account when the series has none.
  await set("dramaSeries/d1", { title: "Ojo", ownerUid: "u1", status: "published", createdAt: ago(1), views: 12, genre: "comedy", prices: { episodeKobo: 5000 } });
  await set("dramaSeries/d2", { title: "Ojo 2", ownerUid: "u1", status: "draft", createdAt: ago(0.5), views: 0, seasonOf: "d1" });
  await set("dramaSales/s1", { seriesId: "d1" });
  const d = await S.gatherContentStats(db, "drama", now);
  assert.deepEqual([d.total, d.live, d.creators], [2, 1, 1]);
  assert.equal(d.recent[0].by, "@ada");
  assert.equal(extra(d, "Later seasons (Season 2 and on)"), "1");
  assert.equal(extra(d, "Series with paid unlocks"), "1");
  assert.equal(extra(d, "Unlocks sold"), "1");
  assert.equal(extra(d, "Top genres (published)"), "comedy (1)");

  // ClockIt-Na: videos only; picture posts in their own line.
  await set("mediaPosts/v1", { kind: "video", ownerUid: "u1", ownerUsername: "ada", caption: "dance", status: "ready", audience: "everyone", createdAt: ago(3), viewCount: 100, completeCount: 40, commentsCount: 2, reactionsCount: 9, sharesCount: 1 });
  await set("mediaPosts/v2", { kind: "video", ownerUid: "u2", ownerUsername: "bayo", caption: "remix", status: "processing", audience: "followers", createdAt: ago(1), viewCount: 0, remixOf: "v1" });
  await set("mediaPosts/p1", { kind: "pictures", ownerUid: "u2", status: "ready", createdAt: ago(5), viewCount: 7 });
  const c = await S.gatherContentStats(db, "clockit", now);
  assert.deepEqual([c.total, c.live, c.creators, c.score], [2, 1, 2, 100]);
  assert.ok(c.top[0].href.includes("v1"));
  assert.equal(extra(c, "Ready and for everyone (not followers or subscribers only)"), "1");
  assert.equal(extra(c, "Watched to the end"), "40");
  assert.equal(extra(c, "Remixes"), "1");
  assert.equal(extra(c, "Media picture posts (same limits)"), "1, 1 in 30 days, 7 views");

  // NotesCube: live means ready and public.
  await set("cubeVideos/c1", { title: "Sermon", channelUid: "u2", status: "ready", visibility: "public", kind: "audio", createdAt: ago(2), views: 9, likes: 3, comments: 1, durationSec: 7200 });
  await set("cubeVideos/c2", { title: "Talk", channelUid: "u2", status: "ready", visibility: "unlisted", createdAt: ago(2), views: 1, durationSec: 1800 });
  await set("cubeChannels/u2", { name: "Bayo" });
  await set("cubeSubs/u1_u2", { uid: "u1" });
  const q = await S.gatherContentStats(db, "cube", now);
  assert.deepEqual([q.total, q.live, q.creators, q.score], [2, 1, 1, 10]);
  assert.deepEqual(q.statuses.map((s) => s.label).sort(), ["Ready", "Ready, unlisted"]);
  assert.equal(q.top[0].by, "@bayo");
  assert.equal(extra(q, "Ready to watch, in all"), "3 hours");
  assert.equal(extra(q, "Audio uploads"), "1");
  assert.equal(extra(q, "Subscriptions"), "1");

  // Notes Live.
  await set("liveEvents/l1", { title: "Q&A", hostUid: "u1", hostUsername: "ada", status: "scheduled", createdAt: ago(1), startsAt: ago(-2), sold: 5 });
  await set("liveEvents/l2", { title: "Old", hostUid: "u1", hostUsername: "ada", status: "ended", createdAt: ago(20), startsAt: ago(18), sold: 8 });
  await set("liveEvents/l3", { title: "Off", hostUid: "u2", status: "cancelled", createdAt: ago(9), startsAt: ago(8), sold: 0 });
  await set("liveTickets/t1", { liveId: "l1" });
  const l = await S.gatherContentStats(db, "lives", now);
  assert.deepEqual([l.total, l.live, l.score], [3, 1, 13]);
  assert.equal(extra(l, "Starting in the next 7 days"), "1");
  assert.equal(extra(l, "Tickets sold per ended live"), "8.0");
  assert.equal(extra(l, "Cancelled (by the host, no-shows or staff)"), "1");

  // Events: coming up comes from the event's own dates and repeats.
  const ev = { description: "", place: "", state: "", city: "", liveUrl: "", repeat: "none", visibility: "public", interested: 0 };
  await set("events/e1", { ...ev, title: "Meetup", hostUid: "u1", hostUsername: "ada", createdAt: ago(3), startsAt: ago(-3), endsAt: ago(-2.9), going: 6 });
  await set("events/e2", { ...ev, title: "Past", hostUid: "u2", hostUsername: "bayo", createdAt: ago(50), startsAt: ago(45), endsAt: ago(44.9), going: 2 });
  await set("events/e3", { ...ev, title: "Weekly", hostUid: "u2", cid: "k1", communityName: "Choir", createdAt: ago(60), startsAt: ago(59), endsAt: ago(58.95), repeat: "weekly", going: 1, interested: 4 });
  await set("eventRsvps/r1", { eventId: "e1" });
  const e = await S.gatherContentStats(db, "events", now);
  assert.deepEqual([e.total, e.live, e.score], [3, 2, 9]);
  assert.equal(e.statuses.find((s) => s.label === "Over")?.n, 1);
  assert.equal(extra(e, "Hosted by a community"), "1");
  assert.equal(extra(e, "Repeating"), "1");
  assert.equal(e.recent.find((r) => r.id === "e3")?.by, "Choir");

  // Notes Market: views and saves live in storeStats.
  await set("storeItems/i1", { title: "Book", ownerUid: "u1", sellable: true, kind: "digital", createdAt: ago(4) });
  await set("storeItems/i2", { title: "Shirt", ownerUid: "u2", sellable: false, kind: "physical", createdAt: ago(4) });
  await set("storeStats/i1", { views: 20, favs: 3 });
  await set("storeOrders/o1", { status: "paid" });
  await set("storeOrders/o2", { status: "paid" });
  const m = await S.gatherContentStats(db, "market", now);
  assert.deepEqual([m.total, m.live, m.score], [2, 1, 20]);
  assert.equal(m.top[0].by, "@ada");
  assert.equal(extra(m, "Saves (hearts)"), "3");
  assert.equal(extra(m, "Orders by status"), "paid 2");

  // Academy.
  await set("courses/k1", { title: "Excel", slug: "excel", ownerUid: "u1", ownerUsername: "ada", status: "published", free: true, createdAt: ago(6), viewCount: 50, enrolCount: 12, lessonCount: 5 });
  await set("courses/k2", { title: "Draft", slug: "draft", ownerUid: "u1", status: "draft", createdAt: ago(1), viewCount: 0, enrolCount: 0, lessonCount: 2 });
  await set("certificates/NA-C-1", { courseId: "k1" });
  const a = await S.gatherContentStats(db, "academy", now);
  assert.deepEqual([a.total, a.live, a.creators], [2, 1, 1]);
  assert.equal(extra(a, "Learners enrolled, in all"), "12");
  assert.equal(extra(a, "Lessons in published courses"), "5");
  assert.equal(extra(a, "Certificates issued"), "1");

  // Sounds: house songs and artist songs, plays a day from songPlays.
  await set("sounds/s1", { title: "Ginger", artist: "Bayo", ownerUid: "u2", ownerUsername: "bayo", status: "approved", createdAt: ago(2) });
  await set("songTotals/s1", { total: 15, posts: 2, moments: 1 });
  await set(`songPlays/s1_2026-12-14`, { song: "s1", day: "2026-12-14", total: 6 });
  await set(`songPlays/s1_2026-01-01`, { song: "s1", day: "2026-01-01", total: 99 });
  const so = await S.gatherContentStats(db, "sounds", now);
  assert.equal(so.total, SONGS.length + 1);
  assert.equal(so.new30, 1, "house songs have no date");
  assert.equal(so.daily[29].n, 6);
  assert.equal(extra(so, "Plays in the last 30 days"), "6");
  assert.equal(extra(so, "Posts and moments using a song"), "2 posts and 1 moment");

  // Kept for an hour in statCache, and counted again on Refresh.
  const first = await S.storedContentStats(db, "journals");
  assert.equal(first.data.total, 2);
  assert.ok((await db.doc("statCache/content_journals").get()).exists);
  await set("notes/j3", { title: "Three", slug: "three", status: "published", date: ago(0), viewCount: 1 });
  assert.equal((await S.storedContentStats(db, "journals")).data.total, 2);
  assert.equal((await S.storedContentStats(db, "journals", true)).data.total, 3);

  console.log("content-stats emulator: ok");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
