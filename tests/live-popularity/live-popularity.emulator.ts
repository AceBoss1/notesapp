// Live popularity against the Firestore emulator (lib/live-popularity-server.ts, lib/fans-server.ts "ClockIt-Na's own fans"): what counts and
// who doesn't, the points on the host's heartbeat, the order in Live now and on NotesCube, the board and what a private live shows, the
// host's own view, gifts in a ₦1m challenge live, ClockIt-Na's fan list, the top live's turn and who sees it, and what goes when it ends.
// Run: npm run test:live-popularity-server → "LIVE POPULARITY SERVER OK".
import assert from "node:assert/strict";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { liveNow, startProfileLive } from "../../lib/profile-lives-server";
import { cubeLiveNow } from "../../lib/cube/live-server";
import { beatRoom, endRoom, joinRoom, markRoomEvent } from "../../lib/rooms-server";
import { awardPop, blockedWith, countGiftInLive, countInLive, currentTop, hostBoard, popBoard, refreshScore, resetFanFaces, resetPopMemory, resetRankedLives, sendHearts, setPopDeps, topFor } from "../../lib/live-popularity-server";
import { addFanPoints, countClockitGift, fanBoard, resetFanCaches } from "../../lib/fans-server";
import { CommunityError } from "../../lib/community-server";
import type { RoomDoc } from "../../lib/rooms";

initializeApp({ projectId: "demo-notesapp" });
const db = getFirestore();
const DAY = 86_400_000;
const fresh = new Set<string>(), unverified = new Set<string>();
let verdict: "pass" | "hold" | "down" | "off" = "pass", checks = 0;
setPopDeps({
  auth: async (uid) => ({ emailVerified: !unverified.has(uid), createdAt: Date.now() - (fresh.has(uid) ? DAY : 90 * DAY) }),
  check: async () => { checks++; return verdict; },
});
const user = (uid: string, extra = {}) => Promise.all([
  db.doc(`users/${uid}`).set({ uid, username: uid, displayName: uid[0].toUpperCase() + uid.slice(1), avatar: "", role: "reader", accountTier: "standard", ...extra }),
  db.doc(`usernames/${uid}`).set({ uid }),
]);
const rejects = (p: Promise<unknown>, status: number) => assert.rejects(p, (e: unknown) => e instanceof CommunityError && e.status === status);
const room = async (id: string) => (await db.doc(`communityRooms/${id}`).get()).data() as RoomDoc;
const again = () => { resetRankedLives(); resetFanFaces(); resetFanCaches(); };
const go = async (uid: string, extra = {}) => (await startProfileLive(db, uid, { title: `${uid}'s live`, notify: false, ...extra }, new Date(), undefined, async () => 0)).id;
// A crowd: people who each comment once, share and react (2 + 8 + 2 points).
const crowd = async (id: string, from: string, n: number) => { const r = await room(id); await Promise.all(Array.from({ length: n }, async (_, i) => { const u = `${from}${i}`; await user(u); for (const k of ["comments", "shares", "reactions"] as const) await countInLive(db, id, r, u, k, { text: `hello from ${u}` }); })); };

async function main() {
  await Promise.all(["ada", "tobi", "efe", "kemi", "uche", "bola", "femi"].map((u) => user(u)));
  await user("teo", { teen: true }); await user("sam", { suspended: true });
  const a = await go("ada", { category: "Music", state: "Lagos" }), t = await go("tobi", { category: "Comedy", state: "Accra", destinations: { cube: true } });
  assert.deepEqual([(await room(a)).profile!.category, (await room(a)).profile!.state, (await room(t)).profile!.state], ["Music", "Lagos", undefined], "a made-up state isn't kept");

  // ── What counts ──
  await joinRoom(db, "kemi", a); await joinRoom(db, "uche", a);
  await rejects(sendHearts(db, "bola", a, 40), 403); // not in the live
  assert.deepEqual(await sendHearts(db, "kemi", a, 60), { points: 3 });
  const full = await sendHearts(db, "kemi", a, 5_000);
  assert.equal(full.points, 2); assert.ok(full.until! > Date.now(), "their taps are full, and the browser is told till when");
  assert.equal((await sendHearts(db, "kemi", a, 5_000)).points, 0);
  resetPopMemory(); assert.equal((await sendHearts(db, "kemi", a, 5_000)).points, 0, "another server keeps the same limit");
  assert.equal((await markRoomEvent(db, "uche", a, "like")).posted, true); await markRoomEvent(db, "uche", a, "like");
  await markRoomEvent(db, "uche", a, "share");
  const ra = await room(a);
  assert.equal((await countInLive(db, a, ra, "ada", "comments", { text: "hi all" })).points, 0, "the host adds nothing to their own live");
  assert.equal((await countInLive(db, a, { ...ra, speakers: ["uche"] }, "uche", "comments", { text: "hi" })).points, 0, "nor does whoever is on stage");
  unverified.add("femi"); assert.equal((await countInLive(db, a, ra, "femi", "comments", { text: "hi" })).points, 0, "nor an account whose email isn't confirmed");
  assert.equal((await countInLive(db, a, ra, "sam", "shares")).points, 0, "nor a suspended one");
  // Phone to phone, the chat is written by the phones: the host's heartbeat counts it, along with the points.
  assert.equal(ra.mode, "p2p");
  for (const [i, text] of ["sing!", "SING", "again", "encore", "more"].entries()) await db.collection(`communityRooms/${a}/chat`).add({ from: "kemi", name: "Kemi", avatar: "", text, at: new Date(Date.now() + i).toISOString() });
  await db.collection(`communityRooms/${a}/chat`).add({ from: "stranger", name: "?", avatar: "", text: "spam", at: new Date().toISOString() });
  await new Promise((r) => setTimeout(r, 20));
  await beatRoom(db, "ada", a, new Date());
  let s = (await db.doc(`liveScores/${a}`).get()).data()!;
  assert.deepEqual([s.points, s.people, s.parts], [21, 2, { taps: 5, comments: 6, reactions: 2, shares: 8, gifts: 0 }], "taps 5, three different comments 6, reaction 2, share 8");
  await beatRoom(db, "ada", a, new Date()); assert.equal((await db.doc(`liveScores/${a}`).get()).data()!.points, 21, "the same chat isn't counted twice");

  // ── Gifts count, up to a fifth, and in a ₦1m challenge live the same ──
  await db.doc(`communityRooms/${a}`).update({ challenge: true });
  assert.equal(await countGiftInLive(db, { liveId: a, fromUid: "bola", kobo: 500_000_00 }), 20);
  assert.equal(await countGiftInLive(db, { liveId: a, fromUid: "bola", kobo: 500_000_00 }), 0, "one person's gifts are 20 points at most");
  assert.equal(await countGiftInLive(db, { liveId: a, fromUid: "ada", kobo: 500_000_00 }), 0, "a host can't gift their own live up");
  assert.deepEqual([(await refreshScore(db, a)).parts.gifts, (await refreshScore(db, a)).points], [5, 26], "gifts are a fifth of the points at most: 5 of 26");
  await crowd(a, "fan", 60);
  s = await refreshScore(db, a);
  assert.deepEqual([s.points, s.parts.gifts, s.people], [21 + 60 * 12 + 20, 20, 63], "with a crowd behind it the whole gift counts, challenge live or not");
  for (let i = 0; i < 40; i++) { fresh.add(`new${i}`); await user(`new${i}`); await awardPop(db, { roomId: a, uid: `new${i}`, kind: "shares" }); }
  s = await refreshScore(db, a);
  assert.equal(s.points, 761 + 40 * 4, "new accounts count half"); assert.equal(s.people, 63, "and aren't people for the top live");

  // ── The order, everywhere ──
  await crowd(t, "joke", 10); await refreshScore(db, t);
  again();
  let now = await liveNow(db);
  assert.deepEqual(now.map((l) => [l.hostUsername, l.points, l.place]), [["ada", 921, 1], ["tobi", 120, 2]]);
  assert.deepEqual((await cubeLiveNow(db)).map((l) => l.hostUsername), ["tobi", "ada"], "NotesCube shows its own first, then by points");
  await crowd(t, "laugh", 100); await refreshScore(db, t); again();
  now = await liveNow(db);
  assert.deepEqual(now.map((l) => [l.hostUsername, l.place]), [["tobi", 1], ["ada", 2]], "the busier live overtakes");
  // Private lives have points and no place, and aren't on anyone's board.
  await endRoom(db, a); const f = await go("ada", { audience: "followers", category: "Music", state: "Lagos" });
  assert.equal((await room(f)).profile!.state, undefined, "a private live keeps no state");
  assert.equal((await db.doc(`liveScores/${a}`).get()).exists, false); assert.equal((await db.collection(`communityRooms/${a}/pop`).get()).size, 0); assert.equal((await db.collection(`communityRooms/${a}/popShards`).get()).size, 0, "an ended live's counters go");
  assert.equal((await countInLive(db, a, await room(a), "kemi", "shares")).points, 0);
  await crowd(f, "fan", 5); await refreshScore(db, f); again();
  const pb = (await popBoard(db, f))!;
  assert.deepEqual([pb.points, pb.place, pb.rows.length, pb.clockit], [60, undefined, 0, true]);
  assert.deepEqual((await liveNow(db)).map((l) => l.hostUsername), ["tobi"]);
  assert.equal(await popBoard(db, "nothere"), null);

  // ── The board and the host's own view ──
  await endRoom(db, f); const a2 = await go("ada", { category: "Music", state: "Lagos" }), e = await go("efe", { category: "Music", destinations: { clockit: false } });
  await crowd(a2, "fan", 20); await refreshScore(db, a2); await crowd(e, "eat", 8); await refreshScore(db, e); again();
  const b = (await popBoard(db, a2))!;
  assert.deepEqual([b.place, b.of, b.category, b.inCategory, b.state, b.inState], [2, 3, "Music", 1, "Lagos", 1]);
  assert.deepEqual(b.rows.map((r) => `${r.place} ${r.username} ${r.points}`), ["1 tobi 1320", "2 ada 240", "3 efe 96"]);
  assert.deepEqual(b.category_rows.map((r) => `${r.place} ${r.username}`), ["1 ada", "2 efe"]); assert.deepEqual(b.state_rows.map((r) => r.username), ["ada"]);
  assert.equal((await popBoard(db, e))!.clockit, undefined, "the corners are for lives on ClockIt-Na");
  assert.ok(!/uid|hostUid/i.test(JSON.stringify(b)), "the public board carries no account ids");
  const h = await hostBoard(db, "ada", a2);
  assert.deepEqual([h.points, h.place, h.inCategory, h.next, h.people, h.parts.shares], [240, 2, 1, { place: 1, needed: 1_081 }, 20, 160]);
  await rejects(hostBoard(db, "tobi", a2), 403);
  // Points off (Admin → Limits): back to the order by how many are watching, and only the fans corner.
  const { resetRoomSettingsCache } = await import("../../lib/rooms-server");
  await db.doc("serverConfig/rooms").set({ overrides: { popOn: 0 } }); resetRoomSettingsCache(); again();
  assert.equal((await popBoard(db, a2))!.off, true); assert.equal((await liveNow(db))[0].points, undefined);
  assert.equal(await currentTop(db), null);
  await db.doc("serverConfig/rooms").set({ overrides: {} }); resetRoomSettingsCache(); again();

  // ── ClockIt-Na's own fans ──
  await db.doc("mediaPosts/clip1").set({ kind: "video", ownerUid: "ada" });
  const gift = (id: string, g: object) => db.doc(`gifts/${id}`).set({ reference: id, toUid: "ada", amountKobo: 50_000_00, anonymous: false, ...g });
  await gift("g1", { fromUid: "bola", context: "live", liveId: a2 }); await gift("g2", { fromUid: "bola", context: "media", mediaId: "clip1" });
  await gift("g3", { fromUid: "femi", context: "post" }); await gift("g4", { fromUid: "femi", context: "live", liveId: a2, anonymous: true }); await gift("g5", { fromUid: "ada", context: "live", liveId: a2 });
  await addFanPoints(db, "ada", "femi", { kobo: 9_000_000_00 }); // the list across #NotesApp
  again();
  let board = (await fanBoard(db, { uid: "bola", username: "bola" }, "ada", "clockit"))!;
  assert.deepEqual([board.rows[0].username, board.rows[0].points], ["bola", 1_000], "ClockIt-Na gifts from before are counted the first time it's opened");
  assert.ok(!board.rows.some((r) => r.username === "femi"), "not a gift on a journal, and an anonymous gift never gives the sender away");
  assert.deepEqual([board.me!.place, board.me!.points, board.me!.vehicles], [1, 1_000, null]);
  assert.ok(board.rows.some((r) => r.username === "fan0" && r.points === 42), `their comment, reaction and share in Ada's three lives today: ${board.rows.find((r) => r.username === "fan0")?.points}`);
  assert.equal((await fanBoard(db, null, "ada"))!.rows[0].username, "femi", "the Top fans page keeps its own list");
  assert.equal(await countClockitGift(db, "g1"), 0, "a gift counts once");
  await gift("g6", { fromUid: "kemi", context: "live", liveId: a2 }); assert.equal(await countClockitGift(db, "g6"), 500);
  again(); assert.deepEqual((await popBoard(db, a2))!.fans.map((x) => x.name), ["Bola", "Kemi", (await fanBoard(db, null, "ada", "clockit"))!.rows[2].displayName]);
  await db.doc("publisherSettings/ada").set({ fansHidden: true }); again();
  assert.deepEqual([(await popBoard(db, a2))!.fans, (await popBoard(db, a2))!.fansHidden], [[], true], "a creator's private list stays private");
  board = (await fanBoard(db, null, "ada", "clockit"))!; assert.deepEqual([board.hidden, board.rows.length], [true, 0]);

  // ── The top live, to members online ──
  again(); verdict = "down";
  assert.equal(await currentTop(db), null, "a title or poster that couldn't be checked isn't shown");
  verdict = "pass"; const later = Date.now() + 6 * 60_000;
  await refreshScore(db, t, new Date()); again();
  const top = await currentTop(db, later);
  assert.equal(top?.live.r.hostUid, "tobi"); const was = checks;
  assert.equal((await currentTop(db, later + 1_000))?.live.id, top!.live.id); assert.equal(checks, was, "the same live isn't checked again");
  assert.equal((await topFor(db, "kemi", later + 2_000)).top?.username, "tobi");
  assert.equal((await topFor(db, "tobi", later + 2_000)).top, null, "not your own live"); assert.equal((await topFor(db, "teo", later + 2_000)).top, null, "nor in teen mode");
  await db.doc("dmBlocks/tobi_uche").set({ blocker: "tobi", blocked: "uche" });
  assert.equal((await topFor(db, "uche", later + 2_000)).top, null, "nor across a block, either way"); assert.deepEqual([...(await blockedWith(db, "uche"))], ["tobi"]);
  await Promise.all([a, f, a2, e, t].map((id) => endRoom(db, id)));
  again(); assert.deepEqual(await liveNow(db), []);
  console.log("LIVE POPULARITY SERVER OK");
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
