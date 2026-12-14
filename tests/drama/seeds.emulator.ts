// Admin → NotesDrama, "Seed dramas" against the Firestore emulator (lib/drama-seeds-server.ts): a show seeded season by season,
// linked to its Season 1, credited to its author, seeded twice without copies (and keeping the author's voices), covers skipped when
// they're already there, and the author's old copy deleted only when asked. Run: npm run test:drama-server → "DRAMA SEEDS OK".
import assert from "node:assert/strict";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { listPublished, seasonsOf, getSeries, type MediaDeps } from "../../lib/drama-server";
import { deleteOldCopies, planDramaSeeds, seedCoverDone, seedCoverStart, seedDramaSeason } from "../../lib/drama-seeds-server";
import type { DramaSeedShow } from "../../lib/drama-seeds";

if (!getApps().length) initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const rejects = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, (e: Error) => re.test(e.message));
const now = new Date("2026-12-14T20:00:00Z");
const SHOWS: DramaSeedShow[] = [{ key: "test-show", title: "Test Show", logline: "A test.", genre: "family", language: "en", seasons: 3, ownerUsername: "writer", music: { song: "highlife-beats-2", from: 0, to: 34 }, sayings: [{ word: "Kemi", say: "keh-mee" }, { word: "Tunde", say: "toon-deh" }] }];
const season = (n: number) => [1, 2].map((e) => `Episode ${(n - 1) * 2 + e}: Part ${e}\n\nLagos, morning.\n\nThe rain came early that day, and Kemi stood at the window counting cars.\n\n"Who is there?" Kemi asked.\n\n"Only me," Tunde said, laughing at the door.`).join("\n\n");

async function main() {
  await db.doc("users/u_writer").set({ username: "writer", displayName: "Emmanuel Writer" });
  await db.doc("usernames/writer").set({ uid: "u_writer" });
  await db.doc("dramaSeries/old1").set({ title: "Test Show", ownerUid: "u_writer", ownerName: "Emmanuel Writer", episodes: [{ title: "Ep 1", hook: "", scenes: [] }], status: "published", createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z", genre: "family", language: "en", characters: [], logline: "", idea: "", assist: "none", source: "story" });

  let plan = (await planDramaSeeds(db, SHOWS))[0];
  assert.equal(plan.ownerFound, true); assert.equal(plan.plan.length, 3); assert.ok(plan.plan.every((s) => !s.exists));
  assert.deepEqual(plan.old.map((o) => o.id), ["old1"], "the author's older copy is offered for deleting");
  assert.equal(plan.music, "Highlife Beats 2");

  await rejects(seedDramaSeason(db, { key: "test-show", season: 2, text: season(2), publish: true }, now, SHOWS), /Season 1 .*first/);
  await rejects(seedDramaSeason(db, { key: "test-show", season: 4, text: season(1) }, now, SHOWS), /seasons 1 to 3/);
  await rejects(seedDramaSeason(db, { key: "nope", season: 1, text: season(1) }, now, SHOWS), /Which drama/);
  await rejects(deleteOldCopies(db, { key: "test-show" }, undefined, SHOWS), /Season 1 .*before deleting/);

  const r1 = await seedDramaSeason(db, { key: "test-show", season: 1, text: season(1), publish: true }, now, SHOWS);
  assert.equal(r1.id, "test-show-s1"); assert.equal(r1.created, true); assert.equal(r1.episodes, 2); assert.equal(r1.status, "published");
  const r2 = await seedDramaSeason(db, { key: "test-show", season: 2, text: season(2), publish: false }, now, SHOWS);
  assert.equal(r2.status, "draft", "unticked, a new season is a draft");
  await seedDramaSeason(db, { key: "test-show", season: 2, text: season(2), publish: true }, now, SHOWS);

  const s1 = await getSeries(db, "test-show-s1");
  assert.equal(s1.ownerUid, "u_writer"); assert.equal(s1.ownerName, "Emmanuel Writer"); assert.equal(s1.title, "Test Show");
  assert.equal(s1.source, "story"); assert.equal(s1.assist, "none"); assert.equal(s1.seasonOf, undefined);
  assert.ok(s1.characters.some((c) => c.name === "Kemi"), "speakers become the cast");
  const raw1 = (await db.doc("dramaSeries/test-show-s1").get()).data()!;
  assert.equal(raw1.music.song, "highlife-beats-2"); assert.equal(raw1.music.src, "/songs/highlife-beats-2.mp3"); assert.equal(raw1.seedKey, "test-show");
  const s2 = await getSeries(db, "test-show-s2");
  assert.equal(s2.seasonOf, "test-show-s1"); assert.equal(s2.season, 2); assert.equal(s2.status, "published");
  assert.deepEqual((await seasonsOf(db, s1)).map((x) => x.season), [1, 2], "the show lists its seasons");
  const feed = (await listPublished(db)).map((c) => c.id);
  assert.ok(feed.includes("test-show-s1") && !feed.includes("test-show-s2"), "only Season 1 shows as a drama of its own");

  // Seeding again: same ids, nothing new, publish date and the author's voice kept.
  assert.deepEqual(s1.sayings, SHOWS[0].sayings, "the show's way of saying its names");
  const eps = structuredClone(s1.episodes); eps[0].scenes[0].sayings = [{ word: "window", say: "win-doh" }];
  await db.doc("dramaSeries/test-show-s1").set({ episodes: eps, sayings: [{ word: "Tunde", say: "TOON-day" }] }, { merge: true });
  await db.doc("dramaSeries/test-show-s1").set({ views: 9, characters: s1.characters.map((c) => (c.name === "Kemi" ? { ...c, voice: "female", role: "The lead" } : c)) }, { merge: true });
  const again = await seedDramaSeason(db, { key: "test-show", season: 1, text: season(1), publish: true }, new Date("2026-12-15T09:00:00Z"), SHOWS);
  assert.equal(again.created, false);
  const s1b = await getSeries(db, "test-show-s1");
  assert.equal(s1b.publishedAt, now.toISOString()); assert.equal(s1b.views, 9);
  const kemi = s1b.characters.find((c) => c.name === "Kemi")!;
  assert.equal(kemi.voice, "female"); assert.equal(kemi.role, "The lead");
  assert.deepEqual(s1b.sayings, [{ word: "Tunde", say: "TOON-day" }, { word: "Kemi", say: "keh-mee" }], "the writer's change wins; the show's other words come back");
  assert.deepEqual(s1b.episodes[0].scenes[0].sayings, [{ word: "window", say: "win-doh" }], "a scene's own list stays");
  assert.equal((await db.collection("dramaSeries").where("seedKey", "==", "test-show").get()).size, 2, "no copies");

  // Nothing is saved when the words don't lay out, or when the season's address is someone else's.
  await rejects(seedDramaSeason(db, { key: "test-show", season: 3, text: "  " }, now, SHOWS), /empty/);
  await db.doc("dramaSeries/test-show-s3").set({ title: "Not yours", ownerUid: "u_someone", episodes: [] });
  await rejects(seedDramaSeason(db, { key: "test-show", season: 3, text: season(3) }, now, SHOWS), /another member/);
  plan = (await planDramaSeeds(db, SHOWS))[0];
  assert.match(plan.blocked ?? "", /another member/);
  await db.doc("dramaSeries/test-show-s3").delete();

  // Covers: uploaded like the editor's, skipped when the same picture is already there.
  const files = new Map<string, number>(); const gone: string[] = [];
  const deps: MediaDeps = {
    presign: async (key) => `https://upload.example/${key}`, exists: async (key) => (files.has(key) ? { size: files.get(key)!, type: "image/jpeg" } : null),
    remove: async (key) => { gone.push(key); files.delete(key); }, removeVideo: async () => undefined, publicUrl: (key) => `https://media.example/${key}`,
  };
  const hash = "a".repeat(64);
  await rejects(seedCoverStart(db, { key: "test-show", season: 3, type: "image/jpeg", size: 100, hash }, deps, now, SHOWS), /before its cover/);
  await rejects(seedCoverStart(db, { key: "test-show", season: 1, type: "image/gif", size: 100, hash }, deps, now, SHOWS), /JPEG, PNG or WebP/);
  const up = await seedCoverStart(db, { key: "test-show", season: 1, type: "image/jpeg", size: 100, hash }, deps, now, SHOWS);
  assert.ok("uploadId" in up);
  const key = (await db.doc(`dramaUploads/${up.uploadId}`).get()).data()!.key as string;
  files.set(key, 100);
  await rejects(seedCoverDone(db, { key: "test-show", season: 2, uploadId: up.uploadId, hash }, deps, now, SHOWS), /another season/);
  const up2 = await seedCoverStart(db, { key: "test-show", season: 1, type: "image/jpeg", size: 100, hash }, deps, now, SHOWS);
  assert.ok("uploadId" in up2);
  files.set((await db.doc(`dramaUploads/${up2.uploadId}`).get()).data()!.key as string, 100);
  const done = await seedCoverDone(db, { key: "test-show", season: 1, uploadId: up2.uploadId, hash }, deps, now, SHOWS);
  assert.match(done.cover ?? "", /^https:\/\/media\.example\/drama\/test-show-s1\//);
  const s1c = await getSeries(db, "test-show-s1");
  assert.equal(s1c.coverMine, true);
  assert.deepEqual(await seedCoverStart(db, { key: "test-show", season: 1, type: "image/jpeg", size: 100, hash }, deps, now, SHOWS), { skip: true }, "the same cover isn't sent twice");

  // The old copy goes only when asked, and the seasons stay.
  assert.ok((await db.doc("dramaSeries/old1").get()).exists, "nothing deleted until asked");
  assert.deepEqual((await deleteOldCopies(db, { key: "test-show" }, deps, SHOWS)).deleted, ["old1"]);
  assert.equal((await db.doc("dramaSeries/old1").get()).exists, false);
  assert.ok((await db.doc("dramaSeries/test-show-s1").get()).exists);
  assert.deepEqual((await deleteOldCopies(db, { key: "test-show" }, deps, SHOWS)).deleted, [], "pressing twice deletes nothing more");

  console.log("DRAMA SEEDS OK");
}
main().catch((e) => { console.error(e); process.exit(1); });
