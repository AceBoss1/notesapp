// Go live with Media Studio Pro on the server (lib/live-shows-server.ts) against the Firestore emulator: a show is the host's alone,
// saves field by field, a suite fills the graphics, and Go on air starts one live with the show's settings and team, then puts the
// graphics on air. Run: npm run test:rooms-server → "ALL OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { CommunityError } from "../../lib/community-server";
import * as S from "../../lib/live-shows-server";
import * as R from "../../lib/rooms-server";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const fails = async (p: Promise<unknown>, status: number) => { await assert.rejects(p, (e: unknown) => e instanceof CommunityError && e.status === status, `expected ${status}`); };

(async () => {
  for (const u of ["showhost", "showother", "showed"]) await db.doc(`users/${u}`).set({ uid: u, username: u, displayName: u.toUpperCase(), role: "publisher", accountTier: "basic", emailVerified: true });
  await db.doc("usernames/showhost").set({ uid: "showhost" });
  R.resetRoomSettingsCache();
  const { show } = await S.createShow(db, "showhost", { clockit: true });
  assert.equal(show.status, "draft"); assert.equal(show.where.clockit, true);

  // Someone else's show is not found, whatever they try.
  await fails(S.readShow(db, "showother", show.id), 404);
  await fails(S.saveShow(db, "showother", show.id, { title: "Mine now" }), 404);
  await fails(S.airShow(db, "showother", show.id), 404);
  await fails(S.readShow(db, "showhost", "../x"), 404);

  // No title: can't go on air yet.
  await fails(S.airShow(db, "showhost", show.id), 400);
  let v = (await S.saveShow(db, "showhost", show.id, { title: "Tolu & Femi's Wedding", audience: "everyone", suite: "wedding", team: [{ username: "showed", role: "editor" }] })).show;
  assert.equal(v.studio.bug.show, "OUR WEDDING"); assert.equal(v.ready.suite, true); assert.equal(v.ready.team, true);
  v = (await S.saveShow(db, "showhost", show.id, { studio: { lower: { on: true, name: "Tolu & Femi Adebayo" } } })).show;
  assert.equal(v.studio.lower.name, "Tolu & Femi Adebayo"); assert.equal(v.studio.on, false, "never on air while setting up");
  await fails(S.saveShow(db, "showhost", show.id, { studio: { bug: { logo: "https://evil.example/x.png" } } }), 400);
  await fails(S.saveShow(db, "showhost", show.id, { team: [{ username: "a b" }] }), 400);
  assert.equal((await S.myShows(db, "showhost")).length, 1);

  // Go on air: one live with the show's settings and its team, graphics on air; the show is then done.
  let asked: Record<string, unknown> = {};
  const fakeStart = (async (_db: unknown, uid: string, input: Record<string, unknown>) => {
    asked = input;
    await db.doc("communityRooms/showroom1").set({ hostUid: uid, status: "live", title: input.title, speakers: [] });
    return { id: "showroom1", mode: "p2p" as const };
  }) as unknown as Parameters<typeof S.airShow>[4];
  const r = await S.airShow(db, "showhost", show.id, new Date(), fakeStart);
  assert.equal(r.id, "showroom1");
  assert.equal(asked.title, "Tolu & Femi's Wedding");
  assert.deepEqual(asked.mods, [{ who: "@showed", perms: ["pin", "poster", "studio", "onair"] }]);
  assert.deepEqual(asked.destinations, { clockit: true, cube: false, linkedin: false });
  const room = (await db.doc("communityRooms/showroom1").get()).data()!;
  assert.equal(room.studio.on, true); assert.equal(room.studio.lower.name, "Tolu & Femi Adebayo");
  assert.equal((await S.readShow(db, "showhost", show.id)).show.status, "aired");
  assert.equal((await S.airShow(db, "showhost", show.id, new Date(), fakeStart) as { already?: boolean }).already, true, "pressing twice doesn't start a second live");
  await fails(S.saveShow(db, "showhost", show.id, { title: "Changed" }), 409);
  assert.equal((await S.myShows(db, "showhost")).length, 0);

  console.log("ALL OK");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
